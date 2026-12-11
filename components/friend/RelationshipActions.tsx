import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Check, MessageCircle, UserPlus } from 'lucide-react-native';
import { Badge, Button, useToast } from '@/components/common';
import { routes } from '@/constants/routes';
import { useRelationship } from '@/hooks/useFriends';
import { useFriendStore } from '@/store/useFriendStore';
import type { FriendUser, Relationship } from '@/types/friend';
import { getFriendErrorMessage } from '@/utils/friendErrors';

export interface RelationshipActionsProps {
  user: FriendUser;
  /** Quan hệ BE trả kèm kết quả tìm kiếm — chỉ dùng khi store chưa tải xong danh sách */
  fallback?: Exclude<Relationship, 'self'>;
}

/**
 * Nút theo quan hệ: Kết bạn / Đã gửi / Chấp nhận · Từ chối / Bạn bè / Không thể kết bạn. Với chính mình: chỉ nhãn "Bạn".
 * Quan hệ đọc từ useFriendStore → mọi nơi hiển thị cùng người này đổi cùng lúc.
 */
export function RelationshipActions({ user, fallback }: RelationshipActionsProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const { relationship: local, requestId, isPending } = useRelationship(user.id);
  const listsLoaded = useFriendStore(
    (s) => s.friendsMeta.status === 'success' && s.requestsMeta.status === 'success',
  );
  const relationship = local === 'self' || listsLoaded || !fallback ? local : fallback;

  const run = (action: () => Promise<void>, successMessage?: string) => async () => {
    try {
      await action();
      if (successMessage) toast.show(successMessage, { tone: 'success' });
    } catch (err) {
      toast.show(getFriendErrorMessage(t, err), { tone: 'danger' });
    }
  };

  const store = useFriendStore.getState;

  switch (relationship) {
    case 'self':
      return <Badge label={t('friend.is_self')} tone="neutral" />;
    case 'friend':
      return (
        <Button
          label={t('friend.chat')}
          icon={MessageCircle}
          variant="secondary"
          size="sm"
          onPress={() => router.push(routes.directChat(user.id, user.name))}
          testID={`relationship-chat-${user.id}`}
        />
      );
    case 'outgoing':
      // BE-03 chưa có API hủy lời mời đã gửi
      return <Badge label={t('friend.sent')} tone="info" />;
    case 'unavailable':
      return <Badge label={t('friend.unavailable')} tone="neutral" />;
    case 'incoming':
      return (
        <>
          <Button
            label={t('friend.accept')}
            size="sm"
            icon={Check}
            loading={isPending}
            disabled={!requestId}
            onPress={run(() => store().acceptRequest(requestId!), t('friend.accepted_toast', { name: user.name }))}
          />
          <Button
            label={t('friend.reject')}
            variant="secondary"
            size="sm"
            disabled={isPending || !requestId}
            onPress={run(() => store().rejectRequest(requestId!))}
          />
        </>
      );
    case 'none':
      return (
        <Button
          label={t('friend.add')}
          size="sm"
          icon={UserPlus}
          loading={isPending}
          onPress={run(() => store().sendRequest(user))}
        />
      );
  }
}
