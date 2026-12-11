import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, Inbox } from 'lucide-react-native';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  useToast,
} from '@/components/common';
import { MeetupCard } from '@/components/meetup/MeetupCard';
import { getMyMember } from '@/constants/meetup';
import { routes } from '@/constants/routes';
import { useMeetupInvitationCount } from '@/hooks/useMeetupInvitations';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { spacing } from '@/theme';
import { getMeetupErrorMessage } from '@/utils/meetup';

export default function MeetupsTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const meetups = useMeetupStore((s) => s.meetups);
  const details = useMeetupStore((s) => s.details);
  const meta = useMeetupStore((s) => s.meta);
  const total = useMeetupStore((s) => s.total);
  const hasMore = useMeetupStore((s) => s.hasMore);
  const loadingMore = useMeetupStore((s) => s.loadingMore);
  const loadMoreError = useMeetupStore((s) => s.loadMoreError);
  const invitationCount = useMeetupInvitationCount();
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void useMeetupStore.getState().loadMine();
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    const [error] = await Promise.all([
      useMeetupStore.getState().loadMine({ reset: true }),
      useMeetupStore.getState().loadInvitations(),
    ]);
    setRefreshing(false);
    if (error) toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
  };

  const handleLoadMore = async () => {
    const error = await useMeetupStore.getState().loadMoreMine();
    if (error) toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
  };

  const headerActions = (
    <View style={styles.actions}>
      <Button
        label={t('meetup.create')}
        icon={CalendarPlus}
        style={styles.action}
        onPress={() => router.push(routes.meetupCreate)}
        testID="meetup-create-button"
      />
      <Button
        label={
          invitationCount > 0
            ? t('meetup.invitation.button_with_count', { count: invitationCount })
            : t('screens.meetup_invitations')
        }
        icon={Inbox}
        variant={invitationCount > 0 ? 'primary' : 'secondary'}
        style={styles.action}
        onPress={() => router.push(routes.meetupInvitations)}
        testID="meetup-invitations-button"
      />
    </View>
  );

  if (meta.status === 'error' && meta.error) {
    return (
      <Screen edges={['left', 'right']}>
        {headerActions}
        <ErrorState error={meta.error} onRetry={() => useMeetupStore.getState().loadMine()} />
      </Screen>
    );
  }

  if (meta.status !== 'success') {
    return (
      <Screen edges={['left', 'right']}>
        {headerActions}
        <LoadingState />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right']} padded={false}>
      <FlatList
        data={meetups}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListHeaderComponent={headerActions}
        ListEmptyComponent={
          <EmptyState
            icon={CalendarPlus}
            title={t('meetup.list_empty')}
            description={t('meetup.list.empty_description')}
            actionLabel={t('meetup.create')}
            onAction={() => router.push(routes.meetupCreate)}
          />
        }
        renderItem={({ item: meetup }) => (
          <MeetupCard
            meetup={meetup}
            isOrganizer={meetup.organizerId === myId}
            myStatus={details[meetup.id] ? getMyMember(details[meetup.id], myId)?.status : undefined}
            onPress={() => router.push(routes.meetupDetail(meetup.id))}
          />
        )}
        ListFooterComponent={
          meetups.length > 0 ? (
            <PaginationFooter
              hasMore={hasMore}
              isLoadingMore={loadingMore}
              errorMessage={loadMoreError ? getMeetupErrorMessage(t, loadMoreError) : null}
              onLoadMore={() => void handleLoadMore()}
              itemCount={meetups.length}
              totalCount={Math.max(total, meetups.length)}
            />
          ) : null
        }
        onEndReached={
          hasMore && !loadingMore && !loadMoreError ? () => void handleLoadMore() : undefined
        }
        onEndReachedThreshold={0.4}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  listContent: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
});
