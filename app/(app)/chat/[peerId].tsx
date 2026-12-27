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
import { CalendarPlus, FileText, Lock, MapPin, MessageCircle, Paperclip, Send, X } from 'lucide-react-native';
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
import { Avatar } from '@/components/common/Avatar';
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
import { generateUuidV4 } from '@/utils/uuid';
import { routes } from '@/constants/routes';
import {
  captureChatPhoto,
  getCurrentChatLocation,
  pickChatDocuments,
  pickChatImagesFromLibrary,
} from '@/services/chatMediaService';

const MAX_ATTACHMENTS_PER_MESSAGE = 5;
const PAGE_LIMIT = 50;
const normalizeId = (id?: string | null) => (id ?? '').trim().toLowerCase();

export default function DirectChatScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { peerId = 'u2', peerName: paramPeerName } = useLocalSearchParams<{
    peerId: string;
    peerName?: string;
  }>();

  const currentUserId = useAuthStore((s) => s.user?.id ?? 'u1');
  const { state: friendsState, friends } = useFriends();
  const normalizedPeerId = normalizeId(peerId);
  const normalizedCurrentUserId = normalizeId(currentUserId);
  const matchedFriend = friends.find((f) => normalizeId(f.user.id) === normalizedPeerId);
  const [forbiddenPeerId, setForbiddenPeerId] = useState<string | null>(null);
  const isUnfriended =
    forbiddenPeerId === normalizedPeerId ||
    (friendsState.status === 'success' && !matchedFriend);
  const peerName = paramPeerName || matchedFriend?.user.name || `#${peerId.slice(0, 6)}`;
  const peerAvatarUrl = matchedFriend?.user.avatarUrl ?? null;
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
  const { status: socketStatus, on, off } = useSocket();

  const resolveSenderName = useCallback(
    (senderId: string) =>
      normalizeId(senderId) === normalizedCurrentUserId ? currentUserName : peerName,
    [normalizedCurrentUserId, currentUserName, peerName]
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
    scopeKey: peerId,
    pageSize: PAGE_LIMIT,
    fetchPage: async (cursor, limit) => {
      const rows = await chatService.listDirectMessages(
        peerId,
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
  }, [peerId]);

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

  useFocusEffect(
    useCallback(() => {
      setActiveChatTarget({
        type: 'direct',
        peerId,
        refreshLatest: () => {
          void refreshLatest();
        },
      });
      return () => {
        setActiveChatTarget(null);
      };
    }, [peerId, refreshLatest])
  );

  useEffect(() => {
    const handleDirectEvent = (payload: {
      senderUserId?: string;
      recipientUserId?: string;
    }) => {
      const senderId = normalizeId(payload?.senderUserId);
      const recipientId = normalizeId(payload?.recipientUserId);
      if (
        senderId &&
        senderId !== normalizedPeerId &&
        recipientId !== normalizedPeerId
      ) {
        return;
      }
      void refreshLatest();
    };
    on('direct:chat-message', handleDirectEvent);
    on('DirectChatMessageCreated.v1', handleDirectEvent);
    return () => {
      off('direct:chat-message');
      off('DirectChatMessageCreated.v1');
    };
  }, [on, off, socketStatus, normalizedPeerId, refreshLatest]);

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

  const handleInviteMeetup = useSinglePress(() => {
    router.push(routes.meetupCreate);
  }, 600);

  const visiblePendingAttachments = isUnfriended ? [] : pendingAttachments;

  const handleOpenAttachmentSheet = useSinglePress(() => {
    if (isUnfriended) return;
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

  const existingTotalBytes = visiblePendingAttachments.reduce(
    (sum, item) => sum + (item.bytes || 0),
    0
  );

  const handlePickLibrary = async () => {
    if (isUnfriended) return;
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - visiblePendingAttachments.length;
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
    if (isUnfriended) return;
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - visiblePendingAttachments.length;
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
    if (isUnfriended) return;
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - visiblePendingAttachments.length;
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
    !isUnfriended && (inputText.trim().length > 0 || visiblePendingAttachments.length > 0);

  const sendOptimisticMessage = async (newMsg: ChatMessage, outboundText?: string) => {
    const clientMessageId = newMsg.clientMessageId || newMsg.id;
    try {
      const serverMsg = await chatService.sendDirectMessage(peerId, {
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
      const apiErr = normalizeApiError(err);
      if (apiErr.serverCode === 'DIRECT_CHAT_FORBIDDEN' || apiErr.status === 403) {
        setForbiddenPeerId(normalizedPeerId);
        setSheetVisible(false);
        setPendingAttachments([]);
        setMessages((prev) =>
          prev.filter((m) => m.id !== newMsg.id && m.clientMessageId !== clientMessageId)
        );
        showFeedback(t('fe2.direct_chat.unfriended_banner'));
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === newMsg.id || m.clientMessageId === clientMessageId
            ? { ...m, status: 'error' as MessageStatus }
            : m
        )
      );
      showFeedback(getApiErrorText(t, err).description);
    }
  };

  const handleSend = useSinglePress(async () => {
    if (isUnfriended) return;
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
    if (isLocating || isUnfriended) return;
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
    if (isUnfriended) return;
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
          title: peerName,
          headerTitle: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 220 }}>
              <Avatar name={peerName} uri={peerAvatarUrl} size="sm" />
              <Text
                style={{ fontSize: 16, fontWeight: '700', color: colors.text, flexShrink: 1 }}
                numberOfLines={1}
              >
                {peerName}
              </Text>
            </View>
          ),
          headerRight: isUnfriended
            ? undefined
            : () => (
                <TouchableOpacity
                  onPress={handleInviteMeetup}
                  style={{ padding: 6 }}
                  accessibilityLabel={t('fe2.map.invite_to_meetup')}
                >
                  <CalendarPlus size={19} color={colors.primary} />
                </TouchableOpacity>
              ),
        }}
      />

      {/* Peer status bar */}
      <View
        style={[
          styles.peerSubBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <Text style={[styles.peerSubText, { color: colors.subtext }]} numberOfLines={1}>
          {t('fe2.direct_chat.subtitle_with_peer', { name: peerName })}
        </Text>
        {isUnfriended ? (
          <View style={[styles.statusBadge, { backgroundColor: colors.warningLight }]}>
            <Text style={[styles.statusBadgeText, { color: colors.warning }]}>
              {t('fe2.direct_chat.status_unfriended')}
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.inviteBtn, { backgroundColor: colors.primaryLight }]}
            onPress={handleInviteMeetup}
          >
            <Text style={[styles.inviteBtnText, { color: colors.primary }]}>
              {t('fe2.map.invite_to_meetup')}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {isUnfriended && (
        <View
          style={[
            styles.unfriendedBanner,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <Lock size={14} color={colors.warning} />
          <Text style={[styles.unfriendedBannerText, { color: colors.warning }]}>
            {t('fe2.direct_chat.unfriended_banner')}
          </Text>
        </View>
      )}

      {!isUnfriended && feedbackBanner && (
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
                title={t('fe2.direct_chat.empty_title')}
                description={t('fe2.direct_chat.empty_desc', { name: peerName })}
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
              return (
                <ChatBubble
                  message={item}
                  displayName={item.isOwn ? currentUserName : peerName}
                  avatarUri={item.isOwn ? null : peerAvatarUrl}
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

      {visiblePendingAttachments.length > 0 && (
        <View
          style={[
            styles.pendingStrip,
            { backgroundColor: colors.surface, borderTopColor: colors.border },
          ]}
        >
          <Text style={[styles.pendingCountText, { color: colors.subtext }]}>
            {t('fe2.chat.pending_attachments_label', {
              count: visiblePendingAttachments.length,
              max: MAX_ATTACHMENTS_PER_MESSAGE,
            })}
          </Text>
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
            isUnfriended && styles.actionDisabled,
          ]}
          onPress={handleOpenAttachmentSheet}
          disabled={isUnfriended}
          accessibilityLabel={t('fe2.chat.attach_file_btn')}
        >
          <Paperclip size={18} color={colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.actionIconBtn,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            isUnfriended && styles.actionDisabled,
          ]}
          onPress={handleShareLocation}
          disabled={isLocating || isUnfriended}
          accessibilityLabel={t('fe2.chat.share_location_btn')}
        >
          {isLocating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <MapPin size={18} color={colors.primary} />
          )}
        </TouchableOpacity>

        <TextInput
          style={[styles.input, isUnfriended && styles.inputDisabled]}
          placeholder={
            isUnfriended
              ? t('fe2.direct_chat.unfriended_input_locked')
              : t('fe2.chat.input_placeholder')
          }
          placeholderTextColor={colors.placeholder}
          value={inputText}
          onChangeText={setInputText}
          editable={!isUnfriended}
          multiline
          maxLength={2000}
        />

        <TouchableOpacity
          style={[
            styles.sendBtn,
            (!canSend || isUnfriended) && { backgroundColor: colors.border },
          ]}
          onPress={handleSend}
          accessibilityRole="button"
          accessibilityLabel={t('fe2.chat.send_btn')}
          disabled={!canSend || isUnfriended}
        >
          <Send size={18} color="#fff" />
        </TouchableOpacity>
      </SafeAreaView>

      <ChatAttachmentSheet
        visible={sheetVisible && !isUnfriended}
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
    peerSubBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderBottomWidth: 1,
      gap: 8,
    },
    peerSubText: { fontSize: 12, flex: 1 },
    inviteBtn: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 10,
    },
    inviteBtnText: { fontSize: 11, fontWeight: '700' },
    statusBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 10,
    },
    statusBadgeText: { fontSize: 11, fontWeight: '700' },
    unfriendedBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderBottomWidth: 1,
    },
    unfriendedBannerText: {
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
