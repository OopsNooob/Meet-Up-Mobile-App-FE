import { Alert } from 'react-native';
import type { TFunction } from 'i18next';
import type { PermissionStatus } from '@/store/useLocationStore';

/**
 * Giải thích vì sao cần vị trí TRƯỚC khi hiện hộp xin quyền của hệ thống (BUG-004).
 * Chỉ hỏi khi hệ thống còn cho hỏi (undetermined / denied); granted hoặc blocked thì bỏ qua.
 * Trả về true nếu người dùng đồng ý tiếp tục sang hộp xin quyền của hệ thống.
 */
export function confirmLocationRationale(t: TFunction, permission: PermissionStatus): Promise<boolean> {
  if (permission !== 'undetermined' && permission !== 'denied') return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Alert.alert(
      t('permission.location.undetermined_title'),
      t('permission.location.why'),
      [
        { text: t('common.cancel'), style: 'cancel', onPress: () => done(false) },
        { text: t('permission.allow'), onPress: () => done(true) },
      ],
      { cancelable: true, onDismiss: () => done(false) }
    );
  });
}
