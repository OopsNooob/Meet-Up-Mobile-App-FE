import { useRef, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Link2, Link2Off, Share2 } from 'lucide-react-native';
import { Button, Card, ConfirmDialog, InlineAlert, useToast } from '@/components/common';
import { OptionChips } from '@/components/meetup/OptionChips';
import { deepLinks } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import {
  getInviteErrorKind,
  getInviteErrorText,
  INVITE_LINK_DURATIONS_H,
  meetupInviteService,
} from '@/services/meetupInviteService';
import { useMeetupStore } from '@/store/useMeetupStore';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { MeetupInviteLinkResponse } from '@/types/api';
import type { Meetup } from '@/types/meetup';
import { formatMeetupDateTime, isMeetupSchedulePending } from '@/utils/meetup';
import { extractInviteToken } from '@/utils/qrPayload';

const HOUR_MS = 3_600_000;
/** Chừa chút thời gian cho request tới BE, để hạn link chắc chắn còn ở tương lai */
const MIN_REMAINING_MS = 60_000;

type Duration = (typeof INVITE_LINK_DURATIONS_H)[number];

/** Link chia sẻ: ưu tiên deep link của app (mở thẳng màn xem trước), không tách được token thì dùng URL backend */
function shareUrlOf(link: MeetupInviteLinkResponse) {
  const token = extractInviteToken(link.inviteUrl);
  return token ? deepLinks.meetupInvite(token) : link.inviteUrl;
}

/**
 * FE-28 — người tạo meetup tạo / chia sẻ / thu hồi link mời.
 * Người nhận link chỉ xem được tiêu đề + giờ hẹn (không lộ thành viên, vị trí) và phải bấm "Tham gia".
 */
export function InviteLinkSection({ meetup }: { meetup: Meetup }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const link = useMeetupStore((s) => s.inviteLinks[meetup.id] ?? null);
  const [duration, setDuration] = useState<Duration>(24);
  const [error, setError] = useState<{ title: string; description: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);

  // BE: hạn link phải ở tương lai và ≤ hạn nhận lời mời (invitationDeadlineAt), không phải giờ hẹn
  const latestExpiry = new Date(meetup.invitationDeadlineAt).getTime();
  const canCreate = latestExpiry - MIN_REMAINING_MS > now;
  const linkExpired = !!link && new Date(link.expiresAt).getTime() <= now;

  const create = async () => {
    // Bấm 2 lần sẽ tạo 2 link; vì `revokePrevious` link đến trước bị thu hồi → có thể giữ nhầm link chết
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setError(null);
    const current = Date.now();
    setNow(current);
    const expiresAt = Math.min(current + duration * HOUR_MS, latestExpiry);
    try {
      const created = await meetupInviteService.create(meetup.id, {
        expiresAt: new Date(expiresAt).toISOString(),
        // Tạo link mới thì link cũ (nếu có) hết hiệu lực — mỗi meetup chỉ một link đang dùng
        revokePrevious: true,
      });
      useMeetupStore.getState().setInviteLink(meetup.id, created);
      toast.show(t('invite.toast_created'), { tone: 'success' });
    } catch (err) {
      setError(getInviteErrorText(t, err));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const share = async () => {
    if (!link) return;
    try {
      await Share.share({
        message: t('invite.share_message', {
          title: meetup.title,
          time: isMeetupSchedulePending(meetup)
            ? t('time_poll.phase.voting')
            : formatMeetupDateTime(meetup.scheduledAt, i18n.language),
          url: shareUrlOf(link),
        }),
      });
    } catch {
      toast.show(t('invite.share_failed'), { tone: 'danger' });
    }
  };

  const revoke = async () => {
    if (!link) return;
    try {
      await meetupInviteService.revoke(meetup.id, link.id);
    } catch (err) {
      // Link đã hết hạn / bị thu hồi ở nơi khác → kết quả cuối cùng vẫn đúng
      if (getInviteErrorKind(err) !== 'link_invalid') {
        throw { code: 'unknown', message: getInviteErrorText(t, err).description };
      }
    }
    useMeetupStore.getState().setInviteLink(meetup.id, null);
    setConfirmRevoke(false);
    toast.show(t('invite.toast_revoked'), { tone: 'success' });
  };

  return (
    <Card style={styles.card} testID="invite-link-section">
      <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
        {t('invite.section_title')}
      </Text>
      <Text style={[styles.hint, { color: colors.subtext }]}>{t('invite.section_hint')}</Text>

      {error && <InlineAlert tone="danger" title={error.title} message={error.description} />}

      {link && !linkExpired ? (
        <>
          <View style={[styles.linkBox, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
            <Link2 size={fontSize.md} color={colors.primary} />
            <Text style={[styles.linkText, { color: colors.text }]}>
              {t('invite.active_until', { time: formatMeetupDateTime(link.expiresAt, i18n.language) })}
            </Text>
          </View>
          <View style={styles.actions}>
            <Button label={t('invite.share')} icon={Share2} style={styles.flex} onPress={share} testID="invite-share" />
            <Button
              label={t('invite.revoke')}
              icon={Link2Off}
              variant="danger"
              style={styles.flex}
              onPress={() => setConfirmRevoke(true)}
              testID="invite-revoke"
            />
          </View>
        </>
      ) : canCreate ? (
        <>
          {linkExpired && <InlineAlert tone="warning" title={t('invite.expired_title')} message={t('invite.expired_message')} />}
          <Text style={[styles.label, { color: colors.subtext }]}>{t('invite.duration_label')}</Text>
          <OptionChips<Duration>
            options={INVITE_LINK_DURATIONS_H}
            value={duration}
            onChange={setDuration}
            getLabel={(h) => t('invite.duration_hours', { count: h })}
            label={t('invite.duration_label')}
          />
          <Button label={t('invite.create')} icon={Link2} fullWidth onPress={create} loading={creating} testID="invite-create" />
        </>
      ) : (
        <InlineAlert tone="info" title={t('invite.too_late_title')} message={t('invite.too_late_message')} />
      )}

      <ConfirmDialog
        visible={confirmRevoke}
        title={t('invite.revoke_confirm_title')}
        message={t('invite.revoke_confirm_message')}
        confirmLabel={t('invite.revoke')}
        tone="danger"
        onCancel={() => setConfirmRevoke(false)}
        onConfirm={revoke}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  hint: { fontSize: fontSize.sm, lineHeight: fontSize.sm * 1.4 },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  linkBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
  },
  linkText: { flex: 1, fontSize: fontSize.sm },
  actions: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
