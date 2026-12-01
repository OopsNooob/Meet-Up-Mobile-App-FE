import { useTranslation } from 'react-i18next';
import { Lock, WifiOff } from 'lucide-react-native';
import { InlineAlert } from '@/components/common';
import type { ApiError } from '@/services/apiClient';
import { getApiErrorText } from '@/utils/apiError';

/**
 * Lỗi đăng nhập/đăng ký hiển thị trong form.
 * Tài khoản bị khóa có thông báo riêng (icon khóa + lý do), khác hẳn lỗi sai mật khẩu.
 */
export function AuthErrorAlert({ error }: { error: ApiError }) {
  const { t } = useTranslation();

  if (error.code === 'account_locked') {
    const description = t('errors.account_locked.description');
    return (
      <InlineAlert
        tone="danger"
        icon={Lock}
        title={t('errors.account_locked.title')}
        message={error.lockedReason ? `${description}\n${t('auth.locked_reason', { reason: error.lockedReason })}` : description}
      />
    );
  }

  const isConnection = error.code === 'network' || error.code === 'offline' || error.code === 'timeout';
  // getApiErrorText: thêm các trường hợp theo HTTP status (vd. 429 — BE giới hạn 10 request/phút cho /auth)
  const { title, description } = getApiErrorText(t, error);
  return (
    <InlineAlert
      tone={isConnection || error.status === 429 ? 'warning' : 'danger'}
      icon={isConnection ? WifiOff : undefined}
      title={title}
      message={description}
    />
  );
}