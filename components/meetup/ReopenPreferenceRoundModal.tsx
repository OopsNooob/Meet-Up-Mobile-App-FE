import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { RefreshCw, X } from 'lucide-react-native';
import { Button, InlineAlert } from '@/components/common';
import { MeetupDateTimeField } from '@/components/meetup/MeetupDateTimeField';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import type { ApiError } from '@/services/apiClient';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import { getApiErrorText } from '@/utils/apiError';

export interface ReopenPreferenceRoundModalProps {
  visible: boolean;
  currentRound: number;
  scheduledAt: string | null;
  hasExistingDeadline: boolean;
  isSubmitting: boolean;
  serverError?: ApiError | null;
  onClose: () => void;
  onConfirm: (preferenceDeadlineAt?: string) => Promise<boolean>;
}

type BodyProps = Omit<ReopenPreferenceRoundModalProps, 'visible'>;

function buildDefaultDeadline(baseMs: number, scheduledAt: string | null): Date {
  const scheduledMs = scheduledAt ? new Date(scheduledAt).getTime() : NaN;
  const targetMs = Number.isFinite(scheduledMs)
    ? Math.max(baseMs + 15 * 60_000, Math.min(baseMs + 60 * 60_000, scheduledMs - 15 * 60_000))
    : baseMs + 60 * 60_000;
  return new Date(targetMs);
}

function ReopenPreferenceRoundBody({
  currentRound,
  scheduledAt,
  hasExistingDeadline,
  isSubmitting,
  serverError,
  onClose,
  onConfirm,
}: BodyProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [openedAt] = useState(() => Date.now());
  const [useDeadline, setUseDeadline] = useState(hasExistingDeadline);
  const [deadline, setDeadline] = useState<Date>(() =>
    buildDefaultDeadline(openedAt, scheduledAt)
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const serverErrorText = useMemo(
    () => (serverError ? getApiErrorText(t, serverError) : null),
    [serverError, t]
  );

  const minDate = useMemo(() => new Date(openedAt + 5 * 60_000), [openedAt]);

  const handleConfirm = useSinglePress(async () => {
    if (useDeadline) {
      const nowMs = Date.now();
      const dlMs = deadline.getTime();
      if (!Number.isFinite(dlMs) || dlMs <= nowMs + 60_000) {
        setValidationError(t('scheduling.reopen_modal.error_past'));
        return;
      }
      if (scheduledAt) {
        const scheduledMs = new Date(scheduledAt).getTime();
        if (Number.isFinite(scheduledMs) && dlMs >= scheduledMs) {
          setValidationError(t('scheduling.reopen_modal.error_after_schedule'));
          return;
        }
      }
    }
    setValidationError(null);
    await onConfirm(useDeadline ? deadline.toISOString() : undefined);
  }, 500);

  return (
    <Pressable style={[styles.sheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <View style={styles.titleRow}>
          <RefreshCw size={20} color={colors.primary} />
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('scheduling.reopen_modal.title')}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            if (!isSubmitting) onClose();
          }}
          style={styles.closeBtn}
          accessibilityLabel={t('common.close')}
        >
          <X size={20} color={colors.subtext} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={[styles.desc, { color: colors.subtext }]}>
          {t('scheduling.reopen_modal.desc')}
        </Text>

        <View style={[styles.roundBox, { backgroundColor: colors.primaryLight }]}>
          <Text style={[styles.roundText, { color: colors.primary }]}>
            {t('scheduling.reopen_modal.round_label', {
              round: currentRound,
              nextRound: currentRound + 1,
            })}
          </Text>
        </View>

        {serverErrorText && (
          <InlineAlert
            tone="danger"
            title={serverErrorText.title}
            message={serverErrorText.description}
          />
        )}

        {validationError && <InlineAlert tone="danger" title={validationError} />}

        <View style={styles.toggleRow}>
          <Text style={[styles.toggleLabel, { color: colors.text }]}>
            {t('scheduling.reopen_modal.deadline_toggle')}
          </Text>
          <Switch
            value={useDeadline}
            onValueChange={(val) => {
              setUseDeadline(val);
              setValidationError(null);
            }}
            disabled={isSubmitting}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        {useDeadline && (
          <MeetupDateTimeField
            label={t('scheduling.reopen_modal.deadline_label')}
            value={deadline}
            onChange={(next) => {
              setDeadline(next);
              setValidationError(null);
            }}
            minimumDate={minDate}
            hint={t('scheduling.reopen_modal.deadline_hint')}
            disabled={isSubmitting}
          />
        )}

        <View style={styles.footer}>
          <Button
            label={t('common.cancel')}
            variant="ghost"
            onPress={onClose}
            disabled={isSubmitting}
            style={styles.flexBtn}
          />
          <Button
            label={t('scheduling.reopen_modal.confirm_btn')}
            variant="primary"
            onPress={handleConfirm}
            loading={isSubmitting}
            style={styles.flexBtn}
          />
        </View>
      </ScrollView>
    </Pressable>
  );
}

export function ReopenPreferenceRoundModal({
  visible,
  ...rest
}: ReopenPreferenceRoundModalProps) {
  const { colors } = useTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!rest.isSubmitting) rest.onClose();
      }}
      statusBarTranslucent
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={() => {
          if (!rest.isSubmitting) rest.onClose();
        }}
      >
        {visible ? <ReopenPreferenceRoundBody {...rest} /> : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '82%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  title: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
  },
  closeBtn: {
    padding: spacing.xs,
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  desc: {
    fontSize: fontSize.sm,
    lineHeight: fontSize.sm * 1.4,
  },
  roundBox: {
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  roundText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.bold,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 40,
  },
  toggleLabel: {
    flex: 1,
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  flexBtn: {
    flex: 1,
    minHeight: 46,
  },
});
