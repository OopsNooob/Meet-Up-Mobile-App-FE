import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MailOpen, SearchX } from 'lucide-react-native';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  SearchInput,
  useToast,
} from '@/components/common';
import { InvitationCard } from '@/components/meetup/InvitationCard';
import {
  buildMeetupPlaceTypeOptions,
  matchesMeetupPlaceTypes,
  MeetupPlaceTypeFilterBar,
  MeetupPlaceTypeFilterModal,
} from '@/components/meetup/MeetupPlaceTypeFilterModal';
import { routes } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriends } from '@/hooks/useFriends';
import { useMeetupInvitations } from '@/hooks/useMeetupInvitations';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { spacing } from '@/theme';
import { getMeetupErrorMessage, resolveMemberUser } from '@/utils/meetup';
import { matchesSearchQuery, normalizeSearchText } from '@/utils/search';

export default function MeetupInvitationsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const me = useAuthStore((s) => s.user);
  const { friends } = useFriends();
  const { state, invitations, refresh } = useMeetupInvitations();
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlaceTypes, setSelectedPlaceTypes] = useState<string[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const normalizedQuery = normalizeSearchText(searchQuery);
  const placeTypesKey = selectedPlaceTypes.join(',');
  const hasActiveFilters = Boolean(normalizedQuery || selectedPlaceTypes.length > 0);

  const filteredInvitations = useMemo(
    () =>
      invitations.filter(
        (meetup) =>
          matchesSearchQuery(meetup.title, normalizedQuery) &&
          matchesMeetupPlaceTypes(meetup.placeType, selectedPlaceTypes),
      ),
    [invitations, normalizedQuery, selectedPlaceTypes],
  );

  const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(
    filteredInvitations,
    { initialCount: 10, pageSize: 10, resetKey: `${normalizedQuery}:${placeTypesKey}` },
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

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedPlaceTypes([]);
  };

  const placeTypeOptions = useMemo(
    () =>
      buildMeetupPlaceTypeOptions([
        ...invitations.map((item) => item.placeType),
        ...selectedPlaceTypes,
      ]),
    [invitations, selectedPlaceTypes],
  );

  return (
    <Screen padded={false} keyboardAvoiding>
      <View style={styles.controls}>
        <SearchInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('meetup.invitation.search_placeholder')}
          testID="invitations-search"
        />
        <MeetupPlaceTypeFilterBar
          selectedTypes={selectedPlaceTypes}
          onOpenModal={() => setFilterModalOpen(true)}
          onRemoveType={(type) =>
            setSelectedPlaceTypes((prev) =>
              prev.filter((item) => item.toLowerCase() !== type.toLowerCase()),
            )
          }
          onClear={() => setSelectedPlaceTypes([])}
          testIDPrefix="invitations-type-filter"
        />
      </View>

      {state.status === 'loading' ? (
        <LoadingState />
      ) : state.status === 'error' ? (
        <ErrorState error={state.error} onRetry={refresh} />
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(m) => m.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            hasActiveFilters && invitations.length > 0 ? (
              <EmptyState
                icon={SearchX}
                title={t('meetup.invitation.search_empty_title')}
                description={t('meetup.invitation.search_empty_description')}
                actionLabel={t('common.clear_filters')}
                onAction={clearFilters}
              />
            ) : (
              <EmptyState
                icon={MailOpen}
                title={t('meetup.invitation.empty_title')}
                description={t('meetup.invitation.empty_description')}
                actionLabel={t('meetup.invitation.go_to_meetups')}
                onAction={() => router.navigate(routes.tabMeetups)}
              />
            )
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
            filteredInvitations.length > 0 ? (
              <PaginationFooter
                hasMore={hasMore}
                isLoadingMore={isLoadingMore}
                onLoadMore={loadMore}
                itemCount={visibleItems.length}
                totalCount={filteredInvitations.length}
              />
            ) : null
          }
          onEndReached={hasMore ? loadMore : undefined}
          onEndReachedThreshold={0.4}
        />
      )}

      <MeetupPlaceTypeFilterModal
        visible={filterModalOpen}
        options={placeTypeOptions}
        selectedTypes={selectedPlaceTypes}
        onApply={(nextTypes) => {
          setSelectedPlaceTypes(nextTypes);
          setFilterModalOpen(false);
        }}
        onClose={() => setFilterModalOpen(false)}
        testIDPrefix="invitations-type-filter"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
  },
  listContent: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
});
