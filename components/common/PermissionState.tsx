import { Linking, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Camera, LocateOff, ShieldCheck, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import { Button } from './Button';
import { useToast } from './Toast';

export type PermissionKind = 'camera' | 'location';
/** undetermined: chưa hỏi · denied: từ chối nhưng còn hỏi lại được · blocked: phải vào Cài đặt */
export type PermissionPhase = 'undetermined' | 'denied' | 'blocked';

const ICONS: Record<PermissionKind, LucideIcon> = { camera: Camera, location: LocateOff };

export interface PermissionStateProps {
  kind: PermissionKind;
  phase: PermissionPhase;
  /** Hỏi quyền hệ thống (khi còn hỏi được) */
  onRequest?: () => void | Promise<unknown>;
  /** Lý do cụ thể của màn hình (mặc định: `permission.<kind>.why`) */
  reason?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * FE-19 — giải thích VÌ SAO cần quyền trước khi hỏi, và chỉ đường vào Cài đặt khi đã bị chặn.
 * Dùng cho camera (quét QR FE-29), vị trí (GPS deny)...
 */
export function PermissionState({ kind, phase, onRequest, reason, style }: PermissionStateProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const Icon = phase === 'undetermined' ? ShieldCheck : ICONS[kind];

  const openSettings = () =>
    Linking.openSettings().catch(() => toast.show(t('permission.open_settings_failed'), { tone: 'warning' }));

  return (
    <View style={[styles.center, style]} accessibilityRole="alert">
      <Icon size={iconSize.xl} color={phase === 'undetermined' ? colors.primary : colors.warning} />
      <Text style={[styles.title, { color: colors.text }]}>{t(`permission.${kind}.${phase}_title`)}</Text>
      <Text style={[styles.description, { color: colors.subtext }]}>{reason ?? t(`permission.${kind}.why`)}</Text>
      {phase === 'blocked' ? (
        <>
          <Text style={[styles.hint, { color: colors.subtext }]}>{t('permission.blocked_hint')}</Text>
          <Button label={t('permission.open_settings')} onPress={openSettings} style={styles.action} />
        </>
      ) : (
        onRequest && (
          <Button
            label={t(phase === 'denied' ? 'permission.ask_again' : 'permission.allow')}
            onPress={onRequest}
            style={styles.action}
          />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  title: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold, textAlign: 'center', marginTop: spacing.sm },
  description: { fontSize: fontSize.sm, textAlign: 'center', lineHeight: fontSize.sm * 1.5 },
  hint: { fontSize: fontSize.xs, textAlign: 'center' },
  action: { alignSelf: 'center', marginTop: spacing.md },
});
