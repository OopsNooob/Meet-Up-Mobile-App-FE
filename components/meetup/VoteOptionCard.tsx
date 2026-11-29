import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, Crown, Equal, Flag, MapPinCheck, Star, Vote } from 'lucide-react-native';
import { Badge, Button, Card } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import type { VoteOption } from '@/types/meetup';

export interface VoteOptionCardProps {
  option: VoteOption;
  /** Mẫu số cho tỉ lệ = số thành viên được vote (không phải số phiếu đã bỏ) → 1 phiếu/2 người = 50% */
  memberCount: number;
  isMine: boolean;
  isLeading: boolean;
  /** Nhiều nơi cùng nhiều phiếu nhất → "Đang hòa" thay vì cùng "Dẫn đầu" */
  isTied: boolean;
  isChosen: boolean;
  /** Được vote/đổi phiếu (meetup mở, đã tham gia, chưa hết hạn, run không cũ) */
  canVote: boolean;
  /** Người tạo + meetup còn mở */
  canFinalize: boolean;
  votePending: boolean;
  finalizePending: boolean;
  /** Đang có thao tác khác → khóa mọi nút để chống bấm nhiều lần */
  busy: boolean;
  hasMyVote: boolean;
  onVote: () => void;
  onFinalize: () => void;
}

const toMinutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

/** FE-12 — một địa điểm trong bảng vote: số phiếu + thanh tỉ lệ, phiếu của mình, nút vote/đổi phiếu, nút chốt (người tạo) */
export function VoteOptionCard({
  option,
  memberCount,
  isMine,
  isLeading,
  isTied,
  isChosen,
  canVote,
  canFinalize,
  votePending,
  finalizePending,
  busy,
  hasMyVote,
  onVote,
  onFinalize,
}: VoteOptionCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const share = memberCount > 0 ? Math.min(1, option.voteCount / memberCount) : 0;

  return (
    <Card
      style={[
        styles.card,
        isChosen && { borderColor: colors.success, borderWidth: 2 },
        !isChosen && isMine && { borderColor: colors.primary, borderWidth: 1.5 },
      ]}
      testID={`vote-option-${option.recommendationPlaceId}`}
    >
      <View style={styles.header}>
        <View style={[styles.rank, { backgroundColor: colors.primaryLight }]}>
          <Text style={[styles.rankText, { color: colors.primary }]}>#{option.rank}</Text>
        </View>
        <View style={styles.titleBox}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
            {option.name}
          </Text>
          {option.address ? (
            <Text style={[styles.meta, { color: colors.subtext }]} numberOfLines={1}>
              {option.address}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.badges}>
        {isChosen && <Badge label={t('meetup.vote.badge_chosen')} tone="success" icon={Flag} />}
        {isMine && <Badge label={t('meetup.vote.badge_mine')} tone="primary" icon={CheckCircle2} />}
        {isLeading && !isChosen && (
          <Badge
            label={t(isTied ? 'meetup.vote.badge_tied' : 'meetup.vote.badge_leading')}
            tone={isTied ? 'neutral' : 'warning'}
            icon={isTied ? Equal : Crown}
          />
        )}
      </View>

      <View style={styles.metaRow}>
        {option.rating !== null && (
          <View style={styles.metaItem}>
            <Star size={iconSize.sm} color={colors.warning} />
            <Text style={[styles.meta, { color: colors.subtext }]}>{option.rating.toFixed(1)}</Text>
          </View>
        )}
        <View style={styles.metaItem}>
          <Clock size={iconSize.sm} color={colors.subtext} />
          <Text style={[styles.meta, { color: colors.subtext }]}>
            {t('meetup.vote.eta', { avg: toMinutes(option.avgEtaSeconds), max: toMinutes(option.maxEtaSeconds) })}
          </Text>
        </View>
      </View>

      <View style={styles.votes} accessibilityLabel={t('meetup.vote.count', { count: option.voteCount })}>
        <View style={styles.votesLabel}>
          <Vote size={iconSize.sm} color={colors.text} />
          <Text style={[styles.voteCount, { color: colors.text }]} testID={`vote-count-${option.recommendationPlaceId}`}>
            {t('meetup.vote.count', { count: option.voteCount })}
          </Text>
          <Text style={[styles.meta, { color: colors.subtext }]}>{Math.round(share * 100)}%</Text>
        </View>
        <View style={[styles.bar, { backgroundColor: colors.border }]}>
          <View
            style={[styles.barFill, { width: `${share * 100}%`, backgroundColor: isChosen ? colors.success : colors.primary }]}
          />
        </View>
      </View>

      {(canVote || canFinalize) && (
        <View style={styles.actions}>
          {canVote && (
            <Button
              label={t(isMine ? 'meetup.vote.action_voted' : hasMyVote ? 'meetup.vote.action_change' : 'meetup.vote.action_vote')}
              icon={isMine ? CheckCircle2 : Vote}
              variant={isMine ? 'secondary' : 'primary'}
              size="sm"
              style={styles.flex}
              loading={votePending}
              disabled={isMine || busy}
              onPress={onVote}
              testID={`vote-button-${option.recommendationPlaceId}`}
            />
          )}
          {canFinalize && (
            <Button
              label={t('meetup.vote.action_finalize')}
              icon={MapPinCheck}
              variant="ghost"
              size="sm"
              style={styles.flex}
              loading={finalizePending}
              disabled={busy}
              onPress={onFinalize}
              testID={`finalize-button-${option.recommendationPlaceId}`}
            />
          )}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  header: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  rank: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  rankText: { fontSize: fontSize.sm, fontWeight: fontWeight.bold },
  titleBox: { flex: 1, gap: spacing.xxs },
  name: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  meta: { fontSize: fontSize.sm },
  votes: { gap: spacing.xs },
  votesLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  voteCount: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold, flex: 1 },
  bar: { height: spacing.sm, borderRadius: radius.pill, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: radius.pill },
  actions: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
