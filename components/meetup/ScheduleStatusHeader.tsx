import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Clock,
  Hourglass,
  Info,
  Lock,
  Navigation,
  RefreshCw,
  Sliders,
} from 'lucide-react-native';
import { Badge, Button, Card, InlineAlert } from '@/components/common';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type {
  MeetupScheduleState,
  ScheduleLifecycleState,
  SchedulingPrototypeScenario,
  SchedulingRoleOverride,
} from '@/types/scheduling';
import { getApiErrorText } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';

export type PreferenceStatusKind =
  | 'collecting'
  | 'deadline_passed'
  | 'closed_early'
  | 'locked'
  | 'legacy';

export interface ScheduleStatusHeaderProps {
  schedule: MeetupScheduleState;
  lifecycleState: ScheduleLifecycleState;
  isOrganizer: boolean;
  showPrototypeTools?: boolean;
  isScheduleOverdue?: boolean;
  notReadyReason?: 'members' | 'locations' | null;
  acceptedMemberCount?: number;
  preferenceStatusKind?: PreferenceStatusKind;
  preferenceDeadlineAt?: string | null;
  preferenceClosedAt?: string | null;
  isClosingEarly?: boolean;
  isStartingNew?: boolean;
  onOpenReschedule: () => void;
  onSearchPlaces: () => void;
  onUpdateRecommendations: () => void;
  onClosePreferencesEarly?: () => void;
  onOpenStartNew?: () => void;
  onOpenTimePoll?: () => void;
  onResolveVoteDeadline: (mode: 'clear' | 'adjust') => void;
  onSwitchRole: (role: SchedulingRoleOverride) => void;
  onSelectScenario: (scenario: SchedulingPrototypeScenario) => void;
  onClearRunningPrev: () => void;
  onOpenTravelMode: () => void;
  simulateRerunError: boolean;
  onToggleSimulateRerunError: (val: boolean) => void;
}

function getTimezoneLabel(): string {
  try {
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const absHours = Math.floor(Math.abs(offsetMin) / 60);
    const remMin = Math.abs(offsetMin) % 60;
    const gmt =
      remMin === 0
        ? `GMT${sign}${absHours}`
        : `GMT${sign}${absHours}:${String(remMin).padStart(2, '0')}`;
    const tzName = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tzName ? `${tzName} (${gmt})` : gmt;
  } catch {
    return 'GMT+7';
  }
}

export function ScheduleStatusHeader({
  schedule,
  lifecycleState,
  isOrganizer,
  showPrototypeTools = true,
  isScheduleOverdue = false,
  notReadyReason = null,
  acceptedMemberCount,
  preferenceStatusKind,
  preferenceDeadlineAt,
  preferenceClosedAt,
  isClosingEarly = false,
  isStartingNew = false,
  onOpenReschedule,
  onSearchPlaces,
  onUpdateRecommendations,
  onClosePreferencesEarly,
  onOpenStartNew,
  onOpenTimePoll,
  onResolveVoteDeadline,
  onSwitchRole,
  onSelectScenario,
  onClearRunningPrev,
  onOpenTravelMode,
  simulateRerunError,
  onToggleSimulateRerunError,
}: ScheduleStatusHeaderProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [devPanelOpen, setDevPanelOpen] = useState(false);

  const handleOpenReschedule = useSinglePress(onOpenReschedule, 450);
  const handleSearchPlaces = useSinglePress(onSearchPlaces, 500);
  const handleUpdateRecs = useSinglePress(onUpdateRecommendations, 500);
  const handleCloseEarly = useSinglePress(() => onClosePreferencesEarly?.(), 500);
  const handleOpenStartNew = useSinglePress(() => onOpenStartNew?.(), 500);
  const handleOpenTimePoll = useSinglePress(() => onOpenTimePoll?.(), 450);
  const handleClearDeadline = useSinglePress(() => onResolveVoteDeadline('clear'), 450);
  const handleAdjustDeadline = useSinglePress(() => onResolveVoteDeadline('adjust'), 450);
  const handleOpenTravel = useSinglePress(onOpenTravelMode, 400);
  const handleClearRunning = useSinglePress(onClearRunningPrev, 400);

  const saveApiErrorText = useMemo(
    () => (schedule.saveApiError ? getApiErrorText(t, schedule.saveApiError) : null),
    [schedule.saveApiError, t]
  );
  const rerunApiErrorText = useMemo(
    () => (schedule.rerunApiError ? getApiErrorText(t, schedule.rerunApiError) : null),
    [schedule.rerunApiError, t]
  );
  const canClosePreferencesEarly =
    isOrganizer &&
    lifecycleState !== 'selecting_time' &&
    lifecycleState !== 'place_finalized' &&
    preferenceStatusKind === 'collecting' &&
    Boolean(onClosePreferencesEarly);
  const canStartNew =
    isOrganizer &&
    lifecycleState !== 'selecting_time' &&
    lifecycleState !== 'place_finalized' &&
    Boolean(onOpenStartNew);
  const waitingToClosePrefs =
    isOrganizer &&
    !isScheduleOverdue &&
    lifecycleState === 'time_set_no_run' &&
    preferenceStatusKind === 'collecting';

  const locale = i18n.language;
  const tzLabel = useMemo(() => getTimezoneLabel(), []);

  const currentScheduledLabel = useMemo(() => {
    if (!schedule.scheduledAt) return t('scheduling.status.selecting_time_label');
    return formatMeetupDateTime(schedule.scheduledAt, locale);
  }, [schedule.scheduledAt, locale, t]);

  const previousRunLabel = useMemo(() => {
    if (!schedule.previousRunScheduledAt) return '';
    return formatMeetupDateTime(schedule.previousRunScheduledAt, locale);
  }, [schedule.previousRunScheduledAt, locale]);

  const overdueActive =
    isScheduleOverdue &&
    lifecycleState !== 'selecting_time' &&
    lifecycleState !== 'place_finalized';
  const isDuplicateNotReadyError =
    lifecycleState === 'time_set_no_run' &&
    !overdueActive &&
    ((notReadyReason === 'members' &&
      schedule.rerunApiError?.serverCode === 'MEETUP_INSUFFICIENT_PARTICIPANTS') ||
      (notReadyReason === 'locations' &&
        (schedule.rerunApiError?.serverCode === 'RECOMMENDATION_INSUFFICIENT_LOCATIONS' ||
          schedule.rerunApiError?.serverCode === 'INSUFFICIENT_VALID_MEMBERS')));
  const isStale =
    overdueActive ||
    lifecycleState === 'run_stale' ||
    lifecycleState === 'run_in_progress';
  const canHostEditSchedule = isOrganizer && lifecycleState !== 'place_finalized';
  const showChangeTimeBtn =
    canHostEditSchedule && lifecycleState !== 'selecting_time' && !overdueActive;
  const utilityButtonCount =
    (showChangeTimeBtn ? 1 : 0) +
    1 +
    (canClosePreferencesEarly ? 1 : 0) +
    (canStartNew ? 1 : 0);

  const statusBadge = useMemo(() => {
    if (overdueActive) {
      return { label: t('scheduling.badge.overdue'), tone: 'warning' as const, icon: AlertTriangle };
    }
    switch (lifecycleState) {
      case 'selecting_time':
        return { label: t('scheduling.badge.selecting_time'), tone: 'info' as const, icon: Clock };
      case 'time_set_no_run':
        if (notReadyReason === 'members') {
          return {
            label: t('scheduling.badge.not_ready_members'),
            tone: 'warning' as const,
            icon: AlertTriangle,
          };
        }
        if (notReadyReason === 'locations') {
          return {
            label: t('scheduling.badge.not_ready_locations'),
            tone: 'warning' as const,
            icon: AlertTriangle,
          };
        }
        return { label: t('scheduling.badge.ready_to_search'), tone: 'primary' as const, icon: CalendarClock };
      case 'run_stale':
        return { label: t('scheduling.badge.stale_results'), tone: 'warning' as const, icon: AlertTriangle };
      case 'run_in_progress':
        return { label: t('scheduling.badge.previous_running'), tone: 'warning' as const, icon: Hourglass };
      case 'place_finalized':
        return { label: t('scheduling.badge.locked_finalized'), tone: 'success' as const, icon: Lock };
      default:
    return { label: t('scheduling.badge.synced'), tone: 'success' as const, icon: Clock };
    }
  }, [lifecycleState, overdueActive, notReadyReason, t]);

  const roleOptions: { key: SchedulingRoleOverride; label: string }[] = [
    { key: 'auto', label: t('scheduling.tester.role_auto') },
    { key: 'host', label: t('scheduling.tester.role_host') },
    { key: 'member', label: t('scheduling.tester.role_member') },
  ];

  const scenarioOptions: { key: SchedulingPrototypeScenario; label: string }[] = [
    { key: 'selecting_time', label: t('scheduling.tester.scenario_selecting') },
    { key: 'no_run', label: t('scheduling.tester.scenario_no_run') },
    { key: 'normal', label: t('scheduling.tester.scenario_current') },
    { key: 'stale', label: t('scheduling.tester.scenario_stale') },
    { key: 'running_prev', label: t('scheduling.tester.scenario_running') },
    { key: 'finalized', label: t('scheduling.tester.scenario_finalized') },
  ];

  return (
    <View style={[styles.wrapper, { backgroundColor: colors.background }]}>
      {/* Separate Appointment Time Card — distinct from Place section */}
      <Card style={styles.scheduleCard} testID="schedule-status-card">
        <View style={styles.topRow}>
          <View style={styles.titleBlock}>
            <Text style={[styles.sectionEyebrow, { color: colors.subtext }]}>
              {t('scheduling.header.block_title')}
            </Text>
            <View style={styles.timeValueRow}>
              <CalendarClock
                size={18}
                color={isStale ? colors.warning : colors.primary}
              />
              <Text style={[styles.timeValueText, { color: colors.text }]} numberOfLines={2}>
                {currentScheduledLabel}
              </Text>
            </View>
            <Text style={[styles.tzText, { color: colors.placeholder }]}>
              {t('scheduling.header.timezone', { tz: tzLabel })}
            </Text>
          </View>

          <Badge
            label={statusBadge.label}
            tone={statusBadge.tone}
            icon={statusBadge.icon}
          />
        </View>

        {/* Tier 1 Primary CTA (when needed at schedule header level) + Tier 2 Uniform Utility Bar */}
        {((overdueActive && isOrganizer) ||
          (lifecycleState === 'selecting_time' && Boolean(onOpenTimePoll)) ||
          (!overdueActive && lifecycleState === 'run_stale' && isOrganizer)) && (
          <View style={styles.primaryActionWrap}>
            {overdueActive && isOrganizer && (
              <Button
                fullWidth
                size="md"
                variant="primary"
                icon={CalendarClock}
                label={t('scheduling.actions.change_time')}
                onPress={handleOpenReschedule}
                disabled={schedule.isSavingTime || schedule.isUpdatingRecommendations || isStartingNew}
                testID="schedule-overdue-reschedule-btn"
              />
            )}

            {lifecycleState === 'selecting_time' && onOpenTimePoll && (
              <Button
                fullWidth
                size="md"
                variant="primary"
                icon={Clock}
                label={t('scheduling.actions.open_time_poll')}
                onPress={handleOpenTimePoll}
              />
            )}

            {!overdueActive && lifecycleState === 'run_stale' && isOrganizer && (
              <Button
                fullWidth
                size="md"
                variant="primary"
                icon={RefreshCw}
                label={t('scheduling.actions.update_recommendations')}
                onPress={handleUpdateRecs}
                loading={schedule.isUpdatingRecommendations}
                disabled={isClosingEarly || isStartingNew}
                testID="schedule-update-recs-btn"
              />
            )}
          </View>
        )}

        {utilityButtonCount === 1 ? (
          <View style={styles.primaryActionWrap}>
            <Button
              fullWidth
              size="md"
              variant="secondary"
              icon={Navigation}
              label={t('fe2.recommendation.travel_mode_btn')}
              onPress={handleOpenTravel}
              testID="schedule-travel-mode-btn"
            />
          </View>
        ) : (
          <View style={styles.utilityRow}>
            {showChangeTimeBtn && (
              <TouchableOpacity
                style={[
                  styles.utilityBtn,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                  (schedule.isSavingTime || schedule.isUpdatingRecommendations || isStartingNew) &&
                    styles.utilityBtnDisabled,
                ]}
                onPress={handleOpenReschedule}
                disabled={
                  schedule.isSavingTime || schedule.isUpdatingRecommendations || isStartingNew
                }
                accessibilityRole="button"
                testID="schedule-change-time-btn"
              >
                <CalendarClock size={16} color={colors.primary} />
                <Text style={[styles.utilityBtnText, { color: colors.text }]} numberOfLines={1}>
                  {t('scheduling.actions.change_time')}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.utilityBtn,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
              ]}
              onPress={handleOpenTravel}
              accessibilityRole="button"
              testID="schedule-travel-mode-btn"
            >
              <Navigation size={16} color={colors.primary} />
              <Text style={[styles.utilityBtnText, { color: colors.text }]} numberOfLines={1}>
                {t('fe2.recommendation.travel_mode_btn')}
              </Text>
            </TouchableOpacity>

            {canClosePreferencesEarly && (
              <TouchableOpacity
                style={[
                  styles.utilityBtn,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                  (isClosingEarly || schedule.isSavingTime || schedule.isUpdatingRecommendations) &&
                    styles.utilityBtnDisabled,
                ]}
                onPress={handleCloseEarly}
                disabled={
                  isClosingEarly || schedule.isSavingTime || schedule.isUpdatingRecommendations
                }
                accessibilityRole="button"
                testID="schedule-close-early-btn"
              >
                {isClosingEarly ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Lock size={16} color={colors.primary} />
                )}
                <Text style={[styles.utilityBtnText, { color: colors.text }]} numberOfLines={1}>
                  {t('scheduling.actions.close_early')}
                </Text>
              </TouchableOpacity>
            )}

            {canStartNew && (
              <TouchableOpacity
                style={[
                  styles.utilityBtn,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                  (lifecycleState === 'run_in_progress' ||
                    schedule.isSavingTime ||
                    schedule.isUpdatingRecommendations ||
                    isClosingEarly ||
                    isStartingNew) &&
                    styles.utilityBtnDisabled,
                ]}
                onPress={handleOpenStartNew}
                disabled={
                  lifecycleState === 'run_in_progress' ||
                  schedule.isSavingTime ||
                  schedule.isUpdatingRecommendations ||
                  isClosingEarly ||
                  isStartingNew
                }
                accessibilityRole="button"
                testID="schedule-start-new-btn"
              >
                <CalendarPlus size={16} color={colors.primary} />
                <Text style={[styles.utilityBtnText, { color: colors.text }]} numberOfLines={1}>
                  {t('scheduling.actions.start_new')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {(preferenceDeadlineAt || preferenceClosedAt) && lifecycleState !== 'place_finalized' && (
          <View style={styles.metaRow}>
            {preferenceClosedAt ? (
              <Text style={[styles.tzText, { color: colors.subtext }]}>
                {t('scheduling.pref_status.closed_at', {
                  time: formatMeetupDateTime(preferenceClosedAt, locale),
                })}
              </Text>
            ) : preferenceDeadlineAt ? (
              <Text style={[styles.tzText, { color: colors.subtext }]}>
                {t('scheduling.pref_status.deadline_at', {
                  time: formatMeetupDateTime(preferenceDeadlineAt, locale),
                })}
              </Text>
            ) : null}
          </View>
        )}

        {waitingToClosePrefs && (
          <InlineAlert
            tone="info"
            icon={Info}
            title={t('scheduling.notices.waiting_close_prefs_hint')}
          />
        )}

        {/* Overdue Schedule Guidance */}
        {overdueActive && (
          <InlineAlert
            tone="warning"
            icon={AlertTriangle}
            title={t('scheduling.overdue.title')}
            message={
              isOrganizer
                ? t('scheduling.overdue.organizer_desc')
                : t('scheduling.overdue.member_desc')
            }
          />
        )}

        {/* Role / Lifecycle Guidance */}
        {lifecycleState === 'selecting_time' && (
          <InlineAlert
            tone="info"
            icon={Info}
            title={t('scheduling.notices.selecting_time_title')}
            message={t('scheduling.notices.selecting_time_desc')}
          />
        )}

        {lifecycleState === 'time_set_no_run' && !overdueActive && notReadyReason === 'members' && (
          <InlineAlert
            tone="warning"
            icon={AlertTriangle}
            title={t('scheduling.notices.not_ready_members_title')}
            message={t('scheduling.notices.not_ready_members_desc', {
              accepted: acceptedMemberCount ?? 1,
            })}
          />
        )}

        {lifecycleState === 'time_set_no_run' && !overdueActive && notReadyReason === 'locations' && (
          <InlineAlert
            tone="warning"
            icon={AlertTriangle}
            title={t('scheduling.notices.not_ready_locations_title')}
            message={t('scheduling.notices.not_ready_locations_desc')}
          />
        )}

        {lifecycleState === 'time_set_no_run' && !isOrganizer && !notReadyReason && (
          <InlineAlert
            tone="info"
            icon={Clock}
            title={t('scheduling.notices.waiting_host_first_run_title')}
            message={t('scheduling.notices.waiting_host_first_run_desc')}
          />
        )}

        {lifecycleState === 'run_stale' && (
          <InlineAlert
            tone="warning"
            icon={AlertTriangle}
            title={t('scheduling.notices.stale_title')}
            message={
              isOrganizer
                ? t('scheduling.notices.stale_desc_host', { oldTime: previousRunLabel })
                : t('scheduling.notices.stale_desc_member', { oldTime: previousRunLabel })
            }
          />
        )}

        {lifecycleState === 'run_in_progress' && (
          <View style={styles.alertStack}>
            <InlineAlert
              tone="warning"
              icon={Hourglass}
              title={t('scheduling.notices.in_progress_title')}
              message={t('scheduling.notices.in_progress_desc', {
                oldTime: previousRunLabel || currentScheduledLabel,
              })}
            />
            {isOrganizer && (
              <Button
                fullWidth
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                label={t('scheduling.actions.update_recommendations')}
                disabled
              />
            )}
          </View>
        )}

        {lifecycleState === 'place_finalized' && (
          <InlineAlert
            tone="success"
            icon={Lock}
            title={t('scheduling.notices.finalized_locked_title')}
            message={t('scheduling.notices.finalized_locked_desc')}
          />
        )}

        {/* Save-time Error (distinct from rerun error) */}
        {(schedule.saveError || saveApiErrorText) && (
          <View style={styles.alertStack}>
            <InlineAlert
              tone="danger"
              title={saveApiErrorText?.title ?? t('scheduling.errors.save_time_title')}
              message={
                saveApiErrorText?.description ??
                (schedule.saveError ? t(schedule.saveError) : '')
              }
            />
            {isOrganizer && (
              <Button
                fullWidth
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                label={t('fe2.common.retry')}
                onPress={handleOpenReschedule}
              />
            )}
          </View>
        )}

        {/* Rerun Error — keeps newly saved time intact and lets host retry (skip duplicate alert if already shown by notReadyReason) */}
        {(schedule.rerunError || rerunApiErrorText) && !isDuplicateNotReadyError && (
          <View style={styles.alertStack}>
            <InlineAlert
              tone="danger"
              title={rerunApiErrorText?.title ?? t('scheduling.errors.rerun_title')}
              message={
                rerunApiErrorText?.description ??
                t('scheduling.errors.rerun_desc_with_saved', {
                  savedTime: currentScheduledLabel,
                })
              }
            />
            {isOrganizer && !overdueActive && (
              <Button
                fullWidth
                size="sm"
                variant="primary"
                icon={RefreshCw}
                label={t('fe2.common.retry')}
                onPress={lifecycleState === 'time_set_no_run' ? handleSearchPlaces : handleUpdateRecs}
                loading={schedule.isUpdatingRecommendations}
              />
            )}
          </View>
        )}
        {isDuplicateNotReadyError && notReadyReason === 'locations' && isOrganizer && !overdueActive && (
          <Button
            fullWidth
            size="sm"
            variant="primary"
            icon={RefreshCw}
            label={t('fe2.common.retry')}
            onPress={lifecycleState === 'time_set_no_run' ? handleSearchPlaces : handleUpdateRecs}
            loading={schedule.isUpdatingRecommendations}
          />
        )}

        {/* Vote Deadline Conflict Prompt */}
        {schedule.voteDeadlineConflict && isOrganizer && (
          <View
            style={[
              styles.conflictBox,
              { backgroundColor: colors.warningLight, borderColor: colors.warning },
            ]}
          >
            <View style={styles.conflictHeader}>
              <AlertTriangle size={16} color={colors.warning} />
              <Text style={[styles.conflictTitle, { color: colors.text }]}>
                {t('scheduling.deadline_conflict.title')}
              </Text>
            </View>
            <Text style={[styles.conflictDesc, { color: colors.subtext }]}>
              {t('scheduling.deadline_conflict.desc')}
            </Text>
            <View style={styles.conflictActions}>
              <Button
                size="sm"
                variant="secondary"
                label={t('scheduling.deadline_conflict.clear_btn')}
                onPress={handleClearDeadline}
                style={[styles.touchSafeBtn, styles.conflictBtn]}
              />
              <Button
                size="sm"
                variant="primary"
                label={t('scheduling.deadline_conflict.adjust_btn')}
                onPress={handleAdjustDeadline}
                style={[styles.touchSafeBtn, styles.conflictBtn]}
              />
            </View>
          </View>
        )}

        {/* Collapsible Prototype State Switcher for QA / Mock Demo only (hidden when server data active) */}
        {showPrototypeTools && (
          <>
            <TouchableOpacity
              style={[styles.testerToggle, { borderTopColor: colors.divider }]}
              onPress={() => setDevPanelOpen((v) => !v)}
              accessibilityRole="button"
            >
              <View style={styles.testerToggleLeft}>
                <Sliders size={13} color={colors.subtext} />
                <Text style={[styles.testerToggleText, { color: colors.subtext }]}>
                  {t('scheduling.tester.toggle_label')}
                </Text>
              </View>
              {devPanelOpen ? (
                <ChevronUp size={15} color={colors.subtext} />
              ) : (
                <ChevronDown size={15} color={colors.subtext} />
              )}
            </TouchableOpacity>

            {devPanelOpen && (
              <View style={[styles.testerPanel, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[styles.testerGroupLabel, { color: colors.subtext }]}>
                  {t('scheduling.tester.role_heading')}
                </Text>
                <View style={styles.chipRow}>
                  {roleOptions.map((opt) => {
                    const active = schedule.roleOverride === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[
                          styles.chip,
                          {
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.primaryLight : colors.surface,
                          },
                        ]}
                        onPress={() => onSwitchRole(opt.key)}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? colors.primary : colors.text },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.testerGroupLabel, { color: colors.subtext }]}>
                  {t('scheduling.tester.scenario_heading')}
                </Text>
                <View style={styles.chipRow}>
                  {scenarioOptions.map((sc) => (
                    <TouchableOpacity
                      key={sc.key}
                      style={[
                        styles.chip,
                        { borderColor: colors.border, backgroundColor: colors.surface },
                      ]}
                      onPress={() => onSelectScenario(sc.key)}
                    >
                      <Text style={[styles.chipText, { color: colors.text }]}>{sc.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {lifecycleState === 'run_in_progress' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    label={t('scheduling.tester.finish_prev_run_btn')}
                    onPress={handleClearRunning}
                    style={styles.touchSafeBtn}
                  />
                )}

                <TouchableOpacity
                  style={[
                    styles.chip,
                    {
                      borderColor: simulateRerunError ? colors.danger : colors.border,
                      backgroundColor: simulateRerunError ? colors.dangerLight : colors.surface,
                      alignSelf: 'flex-start',
                    },
                  ]}
                  onPress={() => onToggleSimulateRerunError(!simulateRerunError)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: simulateRerunError ? colors.danger : colors.text },
                    ]}
                  >
                    {simulateRerunError
                      ? t('scheduling.tester.sim_rerun_error_on')
                      : t('scheduling.tester.sim_rerun_error_off')}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  scheduleCard: {
    gap: spacing.sm,
    padding: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  titleBlock: {
    flex: 1,
    gap: spacing.xxs,
  },
  sectionEyebrow: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
    textTransform: 'uppercase',
  },
  timeValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  timeValueText: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.bold,
    flexShrink: 1,
  },
  tzText: {
    fontSize: fontSize.xs,
  },
  primaryActionWrap: {
    marginTop: spacing.xxs,
  },
  utilityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  utilityBtn: {
    flexGrow: 1,
    minWidth: '30%',
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  utilityBtnDisabled: {
    opacity: 0.5,
  },
  utilityBtnText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  metaRow: {
    marginTop: -spacing.xxs,
  },
  touchSafeBtn: {
    minHeight: 44,
  },
  conflictBtn: {
    flex: 1,
  },
  alertStack: {
    gap: spacing.xs,
  },
  conflictBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.xs,
  },
  conflictHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  conflictTitle: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.bold,
  },
  conflictDesc: {
    fontSize: fontSize.sm,
    lineHeight: fontSize.sm * 1.35,
  },
  conflictActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  testerToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.xs,
    minHeight: 36,
  },
  testerToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  testerToggleText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  testerPanel: {
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  testerGroupLabel: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: spacing.sm,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
});

