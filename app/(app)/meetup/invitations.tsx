import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MailOpen } from 'lucide-react-native';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  useToast,
} from '@/components/common';
import { InvitationCard } from '@/components/meetup/InvitationCard';
import { routes } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriends } from '@/hooks/useFriends';
import { useMeetupInvitations } from '@/hooks/useMeetupInvitations';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { spacing } from '@/theme';
import { getMeetupErrorMessage, resolveMemberUser } from '@/utils/meetup';

export default function MeetupInvitationsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const me = useAuthStore((s) => s.user);
  const { friends } = useFriends();
  const { state, invitations, refresh } = useMeetupInvitations();
  const [refreshing, setRefreshing] = useState(false);

  const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(
    invitations,
    { initialCount: 10, pageSize: 10 },
  );

  useFocusEffect(
    useCallback(() => {
      void useMeetupStore.getState().loadInvitations();
    }, []),
  );

  const friendsById = useMemo(() => new Map(friends.map((f) => [f.user.id, f])), [friends]);
  const unknownLabel = t('meetup.member_unknown');
  const organizerName = (organizerId: string) =>
    resolveMemberUser(organizerId, me, friendsById, unknownLabel).name;

  const onRefresh = async () => {
    setRefreshing(true);
    const error = await useMeetupStore.getState().loadInvitations();
    reset();
    setRefreshing(false);
    if (error) toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
  };

  if (state.status === 'loading') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }

  if (state.status === 'error') {
    return (
      <Screen>
        <ErrorState error={state.error} onRetry={refresh} />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <FlatList
        data={visibleItems}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          <EmptyState
            icon={MailOpen}
            title={t('meetup.invitation.empty_title')}
            description={t('meetup.invitation.empty_description')}
            actionLabel={t('meetup.invitation.go_to_meetups')}
            onAction={() => router.navigate(routes.tabMeetups)}
          />
        }
        renderItem={({ item: meetup }) => (
          <InvitationCard
            meetup={meetup}
            organizerName={organizerName(meetup.organizerId)}
            onPress={() => router.push(routes.meetupDetail(meetup.id))}
            onAccepted={() => router.push(routes.meetupPreferences(meetup.id))}
          />
        )}
        ListFooterComponent={
          invitations.length > 0 ? (
            <PaginationFooter
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={loadMore}
              itemCount={visibleItems.length}
              totalCount={invitations.length}
            />
          ) : null
        }
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.4}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  listContent: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
});
