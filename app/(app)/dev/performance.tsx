import { useMemo, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Switch,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useRecommendationStore } from '@/store/useRecommendationStore';
import { usePrivacyStore } from '@/store/usePrivacyStore';
import { RecommendationScenarioModal } from '@/components/meetup/RecommendationScenarioModal';
import { InlineAlert } from '@/components/common/InlineAlert';
import { SkeletonBox } from '@/components/common/Skeleton';
import { recommendationService } from '@/services/recommendationService';
import { systemService } from '@/services/systemService';
import type { ApiError } from '@/services/apiClient';
import { getApiErrorText, normalizeApiError } from '@/utils/apiError';
import type { HealthResponse, NotReadyResponse, ReadyResponse } from '@/types/api';
import { routes } from '@/constants/routes';

async function fetchSystemStatus(): Promise<{
  health: HealthResponse;
  readiness: ReadyResponse | NotReadyResponse;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const [health, readiness] = await Promise.all([
    systemService.getHealth(),
    systemService.getReadiness(),
  ]);
  return {
    health,
    readiness,
    latencyMs: Date.now() - startedAt,
  };
}

export default function PerformanceScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [locationUpdates, setLocationUpdates] = useState(12);
  const [renderCount, setRenderCount] = useState(4);
  const [pauseBackgroundGps, setPauseBackgroundGps] = useState(true);
  const [batchUpdates, setBatchUpdates] = useState(true);
  const [resetToast, setResetToast] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [scenarioModalVisible, setScenarioModalVisible] = useState(false);
  const [targetMeetupId, setTargetMeetupId] = useState('meetup-1');
  const [healthData, setHealthData] = useState<HealthResponse | null>(null);
  const [readinessData, setReadinessData] = useState<ReadyResponse | NotReadyResponse | null>(null);
  const [healthError, setHealthError] = useState<ApiError | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [isCheckingSystem, setIsCheckingSystem] = useState(true);

  const healthErrorText = useMemo(
    () => (healthError ? getApiErrorText(t, healthError) : null),
    [healthError, t]
  );

  const checkSystemHealth = useCallback(async () => {
    try {
      const snapshot = await fetchSystemStatus();
      setHealthData(snapshot.health);
      setReadinessData(snapshot.readiness);
      setHealthError(null);
      setLatencyMs(snapshot.latencyMs);
    } catch (err) {
      setHealthError(normalizeApiError(err));
      setHealthData(null);
      setReadinessData(null);
      setLatencyMs(null);
    } finally {
      setIsCheckingSystem(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    recommendationService
      .listMeetups({ limit: 1 })
      .then((res) => {
        const firstId = res.items?.[0]?.id;
        if (active && firstId) {
          setTargetMeetupId(firstId);
        }
      })
      .catch(() => undefined);
    fetchSystemStatus()
      .then((snapshot) => {
        if (!active) return;
        setHealthData(snapshot.health);
        setReadinessData(snapshot.readiness);
        setHealthError(null);
        setLatencyMs(snapshot.latencyMs);
      })
      .catch((err) => {
        if (!active) return;
        setHealthError(normalizeApiError(err));
        setHealthData(null);
        setReadinessData(null);
        setLatencyMs(null);
      })
      .finally(() => {
        if (active) setIsCheckingSystem(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const {
    resetAllFiltersAndScenarios,
    toggleStaleContextScenario,
    toggleWeatherRelaxedScenario,
    contextStatus,
  } = useRecommendationStore();

  const { setSharingMode, setUseApproximateLocation } = usePrivacyStore();

  useEffect(() => {
    const intervalMs = batchUpdates ? 3000 : 1000;
    const interval = setInterval(() => {
      setLocationUpdates((prev) => prev + 1);
      setRenderCount((prev) => prev + 1);
    }, intervalMs);
    return () => clearInterval(interval);
  }, [batchUpdates]);

  const handleRefresh = useSinglePress(async () => {
    setIsRefreshing(true);
    await checkSystemHealth();
    setIsRefreshing(false);
  }, 700);

  const handleRecheckSystem = useSinglePress(async () => {
    setIsCheckingSystem(true);
    await checkSystemHealth();
  }, 500);

  // Kịch bản 1: Mở gợi ý địa điểm cho buổi hẹn 19:00
  const handleScenario1 = useSinglePress(() => {
    resetAllFiltersAndScenarios();
    router.push(routes.meetupRecommendations(targetMeetupId));
  }, 500);

  // Kịch bản 2: Xem thử đổi giờ hẹn & thời tiết mưa tại quán ngoài trời
  const handleScenario2 = useSinglePress(() => {
    resetAllFiltersAndScenarios();
    if (contextStatus !== 'STALE_CONTEXT') {
      toggleStaleContextScenario();
    }
    toggleWeatherRelaxedScenario();
    router.push(routes.meetupRecommendations(targetMeetupId));
  }, 500);

  // Kịch bản 3: Mở Bản đồ bạn bè (Chế độ vị trí xấp xỉ ~1.1km)
  const handleScenario3 = useSinglePress(() => {
    setSharingMode('friends');
    setUseApproximateLocation(true);
    router.push(routes.tabMap);
  }, 500);

  // Đặt lại toàn bộ dữ liệu mẫu về mặc định
  const handleResetAll = useSinglePress(() => {
    resetAllFiltersAndScenarios();
    setSharingMode('friends');
    setUseApproximateLocation(false);
    setLocationUpdates(0);
    setRenderCount(1);
    setResetToast(true);
    setTimeout(() => setResetToast(false), 2000);
  }, 500);

  const handleOpenScenarioModal = useSinglePress(() => {
    setScenarioModalVisible(true);
  }, 400);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
          progressBackgroundColor={colors.surface}
        />
      }
    >
      {resetToast && (
        <View style={[styles.toast, { backgroundColor: colors.success }]}>
          <CheckCircle2 size={16} color="#fff" />
          <Text style={styles.toastText}>{t('fe2.dev_performance.reset_toast')}</Text>
        </View>
      )}

      <Text style={styles.title}>{t('fe2.dev_performance.screen_title')}</Text>

      {/* Metrics Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('fe2.dev_performance.metrics_title')}</Text>
        <View style={styles.row}>
          <Text style={styles.label}>{t('fe2.dev_performance.render_cycles')}</Text>
          <Text style={styles.value}>{renderCount}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>{t('fe2.dev_performance.location_updates')}</Text>
          <Text style={styles.value}>{locationUpdates}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>{t('fe2.dev_performance.socket_latency')}</Text>
          <Text
            style={[
              styles.value,
              { color: latencyMs !== null ? colors.success : colors.placeholder },
            ]}
          >
            {latencyMs !== null
              ? `${latencyMs} ms`
              : t('fe2.dev_performance.system_latency_unavailable')}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>{t('fe2.dev_performance.memory_usage')}</Text>
          <Text style={styles.value}>42 MB</Text>
        </View>
      </View>

      {/* Backend Health & Readiness Card (GET /health & /health/ready) */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('fe2.dev_performance.system_health_title')}</Text>
        {isCheckingSystem && !healthData && !healthError ? (
          <View style={{ gap: 8 }}>
            <SkeletonBox width="100%" height={18} />
            <SkeletonBox width="100%" height={18} />
            <SkeletonBox width="85%" height={18} />
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            {healthError && healthErrorText && (
              <InlineAlert
                tone="danger"
                title={healthErrorText.title}
                message={healthErrorText.description}
              />
            )}
            <View style={styles.row}>
              <Text style={styles.label}>{t('fe2.dev_performance.system_api_label')}</Text>
              <Text
                style={[
                  styles.value,
                  { color: healthData?.status === 'ok' ? colors.success : colors.danger },
                ]}
              >
                {healthData?.status === 'ok'
                  ? t('fe2.dev_performance.system_status_up')
                  : t('fe2.dev_performance.system_status_offline')}
              </Text>
            </View>
            {(['postgres', 'redis', 'outboxWorker'] as const).map((dep) => {
              const depState =
                readinessData?.status === 'ready'
                  ? readinessData.dependencies[dep]
                  : readinessData?.status === 'not_ready'
                    ? 'down'
                    : 'offline';
              const labelKey =
                dep === 'postgres'
                  ? 'fe2.dev_performance.system_postgres_label'
                  : dep === 'redis'
                    ? 'fe2.dev_performance.system_redis_label'
                    : 'fe2.dev_performance.system_outbox_label';
              const statusTextKey =
                depState === 'up'
                  ? 'fe2.dev_performance.system_status_up'
                  : depState === 'down'
                    ? 'fe2.dev_performance.system_status_down'
                    : 'fe2.dev_performance.system_status_offline';
              const statusColor =
                depState === 'up'
                  ? colors.success
                  : depState === 'down'
                    ? colors.warning
                    : colors.danger;
              return (
                <View key={dep} style={styles.row}>
                  <Text style={styles.label}>{t(labelKey)}</Text>
                  <Text style={[styles.value, { color: statusColor }]}>{t(statusTextKey)}</Text>
                </View>
              );
            })}
            <TouchableOpacity
              style={[
                styles.button,
                { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border },
              ]}
              onPress={handleRecheckSystem}
            >
              <Text style={[styles.buttonText, { color: colors.text }]}>
                {t('fe2.dev_performance.system_recheck_btn')}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Battery & Network Optimization Switches */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('fe2.dev_performance.opt_section')}</Text>
        <View style={styles.switchRow}>
          <Text style={[styles.label, { flex: 1, paddingRight: 8 }]}>
            {t('fe2.dev_performance.opt_pause_bg')}
          </Text>
          <Switch
            value={pauseBackgroundGps}
            onValueChange={setPauseBackgroundGps}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>
        <View style={styles.switchRow}>
          <Text style={[styles.label, { flex: 1, paddingRight: 8 }]}>
            {t('fe2.dev_performance.opt_batch_30s')}
          </Text>
          <Switch
            value={batchUpdates}
            onValueChange={setBatchUpdates}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>
      </View>

      {/* Quick Walkthrough Scenarios */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('fe2.dev_performance.tools_title')}</Text>

        <TouchableOpacity style={styles.button} onPress={handleScenario1}>
          <Text style={styles.buttonText}>{t('fe2.dev_performance.start_scenario_1')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.purple }]}
          onPress={handleScenario2}
        >
          <Text style={styles.buttonText}>{t('fe2.dev_performance.start_scenario_2')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.info }]}
          onPress={handleScenario3}
        >
          <Text style={styles.buttonText}>{t('fe2.dev_performance.start_scenario_3')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.button,
            {
              backgroundColor: colors.purpleLight,
              borderWidth: 1,
              borderColor: colors.purple,
            },
          ]}
          onPress={handleOpenScenarioModal}
        >
          <Text style={[styles.buttonText, { color: colors.purple }]}>
            {t('fe2.recommendation.qol_modal_title')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.surfaceAlt, marginTop: 4 }]}
          onPress={handleResetAll}
        >
          <Text style={[styles.buttonText, { color: colors.text }]}>
            {t('fe2.dev_performance.reset_state')}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Scenario & Viewer Switcher Modal (Centralized in Dev Tools) */}
      <RecommendationScenarioModal
        visible={scenarioModalVisible}
        onClose={() => setScenarioModalVisible(false)}
      />
    </ScrollView>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, gap: 16, paddingBottom: 36 },
    toast: {
      borderRadius: 10,
      paddingVertical: 10,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    toastText: { color: '#fff', fontSize: 13, fontWeight: '700' },
    title: { fontSize: 20, fontWeight: 'bold', color: c.text },
    card: {
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 16,
      gap: 10,
      elevation: 2,
    },
    cardTitle: { fontSize: 15, fontWeight: 'bold', color: c.primary, marginBottom: 4 },
    row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 4,
    },
    label: { fontSize: 13, color: c.text, lineHeight: 19 },
    value: { fontSize: 14, fontWeight: 'bold', color: c.text },
    button: {
      backgroundColor: c.primary,
      paddingVertical: 13,
      paddingHorizontal: 14,
      borderRadius: 10,
      alignItems: 'center',
    },
    buttonText: { color: '#fff', fontWeight: 'bold', fontSize: 13, textAlign: 'center' },
  });
