import { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { AlertTriangle, Lightbulb, ListChecks, Sparkles, Target, X } from 'lucide-react-native';
import { Badge } from '@/components/common/Badge';
import { InlineAlert } from '@/components/common/InlineAlert';
import { ErrorState } from '@/components/common/StateViews';
import { ExplanationSkeleton } from '@/components/common/Skeleton';
import { getApiErrorText } from '@/utils/apiError';
import {
  selectComputedRecommendations,
  useRecommendationStore,
} from '@/store/useRecommendationStore';

const RAW_ENUM_CODE_REGEX = /^[A-Z][A-Z0-9_]+$/;
const RAW_RULE_FALLBACK_REGEX = /^(FAIR_PARETO_RANKED|MIN_SUM_RANKED|MIN_MAX_RANKED):/;

const WARNING_CODE_KEYS: Record<string, string> = {
  CLOSING_SOON: 'fe2.ai_explanation.warn_closing_soon',
  CLOSING_SOON_AT_MEETUP_TIME: 'fe2.ai_explanation.warn_closing_soon',
  BAD_WEATHER_OUTDOOR: 'fe2.ai_explanation.warn_bad_weather',
  POSSIBLE_RAIN: 'fe2.ai_explanation.warn_possible_rain',
  WEATHER_DATA_UNAVAILABLE: 'fe2.ai_explanation.warn_weather_unavailable',
  WEATHER_OUT_OF_RANGE: 'fe2.ai_explanation.warn_weather_out_of_range',
  WEATHER_FILTER_RELAXED: 'fe2.ai_explanation.warn_weather_filter_relaxed',
  TRAFFIC_DATA_UNAVAILABLE: 'fe2.ai_explanation.warn_traffic_unavailable',
  RESULT_COUNT_BELOW_REQUESTED_K: 'fe2.ai_explanation.warn_result_below_k',
  FEWER_CANDIDATES_THAN_REQUESTED: 'fe2.ai_explanation.warn_result_below_k',
  OPENING_FROM_REGULAR_HOURS: 'fe2.ai_explanation.warn_regular_hours',
  OPENING_STATUS_UNKNOWN: 'fe2.ai_explanation.warn_unknown_hours',
};

export default function AiExplanationScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { placeId, placeName } = useLocalSearchParams<{
    placeId: string;
    placeName: string;
  }>();

  const storeState = useRecommendationStore();
  const {
    runId,
    activeMeetupId,
    apiError,
    hasServerData,
    aiExplanationsByCandidateKey,
    isAiExplanationLoading,
    aiExplanationError,
    replayRunOnServer,
    loadRecommendationsForMeetup,
    loadAiExplanationsForRun,
  } = storeState;
  const { places } = useMemo(
    () => selectComputedRecommendations(storeState),
    [storeState]
  );

  const place = useMemo(
    () =>
      places.find(
        (p) =>
          p.placeId === placeId ||
          p.recommendationPlaceId === placeId ||
          p.providerPlaceId === placeId
      ) ?? places[0],
    [places, placeId]
  );

  useEffect(() => {
    if (!hasServerData || !activeMeetupId || !runId) return;
    void loadAiExplanationsForRun(activeMeetupId, runId, false, i18n.language);
  }, [hasServerData, activeMeetupId, runId, i18n.language, loadAiExplanationsForRun]);

  const serverAiExplanation = place
    ? aiExplanationsByCandidateKey[place.canonicalCandidateKey]
    : undefined;
  const isLoading =
    storeState.isApiLoading || (isAiExplanationLoading && !serverAiExplanation);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [replayStatus, setReplayStatus] = useState<'idle' | 'ok' | 'error'>('idle');

  const handleClose = useSinglePress(() => router.back(), 500);

  const handleRefresh = useSinglePress(async () => {
    setIsRefreshing(true);
    if (hasServerData && activeMeetupId) {
      const [, replay] = await Promise.all([
        loadAiExplanationsForRun(activeMeetupId, runId, true, i18n.language),
        replayRunOnServer(activeMeetupId),
      ]);
      setReplayStatus(replay?.replayConsistent ? 'ok' : 'error');
    } else if (activeMeetupId) {
      await loadRecommendationsForMeetup(activeMeetupId);
    }
    setIsRefreshing(false);
  }, 700);

  const openingStatusAtScheduled = place?.opening.statusAtScheduled;
  const openingHighlightText = useMemo(() => {
    if (openingStatusAtScheduled === 'OPEN') {
      return t('fe2.ai_explanation.highlight_opening_open');
    }
    if (openingStatusAtScheduled === 'CLOSED') {
      return t('fe2.ai_explanation.highlight_opening_closed');
    }
    return t('fe2.ai_explanation.highlight_opening_unknown');
  }, [openingStatusAtScheduled, t]);

  const rawWarnings = place?.explanation.warnings;
  const closingStatus = place?.opening.closingStatus;
  const hasPossibleRain = place?.weather.weatherWarning?.code === 'POSSIBLE_RAIN';
  const friendlyWarnings = useMemo(() => {
    const uniqueWarnings = new Set<string>();
    const add = (text: string) => {
      const trimmed = text.trim();
      if (trimmed) uniqueWarnings.add(trimmed);
    };

    for (const rawCode of rawWarnings ?? []) {
      const normalized = rawCode.trim().toUpperCase();
      if (!normalized) continue;
      if (normalized === 'CLOSING_SOON' && closingStatus === 'OK') continue;
      const mappedKey = WARNING_CODE_KEYS[normalized];
      if (mappedKey) {
        add(t(mappedKey));
      } else if (RAW_ENUM_CODE_REGEX.test(normalized)) {
        add(t('fe2.ai_explanation.warn_general_notice'));
      } else {
        add(rawCode);
      }
    }

    if (closingStatus === 'CLOSING_SOON') {
      add(t('fe2.ai_explanation.warn_closing_soon'));
    }
    if (hasPossibleRain) {
      add(t('fe2.ai_explanation.warn_possible_rain'));
    }
    return Array.from(uniqueWarnings);
  }, [rawWarnings, closingStatus, hasPossibleRain, t]);

  const apiErrorText = useMemo(
    () => (apiError ? getApiErrorText(t, apiError) : null),
    [apiError, t]
  );

  const aiExplanationErrorText = useMemo(
    () => (aiExplanationError ? getApiErrorText(t, aiExplanationError) : null),
    [aiExplanationError, t]
  );

  if (!place) {
    return (
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel={t('fe2.common.close')}
        />
        <View style={styles.modal}>
          <ErrorState
            error={apiError ?? undefined}
            title={apiErrorText?.title}
            message={apiErrorText?.description}
            onRetry={handleRefresh}
          />
        </View>
      </View>
    );
  }

  const avgEtaMin = Math.round(place.avgEtaSeconds / 60);
  const maxEtaMin = Math.round(place.maxEtaSeconds / 60);
  const viewerEtaMin = Math.round(place.viewerFeature.etaSeconds / 60);

  const serverSummaryText =
    serverAiExplanation?.source === 'rule_fallback' &&
    RAW_RULE_FALLBACK_REGEX.test(serverAiExplanation.text.trim())
      ? undefined
      : serverAiExplanation?.text;

  const aiSummaryText =
    serverSummaryText ||
    (place.explanation.aiSummaryKey
      ? t(place.explanation.aiSummaryKey)
      : t('fe2.ai_explanation.highlight_fair', { avg: avgEtaMin, max: maxEtaMin }));

  const badgeConfig =
    serverAiExplanation?.source === 'ai'
      ? { tone: 'purple' as const, icon: Sparkles, label: t('fe2.ai_explanation.source_ai_badge') }
      : serverAiExplanation?.source === 'rule_fallback'
        ? { tone: 'neutral' as const, icon: Lightbulb, label: t('fe2.ai_explanation.source_fallback_badge') }
        : { tone: 'purple' as const, icon: Sparkles, label: t('fe2.ai_explanation.ai_badge') };

  const travelModeLabel =
    place.viewerFeature.travelMode === 'DRIVE'
      ? t('fe2.recommendation.travel_mode_drive')
      : t('fe2.recommendation.travel_mode_two_wheeler');

  return (
    <View style={styles.overlay}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleClose}
        accessibilityRole="button"
        accessibilityLabel={t('fe2.common.close')}
      />
      <View style={styles.modal}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('fe2.ai_explanation.screen_title')}</Text>
          <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
            <X size={20} color={colors.placeholder} />
          </TouchableOpacity>
        </View>

        <Text style={styles.placeName}>
          #{place.rank} • {placeName ?? place.name}
        </Text>

        <ScrollView
          style={{ maxHeight: 420 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[colors.purple]}
              tintColor={colors.purple}
              progressBackgroundColor={colors.surface}
            />
          }
        >
          {isLoading ? (
            <ExplanationSkeleton />
          ) : (
            <View style={{ gap: 12 }}>
              {replayStatus === 'ok' && (
                <InlineAlert
                  tone="success"
                  title={t('fe2.common.replay_audit_title')}
                  message={t('fe2.common.replay_consistent_msg')}
                />
              )}
              {replayStatus === 'error' && (
                <InlineAlert
                  tone="warning"
                  title={t('fe2.common.replay_audit_title')}
                  message={t('fe2.common.replay_failed_msg')}
                />
              )}
              {aiExplanationError && !serverAiExplanation && (
                <View style={{ gap: 8 }}>
                  <InlineAlert
                    tone="warning"
                    title={
                      aiExplanationErrorText?.title ?? t('fe2.ai_explanation.fetch_fallback_title')
                    }
                    message={
                      aiExplanationErrorText?.description ??
                      t('fe2.ai_explanation.fetch_fallback_msg')
                    }
                  />
                  {hasServerData && activeMeetupId && (
                    <TouchableOpacity
                      style={[styles.retryAiBtn, { borderColor: colors.primary }]}
                      onPress={handleRefresh}
                    >
                      <Text style={[styles.retryAiBtnText, { color: colors.primary }]}>
                        {t('fe2.ai_explanation.retry_ai')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              <View style={{ gap: 8 }}>
                <Badge label={badgeConfig.label} tone={badgeConfig.tone} icon={badgeConfig.icon} />
                <Text style={styles.explanationText}>{aiSummaryText}</Text>
              </View>

              {/* Personal Fit Summary for Current Viewer */}
              <View
                style={[
                  styles.sectionBox,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                ]}
              >
                <View style={styles.sectionTitleRow}>
                  <Target size={14} color={colors.purple} />
                  <Text style={[styles.sectionTitle, { color: colors.purple }]}>
                    {t('fe2.ai_explanation.viewer_reason_section')}
                  </Text>
                </View>
                <Text style={styles.factMeta}>
                  •{' '}
                  {t('fe2.ai_explanation.viewer_fit_line', {
                    total: Math.round(place.viewerFeature.memberUtility * 100),
                    travel: Math.round(place.viewerFeature.travelUtility * 100),
                    pref: Math.round(place.viewerFeature.preferenceUtility * 100),
                    quality: Math.round(place.viewerFeature.placeQualityUtility * 100),
                  })}
                </Text>
                <Text style={styles.factMeta}>
                  •{' '}
                  {t('fe2.ai_explanation.viewer_eta_line', {
                    mode: travelModeLabel,
                    mins: viewerEtaMin,
                  })}
                </Text>
              </View>

              {/* Group Highlights (Clean & Concise) */}
              <View
                style={[
                  styles.sectionBox,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                ]}
              >
                <View style={styles.sectionTitleRow}>
                  <ListChecks size={14} color={colors.text} />
                  <Text style={styles.sectionTitle}>{t('fe2.ai_explanation.facts_section')}</Text>
                </View>
                <View style={styles.highlightsList}>
                  <Text style={styles.factMeta}>
                    • {t('fe2.ai_explanation.highlight_avg_eta', { mins: avgEtaMin })}
                  </Text>
                  <Text style={styles.factMeta}>
                    • {t('fe2.ai_explanation.highlight_max_eta', { mins: maxEtaMin })}
                  </Text>
                  <Text style={styles.factMeta}>• {openingHighlightText}</Text>
                </View>
              </View>

              {/* Friendly Warnings if any */}
              {friendlyWarnings.length > 0 && (
                <View
                  style={[
                    styles.sectionBox,
                    { backgroundColor: colors.warningLight, borderColor: colors.warning },
                  ]}
                >
                  <View style={styles.sectionTitleRow}>
                    <AlertTriangle size={14} color={colors.warning} />
                    <Text style={[styles.sectionTitle, { color: colors.warning }]}>
                      {t('fe2.ai_explanation.warnings_section')}
                    </Text>
                  </View>
                  {friendlyWarnings.map((w, idx) => (
                    <Text
                      key={idx}
                      style={{ fontSize: 12, color: colors.warning, fontWeight: '600' }}
                    >
                      • {w}
                    </Text>
                  ))}
                </View>
              )}

              <Text style={styles.disclaimer}>{t('fe2.ai_explanation.disclaimer')}</Text>
            </View>
          )}
        </ScrollView>

        <TouchableOpacity
          style={[styles.okBtn, { backgroundColor: colors.primary }]}
          onPress={handleClose}
        >
          <Text style={styles.okBtnText}>{t('fe2.common.understood')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' },
    modal: {
      backgroundColor: c.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      maxHeight: '85%',
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 4,
    },
    title: { fontSize: 18, fontWeight: '800', color: c.text },
    closeBtn: { padding: 4 },
    placeName: {
      fontSize: 13,
      color: c.placeholder,
      fontWeight: '600',
      lineHeight: 19,
      marginBottom: 14,
    },
    retryAiBtn: {
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    retryAiBtnText: {
      fontSize: 12,
      fontWeight: '700',
    },
    explanationText: { fontSize: 14, color: c.subtext, lineHeight: 22 },
    sectionBox: {
      borderRadius: 10,
      borderWidth: 1,
      padding: 12,
      gap: 6,
    },
    sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: c.text,
    },
    factMeta: {
      fontSize: 13,
      color: c.subtext,
      lineHeight: 20,
    },
    highlightsList: {
      gap: 4,
    },
    disclaimer: {
      fontSize: 11,
      color: c.placeholder,
      fontStyle: 'italic',
      marginTop: 2,
    },
    okBtn: {
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginTop: 16,
    },
    okBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  });
