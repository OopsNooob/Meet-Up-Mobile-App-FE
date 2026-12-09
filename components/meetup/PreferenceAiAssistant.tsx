import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Bot, CheckCircle2, RotateCcw, Send, SkipForward, Sparkles } from 'lucide-react-native';
import { Button, Card, InlineAlert, TextField } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { MAX_SUGGEST_MESSAGE_LENGTH, meetupPreferenceService, toPreferenceError } from '@/services/meetupPreferenceService';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import type { MeetupPreferenceWriteScope } from '@/types/api';
import type { MeetupError } from '@/types/meetup';
import type { PreferenceDraft } from '@/types/preference';
import { getMeetupErrorMessage } from '@/utils/meetup';

type Turn = { id: number; from: 'ai' | 'me'; text: string };

/** Lý do BE trả kèm `manual_fallback` mà app có câu giải thích riêng; còn lại dùng `unavailable` */
const FALLBACK_REASONS = ['disabled', 'rate_limited', 'turn_limit', 'unsupported_constraint'] as const;

export interface PreferenceAiAssistantProps {
  meetupId: string;
  /** Chu kỳ/vòng hiện tại (BE PR #19) — gửi kèm mỗi lượt suggest */
  writeScope?: MeetupPreferenceWriteScope;
  /** Form đang lưu → khóa gửi tin */
  disabled?: boolean;
  /** AI đã đủ thông tin → điền vào form. Màn cha KHÔNG tự lưu. */
  onProposal: (draft: PreferenceDraft) => void;
  /** Phiên AI kết thúc / bắt đầu lại → bỏ liên kết bản nháp cũ khi lưu */
  onSessionReset: () => void;
  /** Meetup vừa bị chốt/hủy hoặc mình không còn là thành viên → màn cha tải lại và khóa form */
  onStaleState: () => Promise<void>;
}

/**
 * FE-09 — trợ lý AI điền sở thích + ngân sách (`POST .../preferences/suggest`, draft v2).
 * Server giữ hội thoại theo `suggestionId` + `revision`; app chỉ hiển thị các lượt của phiên hiện tại.
 * Kết quả chỉ là bản nháp: người dùng xem lại trong form rồi tự bấm Lưu.
 */
export function PreferenceAiAssistant({ meetupId, writeScope, disabled, onProposal, onSessionReset, onStaleState }: PreferenceAiAssistantProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [draft, setDraft] = useState<PreferenceDraft | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busyRef = useRef(false);
  const turnId = useRef(0);

  const addTurn = (from: Turn['from'], text: string) => {
    const trimmed = text.trim();
    if (trimmed) setTurns((prev) => [...prev, { id: ++turnId.current, from, text: trimmed }]);
  };

  const reset = (nextNotice: string | null = null) => {
    setDraft(null);
    setTurns([]);
    setMessage('');
    setError(null);
    setNotice(nextNotice);
    onSessionReset();
  };

  const run = async (request: Parameters<typeof meetupPreferenceService.suggest>[1], myText?: string) => {
    if (busyRef.current || disabled) return;
    busyRef.current = true;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const next = await meetupPreferenceService.suggest(meetupId, request, writeScope);
      if (myText) {
        addTurn('me', myText);
        setMessage('');
      }
      addTurn('ai', next.replyText);
      setDraft(next);
      if (next.mode === 'proposal') onProposal(next);
      if (next.mode === 'manual_fallback') onSessionReset();
    } catch (err) {
      const e: MeetupError = toPreferenceError(err);
      if (e.meetupCode === 'draft_expired') {
        reset(t('meetup.preferences.ai.expired'));
      } else if (e.meetupCode === 'not_editable' || e.meetupCode === 'not_member' || e.meetupCode === 'meetup_not_found') {
        reset();
        await onStaleState();
      } else {
        setError(getMeetupErrorMessage(t, e));
      }
    } finally {
      busyRef.current = false;
      setLoading(false);
    }
  };

  const start = () => run({});
  const send = () => {
    const text = message.trim();
    if (!text || !draft) return;
    void run({ message: text, suggestionId: draft.suggestionId, revision: draft.revision }, text);
  };
  const skipBudget = () => {
    if (!draft) return;
    void run({ skipBudget: true, suggestionId: draft.suggestionId, revision: draft.revision }, t('meetup.preferences.ai.skip_budget'));
  };

  const ended = draft?.mode === 'manual_fallback';
  const fallbackKey =
    ended && draft.fallbackReason && (FALLBACK_REASONS as readonly string[]).includes(draft.fallbackReason)
      ? draft.fallbackReason
      : 'unavailable';
  // AI tắt ở BE ngay từ lượt đầu → chỉ báo, không hiện hội thoại
  const disabledByServer = ended && draft.fallbackReason === 'disabled';
  const askingBudget = draft?.mode !== 'manual_fallback' && (draft?.clarification === 'budget' || draft?.clarification === 'budget_scope');

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Sparkles size={iconSize.md} color={colors.purple} />
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.text }]}>{t('meetup.preferences.ai.title')}</Text>
          <Text style={[styles.hint, { color: colors.subtext }]}>{t('meetup.preferences.ai.description')}</Text>
        </View>
      </View>

      {!draft && (
        <Button
          label={t('meetup.preferences.ai.start')}
          icon={Bot}
          variant="secondary"
          loading={loading}
          disabled={disabled || loading}
          onPress={start}
          testID="meetup-preference-ai-start"
        />
      )}

      {!disabledByServer && turns.length > 0 && (
        <View style={styles.turns}>
          {turns.map((turn) => (
            <View
              key={turn.id}
              style={[
                styles.bubble,
                turn.from === 'me'
                  ? { alignSelf: 'flex-end', backgroundColor: colors.ownBubble }
                  : { alignSelf: 'flex-start', backgroundColor: colors.otherBubble },
              ]}
            >
              <Text style={{ color: turn.from === 'me' ? colors.ownBubbleText : colors.otherBubbleText, fontSize: fontSize.sm }}>
                {turn.text}
              </Text>
            </View>
          ))}
        </View>
      )}

      {draft?.mode === 'proposal' && (
        <InlineAlert
          tone="success"
          icon={CheckCircle2}
          title={t('meetup.preferences.ai.proposal_title')}
          message={t('meetup.preferences.ai.proposal_message')}
        />
      )}

      {ended && (
        <InlineAlert
          tone={disabledByServer ? 'info' : 'warning'}
          title={t(`meetup.preferences.ai.fallback.${fallbackKey}_title`)}
          message={t(`meetup.preferences.ai.fallback.${fallbackKey}_message`)}
        />
      )}

      {draft && !ended && (
        <View style={styles.composer}>
          <TextField
            value={message}
            onChangeText={setMessage}
            placeholder={t('meetup.preferences.ai.placeholder')}
            maxLength={MAX_SUGGEST_MESSAGE_LENGTH}
            multiline
            editable={!loading && !disabled}
            accessibilityLabel={t('meetup.preferences.ai.placeholder')}
            testID="meetup-preference-ai-input"
          />
          <View style={styles.actions}>
            {askingBudget && (
              <Button
                label={t('meetup.preferences.ai.skip_budget')}
                icon={SkipForward}
                variant="ghost"
                size="sm"
                disabled={loading || disabled}
                onPress={skipBudget}
              />
            )}
            <Button
              label={t('meetup.preferences.ai.send')}
              icon={Send}
              size="sm"
              loading={loading}
              disabled={loading || disabled || message.trim() === ''}
              onPress={send}
              testID="meetup-preference-ai-send"
            />
          </View>
        </View>
      )}

      {error && <InlineAlert tone="danger" title={t('meetup.preferences.ai.error_title')} message={error} />}
      {notice && <InlineAlert tone="info" title={notice} />}

      {draft && !disabledByServer && (
        <Button
          label={t('meetup.preferences.ai.restart')}
          icon={RotateCcw}
          variant="ghost"
          size="sm"
          disabled={loading || disabled}
          onPress={() => reset()}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  header: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  headerText: { flex: 1, gap: spacing.xxs },
  title: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  hint: { fontSize: fontSize.sm, lineHeight: fontSize.sm * 1.4 },
  turns: { gap: spacing.xs },
  bubble: { maxWidth: '85%', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.lg },
  composer: { gap: spacing.sm },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, flexWrap: 'wrap' },
});
