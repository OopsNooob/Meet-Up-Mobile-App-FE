import { useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { Lock, Navigation, ShieldCheck, X } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { Button } from '@/components/common/Button';
import { InlineAlert } from '@/components/common/InlineAlert';
import { radius, spacing } from '@/theme';
import type { ApiError } from '@/services/apiClient';
import { getApiErrorText } from '@/utils/apiError';
import type { RoutingPreference, TravelMode } from '@/types/recommendation';

interface TravelModeModalProps {
  visible: boolean;
  onClose: () => void;
  currentMode: TravelMode;
  canEdit: boolean;
  lockedReasonText?: string;
  isLoading?: boolean;
  isSaving?: boolean;
  error?: ApiError | null;
  onSelectMode: (mode: TravelMode) => void | Promise<void>;
  routingPreference: RoutingPreference;
}

export function TravelModeModal({
  visible,
  onClose,
  currentMode,
  canEdit,
  lockedReasonText,
  isLoading = false,
  isSaving = false,
  error = null,
  onSelectMode,
  routingPreference,
}: TravelModeModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const handleClose = useSinglePress(onClose, 400);
  const handleSelectTwoWheeler = useSinglePress(() => {
    if (!canEdit || isSaving || isLoading || currentMode === 'TWO_WHEELER') return;
    return onSelectMode('TWO_WHEELER');
  }, 400);
  const handleSelectDrive = useSinglePress(() => {
    if (!canEdit || isSaving || isLoading || currentMode === 'DRIVE') return;
    return onSelectMode('DRIVE');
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
          maxHeight: '85%',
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
        memberName: {
          fontSize: 15,
          fontWeight: '700',
          color: colors.text,
        },
        modeRow: {
          flexDirection: 'row',
          gap: 8,
        },
        modeBtn: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          paddingVertical: 10,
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
        betaBox: {
          backgroundColor: colors.warningLight,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.warning,
          padding: 10,
        },
        betaText: {
          fontSize: 12,
          color: colors.warning,
          lineHeight: 17,
          fontWeight: '500',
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
        routingBadge: {
          alignSelf: 'flex-start',
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 8,
        },
        routingBadgeText: {
          fontSize: 12,
          fontWeight: '700',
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
      }),
    [colors]
  );

  const isTwoWheeler = currentMode === 'TWO_WHEELER';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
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

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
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

            {/* Personal Travel Mode Selector (TWO_WHEELER vs DRIVE) */}
            <View style={styles.memberCard}>
              <View style={styles.memberHeader}>
                <Text style={styles.memberName}>{t('fe2.travel_mode.my_mode_title')}</Text>
                {(isLoading || isSaving) && (
                  <ActivityIndicator size="small" color={colors.primary} />
                )}
              </View>
              <View style={styles.modeRow}>
                <TouchableOpacity
                  disabled={!canEdit || isSaving || isLoading}
                  style={[
                    styles.modeBtn,
                    currentMode === 'TWO_WHEELER' && styles.modeBtnActive,
                    (!canEdit || isSaving || isLoading) && styles.modeBtnDisabled,
                  ]}
                  onPress={handleSelectTwoWheeler}
                >
                  <Text style={{ fontSize: 15 }}>🛵</Text>
                  <Text
                    style={[
                      styles.modeBtnText,
                      currentMode === 'TWO_WHEELER' && styles.modeBtnTextActive,
                    ]}
                  >
                    {t('fe2.recommendation.travel_mode_two_wheeler')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  disabled={!canEdit || isSaving || isLoading}
                  style={[
                    styles.modeBtn,
                    currentMode === 'DRIVE' && styles.modeBtnActive,
                    (!canEdit || isSaving || isLoading) && styles.modeBtnDisabled,
                  ]}
                  onPress={handleSelectDrive}
                >
                  <Text style={{ fontSize: 15 }}>🚗</Text>
                  <Text
                    style={[
                      styles.modeBtnText,
                      currentMode === 'DRIVE' && styles.modeBtnTextActive,
                    ]}
                  >
                    {t('fe2.recommendation.travel_mode_drive')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.privacyBox}>
              <ShieldCheck size={16} color={colors.primary} style={{ marginTop: 1 }} />
              <Text style={styles.privacyText}>{t('fe2.travel_mode.privacy_note')}</Text>
            </View>

            {/* Google Maps Two-Wheeler Caution Note (FE-24) */}
            {isTwoWheeler && (
              <View style={styles.betaBox}>
                <Text style={styles.betaText}>
                  {t('fe2.recommendation.two_wheeler_beta_note')}
                </Text>
              </View>
            )}

            {/* Read-only Server Traffic Routing Badge (FE-24: No client toggle) */}
            <View style={styles.routingCard}>
              <Text style={styles.sectionTitle}>
                {t('fe2.recommendation.routing_status_section')}
              </Text>
              <View
                style={[
                  styles.routingBadge,
                  {
                    backgroundColor:
                      routingPreference === 'TRAFFIC_AWARE'
                        ? colors.successLight
                        : colors.warningLight,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.routingBadgeText,
                    {
                      color:
                        routingPreference === 'TRAFFIC_AWARE'
                          ? colors.success
                          : colors.warning,
                    },
                  ]}
                >
                  {routingPreference === 'TRAFFIC_AWARE'
                    ? t('fe2.recommendation.traffic_aware_badge')
                    : t('fe2.recommendation.traffic_unaware_badge')}
                </Text>
              </View>
              <Text style={styles.routingNote}>
                {t('fe2.recommendation.routing_config_note')}
              </Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              label={t('fe2.common.understood')}
              variant="primary"
              fullWidth
              onPress={handleClose}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

