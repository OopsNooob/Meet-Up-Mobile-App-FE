import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CalendarCheck, CalendarClock, Hourglass, ListChecks, Search, Vote, type LucideIcon } from 'lucide-react-native';
import { Badge, Button, Card } from '@/components/common';
import { routes } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, spacing, type Tone } from '@/theme';
import type { MeetupTimePoll, TimePollPhase } from '@/types/timePoll';
import { formatMeetupDateTime } from '@/utils/meetup';
import { formatTimezoneLabel, getFinalizedOption, getMyOptionIds, getTimePollPhase } from '@/utils/timePoll';

const PHASE_STYLE: Record<TimePollPhase, { tone: Tone; icon: LucideIcon }> = {
  voting: { tone: 'info', icon: Vote },
  awaiting_host: { tone: 'warning', icon: Hourglass },
  finalized: { tone: 'success', icon: CalendarCheck },
};

/** Nhãn trạng thái chọn giờ — luôn có cả chữ và biểu tượng */
export function TimePollPhaseBadge({ phase }: { phase: TimePollPhase }) {
  const { t } = useTranslation();
  return <Badge label={t(`time_poll.phase.${phase}`)} {...PHASE_STYLE[phase]} />;
}

export interface MeetupScheduleSectionProps {
  meetupId: string;
  poll: MeetupTimePoll;
  /** Giờ hẹn chính thức hiện tại của meetup (`meetup.scheduledAt`), ưu tiên hơn poll lịch sử */
  scheduledAt?: string | null;
  myId: string | null;
  isOrganizer: boolean;
  /** Đã tham gia (accepted) hoặc là host → được bình chọn */
  canParticipate: boolean;
  /** Meetup còn hoạt động (chưa hủy/kết thúc) */
  active: boolean;
  now: number;
}

/**
 * FE-30 — khối **Giờ hẹn** trên chi tiết meetup, tách riêng với khối Địa điểm để người dùng phân biệt hai quyết định.
 */
export function MeetupScheduleSection({ meetupId, poll, scheduledAt, myId, isOrganizer, canParticipate, active, now }: MeetupScheduleSectionProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.language;
  const phase = getTimePollPhase(poll, now);
  const chosen = getFinalizedOption(poll);
  const officialTime = scheduledAt ?? chosen?.startsAt ?? null;
  const isRescheduledAfterPoll = Boolean(
    scheduledAt &&
      chosen &&
      Math.abs(new Date(scheduledAt).getTime() - new Date(chosen.startsAt).getTime()) >= 60_000,
  );
  const myCount = getMyOptionIds(poll, myId).length;
  const tz = formatTimezoneLabel();
  const openPoll = () => router.push(routes.meetupTimePoll(meetupId));

  return (
    <Card style={styles.card} testID="meetup-schedule-section">
      <View style={styles.header}>
        <CalendarClock size={iconSize.md} color={colors.primary} />
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {t('time_poll.section.title')}
        </Text>
        <TimePollPhaseBadge phase={phase} />
      </View>

      {phase === 'finalized' && officialTime ? (
        <>
          <Text style={[styles.bigTime, { color: colors.text }]}>{formatMeetupDateTime(officialTime, locale)}</Text>
          {isRescheduledAfterPoll && chosen && (
            <Text style={[styles.meta, { color: colors.subtext }]}>
              {t('time_poll.section.rescheduled_from_poll', {
                time: formatMeetupDateTime(chosen.startsAt, locale),
              })}
            </Text>
          )}
          <Text style={[styles.meta, { color: colors.subtext }]}>{t('time_poll.timezone_note', { tz })}</Text>
        </>
      ) : (
        <>
          <Text style={[styles.meta, { color: colors.subtext }]}>
            {t('time_poll.section.options_count', { count: poll.options.length })}
          </Text>
          <Text style={[styles.meta, { color: phase === 'voting' ? colors.subtext : colors.warning }]}>
            {t(phase === 'voting' ? 'time_poll.section.deadline_until' : 'time_poll.section.deadline_passed', {
              time: formatMeetupDateTime(poll.deadlineAt, locale),
              tz,
            })}
          </Text>
          {canParticipate && (
            <Text style={[styles.meta, { color: colors.text }]}>
              {myCount > 0 ? t('time_poll.section.my_count', { count: myCount }) : t('time_poll.section.my_none')}
            </Text>
          )}
          <Text style={[styles.hint, { color: colors.placeholder }]}>{t('time_poll.section.place_after_time')}</Text>
        </>
      )}

      {active && phase === 'voting' && canParticipate && (
        <Button label={t('time_poll.action.vote')} icon={Vote} onPress={openPoll} testID="time-poll-open" />
      )}
      {active && phase === 'awaiting_host' && isOrganizer && (
        <Button label={t('time_poll.action.finalize')} icon={CalendarCheck} onPress={openPoll} testID="time-poll-finalize-open" />
      )}
      {active && phase === 'awaiting_host' && !isOrganizer && (
        <Text style={[styles.meta, { color: colors.subtext }]}>{t('time_poll.section.waiting_host')}</Text>
      )}
      {active && phase === 'finalized' && isOrganizer && (
        <Button
          label={t('scheduling.actions.find_places')}
          icon={Search}
          onPress={() => router.push(routes.meetupRecommendations(meetupId))}
          testID="time-poll-find-places"
        />
      )}
      {!(active && phase === 'voting' && canParticipate) && !(active && phase === 'awaiting_host' && isOrganizer) && (
        <Button label={t('time_poll.action.view_results')} icon={ListChecks} variant="ghost" size="sm" onPress={openPoll} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  title: { flex: 1, fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  bigTime: { fontSize: fontSize.xl, fontWeight: fontWeight.bold },
  meta: { fontSize: fontSize.sm },
  hint: { fontSize: fontSize.xs },
});
