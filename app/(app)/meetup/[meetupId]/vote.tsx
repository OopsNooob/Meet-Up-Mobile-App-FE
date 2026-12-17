import { useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Ban, Clock, Flag, Lock, MapPinned, RefreshCw, Sparkles, Users } from 'lucide-react-native';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  LoadingState,
  Screen,
  StatusLabel,
  useToast,
} from '@/components/common';
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import { VoteOptionCard } from '@/components/meetup/VoteOptionCard';
import { canFinalizeMeetup, getVoteLockReason } from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useMeetupRealtime } from '@/hooks/useMeetupRealtime';
import { useMeetupVote } from '@/hooks/useMeetupVote';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { MeetupDetail, VoteBoard, VoteLockReason, VoteOption } from '@/types/meetup';
import { formatMeetupDateTime, getMeetupErrorMessage } from '@/utils/meetup';

/**
 * FE-12 — vote realtime và chốt địa điểm.
 * - Một phiếu/người: chọn nơi khác = đổi phiếu (backend thay phiếu cũ).
 * - Chỉ người tạo được chốt; sau khi chốt (selected) / hủy / kết thúc → khóa toàn bộ thao tác.
 */
export default function MeetupVoteScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const detail = useMeetupDetail(meetupId);
  const meetup = detail.state.status === 'success' ? detail.state.data : null;
  const vote = useMeetupVote(meetup, myId, () => void detail.refresh());
  const [refreshing, setRefreshing] = useState(false);

  // Meetup đổi trạng thái (chốt/hủy/sửa hạn vote) → cập nhật để khóa đúng
  useMeetupRealtime(meetupId, () => void detail.refresh());

  if (detail.state.status === 'loading') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (!meetup) {
    return (
      <Screen>
        <MeetupErrorState error={detail.state.status === 'error' ? detail.state.error : undefined} onRetry={detail.reload} />
      </Screen>
    );
  }

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([detail.refresh(), vote.refresh()]);
    setRefreshing(false);
  };

  const header = (
    <View style={styles.header}>
      <Text style={[styles.title, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">
        {meetup.title}
      </Text>
      <StatusLabel kind={`meetup_${meetup.status}`} />
    </View>
  );

  // Chưa có run gợi ý nào để vote — không tự tạo run ở đây (tạo run = chạy lại gợi ý, đổi thứ hạng)
  if (!vote.runId) {
    const lock = getVoteLockReason(meetup, myId);
    return (
      <Screen scroll>
        {header}
        {lock && lock !== 'deadline_passed' ? (
          <LockBanner reason={lock} meetup={meetup} chosenName={null} />
        ) : (
          <EmptyState
            icon={MapPinned}
            title={t('meetup.vote.no_run_title')}
            description={t('meetup.vote.no_run_description')}
            actionLabel={t('meetup.vote.open_recommendations')}
            onAction={() => router.push(routes.meetupRecommendations(meetup.id))}
          />
        )}
      </Screen>
    );
  }

  if (vote.board.status === 'loading') {
    return (
      <Screen>
        {header}
        <LoadingState />
      </Screen>
    );
  }
  if (vote.board.status !== 'success') {
    return (
      <Screen>
        {header}
        <MeetupErrorState error={vote.board.status === 'error' ? vote.board.error : undefined} onRetry={vote.reload} />
      </Screen>
    );
  }

  return (
    <Screen scroll refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
      {header}
      <VoteContent meetup={meetup} myId={myId} board={vote.board.data} vote={vote} />
    </Screen>
  );
}

function VoteContent({
  meetup,
  myId,
  board,
  vote,
}: {
  meetup: MeetupDetail;
  myId: string | null;
  board: VoteBoard;
  vote: ReturnType<typeof useMeetupVote>;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [confirmFinalize, setConfirmFinalize] = useState<VoteOption | null>(null);

  const lockReason = getVoteLockReason(meetup, myId);
  const canVote = lockReason === null && !board.stale;
  const canFinalize = canFinalizeMeetup(meetup, myId) && !board.stale;
  const acceptedCount = meetup.members.filter((m) => m.status === 'accepted').length;
  const maxVotes = Math.max(0, ...board.options.map((o) => o.voteCount));
  const leaders = board.options.filter((o) => maxVotes > 0 && o.voteCount === maxVotes);
  const chosenId = meetup.chosenRunId === board.runId ? meetup.chosenRecommendationPlaceId : null;
  const chosen = board.options.find((o) => o.recommendationPlaceId === chosenId) ?? null;
  const myVote = board.options.find((o) => o.recommendationPlaceId === vote.myVoteId) ?? null;
  const busy = vote.pending !== null;

  const handleVote = async (option: VoteOption) => {
    const result = await vote.vote(option);
    if (result.ok) {
      toast.show(t(result.changed ? 'meetup.vote.toast_changed' : 'meetup.vote.toast_voted', { name: option.name }), { tone: 'success' });
    } else {
      toast.show(getMeetupErrorMessage(t, result.error), { tone: 'danger' });
    }
  };

  const handleFinalize = async () => {
    if (!confirmFinalize) return;
    const result = await vote.finalize(confirmFinalize);
    if (!result.ok) throw { code: 'unknown', message: getMeetupErrorMessage(t, result.error) };
    toast.show(t('meetup.vote.toast_finalized', { name: confirmFinalize.name }), { tone: 'success' });
    setConfirmFinalize(null);
  };

  const notLeader = confirmFinalize && leaders.length > 0 && !leaders.some((l) => l.recommendationPlaceId === confirmFinalize.recommendationPlaceId);

  return (
    <>
      {lockReason && <LockBanner reason={lockReason} meetup={meetup} chosenName={chosen?.name ?? null} />}
      {board.stale && (
        <InlineAlert
          tone="warning"
          icon={AlertTriangle}
          title={t('meetup.vote.stale_title')}
          message={t('meetup.vote.stale_message')}
        />
      )}
      {vote.newerRunId && !lockReason && (
        <Card style={styles.newRun}>
          <InlineAlert tone="info" icon={Sparkles} title={t('meetup.vote.new_run_title')} message={t('meetup.vote.new_run_message')} />
          <Button label={t('meetup.vote.new_run_switch')} icon={RefreshCw} variant="secondary" onPress={vote.switchToNewerRun} />
        </Card>
      )}

      <Card style={styles.summary}>
        <View style={styles.summaryRow}>
          <Users size={iconSize.sm} color={colors.subtext} />
          <Text style={[styles.summaryText, { color: colors.text }]} testID="vote-total">
            {t('meetup.vote.total', { voted: board.totalVotes, total: acceptedCount })}
          </Text>
        </View>
        {meetup.voteDeadlineAt && (
          <View style={styles.summaryRow}>
            <Clock size={iconSize.sm} color={colors.subtext} />
            <Text style={[styles.hint, { color: colors.subtext }]}>
              {t('meetup.vote.deadline', { time: formatMeetupDateTime(meetup.voteDeadlineAt, i18n.language) })}
            </Text>
          </View>
        )}
        <Text style={[styles.hint, { color: colors.subtext }]}>
          {myVote ? t('meetup.vote.my_vote', { name: myVote.name }) : t('meetup.vote.my_vote_none')}
        </Text>
        {canVote && <Text style={[styles.hint, { color: colors.subtext }]}>{t('meetup.vote.one_vote_hint')}</Text>}
      </Card>

      {board.options.length === 0 ? (
        board.missingVoteIds ? (
          <EmptyState
            icon={MapPinned}
            title={t('meetup.vote.unavailable_title')}
            description={t('meetup.vote.unavailable_description')}
          />
        ) : (
          <EmptyState icon={MapPinned} title={t('meetup.vote.empty_title')} description={t('meetup.vote.empty_description')} />
        )
      ) : (
        <View style={styles.list}>
          {board.options.map((option) => (
            <VoteOptionCard
              key={option.recommendationPlaceId}
              option={option}
              memberCount={Math.max(acceptedCount, board.totalVotes)}
              isMine={vote.myVoteId === option.recommendationPlaceId}
              isLeading={leaders.some((l) => l.recommendationPlaceId === option.recommendationPlaceId)}
              isTied={leaders.length > 1}
              isChosen={chosenId === option.recommendationPlaceId}
              canVote={canVote}
              canFinalize={canFinalize}
              votePending={vote.pending?.kind === 'vote' && vote.pending.placeId === option.recommendationPlaceId}
              finalizePending={vote.pending?.kind === 'finalize' && vote.pending.placeId === option.recommendationPlaceId}
              busy={busy}
              hasMyVote={!!vote.myVoteId}
              onVote={() => void handleVote(option)}
              onFinalize={() => setConfirmFinalize(option)}
            />
          ))}
        </View>
      )}

      <ConfirmDialog
        visible={confirmFinalize !== null}
        title={t('meetup.vote.finalize_title')}
        message={[
          t('meetup.vote.finalize_message', { name: confirmFinalize?.name ?? '', count: confirmFinalize?.voteCount ?? 0 }),
          notLeader ? t('meetup.vote.finalize_not_leader') : null,
        ]
          .filter(Boolean)
          .join('\n\n')}
        confirmLabel={t('meetup.vote.finalize_confirm')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmFinalize(null)}
        onConfirm={handleFinalize}
      />
    </>
  );
}

function LockBanner({ reason, meetup, chosenName }: { reason: VoteLockReason; meetup: MeetupDetail; chosenName: string | null }) {
  const { t, i18n } = useTranslation();
  switch (reason) {
    case 'selected':
      return (
        <InlineAlert
          tone="success"
          icon={Flag}
          title={chosenName ? t('meetup.vote.locked.selected_named', { name: chosenName }) : t('meetup.vote.locked.selected_title')}
          message={
            meetup.chosenAt
              ? t('meetup.vote.locked.selected_at', { time: formatMeetupDateTime(meetup.chosenAt, i18n.language) })
              : t('meetup.vote.locked.selected_message')
          }
        />
      );
    case 'cancelled':
      return <InlineAlert tone="danger" icon={Ban} title={t('meetup.vote.locked.cancelled_title')} message={t('meetup.vote.locked.closed_message')} />;
    case 'finished':
      return <InlineAlert tone="info" icon={Lock} title={t('meetup.vote.locked.finished_title')} message={t('meetup.vote.locked.closed_message')} />;
    case 'deadline_passed':
      return <InlineAlert tone="warning" icon={Clock} title={t('meetup.vote.locked.deadline_title')} message={t('meetup.vote.locked.deadline_message')} />;
    case 'not_accepted':
      return <InlineAlert tone="warning" icon={Lock} title={t('meetup.vote.locked.not_accepted_title')} message={t('meetup.vote.locked.not_accepted_message')} />;
    case 'not_open':
      return <InlineAlert tone="info" icon={Lock} title={t('meetup.vote.locked.not_open_title')} message={t('meetup.vote.locked.not_open_message')} />;
  }
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm },
  title: { fontSize: fontSize.xl, fontWeight: fontWeight.bold },
  newRun: { gap: spacing.sm },
  summary: { gap: spacing.sm },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  summaryText: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  hint: { fontSize: fontSize.sm, lineHeight: fontSize.sm * 1.4, flexShrink: 1 },
  list: { gap: spacing.md },
});
