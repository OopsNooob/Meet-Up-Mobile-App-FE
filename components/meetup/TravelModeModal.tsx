import { useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  Bike,
  Car,
  Clock,
  Lock,
  Navigation,
  Route,
  ShieldCheck,
  TrafficCone,
  X,
} from 'lucide-react-native';
import { Badge } from '@/components/common/Badge';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { Button } from '@/components/common/Button';
import { InlineAlert } from '@/components/common/InlineAlert';
import { radius, spacing } from '@/theme';
import type { ApiError } from '@/services/apiClient';
import { getApiErrorText } from '@/utils/apiError';
import {
  formatTravelMinutes,
  parseTravelMinutesInput,
  TRAVEL_MINUTE_PRESETS,
  travelMinutesToSeconds,
  validateTravelMinutes,
} from '@/utils/preferences';
import type { RoutingPreference, TravelMode } from '@/types/recommendation';

const MAX_TRAVEL_MINUTE_DIGITS = 3;

interface TravelModeModalProps {
  visible: boolean;
  onClose: () => void;
  currentMode: TravelMode | null;
  currentMaxTravelSeconds?: number | null;
  canEdit: boolean;
  lockedReasonText?: string;
  isLoading?: boolean;
  isSaving?: boolean;
  error?: ApiError | null;
  onSaveTravelPreference?: (input: {
    travelMode: TravelMode | null;
    maxTravelSeconds: number | null;
  }) => Promise<{ ok: boolean } | void> | void;
  onSelectMode?: (mode: TravelMode) => void | Promise<void>;
  routingPreference: RoutingPreference;
  requestedRoutingPreference?: RoutingPreference;
  /** Đã có lượt gợi ý từ BE chưa; chưa có thì không khẳng định chế độ kẹt xe (BUG-035) */
  hasRunData?: boolean;
}

export function TravelModeModal(props: TravelModeModalProps) {
  const { visible, onClose, isLoading = false, currentMode, currentMaxTravelSeconds = null } = props;
  const syncKey = `${isLoading ? 'l' : 'r'}:${currentMode ?? 'u'}:${currentMaxTravelSeconds ?? 'n'}`;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <TravelModeModalSheet key={syncKey} {...props} />
    </Modal>
  );
}

function TravelModeModalSheet({
  onClose,
  currentMode,
  currentMaxTravelSeconds = null,
  canEdit,
  lockedReasonText,
  isLoading = false,
  isSaving = false,
  error = null,
  onSaveTravelPreference,
  onSelectMode,
  routingPreference,
  requestedRoutingPreference,
  hasRunData = true,
}: TravelModeModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const initialMinutesText = formatTravelMinutes(currentMaxTravelSeconds);
  const [draftMode, setDraftMode] = useState<TravelMode | null>(currentMode);
  const [draftMinutesText, setDraftMinutesText] = useState<string>(initialMinutesText);
  const [touchedMinutes, setTouchedMinutes] = useState(false);

  const parsedMinutes = parseTravelMinutesInput(draftMinutesText);
  const minutesIssue = validateTravelMinutes(parsedMinutes);
  const minutesError =
    minutesIssue === 'too_small'
      ? t('meetup.preferences.travel_limit.too_small')
      : minutesIssue === 'too_large'
        ? t('meetup.preferences.travel_limit.too_large')
        : null;
  const nextMaxTravelSeconds =
    draftMinutesText === initialMinutesText && !touchedMinutes
      ? currentMaxTravelSeconds
      : minutesIssue
        ? null
        : travelMinutesToSeconds(parsedMinutes);
  const hasChanges =
    draftMode !== currentMode ||
    draftMinutesText !== initialMinutesText ||
    nextMaxTravelSeconds !== currentMaxTravelSeconds;

  const handleClose = useSinglePress(onClose, 400);

  const handleChangeMinutes = (text: string) => {
    const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, MAX_TRAVEL_MINUTE_DIGITS);
    setDraftMinutesText(digits);
    setTouchedMinutes(true);
  };

  const handlePickPreset = (minutes: number | null) => {
    if (!canEdit || isSaving || isLoading) return;
    setDraftMinutesText(minutes === null ? '' : String(minutes));
    setTouchedMinutes(true);
  };

  const handleSelectModeDraft = (mode: TravelMode | null) => {
    if (!canEdit || isSaving || isLoading) return;
    setDraftMode(mode);
  };

  const handleSave = useSinglePress(async () => {
    if (!canEdit || isSaving || isLoading || minutesError || !hasChanges) return;
    if (onSaveTravelPreference) {
      const res = await onSaveTravelPreference({
        travelMode: draftMode,
        maxTravelSeconds: nextMaxTravelSeconds,
      });
      if (res && 'ok' in res && res.ok) {
        onClose();
      }
      return;
    }
    if (onSelectMode) {
      await onSelectMode(draftMode ?? 'TWO_WHEELER');
      onClose();
    }
  }, 400);

  const errorText = useMemo(
    () => (error ? getApiErrorText(t, error) : null),
    [error, t]
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        overlay: {
          flex: 1,
          backgroundColor: colors.overlay,
          justifyContent: 'flex-end',
        },
        container: {
          backgroundColor: colors.surface,
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          maxHeight: '88%',
          paddingBottom: spacing.lg,
        },
        header: {
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.lg,
          paddingBottom: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        },
        headerTitle: {
          fontSize: 18,
          fontWeight: '700',
          color: colors.text,
        },
        closeBtn: {
          padding: 4,
        },
        body: {
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.md,
        },
        subtitle: {
          fontSize: 13,
          color: colors.subtext,
          lineHeight: 19,
        },
        memberCard: {
          backgroundColor: colors.surfaceAlt,
          borderRadius: radius.md,
          padding: 12,
          borderWidth: 1,
          borderColor: colors.border,
          gap: 10,
        },
        memberHeader: {
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        },
        memberHeaderLeft: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          flex: 1,
        },
        memberName: {
          fontSize: 15,
          fontWeight: '700',
          color: colors.text,
        },
        modeRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
        },
        modeBtn: {
          flexGrow: 1,
          flexBasis: '28%',
          minWidth: 92,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          paddingVertical: 10,
          paddingHorizontal: 8,
          borderRadius: radius.sm,
          borderWidth: 1.5,
          borderColor: colors.border,
          backgroundColor: colors.surface,
        },
        modeBtnActive: {
          borderColor: colors.primary,
          backgroundColor: colors.primaryLight,
        },
        modeBtnDisabled: {
          opacity: 0.55,
        },
        modeBtnText: {
          fontSize: 13,
          fontWeight: '600',
          color: colors.subtext,
        },
        modeBtnTextActive: {
          fontWeight: '700',
          color: colors.primary,
        },
        modeHint: {
          fontSize: 12,
          color: colors.subtext,
          lineHeight: 17,
        },
        chipWrap: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 6,
        },
        presetChip: {
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface,
        },
        presetChipActive: {
          borderColor: colors.primary,
          backgroundColor: colors.primaryLight,
        },
        presetChipText: {
          fontSize: 12,
          fontWeight: '600',
          color: colors.subtext,
        },
        presetChipTextActive: {
          color: colors.primary,
          fontWeight: '700',
        },
        minutesInput: {
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.sm,
          backgroundColor: colors.surface,
          color: colors.text,
          fontSize: 14,
          paddingHorizontal: 12,
          paddingVertical: 9,
        },
        minutesInputError: {
          borderColor: colors.danger,
        },
        minutesErrorText: {
          fontSize: 12,
          color: colors.danger,
          fontWeight: '500',
        },
        readOnlyValue: {
          fontSize: 14,
          fontWeight: '600',
          color: colors.text,
        },
        privacyBox: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: 8,
          backgroundColor: colors.surfaceAlt,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 10,
        },
        privacyText: {
          flex: 1,
          fontSize: 12,
          color: colors.subtext,
          lineHeight: 17,
        },
        routingCard: {
          backgroundColor: colors.surfaceAlt,
          borderRadius: radius.md,
          padding: 12,
          borderWidth: 1,
          borderColor: colors.border,
          gap: 6,
        },
        sectionTitle: {
          fontSize: 12,
          fontWeight: '700',
          color: colors.subtext,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        },
        routingNote: {
          fontSize: 12,
          color: colors.subtext,
          lineHeight: 17,
        },
        footer: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.sm,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        },
        footerRow: {
          flexDirection: 'row',
          gap: spacing.sm,
        },
        footerCol: {
          flex: 1,
        },
      }),
    [colors]
  );

  const isTwoWheelerEffective = draftMode !== 'DRIVE';

  const readOnlyModeLabel =
    currentMode === 'DRIVE'
      ? t('fe2.recommendation.travel_mode_drive')
      : currentMode === 'TWO_WHEELER'
        ? t('fe2.recommendation.travel_mode_two_wheeler')
        : t('fe2.travel_mode.mode_unset_hint');

  const readOnlyMaxTravelLabel =
    currentMaxTravelSeconds === null
      ? t('fe2.travel_mode.max_travel_unlimited')
      : t('fe2.travel_mode.max_travel_readonly_value', {
          minutes: formatTravelMinutes(currentMaxTravelSeconds),
        });

  return (
    <KeyboardAvoidingView
      style={styles.overlay}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Navigation size={20} color={colors.primary} />
            <Text style={styles.headerTitle}>
              {t('fe2.recommendation.travel_modal_title')}
            </Text>
          </View>
          <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
            <X size={20} color={colors.subtext} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.subtitle}>
            {t('fe2.travel_mode.my_mode_subtitle')}
          </Text>

          {errorText && (
            <InlineAlert
              tone="danger"
              title={errorText.title}
              message={errorText.description}
            />
          )}

          {!canEdit && lockedReasonText && (
            <InlineAlert
              tone="warning"
              icon={Lock}
              title={lockedReasonText}
            />
          )}

          {/* Personal Travel Mode Selector (Unset vs TWO_WHEELER vs DRIVE) */}
          <View style={styles.memberCard}>
            <View style={styles.memberHeader}>
              <View style={styles.memberHeaderLeft}>
                <Navigation size={15} color={colors.primary} />
                <Text style={styles.memberName}>{t('fe2.travel_mode.my_mode_title')}</Text>
              </View>
              {(isLoading || isSaving) && (
                <ActivityIndicator size="small" color={colors.primary} />
              )}
            </View>
            {canEdit ? (
              <>
                <View style={styles.modeRow}>
                  <TouchableOpacity
                    disabled={isSaving || isLoading}
                    style={[
                      styles.modeBtn,
                      draftMode === null && styles.modeBtnActive,
                      (isSaving || isLoading) && styles.modeBtnDisabled,
                    ]}
                    onPress={() => handleSelectModeDraft(null)}
                  >
                    <Text
                      style={[
                        styles.modeBtnText,
                        draftMode === null && styles.modeBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {t('fe2.travel_mode.mode_unset')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    disabled={isSaving || isLoading}
                    style={[
                      styles.modeBtn,
                      draftMode === 'TWO_WHEELER' && styles.modeBtnActive,
                      (isSaving || isLoading) && styles.modeBtnDisabled,
                    ]}
                    onPress={() => handleSelectModeDraft('TWO_WHEELER')}
                  >
                    <Bike size={16} color={draftMode === 'TWO_WHEELER' ? colors.primary : colors.subtext} />
                    <Text
                      style={[
                        styles.modeBtnText,
                        draftMode === 'TWO_WHEELER' && styles.modeBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {t('fe2.recommendation.travel_mode_two_wheeler')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    disabled={isSaving || isLoading}
                    style={[
                      styles.modeBtn,
                      draftMode === 'DRIVE' && styles.modeBtnActive,
                      (isSaving || isLoading) && styles.modeBtnDisabled,
                    ]}
                    onPress={() => handleSelectModeDraft('DRIVE')}
                  >
                    <Car size={16} color={draftMode === 'DRIVE' ? colors.primary : colors.subtext} />
                    <Text
                      style={[
                        styles.modeBtnText,
                        draftMode === 'DRIVE' && styles.modeBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {t('fe2.recommendation.travel_mode_drive')}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.modeHint}>{t('fe2.travel_mode.mode_unset_hint')}</Text>
              </>
            ) : (
              <Text style={styles.readOnlyValue}>{readOnlyModeLabel}</Text>
            )}
          </View>

          {/* Personal Max Travel Time (1..180 min -> 1..10800 s, empty -> null) */}
          <View style={styles.memberCard}>
            <View style={styles.memberHeader}>
              <View style={styles.memberHeaderLeft}>
                <Clock size={15} color={colors.primary} />
                <Text style={styles.memberName}>{t('fe2.travel_mode.max_travel_title')}</Text>
              </View>
            </View>
            {canEdit ? (
              <>
                <View style={styles.chipWrap}>
                  <TouchableOpacity
                    disabled={isSaving || isLoading}
                    style={[
                      styles.presetChip,
                      draftMinutesText === '' && styles.presetChipActive,
                      (isSaving || isLoading) && styles.modeBtnDisabled,
                    ]}
                    onPress={() => handlePickPreset(null)}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        draftMinutesText === '' && styles.presetChipTextActive,
                      ]}
                    >
                      {t('fe2.travel_mode.max_travel_unlimited')}
                    </Text>
                  </TouchableOpacity>
                  {TRAVEL_MINUTE_PRESETS.map((minutes) => {
                    const active = parsedMinutes === minutes && !minutesIssue;
                    return (
                      <TouchableOpacity
                        key={minutes}
                        disabled={isSaving || isLoading}
                        style={[
                          styles.presetChip,
                          active && styles.presetChipActive,
                          (isSaving || isLoading) && styles.modeBtnDisabled,
                        ]}
                        onPress={() => handlePickPreset(minutes)}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            active && styles.presetChipTextActive,
                          ]}
                        >
                          {t('fe2.travel_mode.max_travel_chip', { minutes })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TextInput
                  value={draftMinutesText}
                  onChangeText={handleChangeMinutes}
                  placeholder={t('fe2.travel_mode.max_travel_placeholder')}
                  placeholderTextColor={colors.placeholder}
                  keyboardType="number-pad"
                  maxLength={MAX_TRAVEL_MINUTE_DIGITS}
                  editable={!isSaving && !isLoading}
                  style={[
                    styles.minutesInput,
                    Boolean(minutesError) && styles.minutesInputError,
                  ]}
                  accessibilityLabel={t('fe2.travel_mode.max_travel_title')}
                />
                {minutesError ? (
                  <Text style={styles.minutesErrorText}>{minutesError}</Text>
                ) : (
                  <Text style={styles.modeHint}>{t('fe2.travel_mode.max_travel_hint')}</Text>
                )}
              </>
            ) : (
              <Text style={styles.readOnlyValue}>{readOnlyMaxTravelLabel}</Text>
            )}
          </View>

          <View style={styles.privacyBox}>
            <ShieldCheck size={16} color={colors.primary} style={{ marginTop: 1 }} />
            <Text style={styles.privacyText}>{t('fe2.travel_mode.privacy_note')}</Text>
          </View>

          {/* Google Maps Two-Wheeler Caution Note (FE-24) */}
          {isTwoWheelerEffective && (
            <InlineAlert tone="warning" title={t('fe2.recommendation.two_wheeler_beta_note')} />
          )}

          {/* Read-only Server Traffic Routing Badge (FE-24: No client toggle) */}
          <View style={styles.routingCard}>
            <Text style={styles.sectionTitle}>
              {t('fe2.recommendation.routing_status_section')}
            </Text>
            {!hasRunData ? (
              <Badge label={t('fe2.recommendation.routing_unknown_badge')} tone="neutral" icon={Route} />
            ) : routingPreference === 'TRAFFIC_AWARE' ? (
              <Badge label={t('fe2.recommendation.traffic_aware_badge')} tone="success" icon={TrafficCone} />
            ) : (
              <Badge
                label={t('fe2.recommendation.traffic_unaware_badge')}
                tone={requestedRoutingPreference === 'TRAFFIC_AWARE' ? 'warning' : 'neutral'}
                icon={Route}
              />
            )}
            <Text style={styles.routingNote}>
              {!hasRunData
                ? t('fe2.recommendation.routing_unknown_note')
                : routingPreference === 'TRAFFIC_AWARE'
                  ? t('fe2.recommendation.routing_config_note')
                  : t('fe2.recommendation.routing_unaware_note')}
            </Text>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          {canEdit && hasChanges ? (
            <View style={styles.footerRow}>
              <View style={styles.footerCol}>
                <Button
                  label={t('common.close')}
                  variant="secondary"
                  fullWidth
                  disabled={isSaving}
                  onPress={handleClose}
                />
              </View>
              <View style={styles.footerCol}>
                <Button
                  label={t('fe2.travel_mode.save_btn')}
                  variant="primary"
                  fullWidth
                  loading={isSaving}
                  disabled={isSaving || isLoading || Boolean(minutesError)}
                  onPress={handleSave}
                />
              </View>
            </View>
          ) : (
            <Button
              label={t('fe2.common.understood')}
              variant="primary"
              fullWidth
              onPress={handleClose}
            />
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

