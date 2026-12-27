import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  Ban,
  Bike,
  Car,
  Clock,
  Flag,
  Info,
  Lock,
  Navigation,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  LoadingState,
  Screen,
  StatusLabel,
  TagLevelPicker,
  TextField,
  useToast,
} from '@/components/common';
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import { PreferenceAiAssistant } from '@/components/meetup/PreferenceAiAssistant';
import { PreferenceSummary } from '@/components/profile/PreferenceSummary';
import { getPreferenceLockReason, getMyMember, type PreferenceLockReason } from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useMeetupRealtime } from '@/hooks/useMeetupRealtime';
import { loadProfilePrefill, useMyMeetupPreference, type MyMeetupPreferenceData } from '@/hooks/useMyMeetupPreference';
import { useTheme } from '@/hooks/useTheme';
import { getPreferenceWriteScope, MAX_BUDGET_VND, meetupPreferenceService, toPreferenceError } from '@/services/meetupPreferenceService';
import { useAuthStore } from '@/store/useAuthStore';
import { useRecommendationStore } from '@/store/useRecommendationStore';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import type { MeetupTravelMode } from '@/types/api';
import type { MeetupDetail, MeetupError, MeetupStatus } from '@/types/meetup';
import type { ActivityTag, PreferenceDraft, PreferenceDraftLink, PreferenceSelection } from '@/types/preference';
import { getMeetupErrorMessage } from '@/utils/meetup';
import {
  draftToSelection,
  formatBudgetVnd,
  formatTravelMinutes,
  fromSelection,
  isSameSelection,
  parseBudgetInput,
  parseTravelMinutesInput,
  toMeetupPreferenceInputs,
  toSelection,
  TRAVEL_MINUTE_PRESETS,
  travelMinutesToSeconds,
  validateTravelMinutes,
} from '@/utils/preferences';

/** Đủ chữ số cho MAX_BUDGET_VND (10 số) — chặn nhập dài hơn để Number() không mất chính xác */
const MAX_BUDGET_DIGITS = String(MAX_BUDGET_VND).length;
const MAX_TRAVEL_MINUTE_DIGITS = 3;

/**
 * FE-09 — sở thích tạm thời + ngân sách của mình cho MỘT meetup.
 * Lưu vào MeetupMemberPreference (`PUT /meetups/:id/preferences`), không bao giờ gọi API sửa hồ sơ.
 * State form nằm trong màn này (useState), tách hẳn khỏi `useProfileStore`.
 * Trợ lý AI (`PreferenceAiAssistant`) chỉ điền vào form; người dùng tự bấm Lưu.
 */
export default function MeetupPreferencesScreen() {
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const detail = useMeetupDetail(meetupId);
  const preference = useMyMeetupPreference(meetupId);

  // Meetup đổi trạng thái (chốt/hủy) hoặc thành viên đổi khi đang mở màn → cập nhật để khóa ngay
  useMeetupRealtime(meetupId, () => void detail.refresh());

  // preference.reload() đổi `updatedAt` → form (key) khởi tạo lại từ dữ liệu mới
  const refetchAll = async () => {
    await Promise.all([detail.refresh(), preference.reload()]);
  };

  if (detail.state.status === 'loading' || preference.state.status === 'loading') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (detail.state.status !== 'success') {
    return (
      <Screen>
        <MeetupErrorState error={detail.state.status === 'error' ? detail.state.error : undefined} onRetry={detail.reload} />
      </Screen>
    );
  }
  const meetup = detail.state.data;
  const lockReason = getPreferenceLockReason(meetup, myId);
  const invited = getMyMember(meetup, myId)?.status === 'invited';

  if (preference.state.status !== 'success') {
    const error = preference.state.status === 'error' ? (preference.state.error as MeetupError) : undefined;
    // Chưa tham gia → backend thường chặn GET (403): giải thích lý do thay vì báo "không có quyền"
    if (lockReason === 'not_accepted' && error?.meetupCode === 'not_member') {
      return <NotAcceptedView meetup={meetup} invited={invited} />;
    }
    return (
      <Screen>
        <MeetupErrorState error={error} onRetry={preference.reload} />
      </Screen>
    );
  }

  return (
    <PreferenceForm
      key={preference.state.updatedAt}
      meetup={meetup}
      data={preference.state.data}
      lockReason={lockReason}
      invited={invited}
      onStaleState={refetchAll}
    />
  );
}

function NotAcceptedView({ meetup, invited }: { meetup: MeetupDetail; invited: boolean }) {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState
        icon={Lock}
        title={t('meetup.preferences.locked.not_accepted_title')}
        description={t(invited ? 'meetup.preferences.locked.invited_message' : 'meetup.preferences.locked.not_accepted_message')}
        actionLabel={invited ? t('meetup.preferences.go_respond') : undefined}
        onAction={invited ? () => router.replace(routes.meetupDetail(meetup.id)) : undefined}
      />
    </Screen>
  );
}

const LOCK_STYLE: Partial<Record<MeetupStatus, { tone: 'danger' | 'success' | 'info'; icon: LucideIcon }>> = {
  cancelled: { tone: 'danger', icon: Ban },
  selected: { tone: 'success', icon: Flag },
  finished: { tone: 'info', icon: Lock },
};

function PreferenceForm({
  meetup,
  data,
  lockReason,
  invited,
  onStaleState,
}: {
  meetup: MeetupDetail;
  data: MyMeetupPreferenceData;
  lockReason: PreferenceLockReason | null;
  invited: boolean;
  onStaleState: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const navigation = useNavigation();

  const editable = lockReason === null;
  const [tags, setTags] = useState<readonly ActivityTag[]>(data.tags);
  /** Giá trị đã lưu trên server (hoặc bản điền sẵn nếu chưa lưu) — mốc để biết có thay đổi chưa lưu */
  const [baseline, setBaseline] = useState<PreferenceSelection>(() => toSelection(data.initial));
  const [selection, setSelection] = useState<PreferenceSelection>(baseline);
  const [hasExplicit, setHasExplicit] = useState(data.preference.hasExplicitMeetupPreference);
  /** Đang hiển thị bản điền sẵn từ hồ sơ (chưa lưu vào meetup) */
  const [fromProfile, setFromProfile] = useState(data.origin === 'profile_prefill');
  /** Ngân sách đã lưu trên server — mốc so sánh như `baseline` */
  const [baselineBudget, setBaselineBudget] = useState<number | null>(data.preference.budgetVnd);
  const [budgetText, setBudgetText] = useState(() => formatBudgetVnd(data.preference.budgetVnd));
  /** Phương tiện cá nhân (TWO_WHEELER | DRIVE | null) */
  const [baselineTravelMode, setBaselineTravelMode] = useState<MeetupTravelMode | null>(
    data.preference.travelMode,
  );
  const [travelMode, setTravelMode] = useState<MeetupTravelMode | null>(data.preference.travelMode);
  const [travelModeTouchedByAi, setTravelModeTouchedByAi] = useState(false);
  /** Ngưỡng thời gian đi tối đa một chiều (giây trên BE, phút trên UI) */
  const [baselineMaxTravelSeconds, setBaselineMaxTravelSeconds] = useState<number | null>(
    data.preference.maxTravelSeconds,
  );
  const [baselineTravelMinutesText, setBaselineTravelMinutesText] = useState(() =>
    formatTravelMinutes(data.preference.maxTravelSeconds),
  );
  const [travelMinutesText, setTravelMinutesText] = useState(() =>
    formatTravelMinutes(data.preference.maxTravelSeconds),
  );
  const [maxTravelTouchedByAi, setMaxTravelTouchedByAi] = useState(false);
  /** Form đang mang bản nháp AI → gửi kèm khi lưu */
  const [draftLink, setDraftLink] = useState<PreferenceDraftLink | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const savingRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const leaveRef = useRef<(() => void) | null>(null);

  const budget = parseBudgetInput(budgetText);
  const budgetError = budget !== null && budget > MAX_BUDGET_VND ? t('meetup.preferences.budget.too_large') : null;
  const parsedTravelMinutes = parseTravelMinutesInput(travelMinutesText);
  const travelMinutesIssue = validateTravelMinutes(parsedTravelMinutes);
  const travelMinutesError =
    travelMinutesIssue === 'too_small'
      ? t('meetup.preferences.travel_limit.too_small')
      : travelMinutesIssue === 'too_large'
        ? t('meetup.preferences.travel_limit.too_large')
        : null;
  const resolvedMaxTravelSeconds =
    travelMinutesText === baselineTravelMinutesText && !maxTravelTouchedByAi
      ? baselineMaxTravelSeconds
      : travelMinutesIssue
        ? null
        : travelMinutesToSeconds(parsedTravelMinutes);
  const travelModeChanged = travelMode !== baselineTravelMode;
  const maxTravelChanged =
    travelMinutesText !== baselineTravelMinutesText ||
    resolvedMaxTravelSeconds !== baselineMaxTravelSeconds;
  const changed =
    !isSameSelection(selection, baseline) ||
    budget !== baselineBudget ||
    travelModeChanged ||
    maxTravelChanged;
  // Bị khóa thì không còn gì "chưa lưu" để cảnh báo
  const dirty = editable && changed;
  const canSave = editable && !saving && !resetting && !budgetError && !travelMinutesError && (changed || !hasExplicit);

  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (allowLeaveRef.current || (!dirty && !saving)) return;
        e.preventDefault();
        if (saving) return;
        leaveRef.current = () => navigation.dispatch(e.data.action);
        setConfirmLeave(true);
      }),
    [navigation, dirty, saving],
  );

  useEffect(() => {
    if (saved && !dirty) router.back();
  }, [saved, dirty]);

  const updateSelection = (next: PreferenceSelection) => {
    setSelection(next);
    setSubmitError(null);
  };

  const updateBudget = (text: string) => {
    const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, MAX_BUDGET_DIGITS);
    setBudgetText(digits === '' ? '' : formatBudgetVnd(Number(digits)));
    setSubmitError(null);
  };

  const updateTravelMinutes = (text: string) => {
    const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, MAX_TRAVEL_MINUTE_DIGITS);
    setTravelMinutesText(digits);
    setMaxTravelTouchedByAi(false);
    setSubmitError(null);
  };

  const selectTravelPreset = (minutes: number | null) => {
    setTravelMinutesText(minutes === null ? '' : String(minutes));
    setMaxTravelTouchedByAi(false);
    setSubmitError(null);
  };

  const selectTravelMode = (next: MeetupTravelMode | null) => {
    setTravelMode(next);
    setTravelModeTouchedByAi(false);
    setSubmitError(null);
  };

  /** AI đã đủ thông tin → điền vào form (chưa lưu). `preferences: []` = giữ mặc định hồ sơ → không đụng phần tag. */
  const applyDraft = (draft: PreferenceDraft) => {
    const merged = [...tags];
    for (const tag of draft.availableTags) {
      const existing = merged.findIndex((item) => item.code === tag.code);
      if (existing === -1) merged.push(tag);
      else if (merged[existing].id === undefined) merged[existing] = { ...merged[existing], id: tag.id };
    }
    setTags(merged);
    if (draft.preferences.length > 0) {
      updateSelection(draftToSelection(draft.preferences, merged));
      setFromProfile(false);
    }
    if (draft.budgetAction === 'set') setBudgetText(formatBudgetVnd(draft.budgetVnd));
    if (draft.budgetAction === 'clear') setBudgetText('');
    if (draft.travelModeAction === 'set') {
      setTravelMode(draft.travelMode);
      setTravelModeTouchedByAi(true);
    }
    if (draft.travelModeAction === 'clear') {
      setTravelMode(null);
      setTravelModeTouchedByAi(true);
    }
    if (draft.travelLimitAction === 'set') {
      setTravelMinutesText(formatTravelMinutes(draft.maxTravelSeconds));
      setMaxTravelTouchedByAi(true);
    }
    if (draft.travelLimitAction === 'clear') {
      setTravelMinutesText('');
      setMaxTravelTouchedByAi(true);
    }
    setDraftLink({ suggestionId: draft.suggestionId, revision: draft.revision });
    setSubmitError(null);
  };

  const save = async () => {
    if (savingRef.current || !editable || budgetError || travelMinutesError) return;
    const { inputs, missing } = toMeetupPreferenceInputs(selection, tags);
    if (missing.length > 0) {
      setSubmitError(t('meetup.preferences.tags_unavailable'));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSubmitError(null);
    try {
      const travelPatch: { maxTravelSeconds?: number | null; travelMode?: MeetupTravelMode | null } = {};
      if (travelModeChanged || travelModeTouchedByAi) {
        travelPatch.travelMode = travelMode;
      }
      if (maxTravelChanged || maxTravelTouchedByAi) {
        travelPatch.maxTravelSeconds = resolvedMaxTravelSeconds;
      }
      const result = await meetupPreferenceService.saveMine(
        meetup.id,
        inputs,
        budget,
        draftLink,
        getPreferenceWriteScope(meetup),
        travelPatch,
      );
      const savedSelection = toSelection(result.tags);
      const savedMinutesText = formatTravelMinutes(result.maxTravelSeconds);
      setBaselineBudget(result.budgetVnd);
      setBudgetText(formatBudgetVnd(result.budgetVnd));
      setBaselineTravelMode(result.travelMode);
      setTravelMode(result.travelMode);
      setTravelModeTouchedByAi(false);
      setBaselineMaxTravelSeconds(result.maxTravelSeconds);
      setBaselineTravelMinutesText(savedMinutesText);
      setTravelMinutesText(savedMinutesText);
      setMaxTravelTouchedByAi(false);
      setDraftLink(null);
      useRecommendationStore
        .getState()
        .syncMyTravelPreferenceLocal(meetup.id, result.travelMode, result.maxTravelSeconds);
      setTags((prev) => {
        const known = new Set(prev.map((tag) => tag.code));
        return [
          ...prev.map((tag) => {
            const fromServer = result.tags.find((p) => p.tagCode === tag.code);
            return tag.id === undefined && fromServer?.activityTagId !== undefined ? { ...tag, id: fromServer.activityTagId } : tag;
          }),
          ...result.tags.filter((p) => !known.has(p.tagCode)).map((p) => ({ code: p.tagCode, displayName: p.displayName, id: p.activityTagId })),
        ];
      });
      setBaseline(savedSelection);
      setSelection(savedSelection);
      setHasExplicit(true);
      setFromProfile(false);
      toast.show(t('meetup.preferences.save_success'), { tone: 'success' });
      setSaved(true);
    } catch (err) {
      const error = toPreferenceError(err);
      if (error.meetupCode === 'draft_expired' || error.meetupCode === 'draft_unavailable') {
        // Bản nháp AI không còn dùng được — form vẫn giữ nguyên, lưu lại sẽ là lưu thủ công
        setDraftLink(null);
        setSubmitError(t('meetup.preferences.ai.save_draft_lost'));
        return;
      }
      const message = getMeetupErrorMessage(t, error);
      toast.show(message, { tone: 'danger' });
      if (error.meetupCode === 'not_editable' || error.meetupCode === 'not_member' || error.meetupCode === 'meetup_not_found') {
        // Meetup vừa đổi trạng thái / mình không còn là thành viên → lấy lại dữ liệu, form sẽ khóa theo trạng thái mới
        await onStaleState();
      } else {
        setSubmitError(message);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const resetFromProfile = async () => {
    if (resetting || !editable) return;
    setResetting(true);
    try {
      const prefill = await loadProfilePrefill();
      if (prefill.length === 0) {
        toast.show(t('meetup.preferences.profile_empty'), { tone: 'info' });
        return;
      }
      updateSelection(toSelection(prefill));
      setFromProfile(true);
      toast.show(t('meetup.preferences.reset_done'), { tone: 'info' });
    } catch (err) {
      toast.show(getMeetupErrorMessage(t, err), { tone: 'danger' });
    } finally {
      setResetting(false);
    }
  };

  const discardAndLeave = () => {
    setConfirmLeave(false);
    allowLeaveRef.current = true;
    leaveRef.current?.();
  };

  const lockStyle = LOCK_STYLE[meetup.status];

  return (
    <Screen
      scroll
      keyboardAvoiding
      footer={
        editable ? (
          <Button
            label={t(hasExplicit ? 'meetup.preferences.save' : 'meetup.preferences.save_first')}
            icon={Save}
            fullWidth
            loading={saving}
            disabled={!canSave}
            onPress={save}
            testID="meetup-preference-save"
          />
        ) : undefined
      }
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">
          {meetup.title}
        </Text>
        <StatusLabel kind={`meetup_${meetup.status}`} />
      </View>

      {lockReason === 'meetup_locked' && (
        <InlineAlert
          tone={lockStyle?.tone ?? 'info'}
          icon={lockStyle?.icon ?? Lock}
          title={t(`meetup.preferences.locked.${meetup.status === 'cancelled' || meetup.status === 'finished' ? meetup.status : 'selected'}_title`)}
          message={t('meetup.preferences.locked.message')}
        />
      )}
      {lockReason === 'round_locked' && (
        <InlineAlert
          tone="info"
          icon={Lock}
          title={t('meetup.preferences.locked.round_locked_title')}
          message={t('meetup.preferences.locked.round_locked_message')}
        />
      )}
      {lockReason === 'not_accepted' && (
        <InlineAlert
          tone="warning"
          icon={Lock}
          title={t('meetup.preferences.locked.not_accepted_title')}
          message={t(invited ? 'meetup.preferences.locked.invited_message' : 'meetup.preferences.locked.not_accepted_message')}
        />
      )}

      {editable && fromProfile && !hasExplicit && (
        <InlineAlert
          tone="info"
          icon={UserRound}
          title={t('meetup.preferences.prefilled_title')}
          message={t('meetup.preferences.prefilled_message')}
        />
      )}
      {editable && fromProfile && hasExplicit && (
        <InlineAlert tone="info" icon={RotateCcw} title={t('meetup.preferences.reset_pending_title')} message={t('meetup.preferences.reset_pending_message')} />
      )}
      {editable && !fromProfile && !hasExplicit && (
        <InlineAlert tone="warning" icon={Sparkles} title={t('meetup.preferences.not_set_title')} message={t('meetup.preferences.not_set_message')} />
      )}

      {editable && (
        <PreferenceAiAssistant
          meetupId={meetup.id}
          writeScope={getPreferenceWriteScope(meetup)}
          disabled={saving || resetting}
          onProposal={applyDraft}
          onSessionReset={() => {
            setDraftLink(null);
            setTravelModeTouchedByAi(false);
            setMaxTravelTouchedByAi(false);
          }}
          onStaleState={onStaleState}
        />
      )}

      <Card style={styles.card}>
        <View style={styles.sourceRow}>
          {hasExplicit ? (
            <ShieldCheck size={iconSize.sm} color={colors.success} />
          ) : (
            <Info size={iconSize.sm} color={colors.subtext} />
          )}
          <Text style={[styles.hint, { color: colors.subtext }]}>
            {t(hasExplicit ? 'meetup.preferences.saved_for_meetup' : 'meetup.preferences.not_saved_yet')}
          </Text>
        </View>

        {editable ? (
          <TagLevelPicker tags={tags} value={selection} onChange={updateSelection} disabled={saving || resetting} showLevelLabel />
        ) : Object.keys(baseline).length > 0 ? (
          <PreferenceSummary preferences={fromSelection(baseline)} tags={tags} />
        ) : (
          <EmptyState title={t('meetup.preferences.view_empty_title')} description={t('meetup.preferences.view_empty_description')} />
        )}

        <Text style={[styles.hint, { color: colors.subtext }]}>{t('meetup.preferences.separate_hint')}</Text>
      </Card>

      <Card style={styles.card}>
        <View style={styles.sourceRow}>
          <Wallet size={iconSize.sm} color={colors.subtext} />
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{t('meetup.preferences.budget.title')}</Text>
        </View>
        {editable ? (
          <TextField
            value={budgetText}
            onChangeText={updateBudget}
            placeholder={t('meetup.preferences.budget.placeholder')}
            keyboardType="number-pad"
            inputMode="numeric"
            editable={!saving && !resetting}
            accessibilityLabel={t('meetup.preferences.budget.title')}
            error={budgetError}
            hint={t('meetup.preferences.budget.hint')}
            testID="meetup-preference-budget"
          />
        ) : (
          <Text style={[styles.hint, { color: colors.subtext }]}>
            {baselineBudget === null
              ? t('meetup.preferences.budget.none')
              : t('meetup.preferences.budget.value', { amount: formatBudgetVnd(baselineBudget) })}
          </Text>
        )}
      </Card>

      <Card style={styles.card} testID="meetup-preference-travel-mode">
        <View style={styles.sourceRow}>
          <Navigation size={iconSize.sm} color={colors.subtext} />
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {t('meetup.preferences.travel_mode.title')}
          </Text>
        </View>
        {editable ? (
          <>
            <View style={styles.choiceRow}>
              {(
                [
                  { value: null, label: t('meetup.preferences.travel_mode.unset'), icon: null },
                  { value: 'TWO_WHEELER', label: t('meetup.preferences.travel_mode.two_wheeler'), icon: Bike },
                  { value: 'DRIVE', label: t('meetup.preferences.travel_mode.drive'), icon: Car },
                ] as const
              ).map((option) => {
                const active = travelMode === option.value;
                const Icon = option.icon;
                return (
                  <TouchableOpacity
                    key={option.value ?? 'unset'}
                    style={[
                      styles.choiceBtn,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primaryLight : colors.surfaceAlt,
                      },
                      (saving || resetting) && styles.choiceDisabled,
                    ]}
                    disabled={saving || resetting}
                    onPress={() => selectTravelMode(option.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                  >
                    {Icon && (
                      <Icon size={16} color={active ? colors.primary : colors.subtext} />
                    )}
                    <Text
                      style={[
                        styles.choiceBtnText,
                        { color: active ? colors.primary : colors.text },
                        active && styles.choiceBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.hint, { color: colors.subtext }]}>
              {t('meetup.preferences.travel_mode.hint')}
            </Text>
          </>
        ) : (
          <Text style={[styles.hint, { color: colors.subtext }]}>
            {baselineTravelMode === 'DRIVE'
              ? t('meetup.preferences.travel_mode.drive')
              : baselineTravelMode === 'TWO_WHEELER'
                ? t('meetup.preferences.travel_mode.two_wheeler')
                : t('meetup.preferences.travel_mode.readonly_unset')}
          </Text>
        )}
      </Card>

      <Card style={styles.card} testID="meetup-preference-max-travel">
        <View style={styles.sourceRow}>
          <Clock size={iconSize.sm} color={colors.subtext} />
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {t('meetup.preferences.travel_limit.title')}
          </Text>
        </View>
        {editable ? (
          <>
            <View style={styles.chipWrap}>
              <TouchableOpacity
                style={[
                  styles.presetChip,
                  {
                    borderColor: travelMinutesText === '' ? colors.primary : colors.border,
                    backgroundColor: travelMinutesText === '' ? colors.primaryLight : colors.surfaceAlt,
                  },
                  (saving || resetting) && styles.choiceDisabled,
                ]}
                disabled={saving || resetting}
                onPress={() => selectTravelPreset(null)}
              >
                <Text
                  style={[
                    styles.presetChipText,
                    { color: travelMinutesText === '' ? colors.primary : colors.subtext },
                    travelMinutesText === '' && styles.choiceBtnTextActive,
                  ]}
                >
                  {t('meetup.preferences.travel_limit.unlimited')}
                </Text>
              </TouchableOpacity>
              {TRAVEL_MINUTE_PRESETS.map((minutes) => {
                const active = parsedTravelMinutes === minutes && !travelMinutesIssue;
                return (
                  <TouchableOpacity
                    key={minutes}
                    style={[
                      styles.presetChip,
                      {
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primaryLight : colors.surfaceAlt,
                      },
                      (saving || resetting) && styles.choiceDisabled,
                    ]}
                    disabled={saving || resetting}
                    onPress={() => selectTravelPreset(minutes)}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        { color: active ? colors.primary : colors.subtext },
                        active && styles.choiceBtnTextActive,
                      ]}
                    >
                      {t('meetup.preferences.travel_limit.minutes_chip', { minutes })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextField
              value={travelMinutesText}
              onChangeText={updateTravelMinutes}
              placeholder={t('meetup.preferences.travel_limit.placeholder')}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={MAX_TRAVEL_MINUTE_DIGITS}
              editable={!saving && !resetting}
              accessibilityLabel={t('meetup.preferences.travel_limit.title')}
              error={travelMinutesError}
              hint={t('meetup.preferences.travel_limit.hint')}
              testID="meetup-preference-max-travel-input"
            />
          </>
        ) : (
          <Text style={[styles.hint, { color: colors.subtext }]}>
            {baselineMaxTravelSeconds === null
              ? t('meetup.preferences.travel_limit.none')
              : t('meetup.preferences.travel_limit.value', {
                  minutes: formatTravelMinutes(baselineMaxTravelSeconds),
                })}
          </Text>
        )}
      </Card>

      {editable && (
        <Button
          label={t('meetup.preferences.reset_from_profile')}
          icon={RotateCcw}
          variant="ghost"
          loading={resetting}
          disabled={saving || resetting}
          onPress={resetFromProfile}
          testID="meetup-preference-reset"
        />
      )}

      {lockReason === 'not_accepted' && invited && (
        <Button
          label={t('meetup.preferences.go_respond')}
          variant="secondary"
          onPress={() => router.replace(routes.meetupDetail(meetup.id))}
        />
      )}

      {submitError && <InlineAlert tone="danger" title={t('meetup.preferences.save_failed')} message={submitError} />}

      <ConfirmDialog
        visible={confirmLeave}
        title={t('meetup.preferences.discard_title')}
        message={t('meetup.preferences.discard_message')}
        confirmLabel={t('meetup.preferences.discard_confirm')}
        cancelLabel={t('meetup.preferences.keep_editing')}
        tone="danger"
        onCancel={() => setConfirmLeave(false)}
        onConfirm={discardAndLeave}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm },
  title: { fontSize: fontSize.xl, fontWeight: fontWeight.bold },
  card: { gap: spacing.md },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  sectionTitle: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  hint: { fontSize: fontSize.sm, lineHeight: fontSize.sm * 1.4, flexShrink: 1 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choiceBtn: {
    flexGrow: 1,
    flexBasis: '28%',
    minWidth: 96,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  choiceBtnText: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  choiceBtnTextActive: { fontWeight: fontWeight.bold },
  choiceDisabled: { opacity: 0.55 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  presetChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  presetChipText: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
});
