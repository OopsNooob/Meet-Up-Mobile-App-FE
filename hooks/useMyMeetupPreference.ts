import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_ACTIVITY_TAGS } from '@/constants/activityTags';
import { meetupPreferenceService, toPreferenceError } from '@/services/meetupPreferenceService';
import { profileService } from '@/services/profileService';
import { useProfileStore } from '@/store/useProfileStore';
import type { AsyncState } from '@/types/async';
import type { MeetupError } from '@/types/meetup';
import type { ActivityTag, MeetupMemberPreference, MyMeetupPreference } from '@/types/preference';
import { buildMeetupPreferenceFromProfile, mergeActivityTags } from '@/utils/preferences';

/** Nguồn của dữ liệu đang hiển thị lúc mở màn */
export type MeetupPreferenceOrigin = 'meetup' | 'profile_prefill' | 'empty';

export type MyMeetupPreferenceData = {
  preference: MyMeetupPreference;
  tags: ActivityTag[];
  /** Giá trị ban đầu của form: đã lưu trong meetup, hoặc điền sẵn từ hồ sơ */
  initial: MeetupMemberPreference[];
  origin: MeetupPreferenceOrigin;
};

export type MyMeetupPreferenceState = AsyncState<MyMeetupPreferenceData> & { error?: MeetupError };

async function loadTagCatalog(): Promise<readonly ActivityTag[]> {
  try {
    const tags = await profileService.getActivityTags();
    if (tags.length > 0) return tags;
  } catch {
    // Lỗi tải tag không chặn màn — dùng catalog đã có
  }
  const cached = useProfileStore.getState().tags;
  return cached.length > 0 ? cached : DEFAULT_ACTIVITY_TAGS;
}

/** Sở thích hồ sơ (FE-02) — chỉ ĐỌC để điền sẵn, không ghi gì vào profile */
export async function loadProfilePrefill(): Promise<MeetupMemberPreference[]> {
  return buildMeetupPreferenceFromProfile(await profileService.getPreferences());
}

/**
 * Prefill:
 * - Đã có MeetupMemberPreference (`hasExplicitMeetupPreference`) → dùng đúng dữ liệu đó, không đọc hồ sơ.
 * - Chưa có → dùng bản `profile_fallback` backend trả kèm; nếu rỗng thì đọc hồ sơ FE-02.
 */
async function load(meetupId: string): Promise<MyMeetupPreferenceData> {
  const [preference, catalog] = await Promise.all([meetupPreferenceService.getMine(meetupId), loadTagCatalog()]);

  let initial = preference.tags;
  let origin: MeetupPreferenceOrigin = 'meetup';
  if (!preference.hasExplicitMeetupPreference) {
    if (initial.length === 0) initial = await loadProfilePrefill().catch(() => []);
    initial = initial.map((p) => ({ ...p, source: 'profile_fallback' }));
    origin = initial.length > 0 ? 'profile_prefill' : 'empty';
  }

  return { preference, initial, origin, tags: mergeActivityTags(catalog, [...preference.tags, ...initial]) };
}

export function useMyMeetupPreference(meetupId: string | undefined) {
  const [state, setState] = useState<MyMeetupPreferenceState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    if (!meetupId) {
      setState({ status: 'error', error: { code: 'not_found', meetupCode: 'meetup_not_found' } });
      return;
    }
    setState({ status: 'loading' });
    try {
      const data = await load(meetupId);
      if (id === requestId.current) setState({ status: 'success', data, updatedAt: new Date().toISOString() });
    } catch (err) {
      if (id === requestId.current) setState({ status: 'error', error: toPreferenceError(err) });
    }
  }, [meetupId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
