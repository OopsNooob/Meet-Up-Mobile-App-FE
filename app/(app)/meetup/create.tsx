import { useState } from 'react';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/common';
import { MeetupForm } from '@/components/meetup/MeetupForm';
import { DEFAULT_MEETUP_RADIUS_M, defaultScheduleTime } from '@/constants/meetup';
import { routes } from '@/constants/routes';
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
    placeType: null,
    searchRadiusM: DEFAULT_MEETUP_RADIUS_M,
    inviteeIds: [],
    scheduleMode: 'fixed',
  }));

  const handleSubmit = async (values: MeetupFormValues) => {
    const meetupId = await meetupService.create(values);

    // FE-30: chế độ bình chọn giờ rảnh → tạo bình chọn (mock) và đánh dấu meetup "Đang chọn giờ"
    let pollFailed = false;
    if (values.scheduleMode === 'poll' && values.timeOptions && values.timePollDeadline) {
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
      .then((detail) => useMeetupStore.getState().upsert(detail))
      .catch(() => {});
    if (pollFailed) toast.show(t('time_poll.toast.create_failed'), { tone: 'warning' });
    else toast.show(t('meetup.toast.created'), { tone: 'success' });
    router.replace(routes.meetupDetail(meetupId));
  };

  return <MeetupForm mode="create" initialValues={initialValues} submitLabel={t('meetup.form.submit_create')} onSubmit={handleSubmit} />;
}
