import { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Image,
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FileText, Lock, MapPin, MessageCircle, Paperclip, Send, Sparkles, X } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { setActiveChatTarget } from '@/utils/chatForegroundTracker';
import {
  ChatAttachmentItem,
  ChatBubble,
  ChatMessage,
  MessageStatus,
} from '@/components/meetup/ChatBubble';
import { ChatAttachmentSheet } from '@/components/meetup/ChatAttachmentSheet';
import { ChatMessageActionSheet } from '@/components/meetup/ChatMessageActionSheet';
import { InlineAlert } from '@/components/common/InlineAlert';
import { PaginationHeader } from '@/components/common/PaginationHeader';
import { EmptyState, ErrorState } from '@/components/common/StateViews';
import { ChatSkeleton } from '@/components/common/Skeleton';
import { useCursorList } from '@/hooks/useCursorList';
import { useFriends } from '@/hooks/useFriends';
import { useSocket } from '@/hooks/useSocket';
import { useSinglePress } from '@/hooks/useSinglePress';
import { getApiErrorText, normalizeApiError } from '@/utils/apiError';
import { getChatAttachmentRejectFeedbackKey } from '@/utils/chatAttachmentValidator';
import {
  chatService,
  formatChatLocationText,
  mapApiChatMessageToUi,
  mergeChronologicalMessages,
  toUploadFilesFromAttachments,
} from '@/services/chatService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { generateUuidV4 } from '@/utils/uuid';
import { routes } from '@/constants/routes';
import {
  selectComputedRecommendations,
  useRecommendationStore,
} from '@/store/useRecommendationStore';
import {
  captureChatPhoto,
  getCurrentChatLocation,
  pickChatDocuments,
  pickChatImagesFromLibrary,
} from '@/services/chatMediaService';

const normalizeId = (value?: string | null) => (value ?? '').trim().toLowerCase();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MAX_ATTACHMENTS_PER_MESSAGE = 5;
const PAGE_LIMIT = 50;

export default function ChatScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { meetupId = 'meetup-1' } = useLocalSearchParams<{ meetupId: string }>();

  const normalizedMeetupId = normalizeId(meetupId);
  const currentUserId = useAuthStore((s) => s.user?.id ?? 'u1');
  const currentUserAvatarUrl = useAuthStore((s) => s.user?.avatarUrl ?? null);
  const normalizedCurrentUserId = normalizeId(currentUserId);
  const { friends } = useFriends();
  const friendsById = useMemo(
    () => new Map(friends.map((f) => [normalizeId(f.user.id), f.user])),
    [friends]
  );
  const storeState = useRecommendationStore();
  const meetupDetail = useMeetupStore((s) =>
    Object.values(s.details).find((d) => normalizeId(d.id) === normalizedMeetupId)
  );
  const meetupSummary = useMeetupStore((s) =>
    s.meetups.find((m) => normalizeId(m.id) === normalizedMeetupId)
  );
  useEffect(() => {
    if (!meetupDetail && UUID_REGEX.test(meetupId)) {
      void useMeetupStore.getState().refreshDetail(meetupId);
    }
  }, [meetupDetail, meetupId]);
  const placeSelectionMode =
    meetupDetail?.placeSelectionMode ?? meetupSummary?.placeSelectionMode;
  const isDirectMeetup = placeSelectionMode === 'DIRECT';
  const showRecommendationsBtn =
    placeSelectionMode === 'RECOMMENDATION' ||
    (!placeSelectionMode && !UUID_REGEX.test(meetupId));
  const selfLeft = useMeetupMembershipStore((s) =>
    s.selfLeftMeetupIds.some((id) => normalizeId(id) === normalizedMeetupId)
  );
  const [forbiddenMeetupId, setForbiddenMeetupId] = useState<string | null>(null);
  const myMeetupMemberStatus = useMemo(() => {
    if (!meetupDetail) return undefined;
    return meetupDetail.members.find((m) => normalizeId(m.userId) === normalizedCurrentUserId)
      ?.status;
  }, [meetupDetail, normalizedCurrentUserId]);
  const isMemberLeft =
    selfLeft || myMeetupMemberStatus === 'left' || myMeetupMemberStatus === 'declined';
  const isMeetupClosed = meetupDetail?.status === 'cancelled';
  const isChatReadOnly =
    forbiddenMeetupId === normalizedMeetupId || isMemberLeft || isMeetupClosed;
  const { places } = useMemo(
    () => selectComputedRecommendations(storeState),
    [storeState]
  );

  const pinnedPlace = useMemo(() => {
    if (
      isDirectMeetup ||
      normalizeId(storeState.activeMeetupId) !== normalizedMeetupId ||
      !storeState.hasServerData
    ) {
      return undefined;
    }
    if (storeState.finalizedCandidateKey) {
      return (
        places.find((p) => p.canonicalCandidateKey === storeState.finalizedCandidateKey) ??
        places[0]
      );
    }
    return places[0];
  }, [
    isDirectMeetup,
    places,
    storeState.activeMeetupId,
    storeState.hasServerData,
    storeState.finalizedCandidateKey,
    normalizedMeetupId,
  ]);

  const currentUserName = t('fe2.common.you');
  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachmentItem[]>([]);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [actionMessage, setActionMessage] = useState<ChatMessage | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const userHasScrolledRef = useRef(false);
  const nearTopTriggeredRef = useRef(false);
  const didInitialScrollRef = useRef(false);
  const { status: socketStatus, on, off, joinMeetup } = useSocket();

  const resolveSenderProfile = useCallback(
    (senderId: string) => {
      const targetId = normalizeId(senderId);
      if (targetId === normalizedCurrentUserId) {
        return { name: currentUserName, avatarUrl: currentUserAvatarUrl };
      }
      const friendMatch = friendsById.get(targetId);
      if (friendMatch) {
        return { name: friendMatch.name, avatarUrl: friendMatch.avatarUrl ?? null };
      }
      return { name: `#${senderId.slice(0, 6)}`, avatarUrl: null };
    },
    [normalizedCurrentUserId, currentUserName, currentUserAvatarUrl, friendsById]
  );

  const resolveSenderName = useCallback(
    (senderId: string) => resolveSenderProfile(senderId).name,
    [resolveSenderProfile]
  );

  const {
    items: messages,
    setItems: setMessages,
    isInitialLoading: isLoading,
    isRefreshing,
    isLoadingMore,
    hasMore,
    initialError,
    loadMoreError,
    loadMore,
    refresh,
    refreshLatest,
    retryInitial,
  } = useCursorList<ChatMessage, { before: string; beforeId: string }>({
    scopeKey: meetupId,
    pageSize: PAGE_LIMIT,
    fetchPage: async (cursor, limit) => {
      const rows = await chatService.listMeetupMessages(
        meetupId,
        cursor ? { before: cursor.before, beforeId: cursor.beforeId, limit } : { limit }
      );
      return rows.map((row) => mapApiChatMessageToUi(row, currentUserId, resolveSenderName));
    },
    getNextCursor: (items) => {
      const oldest = items.find((m) => m.status === 'sent');
      if (!oldest) return null;
      return {
        before: oldest.timestamp.toISOString(),
        beforeId: oldest.id,
      };
    },
    mergeItems: (existing, incoming, direction) =>
      direction === 'older'
        ? mergeChronologicalMessages(incoming, existing)
        : mergeChronologicalMessages(existing, incoming),
    normalizeError: normalizeApiError,
  });

  useEffect(() => {
    userHasScrolledRef.current = false;
    nearTopTriggeredRef.current = false;
    didInitialScrollRef.current = false;
  }, [meetupId]);

  useEffect(() => {
    if (!isLoading && messages.length > 0 && !didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      initialScrollTimerRef.current = setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: false });
      }, 60);
    }
  }, [isLoading, messages.length]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (initialScrollTimerRef.current) clearTimeout(initialScrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (socketStatus === 'connected') {
      joinMeetup(meetupId);
    }
  }, [socketStatus, meetupId, joinMeetup]);

  useFocusEffect(
    useCallback(() => {
      setActiveChatTarget({
        type: 'meetup',
        meetupId,
        refreshLatest: () => {
          void refreshLatest();
        },
      });
      return () => {
        setActiveChatTarget(null);
      };
    }, [meetupId, refreshLatest])
  );

  useEffect(() => {
    const handleChatEvent = (payload: { meetupId?: string }) => {
      if (payload?.meetupId && normalizeId(payload.meetupId) !== normalizedMeetupId) return;
      void refreshLatest();
    };
    const handleMembershipEvent = (payload: {
      meetupId?: string;
      userId?: string;
      membershipStatus?: string;
      status?: string;
      action?: string;
      changeType?: string;
    }) => {
      if (payload?.meetupId && normalizeId(payload.meetupId) !== normalizedMeetupId) return;
      const nextStatus = (
        payload?.membershipStatus ??
        payload?.status ??
        payload?.action ??
        payload?.changeType
      )?.toLowerCase();
      if (
        payload?.userId &&
        normalizeId(payload.userId) === normalizedCurrentUserId &&
        (nextStatus === 'left' || nextStatus === 'declined')
      ) {
        useMeetupMembershipStore.getState().markSelfLeftMeetup(meetupId);
        setForbiddenMeetupId(normalizedMeetupId);
      }
    };
    const handleCancelledEvent = (payload: { meetupId?: string }) => {
      if (payload?.meetupId && normalizeId(payload.meetupId) !== normalizedMeetupId) return;
      setForbiddenMeetupId(normalizedMeetupId);
    };
    on('meetup:chat-message', handleChatEvent);
    on('MeetupChatMessageCreated.v1', handleChatEvent);
    on('MeetupMemberChanged', handleMembershipEvent);
    on('MeetupMemberChanged.v1', handleMembershipEvent);
    on('MeetupCancelled.v1', handleCancelledEvent);
    return () => {
      off('meetup:chat-message');
      off('MeetupChatMessageCreated.v1');
      off('MeetupMemberChanged');
      off('MeetupMemberChanged.v1');
      off('MeetupCancelled.v1');
    };
  }, [on, off, socketStatus, meetupId, normalizedMeetupId, normalizedCurrentUserId, refreshLatest]);

  const showFeedback = (msg: string) => {
    setFeedbackBanner(msg);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => setFeedbackBanner(null), 3500);
  };

  const handleLoadOlder = useSinglePress(() => loadMore(), 400);

  const handleRefresh = useSinglePress(() => refresh(), 700);

  const handleRetryInitial = useSinglePress(() => retryInitial(), 600);

  const handleScrollBeginDrag = useCallback(() => {
    userHasScrolledRef.current = true;
  }, []);

  const handleListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      if (y > 160) {
        nearTopTriggeredRef.current = false;
        return;
      }
      if (
        userHasScrolledRef.current &&
        y <= 80 &&
        !nearTopTriggeredRef.current &&
        hasMore &&
        !isLoadingMore &&
        !isRefreshing &&
        !loadMoreError
      ) {
        nearTopTriggeredRef.current = true;
        void loadMore();
      }
    },
    [hasMore, isLoadingMore, isRefreshing, loadMoreError, loadMore]
  );

  const handleOpenRecommendations = useSinglePress(() => {
    router.push(routes.meetupRecommendations(meetupId));
  }, 600);

  const visiblePendingAttachments = isChatReadOnly ? [] : pendingAttachments;

  const handleOpenAttachmentSheet = useSinglePress(() => {
    if (isChatReadOnly) return;
    if (visiblePendingAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE) {
      showFeedback(t('fe2.chat.attachment_limit_reached'));
      return;
    }
    setSheetVisible(true);
  }, 350);

  const appendPickedAttachments = (items: ChatAttachmentItem[]) => {
    setPendingAttachments((prev) => {
      const remaining = MAX_ATTACHMENTS_PER_MESSAGE - prev.length;
      if (items.length > remaining) {
        showFeedback(t('fe2.chat.attachment_limit_reached'));
      }
      return [...prev, ...items.slice(0, Math.max(0, remaining))];
    });
  };

  const existingTotalBytes = pendingAttachments.reduce((sum, item) => sum + (item.bytes || 0), 0);

  const handlePickLibrary = async () => {
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - pendingAttachments.length;
    if (remaining <= 0) {
      showFeedback(t('fe2.chat.attachment_limit_reached'));
      return;
    }
    const res = await pickChatImagesFromLibrary(remaining, existingTotalBytes);
    if (res.status === 'picked') {
      appendPickedAttachments(res.items);
      if (res.rejectedReason) showFeedback(t(getChatAttachmentRejectFeedbackKey(res.rejectedReason)));
    } else if (res.status === 'rejected') {
      showFeedback(t(getChatAttachmentRejectFeedbackKey(res.reason)));
    } else if (res.status === 'denied') {
      showFeedback(t('fe2.chat.permission_media_denied'));
    }
  };

  const handleTakePhoto = async () => {
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - pendingAttachments.length;
    if (remaining <= 0) {
      showFeedback(t('fe2.chat.attachment_limit_reached'));
      return;
    }
    const res = await captureChatPhoto(existingTotalBytes);
    if (res.status === 'picked') appendPickedAttachments(res.items);
    else if (res.status === 'rejected') showFeedback(t(getChatAttachmentRejectFeedbackKey(res.reason)));
    else if (res.status === 'denied') showFeedback(t('fe2.chat.permission_media_denied'));
  };

  const handlePickDocument = async () => {
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - pendingAttachments.length;
    if (remaining <= 0) {
      showFeedback(t('fe2.chat.attachment_limit_reached'));
      return;
    }
    const res = await pickChatDocuments(remaining, existingTotalBytes);
    if (res.status === 'picked') {
      appendPickedAttachments(res.items);
      if (res.rejectedReason) showFeedback(t(getChatAttachmentRejectFeedbackKey(res.rejectedReason)));
    } else if (res.status === 'rejected') {
      showFeedback(t(getChatAttachmentRejectFeedbackKey(res.reason)));
    }
  };

  const handleRemovePendingAttachment = (attId: string) => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== attId));
  };

  const canSend =
    !isChatReadOnly && (inputText.trim().length > 0 || visiblePendingAttachments.length > 0);

  const sendOptimisticMessage = async (newMsg: ChatMessage, outboundText?: string) => {
    const clientMessageId = newMsg.clientMessageId || newMsg.id;
    try {
      const serverMsg = await chatService.sendMeetupMessage(meetupId, {
        clientMessageId,
        text: outboundText !== undefined ? outboundText : newMsg.text || undefined,
        files: toUploadFilesFromAttachments(newMsg.attachments),
      });
      const mapped = mapApiChatMessageToUi(serverMsg, currentUserId, resolveSenderName);
      setMessages((prev) =>
        mergeChronologicalMessages(
          prev.filter((m) => m.id !== newMsg.id && m.clientMessageId !== clientMessageId),
          [mapped]
        )
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === newMsg.id || m.clientMessageId === clientMessageId
            ? { ...m, status: 'error' as MessageStatus }
            : m
        )
      );
      const apiErr = normalizeApiError(err);
      if (apiErr.serverCode === 'CHAT_FORBIDDEN' || apiErr.status === 403) {
        setForbiddenMeetupId(normalizedMeetupId);
      }
      showFeedback(getApiErrorText(t, err).description);
    }
  };

  const handleSend = useSinglePress(async () => {
    if (isChatReadOnly) return;
    const text = inputText.trim();
    if (!text && visiblePendingAttachments.length === 0) return;
    const attachmentsToSend =
      visiblePendingAttachments.length > 0 ? [...visiblePendingAttachments] : undefined;
    const clientMessageId = generateUuidV4();
    const newMsg: ChatMessage = {
      id: clientMessageId,
      clientMessageId,
      userId: currentUserId,
      userName: currentUserName,
      text,
      timestamp: new Date(),
      status: 'pending',
      isOwn: true,
      attachments: attachmentsToSend,
    };
    setMessages((prev) => [...prev, newMsg]);
    setInputText('');
    setPendingAttachments([]);
    await sendOptimisticMessage(newMsg);
  }, 450);

  const handleShareLocation = useSinglePress(async () => {
    if (isLocating || isChatReadOnly) return;
    setIsLocating(true);
    try {
      const res = await getCurrentChatLocation();
      if (res.status === 'denied') {
        showFeedback(t('fe2.chat.permission_location_denied'));
        return;
      }
      if (res.status === 'error') {
        showFeedback(t('fe2.chat.location_fetch_error'));
        return;
      }

      const clientMessageId = generateUuidV4();
      const locationText = formatChatLocationText(res.location);
      const newMsg: ChatMessage = {
        id: clientMessageId,
        clientMessageId,
        userId: currentUserId,
        userName: currentUserName,
        text: '',
        timestamp: new Date(),
        status: 'pending',
        isOwn: true,
        location: res.location,
      };
      setMessages((prev) => [...prev, newMsg]);
      await sendOptimisticMessage(newMsg, locationText);
    } finally {
      setIsLocating(false);
    }
  }, 700);

  const handleRetry = useSinglePress(async (messageId: string) => {
    if (isChatReadOnly) return;
    const failedMsg = messages.find((m) => m.id === messageId);
    if (!failedMsg) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, status: 'pending' as MessageStatus } : m))
    );
    const outboundText = failedMsg.location
      ? formatChatLocationText(failedMsg.location)
      : failedMsg.text || undefined;
    await sendOptimisticMessage(failedMsg, outboundText);
  }, 600);

  const initialErrorText = useMemo(
    () => (initialError ? getApiErrorText(t, initialError) : null),
    [initialError, t]
  );

  const loadMoreErrorText = useMemo(
    () => (loadMoreError ? getApiErrorText(t, loadMoreError) : null),
    [loadMoreError, t]
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={90}
    >
      <Stack.Screen
        options={{
          headerRight: showRecommendationsBtn
            ? () => (
                <TouchableOpacity
                  onPress={handleOpenRecommendations}
                  style={{ padding: 6, marginRight: 2 }}
                  accessibilityLabel={t('fe2.recommendation.screen_title')}
                >
                  <Sparkles size={20} color={colors.primary} />
                </TouchableOpacity>
              )
            : undefined,
        }}
      />

      {/* Pinned Meetup Place Bar */}
      {pinnedPlace && (
        <View
          style={[
            styles.pinnedBar,
            { backgroundColor: colors.surface, borderBottomColor: colors.border },
          ]}
        >
          <View style={styles.pinnedInfo}>
            <View style={styles.pinnedLabelRow}>
              <MapPin size={13} color={colors.primary} />
              <Text style={[styles.pinnedLabel, { color: colors.subtext }]}>
                {t('fe2.chat.pinned_place_prefix')}
              </Text>
            </View>
            <Text style={[styles.pinnedName, { color: colors.text }]} numberOfLines={3}>
              {pinnedPlace.name}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.pinnedBtn, { backgroundColor: colors.primaryLight }]}
            onPress={handleOpenRecommendations}
          >
            <Text style={[styles.pinnedBtnText, { color: colors.primary }]}>
              {t('fe2.chat.view_places_btn')}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {isChatReadOnly && (
        <View
          style={[
            styles.readOnlyBanner,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <Lock size={14} color={colors.warning} />
          <Text style={[styles.readOnlyBannerText, { color: colors.warning }]}>
            {isMemberLeft ? t('fe2.chat.former_member_banner') : t('fe2.chat.read_only_banner')}
          </Text>
        </View>
      )}

      {!isChatReadOnly && feedbackBanner && (
        <View
          style={[
            styles.feedbackBanner,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <Text style={[styles.feedbackBannerText, { color: colors.warning }]}>
            {feedbackBanner}
          </Text>
        </View>
      )}

      {isLoading ? (
        <View style={{ flex: 1 }}>
          <ChatSkeleton />
        </View>
      ) : initialError && messages.length === 0 ? (
        <ErrorState
          error={initialError}
          title={initialErrorText?.title}
          message={initialErrorText?.description}
          onRetry={handleRetryInitial}
        />
      ) : (
        <>
          {initialError && initialErrorText && (
            <View style={{ padding: 8 }}>
              <InlineAlert
                tone="danger"
                title={initialErrorText.title}
                message={initialErrorText.description}
              />
            </View>
          )}
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(m) => m.id}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScroll={handleListScroll}
            scrollEventThrottle={100}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={handleRefresh}
                colors={[colors.primary]}
                tintColor={colors.primary}
                progressBackgroundColor={colors.surface}
              />
            }
            ListHeaderComponent={
              messages.length > 0 || hasMore || Boolean(loadMoreError) ? (
                <PaginationHeader
                  hasMore={hasMore}
                  isLoadingMore={isLoadingMore}
                  itemCount={messages.length}
                  onLoadMore={handleLoadOlder}
                  errorMessage={loadMoreErrorText?.description ?? null}
                  loadOlderLabel={t('fe2.chat.load_older_btn')}
                  allLoadedLabel={t('fe2.chat.older_loaded')}
                />
              ) : null
            }
            ListEmptyComponent={
              <EmptyState
                icon={MessageCircle}
                title={t('fe2.chat.empty_title')}
                description={t('fe2.chat.empty_desc')}
              />
            }
            renderItem={({ item, index }) => {
              const prev = index > 0 ? messages[index - 1] : null;
              const isGrouped = Boolean(
                prev &&
                  !item.isOwn &&
                  !prev.isOwn &&
                  normalizeId(prev.userId) === normalizeId(item.userId) &&
                  Math.abs(item.timestamp.getTime() - prev.timestamp.getTime()) <= 5 * 60 * 1000
              );
              const profile = resolveSenderProfile(item.userId);
              return (
                <ChatBubble
                  message={item}
                  displayName={profile.name}
                  avatarUri={profile.avatarUrl}
                  showAvatar={!isGrouped}
                  showSenderName={!isGrouped}
                  onRetry={handleRetry}
                  onLongPress={setActionMessage}
                />
              );
            }}
            contentContainerStyle={styles.list}
          />
        </>
      )}

      {/* Pending Attachments Strip */}
      {visiblePendingAttachments.length > 0 && (
        <View
          style={[
            styles.pendingStrip,
            { backgroundColor: colors.surface, borderTopColor: colors.border },
          ]}
        >
          <View style={styles.pendingHeaderRow}>
            <Text style={[styles.pendingCountText, { color: colors.subtext }]}>
              {t('fe2.chat.pending_attachments_label', {
                count: visiblePendingAttachments.length,
                max: MAX_ATTACHMENTS_PER_MESSAGE,
              })}
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pendingScroll}
          >
            {visiblePendingAttachments.map((att) => (
              <View
                key={att.id}
                style={[
                  styles.pendingChip,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                ]}
              >
                {att.kind === 'image' && att.uri ? (
                  <Image source={{ uri: att.uri }} style={styles.pendingThumb} />
                ) : (
                  <FileText size={14} color={colors.primary} />
                )}
                <Text
                  style={[styles.pendingChipText, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {att.fileName}
                </Text>
                <TouchableOpacity
                  onPress={() => handleRemovePendingAttachment(att.id)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <X size={14} color={colors.danger} />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {/* SafeAreaView (native) cộng vùng thanh điều hướng Android / home indicator iOS vào padding dưới → ô nhập không bị đè */}
      <SafeAreaView edges={['bottom']} style={styles.inputBar}>
        <TouchableOpacity
          style={[
            styles.actionIconBtn,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            isChatReadOnly && styles.actionDisabled,
          ]}
          onPress={handleOpenAttachmentSheet}
          disabled={isChatReadOnly}
          accessibilityLabel={t('fe2.chat.attach_file_btn')}
        >
          <Paperclip size={18} color={colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.actionIconBtn,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            isChatReadOnly && styles.actionDisabled,
          ]}
          onPress={handleShareLocation}
          disabled={isLocating || isChatReadOnly}
          accessibilityLabel={t('fe2.chat.share_location_btn')}
        >
          {isLocating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <MapPin size={18} color={colors.primary} />
          )}
        </TouchableOpacity>

        <TextInput
          style={[styles.input, isChatReadOnly && styles.inputDisabled]}
          placeholder={
            isChatReadOnly
              ? isMemberLeft
                ? t('fe2.chat.former_member_input_locked')
                : t('fe2.chat.read_only_input_locked')
              : t('fe2.chat.input_placeholder')
          }
          placeholderTextColor={colors.placeholder}
          value={inputText}
          onChangeText={setInputText}
          editable={!isChatReadOnly}
          multiline
          maxLength={2000}
        />

        <TouchableOpacity
          style={[styles.sendBtn, (!canSend || isChatReadOnly) && { backgroundColor: colors.border }]}
          onPress={handleSend}
          accessibilityRole="button"
          accessibilityLabel={t('fe2.chat.send_btn')}
          disabled={!canSend || isChatReadOnly}
        >
          <Send size={18} color="#fff" />
        </TouchableOpacity>
      </SafeAreaView>

      <ChatAttachmentSheet
        visible={sheetVisible && !isChatReadOnly}
        onClose={() => setSheetVisible(false)}
        onPickLibrary={handlePickLibrary}
        onTakePhoto={handleTakePhoto}
        onPickDocument={handlePickDocument}
      />

      <ChatMessageActionSheet
        message={actionMessage}
        onClose={() => setActionMessage(null)}
      />
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    pinnedBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      gap: 10,
    },
    pinnedInfo: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    pinnedLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    pinnedLabel: { fontSize: 11, fontWeight: '600' },
    pinnedName: { fontSize: 13, fontWeight: '700', lineHeight: 18 },
    pinnedBtn: {
      flexShrink: 0,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 10,
    },
    pinnedBtnText: { fontSize: 11, fontWeight: '700' },
    readOnlyBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderBottomWidth: 1,
    },
    readOnlyBannerText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 17,
    },
    feedbackBanner: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderBottomWidth: 1,
    },
    feedbackBannerText: {
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 17,
    },
    list: { padding: 16, gap: 2, flexGrow: 1 },
    pendingStrip: {
      borderTopWidth: 1,
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 4,
      gap: 6,
    },
    pendingHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    pendingCountText: {
      fontSize: 11,
      fontWeight: '600',
    },
    pendingScroll: {
      gap: 8,
      paddingVertical: 2,
    },
    pendingChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: 12,
      borderWidth: 1,
      maxWidth: 215,
    },
    pendingThumb: {
      width: 26,
      height: 26,
      borderRadius: 6,
    },
    pendingChipText: {
      fontSize: 12,
      fontWeight: '600',
      flexShrink: 1,
    },
    inputBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 12,
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.divider,
    },
    actionIconBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
    },
    actionDisabled: {
      opacity: 0.45,
    },
    input: {
      flex: 1,
      backgroundColor: c.surfaceAlt,
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 8,
      fontSize: 14,
      maxHeight: 100,
      color: c.text,
    },
    inputDisabled: {
      opacity: 0.65,
    },
    sendBtn: {
      backgroundColor: c.primary,
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
