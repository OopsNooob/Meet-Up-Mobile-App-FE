import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Crown,
  LogOut,
  Mail,
  MapPin,
  UserMinus,
  XCircle,
  type LucideIcon,
} from 'lucide-react-native';
import { Badge, Card, StatusLabel } from '@/components/common';
import { isMeetupScheduleOverdue } from '@/constants/meetup';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { useTimePollStore } from '@/store/useTimePollStore';
import { fontSize, fontWeight, iconSize, spacing, type Tone } from '@/theme';
import type { Meetup, MeetupMemberStatus } from '@/types/meetup';
import { formatMeetupDateTime, formatRadius, isDirectMeetup, isMeetupSchedulePending } from '@/utils/meetup';
import { getFinalizedOption, getTimePollPhase } from '@/utils/timePoll';
import { TimePollPhaseBadge } from './MeetupScheduleSection';

const MY_STATUS_STYLE: Record<MeetupMemberStatus, { tone: Tone; icon: LucideIcon }> = {
  invited: { tone: 'warning', icon: Mail },
  accepted: { tone: 'success', icon: CheckCircle2 },
  declined: { tone: 'danger', icon: XCircle },
  left: { tone: 'neutral', icon: LogOut },
  removed: { tone: 'neutral', icon: UserMinus },
};

export interface MeetupCardProps {
  meetup: Meetup;
  isOrganizer: boolean;
  myStatus?: MeetupMemberStatus;
  onPress: () => void;
}

export function MeetupCard({ meetup, isOrganizer, myStatus, onPress }: MeetupCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.language;
  const dimmed = meetup.status === 'cancelled' || meetup.status === 'finished';
  // FE-30: ưu tiên giờ đã chốt; chưa chốt thì hiện "Đang chọn giờ" + hạn bình chọn / "Chờ host chốt giờ"
  const schedulePending = isMeetupSchedulePending(meetup);
  const poll = useTimePollStore((s) => s.polls[meetup.id]);
  useEffect(() => {
    if (poll === undefined && (USE_MOCK_API || schedulePending)) {
      void useTimePollStore.getState().load(meetup.id).catch(() => {});
    }
  }, [poll, meetup.id, schedulePending]);
  const pollPhase = poll ? getTimePollPhase(poll) : null;
  const displayPollPhase = pollPhase ?? (schedulePending ? 'voting' : null);
  const selectingTime = pollPhase === 'voting' || pollPhase === 'awaiting_host';
  const chosenTime = poll ? getFinalizedOption(poll)?.startsAt : undefined;
  const overdue = !schedulePending && !selectingTime && isMeetupScheduleOverdue(meetup);

  return (
    <Card onPress={onPress} style={[styles.card, dimmed && styles.dimmed]} testID={`meetup-card-${meetup.id}`}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {meetup.title}
        </Text>
      </View>
      <View style={styles.badges}>
        <StatusLabel kind={`meetup_${meetup.status}`} />
        {overdue && <Badge label={t('meetup.overdue.badge')} tone="warning" icon={AlertTriangle} />}
        {displayPollPhase && displayPollPhase !== 'finalized' && <TimePollPhaseBadge phase={displayPollPhase} />}
        {isOrganizer && <Badge label={t('meetup.list.organizer_badge')} tone="purple" icon={Crown} />}
        {!isOrganizer && myStatus && (
          <Badge label={t(`meetup.list.my_status.${myStatus}`)} {...MY_STATUS_STYLE[myStatus]} />
        )}
      </View>
      <View style={styles.meta}>
        <CalendarClock size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.metaText, { color: colors.subtext }]}>
          {selectingTime && poll
            ? pollPhase === 'voting'
              ? t('time_poll.card.voting_until', { time: formatMeetupDateTime(poll.deadlineAt, locale) })
              : t('time_poll.card.awaiting_host')
            : !chosenTime && schedulePending
              ? t('time_poll.phase.voting')
              : formatMeetupDateTime(chosenTime ?? meetup.scheduledAt, locale)}
        </Text>
      </View>
      <View style={styles.meta}>
        <MapPin size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.metaText, { color: colors.subtext }]} numberOfLines={1}>
          {isDirectMeetup(meetup)
            ? meetup.selectedPlace?.name
              ? `${t('meetup.detail.place_mode_direct_badge')} · ${meetup.selectedPlace.name}`
              : t('meetup.detail.place_mode_direct_badge')
            : [
                meetup.placeType
                  ? t(`meetup.place_types.${meetup.placeType}`, { defaultValue: meetup.placeType })
                  : null,
                formatRadius(meetup.searchRadiusM, locale)
                  ? t('meetup.list.within', { radius: formatRadius(meetup.searchRadiusM, locale) })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  dimmed: { opacity: 0.7 },
  header: { flexDirection: 'row' },
  title: { flex: 1, fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  metaText: { fontSize: fontSize.sm },
});
