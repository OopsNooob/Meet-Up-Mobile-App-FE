import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Globe2,
  Lock,
  RefreshCw,
  Send,
  Sliders,
  Users,
  X,
} from 'lucide-react-native';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  InlineAlert,
  PaginationFooter,
  useToast,
} from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { MediaUploadProgressList } from '@/components/moments/MediaUploadProgressList';
import { MixedMediaPicker } from '@/components/moments/MixedMediaPicker';
import {
  MomentAuthorFilterBar,
  MomentAuthorFilterModal,
  buildMomentFilterAuthors,
  filterPostsByAuthorIds,
  type MomentFilterAuthor,
} from '@/components/moments/MomentAuthorFilterModal';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { MomentVideoPlayer } from '@/components/moments/MomentVideoPlayer';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriends } from '@/hooks/useFriends';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentMediaItem, MomentPost, MomentVisibility } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';

const EMPTY_POSTS: MomentPost[] = [];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function MeetupMomentsMediaScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { meetupId = 'meetup-1' } = useLocalSearchParams<MeetupRouteParams>();
  const isServerMode = !USE_MOCK_API && UUID_REGEX.test(meetupId);

  const user = useAuthStore((s) => s.user);
  const { friends } = useFriends();
  const meetupMembers = useMeetupStore((s) => s.details[meetupId]?.members);
  const mockPosts = useMomentsMediaStore(
    (s) => s.postsByMeetupId[meetupId] ?? EMPTY_POSTS
  );
  const serverPosts = useMomentsMediaStore(
    (s) => s.serverPostsByMeetupId[meetupId] ?? EMPTY_POSTS
  );
  const capabilities = useMomentsMediaStore((s) => s.capabilities);
  const serverAlbumStatus = useMomentsMediaStore(
    (s) => s.serverAlbumStatusByMeetupId[meetupId] ?? 'idle'
  );
  const serverAlbumError = useMomentsMediaStore(
    (s) => s.serverAlbumErrorByMeetupId[meetupId] ?? null
  );
  const serverHasMore = useMomentsMediaStore(
    (s) => s.serverHasMoreByMeetupId[meetupId] ?? false
  );
  const serverLoadingMore = useMomentsMediaStore(
    (s) => s.serverLoadingMoreByMeetupId[meetupId] ?? false
  );
  const serverLoadMoreError = useMomentsMediaStore(
    (s) => s.serverLoadMoreErrorByMeetupId[meetupId] ?? null
  );
  const serverPublishError = useMomentsMediaStore((s) => s.serverPublishError);
  const draftMedia = useMomentsMediaStore((s) => s.draftMedia);
  const draftCaption = useMomentsMediaStore((s) => s.draftCaption);
  const draftVisibility = useMomentsMediaStore((s) => s.draftVisibility);
  const draftValidationErrorKey = useMomentsMediaStore(
    (s) => s.draftValidationErrorKey
  );
  const isPublishing = useMomentsMediaStore((s) => s.isPublishing);
  const simulationFlags = useMomentsMediaStore((s) => s.simulationFlags);

  const ensureFeedLoaded = useMomentsMediaStore((s) => s.ensureFeedLoaded);
  const refreshFeed = useMomentsMediaStore((s) => s.refreshFeed);
  const loadCapabilities = useMomentsMediaStore((s) => s.loadCapabilities);
  const loadServerAlbum = useMomentsMediaStore((s) => s.loadServerAlbum);
  const loadMoreServerAlbum = useMomentsMediaStore((s) => s.loadMoreServerAlbum);
  const resolveAttachmentUrl = useMomentsMediaStore((s) => s.resolveAttachmentUrl);
  const publishServerDraft = useMomentsMediaStore((s) => s.publishServerDraft);
  const toggleServerLike = useMomentsMediaStore((s) => s.toggleServerLike);
  const changeServerAudience = useMomentsMediaStore((s) => s.changeServerAudience);
  const setPostVisibility = useMomentsMediaStore((s) => s.setPostVisibility);
  const addDraftAssets = useMomentsMediaStore((s) => s.addDraftAssets);
  const addSampleMixedDraft = useMomentsMediaStore((s) => s.addSampleMixedDraft);
  const removeDraftAsset = useMomentsMediaStore((s) => s.removeDraftAsset);
  const clearDraftValidationError = useMomentsMediaStore(
    (s) => s.clearDraftValidationError
  );
  const setDraftCaption = useMomentsMediaStore((s) => s.setDraftCaption);
  const setDraftVisibility = useMomentsMediaStore((s) => s.setDraftVisibility);
  const setSimulationFlag = useMomentsMediaStore((s) => s.setSimulationFlag);
  const publishDraft = useMomentsMediaStore((s) => s.publishDraft);
  const retryDraftMedia = useMomentsMediaStore((s) => s.retryDraftMedia);
  const retryPostMedia = useMomentsMediaStore((s) => s.retryPostMedia);
  const markPostMediaReady = useMomentsMediaStore((s) => s.markPostMediaReady);
  const togglePlaybackError = useMomentsMediaStore((s) => s.togglePlaybackError);
  const toggleLike = useMomentsMediaStore((s) => s.toggleLike);

  const [mockInitialLoading, setMockInitialLoading] = useState(!isServerMode);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const [selectedAuthorIds, setSelectedAuthorIds] = useState<string[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<{
    postId: string;
    media: MomentMediaItem;
  } | null>(null);
  const [viewerPhotoError, setViewerPhotoError] = useState(false);

  const posts = isServerMode ? serverPosts : mockPosts;

  const {
    visibleItems: mockVisiblePosts,
    hasMore: mockHasMorePosts,
    isLoadingMore: mockIsLoadingMorePosts,
    loadMore: mockLoadMorePosts,
    reset: resetMockPostsPagination,
  } = useClientPagination(mockPosts, {
    initialCount: 3,
    pageSize: 2,
    delayMs: 250,
    resetKey: meetupId,
  });

  const visiblePosts = isServerMode ? serverPosts : mockVisiblePosts;
  const hasMorePosts = isServerMode ? serverHasMore : mockHasMorePosts;
  const isLoadingMorePosts = isServerMode ? serverLoadingMore : mockIsLoadingMorePosts;

  useEffect(() => {
    if (isServerMode) {
      void loadCapabilities(true);
      void loadServerAlbum(meetupId);
      return;
    }
    ensureFeedLoaded(meetupId);
    const timer = setTimeout(() => setMockInitialLoading(false), 320);
    return () => clearTimeout(timer);
  }, [isServerMode, meetupId, loadCapabilities, loadServerAlbum, ensureFeedLoaded]);

  const handleLoadMore = useCallback(() => {
    if (isServerMode) {
      void loadMoreServerAlbum(meetupId);
    } else {
      mockLoadMorePosts();
    }
  }, [isServerMode, meetupId, loadMoreServerAlbum, mockLoadMorePosts]);

  const handleRefresh = useSinglePress(async () => {
    setIsRefreshing(true);
    if (isServerMode) {
      await Promise.all([loadCapabilities(true), loadServerAlbum(meetupId)]);
    } else {
      await refreshFeed(meetupId);
      resetMockPostsPagination();
    }
    setIsRefreshing(false);
  }, 600);

  const handleAddAssets = useCallback(
    (items: MomentMediaItem[]) =>
      addDraftAssets(items, { respectCapabilities: isServerMode }),
    [addDraftAssets, isServerMode]
  );

  const handlePublish = useSinglePress(async () => {
    if (isServerMode) {
      const res = await publishServerDraft(meetupId);
      if (res.ok) {
        toast.show(t('moments.toast.published'), { tone: 'success' });
      } else if (res.error) {
        toast.show(getApiErrorText(t, res.error).description, { tone: 'warning' });
      }
      return;
    }

    const res = await publishDraft(meetupId, {
      id: user?.id ?? 'me',
      name: user?.name ?? t('fe2.common.you'),
      avatarUrl: user?.avatarUrl,
    });

    if (res.partialFailed) {
      toast.show(t('moments.toast.partial_failed'), { tone: 'warning' });
      return;
    }
    if (res.ok) {
      toast.show(t('moments.toast.published'), { tone: 'success' });
    }
  }, 500);

  const handleRetryDraft = useCallback(
    (mediaId: string) => {
      if (isServerMode) {
        void handlePublish();
        return;
      }
      void retryDraftMedia(mediaId);
    },
    [isServerMode, handlePublish, retryDraftMedia]
  );

  const handleToggleLike = useSinglePress(
    (postId: string) => {
      if (isServerMode) {
        void toggleServerLike(meetupId, postId);
        return;
      }
      toggleLike(meetupId, postId);
    },
    250
  );

  const handleRetryPostMedia = useCallback(
    (postId: string, mediaId: string) => {
      if (isServerMode) {
        void resolveAttachmentUrl(mediaId, true);
        return;
      }
      void retryPostMedia(meetupId, postId, mediaId);
    },
    [isServerMode, meetupId, resolveAttachmentUrl, retryPostMedia]
  );

  const handleMarkReadyMedia = useCallback(
    (postId: string, mediaId: string) => {
      markPostMediaReady(meetupId, postId, mediaId);
      toast.show(t('moments.toast.processing_done'), { tone: 'success' });
    },
    [meetupId, markPostMediaReady, toast, t]
  );

  const handleTogglePlaybackError = useCallback(
    (postId: string, mediaId: string) => {
      togglePlaybackError(meetupId, postId, mediaId);
    },
    [meetupId, togglePlaybackError]
  );

  const handleOpenMedia = useSinglePress((post: MomentPost, media: MomentMediaItem) => {
    setViewerPhotoError(false);
    setViewerTarget({ postId: post.id, media });
  }, 350);

  const openComments = useSinglePress(
    (post: MomentPost) => router.push(routes.momentPost(post.id)),
    500
  );

  const handleToggleAudience = useSinglePress(async (post: MomentPost) => {
    const nextVisibility: MomentVisibility =
      post.visibility === 'meetup_and_friends' ? 'meetup_only' : 'meetup_and_friends';
    if (!isServerMode) {
      setPostVisibility(meetupId, post.id, nextVisibility);
      toast.show(t('moments.post.audience_updated_toast'), { tone: 'success' });
      return;
    }
    const res = await changeServerAudience(post.id, nextVisibility);
    if (res.ok) {
      toast.show(t('moments.post.audience_updated_toast'), { tone: 'success' });
    } else if (res.error) {
      toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
    }
  }, 450);

  const handleCloseViewer = useCallback(() => {
    setViewerPhotoError(false);
    setViewerTarget(null);
  }, []);

  const viewerLiveMedia = viewerTarget
    ? (() => {
        const found = posts
          .find((p) => p.id === viewerTarget.postId)
          ?.media.find((m) => m.id === viewerTarget.media.id);
        if (!found) return viewerTarget.media;
        return {
          ...found,
          uri: found.uri || viewerTarget.media.uri,
        };
      })()
    : null;

  useEffect(() => {
    if (
      !isServerMode ||
      !viewerLiveMedia ||
      viewerLiveMedia.kind !== 'image' ||
      viewerLiveMedia.uri ||
      !viewerLiveMedia.attachmentId
    ) {
      return;
    }
    let active = true;
    void resolveAttachmentUrl(viewerLiveMedia.attachmentId, false).then((url) => {
      if (active && !url) setViewerPhotoError(true);
    });
    return () => {
      active = false;
    };
  }, [isServerMode, viewerLiveMedia, resolveAttachmentUrl]);

  const isInitialLoading = isServerMode
    ? (serverAlbumStatus === 'idle' || serverAlbumStatus === 'loading') && serverPosts.length === 0
    : mockInitialLoading;
  const isServerBlockedError =
    isServerMode && serverAlbumStatus === 'error' && serverPosts.length === 0;
  const serverAlbumErrorText = useMemo(
    () => (serverAlbumError ? getApiErrorText(t, serverAlbumError) : null),
    [serverAlbumError, t]
  );
  const serverLoadMoreErrorText = useMemo(
    () => (serverLoadMoreError ? getApiErrorText(t, serverLoadMoreError) : null),
    [serverLoadMoreError, t]
  );
  const serverPublishErrorText = useMemo(
    () => (serverPublishError ? getApiErrorText(t, serverPublishError) : null),
    [serverPublishError, t]
  );

  const visibilityOptions: { key: MomentVisibility; label: string; icon: typeof Lock }[] = [
    { key: 'meetup_only', label: t('moments.visibility.meetup_only'), icon: Lock },
    { key: 'meetup_and_friends', label: t('moments.visibility.meetup_and_friends'), icon: Globe2 },
  ];

  const filterAuthors = useMemo(() => {
    const memberIds = new Set(
      (meetupMembers ?? [])
        .filter((m) => m.status === 'accepted')
        .map((m) => m.userId.toLowerCase())
    );
    const extras: MomentFilterAuthor[] = [];
    if (user?.id && (memberIds.size === 0 || memberIds.has(user.id.toLowerCase()))) {
      extras.push({ id: user.id, name: user.name, avatarUrl: user.avatarUrl });
    }
    for (const friend of friends) {
      if (memberIds.has(friend.user.id.toLowerCase())) {
        extras.push({
          id: friend.user.id,
          name: friend.user.name,
          avatarUrl: friend.user.avatarUrl,
        });
      }
    }
    return buildMomentFilterAuthors(posts, extras);
  }, [posts, meetupMembers, user, friends]);

  const filteredPosts = useMemo(
    () => filterPostsByAuthorIds(visiblePosts, selectedAuthorIds),
    [visiblePosts, selectedAuthorIds]
  );

  const headerElement = (
    <View style={styles.headerContainer}>
      <InlineAlert
        tone="info"
        icon={Clapperboard}
        title={t('moments.header.banner_title')}
        message={t('moments.header.banner_desc')}
      />

      {/* Locket-style Composer Card */}
      <Card style={styles.composerCard}>
        <Text style={[styles.sectionTitle, { color: colors.text }]} accessibilityRole="header">
          {t('moments.composer.title')}
        </Text>

        <MixedMediaPicker
          items={draftMedia}
          validationErrorKey={draftValidationErrorKey}
          disabled={isPublishing}
          capabilities={isServerMode ? capabilities : undefined}
          showSampleButton={!isServerMode}
          onAddAssets={handleAddAssets}
          onAddSampleMixed={!isServerMode ? addSampleMixedDraft : undefined}
          onRemoveAsset={removeDraftAsset}
          onClearValidationError={clearDraftValidationError}
        />

        <TextInput
          value={draftCaption}
          onChangeText={setDraftCaption}
          placeholder={t('moments.composer.caption_placeholder')}
          placeholderTextColor={colors.placeholder}
          editable={!isPublishing}
          multiline
          maxLength={isServerMode ? 2000 : 240}
          style={[
            styles.captionInput,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />

        {/* Audience Toggle — defaults to meetup_only */}
        <View style={styles.visibilitySection}>
          <Text style={[styles.subLabel, { color: colors.subtext }]}>
            {t('moments.visibility.label')}
          </Text>
          <View style={styles.visibilityRow}>
            {visibilityOptions.map((opt) => {
              const Icon = opt.icon;
              const selected = draftVisibility === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  disabled={isPublishing}
                  style={[
                    styles.visChip,
                    {
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primaryLight : colors.surfaceAlt,
                    },
                  ]}
                  onPress={() => setDraftVisibility(opt.key)}
                >
                  <Icon
                    size={13}
                    color={selected ? colors.primary : colors.subtext}
                  />
                  <Text
                    style={[
                      styles.visChipText,
                      { color: selected ? colors.primary : colors.text },
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <MediaUploadProgressList items={draftMedia} onRetryItem={handleRetryDraft} />

        {isServerMode && serverPublishError && serverPublishErrorText && (
          <View style={styles.publishErrorBox}>
            <InlineAlert
              tone="danger"
              title={serverPublishErrorText.title}
              message={serverPublishErrorText.description}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              label={t('moments.composer.retry_publish_btn')}
              disabled={isPublishing}
              onPress={handlePublish}
            />
          </View>
        )}

        <Button
          label={
            isPublishing
              ? t('moments.composer.publishing_btn')
              : t('moments.composer.publish_btn')
          }
          icon={Send}
          fullWidth
          loading={isPublishing}
          disabled={
            isPublishing ||
            (draftMedia.length === 0 && (!isServerMode || !draftCaption.trim()))
          }
          onPress={handlePublish}
          testID="moments-publish-btn"
        />

        {/* Prototype State Simulation Toggles (only in dev + mock mode) */}
        {!isServerMode && __DEV__ && USE_MOCK_API && (
          <>
            <TouchableOpacity
              style={[styles.simToggle, { borderTopColor: colors.divider }]}
              onPress={() => setSimOpen((v) => !v)}
            >
              <View style={styles.simToggleLeft}>
                <Sliders size={14} color={colors.subtext} />
                <Text style={[styles.simToggleText, { color: colors.subtext }]}>
                  {t('moments.tester.toggle_label')}
                </Text>
              </View>
              {simOpen ? (
                <ChevronUp size={15} color={colors.subtext} />
              ) : (
                <ChevronDown size={15} color={colors.subtext} />
              )}
            </TouchableOpacity>

            {simOpen && (
              <View style={[styles.simPanel, { backgroundColor: colors.surfaceAlt }]}>
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>
                    {t('moments.tester.sim_partial_failure')}
                  </Text>
                  <Switch
                    value={simulationFlags.simulatePartialFailure}
                    onValueChange={(v) => setSimulationFlag('simulatePartialFailure', v)}
                    trackColor={{ false: colors.border, true: colors.danger }}
                  />
                </View>
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>
                    {t('moments.tester.sim_processing')}
                  </Text>
                  <Switch
                    value={simulationFlags.simulateBackendProcessing}
                    onValueChange={(v) => setSimulationFlag('simulateBackendProcessing', v)}
                    trackColor={{ false: colors.border, true: colors.warning }}
                  />
                </View>
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>
                    {t('moments.tester.sim_playback_error')}
                  </Text>
                  <Switch
                    value={simulationFlags.simulatePlaybackError}
                    onValueChange={(v) => setSimulationFlag('simulatePlaybackError', v)}
                    trackColor={{ false: colors.border, true: colors.danger }}
                  />
                </View>
              </View>
            )}
          </>
        )}
      </Card>

      {isServerMode && serverAlbumError && serverPosts.length > 0 && serverAlbumErrorText && (
        <InlineAlert
          tone="warning"
          title={serverAlbumErrorText.title}
          message={serverAlbumErrorText.description}
        />
      )}

      <Text style={[styles.feedHeading, { color: colors.text }]} accessibilityRole="header">
        {t('moments.feed.title', { count: selectedAuthorIds.length > 0 ? filteredPosts.length : posts.length })}
      </Text>

      <MomentAuthorFilterBar
        authors={filterAuthors}
        selectedIds={selectedAuthorIds}
        buttonLabel={t('moments.filter.btn_members')}
        onOpenModal={() => setFilterModalOpen(true)}
        onRemoveAuthor={(id) =>
          setSelectedAuthorIds((prev) => prev.filter((x) => x.toLowerCase() !== id.toLowerCase()))
        }
        onClear={() => setSelectedAuthorIds([])}
      />
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {isInitialLoading ? (
        <View style={styles.skeletonContainer}>
          <SkeletonBox width="100%" height={76} borderRadius={14} />
          <View style={[styles.skeletonCard, { backgroundColor: colors.surface }]}>
            <SkeletonBox width={140} height={18} borderRadius={6} />
            <SkeletonBox width="100%" height={42} borderRadius={10} />
            <SkeletonBox width="100%" height={70} borderRadius={10} />
          </View>
          <View style={[styles.skeletonCard, { backgroundColor: colors.surface }]}>
            <SkeletonBox width={120} height={16} borderRadius={6} />
            <SkeletonBox width="100%" height={260} borderRadius={20} />
          </View>
        </View>
      ) : isServerBlockedError ? (
        serverAlbumError?.status === 403 ? (
          <EmptyState
            icon={Lock}
            title={t('moments.album.unavailable_state_title')}
            description={t('moments.album.unavailable_state_desc')}
            actionLabel={t('common.back')}
            onAction={() => router.back()}
          />
        ) : (
          <ErrorState
            error={serverAlbumError ?? undefined}
            title={serverAlbumErrorText?.title}
            message={serverAlbumErrorText?.description}
            onRetry={handleRefresh}
          />
        )
      ) : (
        <FlatList
          data={filteredPosts}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={headerElement}
          renderItem={({ item }) => {
            const isMine = Boolean(
              user?.id && item.authorId && item.authorId.toLowerCase() === user.id.toLowerCase()
            );
            return (
              <MomentPostCard
                post={item}
                onToggleLike={handleToggleLike}
                onRetryMedia={handleRetryPostMedia}
                onMarkReadyMedia={!isServerMode ? handleMarkReadyMedia : undefined}
                onTogglePlaybackError={!isServerMode ? handleTogglePlaybackError : undefined}
                onOpenMedia={handleOpenMedia}
                onPressComments={openComments}
                onShare={
                  item.visibility === 'meetup_and_friends'
                    ? (p) => shareMomentPost(t, p)
                    : undefined
                }
                onDelete={isMine ? setPendingDelete : undefined}
                onToggleAudience={isMine ? handleToggleAudience : undefined}
                onResolveMediaUrl={isServerMode ? resolveAttachmentUrl : undefined}
              />
            );
          }}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.35}
          ListFooterComponent={
            <PaginationFooter
              mode="infinite"
              hasMore={hasMorePosts}
              isLoadingMore={isLoadingMorePosts}
              onLoadMore={handleLoadMore}
              itemCount={filteredPosts.length}
              totalCount={
                isServerMode || selectedAuthorIds.length > 0 ? undefined : posts.length
              }
              errorMessage={serverLoadMoreErrorText?.description ?? null}
              loadingLabel={t('moments.feed.loading_more')}
              endLabel={t('moments.feed.all_loaded', { count: posts.length })}
              loadingSkeleton={
                <View style={[styles.skeletonCard, { backgroundColor: colors.surface, marginTop: spacing.xs }]}>
                  <SkeletonBox width={130} height={14} borderRadius={6} />
                  <SkeletonBox width="100%" height={140} borderRadius={14} />
                </View>
              }
            />
          }
          ListEmptyComponent={
            selectedAuthorIds.length > 0 ? (
              <EmptyState
                icon={Users}
                title={t('moments.filter.empty_title')}
                description={t('moments.filter.empty_desc')}
                actionLabel={t('moments.filter.clear_btn')}
                onAction={() => setSelectedAuthorIds([])}
              />
            ) : (
              <EmptyState
                icon={Clapperboard}
                title={t('moments.feed.empty_title')}
                description={t('moments.feed.empty_desc')}
              />
            )
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: spacing.xxl + insets.bottom },
          ]}
          ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
        />
      )}

      {/* Fullscreen Media Viewer Modal */}
      <Modal
        visible={viewerTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={handleCloseViewer}
        statusBarTranslucent
      >
        <View style={styles.viewerBackdrop}>
          <View style={[styles.viewerHeader, { paddingTop: insets.top + spacing.sm }]}>
            <Text style={styles.viewerTitle} numberOfLines={1}>
              {viewerLiveMedia?.fileName ?? ''}
            </Text>
            <TouchableOpacity
              style={styles.viewerCloseBtn}
              onPress={handleCloseViewer}
              accessibilityLabel={t('common.close')}
            >
              <X size={22} color="#ffffff" />
            </TouchableOpacity>
          </View>

          <View style={styles.viewerBody}>
            {viewerTarget && viewerLiveMedia ? (
              viewerLiveMedia.kind === 'video' ? (
                <MomentVideoPlayer
                  media={viewerLiveMedia}
                  autoPlay
                  isActive
                  aspectRatio={1}
                  borderRadius={radius.xl}
                  onResolveUrl={isServerMode ? resolveAttachmentUrl : undefined}
                  onRetry={() =>
                    handleRetryPostMedia(viewerTarget.postId, viewerLiveMedia.id)
                  }
                />
              ) : viewerLiveMedia.uri && !viewerPhotoError ? (
                <Image
                  source={{ uri: viewerLiveMedia.uri }}
                  style={styles.viewerImage}
                  contentFit="contain"
                  onError={() => setViewerPhotoError(true)}
                />
              ) : viewerPhotoError ? (
                <View style={styles.viewerFallback}>
                  <Text style={styles.viewerFallbackText}>
                    {t('moments.card.photo_load_error')}
                  </Text>
                  {isServerMode && viewerLiveMedia.attachmentId && (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={RefreshCw}
                      label={t('common.retry')}
                      onPress={async () => {
                        if (!viewerLiveMedia.attachmentId) return;
                        setViewerPhotoError(false);
                        const url = await resolveAttachmentUrl(
                          viewerLiveMedia.attachmentId,
                          true
                        );
                        if (!url) setViewerPhotoError(true);
                      }}
                    />
                  )}
                </View>
              ) : (
                <View style={styles.viewerFallback}>
                  <ActivityIndicator size="large" color="#ffffff" />
                </View>
              )
            ) : null}
          </View>
        </View>
      </Modal>

      <MomentDeleteDialog post={pendingDelete} onClose={() => setPendingDelete(null)} />

      <MomentAuthorFilterModal
        visible={filterModalOpen}
        title={t('moments.filter.modal_title_members')}
        authors={filterAuthors}
        selectedIds={selectedAuthorIds}
        onApply={(nextIds) => {
          setSelectedAuthorIds(nextIds);
          setFilterModalOpen(false);
        }}
        onClose={() => setFilterModalOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  skeletonContainer: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  skeletonCard: {
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  listContent: {
    padding: spacing.lg,
  },
  headerContainer: {
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  composerCard: {
    padding: spacing.md,
    gap: spacing.md,
  },
  sectionTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
  },
  captionInput: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: fontSize.md,
    minHeight: 68,
    textAlignVertical: 'top',
  },
  visibilitySection: {
    gap: spacing.xs,
  },
  subLabel: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  visibilityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  visChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    minHeight: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  visChipText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  simToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.xs,
    minHeight: 36,
  },
  simToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  simToggleText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  simPanel: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 36,
  },
  switchLabel: {
    fontSize: fontSize.sm,
    flex: 1,
    paddingRight: spacing.sm,
  },
  feedHeading: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
    marginTop: spacing.xs,
  },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  viewerTitle: {
    color: '#ffffff',
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
    flex: 1,
  },
  viewerCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBody: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  viewerImage: {
    width: '100%',
    height: '80%',
  },
  publishErrorBox: {
    gap: spacing.xs,
  },
  viewerFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  viewerFallbackText: {
    color: '#ffffff',
    fontSize: fontSize.md,
    textAlign: 'center',
  },
});

