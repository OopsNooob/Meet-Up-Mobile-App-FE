import { useState } from 'react';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/common';
import { MeetupForm } from '@/components/meetup/MeetupForm';
import { DEFAULT_MEETUP_RADIUS_M, defaultScheduleTime } from '@/constants/meetup';
import { routes } from '@/constants/routes';
import { USE_MOCK_API } from '@/services/apiClient';
import { meetupService } from '@/services/meetupService';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import { useTimePollStore } from '@/store/useTimePollStore';
import type { MeetupFormValues } from '@/types/meetup';

export default function MeetupCreateScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const [initialValues] = useState<MeetupFormValues>(() => ({
    title: '',
    scheduledAt: defaultScheduleTime(),
    placeSelectionMode: 'RECOMMENDATION',
    selectedPlace: null,
    placeType: null,
    searchRadiusM: DEFAULT_MEETUP_RADIUS_M,
    inviteeIds: [],
    scheduleMode: 'fixed',
  }));

  const handleSubmit = async (values: MeetupFormValues) => {
    const meetupId = await meetupService.create(values);

    // FE-30: ở chế độ mock lưu poll cục bộ; với API thật POST /meetups đã tạo timePoll trên server
    let pollFailed = false;
    if (USE_MOCK_API && values.scheduleMode === 'poll' && values.timeOptions && values.timePollDeadline) {
      try {
        await useTimePollStore.getState().create(meetupId, {
          options: values.timeOptions.map((d) => d.toISOString()),
          deadlineAt: values.timePollDeadline.toISOString(),
        });
        useSchedulingStore.getState().setTimeSelection(meetupId, true);
      } catch {
        pollFailed = true;
      }
    }

    meetupService
      .get(meetupId)
      .then((detail) => {
        useMeetupStore.getState().setDetail(detail);
        if (detail.timePoll !== undefined) {
          useTimePollStore.getState().setFromDetail(meetupId, detail.timePoll ?? null);
          if (detail.timePoll && !detail.scheduledAt) {
            useSchedulingStore.getState().setTimeSelection(meetupId, true);
          }
        }
      })
      .catch(() => {});
    if (pollFailed) toast.show(t('time_poll.toast.create_failed'), { tone: 'warning' });
    else toast.show(t('meetup.toast.created'), { tone: 'success' });
    router.replace(routes.meetupDetail(meetupId));
  };

  return <MeetupForm mode="create" initialValues={initialValues} submitLabel={t('meetup.form.submit_create')} onSubmit={handleSubmit} />;
}
