import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ChevronRight, MapPin } from 'lucide-react-native';
import { Button, InlineAlert, Screen, TextField } from '@/components/common';
import {
  DEFAULT_MEETUP_PLACE_TYPES,
  earliestScheduleTime,
  MEETUP_MIN_LEAD_MINUTES,
  MEETUP_RADIUS_MAX_M,
  MEETUP_RADIUS_MIN_M,
  MEETUP_RADIUS_OPTIONS_M,
  MEETUP_RECOMMENDATION_MAX_RADIUS_M,
  MEETUP_TITLE_MAX_LENGTH,
} from '@/constants/meetup';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { meetupService, toMeetupError } from '@/services/meetupService';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { MeetupFormValues, MeetupPlaceSelectionMode } from '@/types/meetup';
import type { MeetupScheduleMode } from '@/types/timePoll';
import { formatRadius, getMeetupErrorMessage } from '@/utils/meetup';
import { defaultTimePollDeadline } from '@/utils/timePoll';
import {
  hasErrors,
  hasTimePollErrors,
  validateMeetupForm,
  validateTimePoll,
  type FieldErrors,
  type MeetupFormField,
  type TimePollFieldErrors,
} from '@/utils/validation';
import { DirectPlacePickerModal } from './DirectPlacePickerModal';
import { MeetupDateTimeField } from './MeetupDateTimeField';
import { MemberPicker } from './MemberPicker';
import { OptionChips } from './OptionChips';
import { TIME_POLL_MIN_OPTIONS, TimePollOptionsField } from './TimePollOptionsField';

const SCHEDULE_MODES: readonly MeetupScheduleMode[] = ['fixed', 'poll'];
const PLACE_MODES: readonly MeetupPlaceSelectionMode[] = ['RECOMMENDATION', 'DIRECT'];

export interface MeetupFormProps {
  initialValues: MeetupFormValues;
  submitLabel: string;
  onSubmit: (values: MeetupFormValues) => Promise<void>;
  mode: 'create' | 'edit';
  scheduleLocked?: boolean;
  header?: ReactNode;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;

function isDirty(a: MeetupFormValues, b: MeetupFormValues) {
  return (
    a.title.trim() !== b.title.trim() ||
    a.scheduledAt.getTime() !== b.scheduledAt.getTime() ||
    (a.placeSelectionMode ?? 'RECOMMENDATION') !== (b.placeSelectionMode ?? 'RECOMMENDATION') ||
    (a.selectedPlace?.placeId ?? null) !== (b.selectedPlace?.placeId ?? null) ||
    a.placeType !== b.placeType ||
    a.searchRadiusM !== b.searchRadiusM ||
    !sameIds(a.inviteeIds, b.inviteeIds)
  );
}

export function MeetupForm({ initialValues, submitLabel, onSubmit, mode, scheduleLocked = false, header }: MeetupFormProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [values, setValues] = useState<MeetupFormValues>(initialValues);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverFieldErrors, setServerFieldErrors] = useState<FieldErrors<MeetupFormField>>({});
  const submittingRef = useRef(false);
  const [placeTypes, setPlaceTypes] = useState<string[]>([...DEFAULT_MEETUP_PLACE_TYPES]);
  const [directPickerVisible, setDirectPickerVisible] = useState(false);
  const locale = i18n.language;

  useEffect(() => {
    let alive = true;
    meetupService
      .getPlaceTypes()
      .then((types) => alive && types.length > 0 && setPlaceTypes(types))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const placeTypeOptions = useMemo(
    () => (initialValues.placeType && !placeTypes.includes(initialValues.placeType) ? [...placeTypes, initialValues.placeType] : placeTypes),
    [placeTypes, initialValues.placeType],
  );

  const radiusOptions = useMemo(() => {
    const base: number[] = [...MEETUP_RADIUS_OPTIONS_M];
    if (
      Number.isInteger(initialValues.searchRadiusM) &&
      initialValues.searchRadiusM >= MEETUP_RADIUS_MIN_M &&
      initialValues.searchRadiusM <= MEETUP_RADIUS_MAX_M &&
      !base.includes(initialValues.searchRadiusM)
    ) {
      base.push(initialValues.searchRadiusM);
      base.sort((a, b) => a - b);
    }
    return base;
  }, [initialValues.searchRadiusM]);

  const isPoll = mode === 'create' && values.scheduleMode === 'poll';
  const isDirect = (values.placeSelectionMode ?? 'RECOMMENDATION') === 'DIRECT';

  const validate = (v: MeetupFormValues) => {
    const errors = validateMeetupForm(v, {
      minScheduledAt: earliestScheduleTime(),
      titleMaxLength: MEETUP_TITLE_MAX_LENGTH,
      minRadiusM: MEETUP_RADIUS_MIN_M,
      maxRadiusM: MEETUP_RADIUS_MAX_M,
    });
    if (mode === 'edit' && (scheduleLocked || v.scheduledAt.getTime() === initialValues.scheduledAt.getTime())) {
      errors.scheduledAt = undefined;
    }
    // FE-30: chế độ bình chọn không dùng ô giờ hẹn đơn lẻ
    if (mode === 'create' && v.scheduleMode === 'poll') errors.scheduledAt = undefined;
    return errors;
  };

  const validatePoll = (v: MeetupFormValues): TimePollFieldErrors | null =>
    mode === 'create' && v.scheduleMode === 'poll'
      ? validateTimePoll(
          { options: v.timeOptions ?? [], deadline: v.timePollDeadline ?? new Date(NaN) },
          { minOptionAt: earliestScheduleTime(), minOptions: TIME_POLL_MIN_OPTIONS },
        )
      : null;

  const clientErrors = submitted ? validate(values) : {};
  const pollErrors = submitted ? validatePoll(values) : null;
  const hasPollErrors = !!pollErrors && hasTimePollErrors(pollErrors);
  const fieldError = (field: MeetupFormField) => {
    const key = clientErrors[field] ?? serverFieldErrors[field];
    return key
      ? t(key, {
          max: MEETUP_TITLE_MAX_LENGTH,
          minutes: MEETUP_MIN_LEAD_MINUTES,
          minRadius: formatRadius(MEETUP_RADIUS_MIN_M, locale),
          maxRadius: formatRadius(MEETUP_RADIUS_MAX_M, locale),
        })
      : undefined;
  };

  const update = <K extends keyof MeetupFormValues>(key: K, value: MeetupFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setServerFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    setSubmitError(null);
  };

  const dirty = isDirty(values, initialValues);

  const changeScheduleMode = (next: MeetupScheduleMode) => {
    setValues((prev) => {
      if (next !== 'poll' || (prev.timeOptions?.length ?? 0) > 0) return { ...prev, scheduleMode: next };
      // Lần đầu bật bình chọn: 2 khung giờ mẫu (giờ đang chọn + cùng giờ ngày mai) và hạn trước giờ sớm nhất
      const first = prev.scheduledAt;
      const options = [first, new Date(first.getTime() + 24 * 60 * 60_000)];
      return { ...prev, scheduleMode: next, timeOptions: options, timePollDeadline: defaultTimePollDeadline(options) };
    });
    setSubmitError(null);
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    setSubmitted(true);
    setSubmitError(null);
    const pollCheck = validatePoll(values);
    if (hasErrors(validate(values)) || (pollCheck && hasTimePollErrors(pollCheck))) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      // FE-30: mock mode vẫn cần scheduledAt → tạm dùng khung giờ sớm nhất; API thật gửi timePoll và bỏ scheduledAt
      const earliest = values.timeOptions?.length
        ? new Date(Math.min(...values.timeOptions.map((d) => d.getTime())))
        : values.scheduledAt;
      await onSubmit(isPoll && USE_MOCK_API ? { ...values, scheduledAt: earliest } : values);
    } catch (err) {
      const error = toMeetupError(err);
      if (error.meetupCode === 'invalid_schedule') {
        setServerFieldErrors({ scheduledAt: 'validation.meetup_time_too_soon' });
      } else {
        setSubmitError(getMeetupErrorMessage(t, error));
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Screen
      scroll
      keyboardAvoiding
      footer={
        <Button
          label={submitLabel}
          fullWidth
          loading={submitting}
          disabled={mode === 'edit' && !dirty}
          onPress={handleSubmit}
          testID="meetup-submit"
        />
      }
    >
      {header}

      <TextField
        label={t('meetup.form.title')}
        placeholder={t('meetup.form.title_placeholder')}
        value={values.title}
        onChangeText={(text) => update('title', text)}
        maxLength={MEETUP_TITLE_MAX_LENGTH}
        error={fieldError('title')}
        editable={!submitting}
        returnKeyType="done"
        testID="meetup-title"
      />

      {mode === 'create' && !USE_MOCK_API && (
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.subtext }]}>{t('meetup.form.place_mode_label')}</Text>
          <OptionChips
            options={PLACE_MODES}
            value={values.placeSelectionMode ?? 'RECOMMENDATION'}
            onChange={(nextMode) => update('placeSelectionMode', nextMode)}
            getLabel={(m) =>
              m === 'DIRECT'
                ? t('meetup.form.place_mode_direct')
                : t('meetup.form.place_mode_recommendation')
            }
            disabled={submitting}
            label={t('meetup.form.place_mode_label')}
            testID="meetup-place-selection-mode"
          />
          <Text style={[styles.hint, { color: colors.placeholder }]}>
            {t(isDirect ? 'meetup.form.place_mode_direct_hint' : 'meetup.form.place_mode_recommendation_hint')}
          </Text>
        </View>
      )}

      {mode === 'create' && (
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.subtext }]}>{t('time_poll.form.mode_label')}</Text>
          <OptionChips
            options={SCHEDULE_MODES}
            value={values.scheduleMode ?? 'fixed'}
            onChange={changeScheduleMode}
            getLabel={(m) => t(`time_poll.form.mode_${m}`)}
            disabled={submitting || scheduleLocked}
            label={t('time_poll.form.mode_label')}
            testID="meetup-schedule-mode"
          />
          <Text style={[styles.hint, { color: colors.placeholder }]}>
            {isPoll && isDirect
              ? t('meetup.form.time_poll_direct_note')
              : t(isPoll ? 'time_poll.form.mode_poll_hint' : 'time_poll.form.mode_fixed_hint')}
          </Text>
        </View>
      )}

      {isPoll ? (
        <TimePollOptionsField
          options={values.timeOptions ?? []}
          deadline={values.timePollDeadline ?? new Date()}
          onChangeOptions={(opts) => update('timeOptions', opts)}
          onChangeDeadline={(d) => update('timePollDeadline', d)}
          errors={pollErrors ?? undefined}
          disabled={submitting || scheduleLocked}
        />
      ) : (
        <MeetupDateTimeField
          label={t('meetup.form.scheduled_at')}
          value={values.scheduledAt}
          onChange={(date) => update('scheduledAt', date)}
          minimumDate={new Date()}
          error={fieldError('scheduledAt')}
          hint={t('meetup.form.scheduled_at_hint', { minutes: MEETUP_MIN_LEAD_MINUTES })}
          disabled={submitting || scheduleLocked}
        />
      )}

      {isDirect ? (
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.subtext }]}>
            {t('meetup.form.selected_place_label')}
          </Text>
          <TouchableOpacity
            style={[
              styles.placePickerBtn,
              {
                backgroundColor: colors.surface,
                borderColor: fieldError('selectedPlace') ? colors.danger : colors.border,
              },
            ]}
            onPress={() => !submitting && setDirectPickerVisible(true)}
            disabled={submitting}
            accessibilityRole="button"
            testID="meetup-direct-place-trigger"
          >
            <MapPin
              size={18}
              color={values.selectedPlace ? colors.primary : colors.placeholder}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.placePickerTitle,
                  { color: values.selectedPlace ? colors.text : colors.placeholder },
                ]}
                numberOfLines={2}
              >
                {values.selectedPlace?.name ||
                  values.selectedPlace?.placeId ||
                  t('meetup.form.selected_place_placeholder')}
              </Text>
              {values.selectedPlace?.formattedAddress ? (
                <Text style={[styles.hint, { color: colors.subtext }]} numberOfLines={1}>
                  {values.selectedPlace.formattedAddress}
                </Text>
              ) : null}
            </View>
            <ChevronRight size={18} color={colors.subtext} />
          </TouchableOpacity>
          {fieldError('selectedPlace') && (
            <Text style={[styles.error, { color: colors.danger }]}>
              {fieldError('selectedPlace')}
            </Text>
          )}
        </View>
      ) : (
        <>
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.subtext }]}>{t('meetup.form.place_type')}</Text>
            <OptionChips
              options={placeTypeOptions}
              value={values.placeType}
              onChange={(v) => update('placeType', v)}
              getLabel={(code) => t(`meetup.place_types.${code}`, { defaultValue: code })}
              disabled={submitting}
              label={t('meetup.form.place_type')}
            />
            {fieldError('placeType') && <Text style={[styles.error, { color: colors.danger }]}>{fieldError('placeType')}</Text>}
          </View>

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: colors.subtext }]}>{t('meetup.form.radius')}</Text>
              <Text style={[styles.value, { color: colors.primary }]}>{formatRadius(values.searchRadiusM, locale)}</Text>
            </View>
            <OptionChips
              options={radiusOptions}
              value={values.searchRadiusM}
              onChange={(v) => update('searchRadiusM', v)}
              getLabel={(m) => formatRadius(m, locale)}
              disabled={submitting}
              label={t('meetup.form.radius')}
            />
            <Text style={[styles.hint, { color: colors.placeholder }]}>{t('meetup.form.radius_hint')}</Text>
            {values.searchRadiusM > MEETUP_RECOMMENDATION_MAX_RADIUS_M && (
              <Text style={[styles.hint, { color: colors.warning }]}>
                {t('meetup.form.radius_recommendation_cap_hint', {
                  maxRec: formatRadius(MEETUP_RECOMMENDATION_MAX_RADIUS_M, locale),
                })}
              </Text>
            )}
            {fieldError('searchRadiusM') && <Text style={[styles.error, { color: colors.danger }]}>{fieldError('searchRadiusM')}</Text>}
          </View>
        </>
      )}

      <DirectPlacePickerModal
        visible={directPickerVisible}
        initialSelectedPlace={values.selectedPlace}
        onClose={() => setDirectPickerVisible(false)}
        onSelect={(place) => update('selectedPlace', place)}
      />

      <MemberPicker
        selectedIds={values.inviteeIds}
        onChange={(ids) => update('inviteeIds', ids)}
        error={fieldError('inviteeIds')}
        disabled={submitting}
      />

      {submitted && (hasErrors(clientErrors) || hasPollErrors) && (
        <InlineAlert tone="warning" title={t('meetup.form.fix_errors')} />
      )}
      {submitError && <InlineAlert tone="danger" title={t('meetup.form.submit_failed')} message={submitError} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.sm, alignSelf: 'stretch' },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  value: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  hint: { fontSize: fontSize.xs },
  error: { fontSize: fontSize.xs },
  placePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  placePickerTitle: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.medium,
  },
});
