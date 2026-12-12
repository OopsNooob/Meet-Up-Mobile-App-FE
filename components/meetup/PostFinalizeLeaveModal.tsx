import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, LogOut, MapPinOff, RefreshCw } from 'lucide-react-native';
import { Button, InlineAlert } from '@/components/common';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API, type ApiError } from '@/services/apiClient';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import { getApiErrorText } from '@/utils/apiError';

export type PostFinalizeLeaveStep = 'confirm' | 'submitting' | 'error' | 'left';

export interface PostFinalizeLeaveModalProps {
  visible: boolean;
  meetupTitle: string;
  onClose: () => void;
  onViewMap: () => void;
  onSubmitLeave: (options: { simulateError: boolean }) => Promise<{
    ok: boolean;
    errorMessageKey?: string;
    apiError?: ApiError;
  }>;
}

type BodyProps = Omit<PostFinalizeLeaveModalProps, 'visible'> & {
  onBusyChange: (busy: boolean) => void;
};

function PostFinalizeLeaveBody({
  meetupTitle,
  onClose,
  onViewMap,
  onSubmitLeave,
  onBusyChange,
}: BodyProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [step, setStep] = useState<PostFinalizeLeaveStep>('confirm');
  const [errorKey, setErrorKey] = useState<string>('meetup.leave_after_finalize.error_message');
  const [errorApi, setErrorApi] = useState<ApiError | null>(null);
  const [simulateError, setSimulateError] = useState(false);

  const executeLeave = async (overrideSimError?: boolean) => {
    setStep('submitting');
    onBusyChange(true);
    try {
      const res = await onSubmitLeave({
        simulateError: USE_MOCK_API ? (overrideSimError ?? simulateError) : false,
      });
      if (res.ok) {
        setErrorApi(null);
        setStep('left');
        return;
      }
      setErrorApi(res.apiError ?? null);
      setErrorKey(res.errorMessageKey ?? 'meetup.leave_after_finalize.error_message');
      setStep('error');
    } finally {
      onBusyChange(false);
    }
  };

  const handleConfirm = useSinglePress(() => executeLeave(), 450);
  const handleRetry = useSinglePress(() => executeLeave(false), 450);
  const handleViewMap = useSinglePress(() => {
    onClose();
    onViewMap();
  }, 450);

  return (
    <Pressable style={[styles.dialog, { backgroundColor: colors.surface }]} onPress={() => {}}>
      <View style={styles.headerRow}>
        {step === 'left' ? (
          <CheckCircle2 size={22} color={colors.success} />
        ) : step === 'error' ? (
          <AlertTriangle size={22} color={colors.danger} />
        ) : (
          <LogOut size={22} color={colors.danger} />
        )}
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {step === 'left'
            ? t('meetup.leave_after_finalize.left_title')
            : step === 'error'
              ? t('meetup.leave_after_finalize.error_title')
              : t('meetup.leave_after_finalize.confirm_title')}
        </Text>
      </View>

      {step === 'confirm' || step === 'submitting' ? (
        <>
          <Text style={[styles.bodyText, { color: colors.subtext }]}>
            {t('meetup.leave_after_finalize.confirm_message', { title: meetupTitle })}
          </Text>

          <InlineAlert
            tone="warning"
            icon={MapPinOff}
            title={t('meetup.leave_after_finalize.effect_title')}
            message={t('meetup.leave_after_finalize.effect_bullets')}
          />

          {USE_MOCK_API && (
            <View style={[styles.simRow, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.simText, { color: colors.subtext }]}>
                {t('meetup.leave_after_finalize.sim_error_toggle')}
              </Text>
              <Switch
                value={simulateError}
                onValueChange={setSimulateError}
                disabled={step === 'submitting'}
                trackColor={{ false: colors.border, true: colors.danger }}
              />
            </View>
          )}

          <View style={styles.actions}>
            <Button
              label={t('common.cancel')}
              variant="ghost"
              onPress={onClose}
              disabled={step === 'submitting'}
              style={styles.flexBtn}
            />
            <Button
              label={
                step === 'submitting'
                  ? t('meetup.leave_after_finalize.submitting_btn')
                  : t('meetup.leave_after_finalize.confirm_btn')
              }
              variant="danger"
              icon={LogOut}
              loading={step === 'submitting'}
              onPress={handleConfirm}
              style={styles.flexBtn}
              testID="leave-after-finalize-confirm"
            />
          </View>
        </>
      ) : step === 'error' ? (
        <>
          <InlineAlert
            tone="danger"
            title={
              errorApi
                ? getApiErrorText(t, errorApi).title
                : t('meetup.leave_after_finalize.error_title')
            }
            message={errorApi ? getApiErrorText(t, errorApi).description : t(errorKey)}
          />
          <View style={styles.actions}>
            <Button
              label={t('common.close')}
              variant="ghost"
              onPress={onClose}
              style={styles.flexBtn}
            />
            <Button
              label={t('fe2.common.retry')}
              variant="primary"
              icon={RefreshCw}
              onPress={handleRetry}
              style={styles.flexBtn}
              testID="leave-after-finalize-retry"
            />
          </View>
        </>
      ) : (
        <>
          <InlineAlert
            tone="success"
            icon={MapPinOff}
            title={t('meetup.leave_after_finalize.left_banner_title')}
            message={t('meetup.leave_after_finalize.left_message')}
          />
          <View style={styles.actions}>
            <Button
              label={t('common.close')}
              variant="secondary"
              onPress={onClose}
              style={styles.flexBtn}
            />
            <Button
              label={t('meetup.leave_after_finalize.view_map_btn')}
              variant="primary"
              onPress={handleViewMap}
              style={styles.flexBtn}
              testID="leave-after-finalize-view-map"
            />
          </View>
        </>
      )}
    </Pressable>
  );
}

export function PostFinalizeLeaveModal({ visible, ...rest }: PostFinalizeLeaveModalProps) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) rest.onClose();
      }}
      statusBarTranslucent
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={() => {
          if (!busy) rest.onClose();
        }}
      >
        {visible ? <PostFinalizeLeaveBody {...rest} onBusyChange={setBusy} /> : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  dialog: {
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
    flex: 1,
  },
  bodyText: {
    fontSize: fontSize.md,
    lineHeight: fontSize.md * 1.4,
  },
  simRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  simText: {
    fontSize: fontSize.xs,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  flexBtn: {
    flex: 1,
    minHeight: 46,
  },
});
