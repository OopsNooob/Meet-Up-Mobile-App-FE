import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { Info, MapPin, Search, Shield, X } from 'lucide-react-native';
import { Avatar, PaginationFooter } from '@/components/common';
import type { Friend } from '@/components/map/FriendMarker';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';

export interface LiveFriendsModalProps {
  visible: boolean;
  friends: Friend[];
  onClose: () => void;
  onFocusFriend: (friend: Friend) => void;
  onSelectFriendInfo: (friend: Friend) => void;
}

const LIVE_PAGE_SIZE = 12;

export function LiveFriendsModal({
  visible,
  friends,
  onClose,
  onFocusFriend,
  onSelectFriendInfo,
}: LiveFriendsModalProps) {
  if (!visible) return null;
  return (
    <LiveFriendsModalContent
      visible={visible}
      friends={friends}
      onClose={onClose}
      onFocusFriend={onFocusFriend}
      onSelectFriendInfo={onSelectFriendInfo}
    />
  );
}

function LiveFriendsModalContent({
  visible,
  friends,
  onClose,
  onFocusFriend,
  onSelectFriendInfo,
}: LiveFriendsModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const [nowMs] = useState(() => Date.now());

  const filteredFriends = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return friends;
    return friends.filter((f) => f.name.toLowerCase().includes(trimmed));
  }, [friends, query]);

  const {
    visibleItems,
    hasMore,
    isLoadingMore,
    loadMore,
  } = useClientPagination(filteredFriends, {
    initialCount: LIVE_PAGE_SIZE,
    pageSize: LIVE_PAGE_SIZE,
    delayMs: 0,
    resetKey: query.trim().toLowerCase(),
  });

  const handleClose = useSinglePress(onClose, 300);
  const handleFocus = useSinglePress((friend: Friend) => {
    onClose();
    onFocusFriend(friend);
  }, 350);
  const handleInfo = useSinglePress((friend: Friend) => {
    onClose();
    onSelectFriendInfo(friend);
  }, 350);

  const formatTimeLabel = (updatedAt: Date): string => {
    const diffMin = Math.max(0, Math.floor((nowMs - updatedAt.getTime()) / 60_000));
    if (diffMin < 1) return t('fe2.map.just_updated');
    if (diffMin < 60) return t('fe2.map.minutes_ago', { count: diffMin });
    return t('fe2.map.hours_ago', { count: Math.floor(diffMin / 60) });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel={t('fe2.common.close')}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>{t('fe2.map.live_friends_sheet_title')}</Text>
              <View style={[styles.countBadge, { backgroundColor: colors.primaryLight }]}>
                <Text style={[styles.countBadgeText, { color: colors.primary }]}>
                  {friends.length}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              style={styles.closeBtn}
              accessibilityLabel={t('fe2.common.close')}
            >
              <X size={20} color={colors.subtext} />
            </TouchableOpacity>
          </View>

          {friends.length > 4 && (
            <View style={styles.searchWrap}>
              <Search size={16} color={colors.placeholder} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={t('fe2.map.live_friends_search_placeholder')}
                placeholderTextColor={colors.placeholder}
                returnKeyType="search"
              />
              {query.length > 0 && (
                <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
                  <X size={15} color={colors.placeholder} />
                </TouchableOpacity>
              )}
            </View>
          )}

          <FlatList
            data={visibleItems}
            keyExtractor={(item) => item.userId}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const isApprox = item.precision === 'approximate' || item.accuracy >= 1000;
              const dotColor = item.isStale
                ? colors.warning
                : isApprox
                  ? colors.purple
                  : colors.primary;
              return (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => handleFocus(item)}
                  activeOpacity={0.75}
                >
                  <View style={styles.avatarWrap}>
                    <Avatar name={item.name} size="sm" />
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: dotColor, borderColor: colors.surface },
                      ]}
                    />
                  </View>
                  <View style={styles.infoCol}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <View style={styles.metaRow}>
                      <Text style={styles.metaText}>{formatTimeLabel(item.updatedAt)}</Text>
                      {isApprox && (
                        <View style={styles.approxTag}>
                          <Shield size={11} color={colors.purple} />
                          <Text style={[styles.approxText, { color: colors.purple }]}>
                            ~1.1 km
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <View style={styles.rowActions}>
                    <View style={[styles.focusHint, { backgroundColor: colors.primaryLight }]}>
                      <MapPin size={13} color={colors.primary} />
                      <Text style={[styles.focusHintText, { color: colors.primary }]}>
                        {t('fe2.map.live_friends_focus_btn')}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.infoBtn, { backgroundColor: colors.surfaceAlt }]}
                      onPress={() => handleInfo(item)}
                      accessibilityLabel={t('fe2.map.live_friends_info_btn')}
                      hitSlop={6}
                    >
                      <Info size={16} color={colors.subtext} />
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>{t('fe2.map.live_friends_search_empty')}</Text>
              </View>
            }
            ListFooterComponent={
              <PaginationFooter
                mode="button"
                compact
                hasMore={hasMore}
                isLoadingMore={isLoadingMore}
                onLoadMore={loadMore}
                itemCount={visibleItems.length}
                totalCount={filteredFriends.length}
                loadMoreLabel={t('fe2.map.live_friends_load_more')}
                endLabel={t('fe2.map.live_friends_all_loaded', {
                  count: filteredFriends.length,
                })}
                minItemsForEndLabel={5}
              />
            }
          />
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: c.overlay,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: c.surface,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xl,
      maxHeight: '72%',
      borderTopWidth: 1,
      borderColor: c.border,
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    titleRow: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    title: {
      fontSize: fontSize.lg,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    countBadge: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radius.pill,
    },
    countBadgeText: {
      fontSize: fontSize.xs,
      fontWeight: fontWeight.bold,
    },
    closeBtn: { padding: 4 },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceAlt,
    },
    searchInput: {
      flex: 1,
      fontSize: fontSize.sm,
      color: c.text,
      paddingVertical: 0,
    },
    listContent: {
      paddingBottom: spacing.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.divider,
      gap: spacing.sm,
    },
    avatarWrap: {
      position: 'relative',
    },
    statusDot: {
      position: 'absolute',
      right: -1,
      bottom: -1,
      width: 11,
      height: 11,
      borderRadius: 6,
      borderWidth: 2,
    },
    infoCol: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    name: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
      color: c.text,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    metaText: {
      fontSize: fontSize.xs,
      color: c.subtext,
    },
    approxTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    approxText: {
      fontSize: fontSize.xs,
      fontWeight: fontWeight.semibold,
    },
    rowActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    focusHint: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: radius.md,
    },
    focusHintText: {
      fontSize: fontSize.xs,
      fontWeight: fontWeight.bold,
    },
    infoBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyBox: {
      paddingVertical: spacing.xl,
      alignItems: 'center',
    },
    emptyText: {
      fontSize: fontSize.sm,
      color: c.placeholder,
    },
  });

