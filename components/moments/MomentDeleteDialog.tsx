import { Share } from 'react-native';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog, useToast } from '@/components/common';
import { deepLinks } from '@/constants/routes';
import { USE_MOCK_API } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import type { MomentPost } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface MomentDeleteDialogProps {
  /** Bài đang chờ xác nhận xóa; null = đóng */
  post: MomentPost | null;
  onClose: () => void;
  onDeleted?: (post: MomentPost) => void;
}

/** FE-34 — xác nhận xóa bài (chỉ tác giả). Lỗi hiện ngay trong hộp thoại, không đóng. */
export function MomentDeleteDialog({ post, onClose, onDeleted }: MomentDeleteDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const myId = useAuthStore((s) => s.user?.id ?? null);

  const handleConfirm = async () => {
    if (!post || !myId) return;
    if (!USE_MOCK_API && UUID_REGEX.test(post.id)) {
      const res = await useMomentsMediaStore.getState().deleteServerPost(post.id);
      if (!res.ok) {
        const message = res.error
          ? getApiErrorText(t, res.error).description
          : t('moments.post.delete_failed');
        throw { code: 'unknown', message };
      }
    } else {
      try {
        await useMomentsMediaStore.getState().deletePost(post.meetupId, post.id, myId);
      } catch {
        throw { code: 'unknown', message: t('moments.post.delete_failed') };
      }
    }
    toast.show(t('moments.post.deleted_toast'), { tone: 'success' });
    onClose();
    onDeleted?.(post);
  };

  return (
    <ConfirmDialog
      visible={!!post}
      title={t('moments.post.delete_confirm_title')}
      message={t('moments.post.delete_confirm_message')}
      confirmLabel={t('moments.post.delete')}
      cancelLabel={t('common.cancel')}
      tone="danger"
      onCancel={onClose}
      onConfirm={handleConfirm}
    />
  );
}

/** FE-35 — chia sẻ link bài; người nhận mở link sẽ được kiểm tra quyền xem riêng */
export async function shareMomentPost(t: TFunction, post: MomentPost) {
  try {
    await Share.share({ message: t('moments.share.message', { link: deepLinks.momentPost(post.id) }) });
  } catch {
    // người dùng đóng bảng chia sẻ — bỏ qua
  }
}
