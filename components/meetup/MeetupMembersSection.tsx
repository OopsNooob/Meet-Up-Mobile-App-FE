import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Link2, LogOut, Users, X } from 'lucide-react-native';
import { Badge, EmptyState, InlineAlert, PaginationFooter, StatusLabel } from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { FriendRow } from '@/components/friend/FriendRow';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MeetupMemberStatus, MeetupMemberView, MeetupStatus } from '@/types/meetup';
import type { MeetupMemberLeaveEvent } from '@/types/scheduling';

const JOINED_PAGE_SIZE = 8;
const DIRECT_PAGE_SIZE = 8;
const LEFT_PAGE_SIZE = 6;

const STATUS_ORDER: Record<MeetupMemberStatus, number> = {
  accepted: 0,
  invited: 1,
  declined: 2,
  left: 3,
  removed: 4,
};

export interface MeetupMembersSectionProps {
  members: MeetupMemberView[];
  meetupStatus?: MeetupStatus;
  leaveNotices?: MeetupMemberLeaveEvent[];
  linkJoinedUserIds?: readonly string[];
  loading?: boolean;
  onDismissLeaveNotice?: (eventId: string) => void;
}

export function MeetupMembersSection({
  members,
  meetupStatus,
  leaveNotices = [],
  linkJoinedUserIds = [],
  loading = false,
  onDismissLeaveNotice,
}: MeetupMembersSectionProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const sortGroup = (items: MeetupMemberView[]) =>
    [...items].sort(
      (a, b) =>
        Number(b.isOrganizer) - Number(a.isOrganizer) ||
        STATUS_ORDER[a.member.status] - STATUS_ORDER[b.member.status] ||
        a.user.name.localeCompare(b.user.name)
    );

  const grouped = useMemo(() => {
    const joined: MeetupMemberView[] = [];
    const directInvited: MeetupMemberView[] = [];
    const directDeclined: MeetupMemberView[] = [];
    const leftOrRemoved: MeetupMemberView[] = [];

    for (const item of members) {
      if (item.member.status === 'accepted') {
        joined.push(item);
      } else if (item.member.status === 'invited') {
        directInvited.push(item);
      } else if (item.member.status === 'declined') {
        directDeclined.push(item);
      } else {
        leftOrRemoved.push(item);
      }
    }

    // BUG-030: tách riêng Chưa phản hồi và Đã từ chối
    return {
      joined: sortGroup(joined),
      directInvited: sortGroup(directInvited),
      directDeclined: sortGroup(directDeclined),
      leftOrRemoved: sortGroup(leftOrRemoved),
    };
  }, [members]);

  const linkJoinedSet = useMemo(() => new Set(linkJoinedUserIds), [linkJoinedUserIds]);

  const joinedPage = useClientPagination(grouped.joined, {
    initialCount: JOINED_PAGE_SIZE,
    pageSize: JOINED_PAGE_SIZE,
    delayMs: 0,
  });
  const directPage = useClientPagination(grouped.directInvited, {
    initialCount: DIRECT_PAGE_SIZE,
    pageSize: DIRECT_PAGE_SIZE,
    delayMs: 0,
  });
  const declinedPage = useClientPagination(grouped.directDeclined, {
    initialCount: DIRECT_PAGE_SIZE,
    pageSize: DIRECT_PAGE_SIZE,
    delayMs: 0,
  });
  const hasDirectInvites = grouped.directInvited.length + grouped.directDeclined.length > 0;
  const leftPage = useClientPagination(grouped.leftOrRemoved, {
    initialCount: LEFT_PAGE_SIZE,
    pageSize: LEFT_PAGE_SIZE,
    delayMs: 0,
  });
  const totalCount = members.length;

  if (loading) {
    return (
      <View style={styles.section}>
        <SkeletonBox width={180} height={18} borderRadius={6} />
        <SkeletonBox width={240} height={13} borderRadius={4} />
        <SkeletonBox width="100%" height={54} borderRadius={12} />
        <SkeletonBox width="100%" height={54} borderRadius={12} />
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {t('meetup.detail.members_title', { count: grouped.joined.length })}
        </Text>
        <Badge
          tone="success"
          icon={Users}
          label={t('meetup.members_extended.active_count_badge', {
            count: grouped.joined.length,
          })}
        />
      </View>

      <Text style={[styles.summary, { color: colors.subtext }]}>
        {t('meetup.members_extended.summary_line', {
          accepted: grouped.joined.length,
          pending: grouped.directInvited.length,
          declined: grouped.directDeclined.length,
          left: grouped.leftOrRemoved.length,
        })}
      </Text>

      {/* Post-finalize leave notices visible to host and remaining members */}
      {leaveNotices.map((notice) => (
        <View
          key={notice.id}
          style={[
            styles.noticeBanner,
            { backgroundColor: colors.warningLight, borderColor: colors.warning },
          ]}
        >
          <LogOut size={16} color={colors.warning} />
          <View style={styles.noticeBody}>
            <Text style={[styles.noticeTitle, { color: colors.text }]}>
              {t('meetup.leave_after_finalize.member_left_notice_title', {
                name: notice.displayName,
              })}
            </Text>
            <Text style={[styles.noticeDesc, { color: colors.subtext }]}>
              {meetupStatus === 'selected'
                ? t('meetup.leave_after_finalize.member_left_notice_place_kept')
                : t('meetup.leave_after_finalize.member_left_notice_general')}
            </Text>
          </View>
          {onDismissLeaveNotice && (
            <TouchableOpacity
              onPress={() => onDismissLeaveNotice(notice.id)}
              style={styles.dismissBtn}
              accessibilityLabel={t('common.close')}
            >
              <X size={15} color={colors.subtext} />
            </TouchableOpacity>
          )}
        </View>
      ))}

      {totalCount === 0 ? (
        <EmptyState icon={Users} title={t('meetup.detail.members_empty')} />
      ) : (
        <>
          {/* Group 1: Joined / Participating */}
          <View style={styles.groupBlock}>
            <Text style={[styles.groupTitle, { color: colors.text }]}>
              {t('meetup.members_extended.joined_heading', {
                count: grouped.joined.length,
              })}
            </Text>
            {joinedPage.visibleItems.length === 0 ? (
              <Text style={[styles.groupHint, { color: colors.placeholder }]}>
                {t('meetup.members_extended.joined_empty')}
              </Text>
            ) : (
              <>
                {joinedPage.visibleItems.map(({ member, user, isMe, isOrganizer }) => {
                  const viaLink = linkJoinedSet.has(member.userId);
                  const roleSub = isOrganizer
                    ? t('meetup.detail.role_organizer')
                    : isMe
                      ? t('meetup.detail.role_me')
                      : undefined;
                  const subtitle = viaLink
                    ? roleSub
                      ? `${roleSub} · ${t('meetup.members_extended.joined_via_link')}`
                      : t('meetup.members_extended.joined_via_link')
                    : roleSub;

                  return (
                    <FriendRow
                      key={member.participantId}
                      user={user}
                      subtitle={subtitle}
                      actions={<StatusLabel kind={`member_${member.status}`} />}
                    />
                  );
                })}
                <PaginationFooter
                  mode="button"
                  compact
                  hasMore={joinedPage.hasMore}
                  isLoadingMore={false}
                  onLoadMore={joinedPage.loadMore}
                  itemCount={joinedPage.visibleItems.length}
                  totalCount={joinedPage.totalCount}
                  showEndLabel={false}
                />
              </>
            )}
          </View>

          {/* Group 2: Unresponded — Explicitly applies ONLY to direct invitations */}
          {grouped.directInvited.length > 0 && (
            <View style={[styles.groupBlock, { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm }]}>
              <Text style={[styles.groupTitle, { color: colors.text }]}>
                {t('meetup.members_extended.direct_pending_heading', {
                  count: grouped.directInvited.length,
                })}
              </Text>
              <View style={styles.directHintRow}>
                <Link2 size={13} color={colors.placeholder} />
                <Text style={[styles.groupHint, { color: colors.placeholder }]}>
                  {t('meetup.members_extended.direct_only_hint')}
                </Text>
              </View>

              {directPage.visibleItems.map(({ member, user, isMe }) => (
                <FriendRow
                  key={member.participantId}
                  user={user}
                  subtitle={isMe ? t('meetup.detail.role_me') : undefined}
                  actions={<StatusLabel kind={`member_${member.status}`} />}
                />
              ))}
              <PaginationFooter
                mode="button"
                compact
                hasMore={directPage.hasMore}
                isLoadingMore={false}
                onLoadMore={directPage.loadMore}
                itemCount={directPage.visibleItems.length}
                totalCount={directPage.totalCount}
                showEndLabel={false}
              />
            </View>
          )}

          {/* Group 3: Declined direct invitations */}
          {grouped.directDeclined.length > 0 && (
            <View style={[styles.groupBlock, { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm }]}>
              <Text style={[styles.groupTitle, { color: colors.text }]}>
                {t('meetup.members_extended.direct_declined_heading', {
                  count: grouped.directDeclined.length,
                })}
              </Text>
              {declinedPage.visibleItems.map(({ member, user, isMe }) => (
                <FriendRow
                  key={member.participantId}
                  user={user}
                  subtitle={isMe ? t('meetup.detail.role_me') : undefined}
                  actions={<StatusLabel kind={`member_${member.status}`} />}
                />
              ))}
              <PaginationFooter
                mode="button"
                compact
                hasMore={declinedPage.hasMore}
                isLoadingMore={false}
                onLoadMore={declinedPage.loadMore}
                itemCount={declinedPage.visibleItems.length}
                totalCount={declinedPage.totalCount}
                showEndLabel={false}
              />
            </View>
          )}

          {/* Group 3: Left members (if any left before/after finalize) */}
          {grouped.leftOrRemoved.length > 0 && (
            <View style={[styles.groupBlock, { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm }]}>
              <Text style={[styles.groupTitle, { color: colors.subtext }]}>
                {t('meetup.members_extended.left_heading', {
                  count: grouped.leftOrRemoved.length,
                })}
              </Text>
              {leftPage.visibleItems.map(({ member, user, isMe }) => (
                <FriendRow
                  key={member.participantId}
                  user={user}
                  subtitle={isMe ? t('meetup.detail.role_me') : undefined}
                  actions={<StatusLabel kind={`member_${member.status}`} />}
                />
              ))}
              <PaginationFooter
                mode="button"
                compact
                hasMore={leftPage.hasMore}
                isLoadingMore={false}
                onLoadMore={leftPage.loadMore}
                itemCount={leftPage.visibleItems.length}
                totalCount={leftPage.totalCount}
                showEndLabel={false}
              />
            </View>
          )}
        </>
      )}

      {!hasDirectInvites && totalCount > 0 && (
        <InlineAlert
          tone="info"
          icon={Link2}
          title={t('meetup.members_extended.link_rule_title')}
          message={t('meetup.members_extended.link_rule_desc')}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  summary: { fontSize: fontSize.sm },
  groupBlock: { gap: spacing.xs },
  groupTitle: { fontSize: fontSize.sm, fontWeight: fontWeight.bold },
  directHintRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  groupHint: { fontSize: fontSize.xs, flex: 1 },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  noticeBody: { flex: 1, gap: spacing.xxs },
  noticeTitle: { fontSize: fontSize.sm, fontWeight: fontWeight.bold },
  noticeDesc: { fontSize: fontSize.xs, lineHeight: fontSize.xs * 1.4 },
  dismissBtn: {
    padding: spacing.xs,
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
