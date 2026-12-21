import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ConnectivityBanner, ForegroundPushBanner } from '@/components/common';
import { useConsumePendingNotification } from '@/hooks/useFCM';
import { useForegroundLocationSync } from '@/hooks/useLocation';
import { useTheme } from '@/hooks/useTheme';
import { ADMIN_DIRECTORY_API_ENABLED } from '@/services/adminService';
import { selectIsAdmin, useAuthStore } from '@/store/useAuthStore';
import { fontWeight } from '@/theme';

export default function AppLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const isAdmin = useAuthStore(selectIsAdmin);
  useForegroundLocationSync();
  // BUG-037: điều hướng theo push đã chạm khi nhóm (app) đã mount (mở nguội không bị reset về Bản đồ)
  useConsumePendingNotification();

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { color: colors.text, fontWeight: fontWeight.bold },
          contentStyle: { backgroundColor: colors.background },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />

        <Stack.Screen name="profile/edit" options={{ title: t('screens.profile_edit') }} />

        <Stack.Screen name="meetup/create" options={{ title: t('screens.meetup_create') }} />
        <Stack.Screen name="meetup/invitations" options={{ title: t('screens.meetup_invitations') }} />
        <Stack.Screen name="meetup/[meetupId]/index" options={{ title: t('screens.meetup_detail') }} />
        <Stack.Screen name="meetup/[meetupId]/edit" options={{ title: t('screens.meetup_edit') }} />
        <Stack.Screen name="meetup/[meetupId]/preferences" options={{ title: t('screens.meetup_preferences') }} />
        <Stack.Screen name="meetup/[meetupId]/recommendations" options={{ title: t('fe2.recommendation.screen_title') }} />
        <Stack.Screen name="meetup/[meetupId]/vote" options={{ title: t('screens.meetup_vote') }} />
        <Stack.Screen name="meetup/[meetupId]/chat" options={{ title: t('fe2.chat.screen_title') }} />
        <Stack.Screen name="meetup/[meetupId]/moments-media" options={{ title: t('screens.meetup_moments_media') }} />
        <Stack.Screen name="meetup/[meetupId]/time-poll" options={{ title: t('screens.meetup_time_poll') }} />
        <Stack.Screen name="meetup/[meetupId]/moments/index" options={{ title: t('screens.meetup_moments') }} />
        <Stack.Screen name="meetup/[meetupId]/moments/new" options={{ title: t('screens.moment_create') }} />
        <Stack.Screen name="moment/[postId]" options={{ title: t('screens.moment_post') }} />
        <Stack.Screen name="chat/[peerId]" options={{ title: t('fe2.direct_chat.screen_title') }} />

        <Stack.Screen name="friend/search" options={{ title: t('screens.friend_search') }} />
        <Stack.Screen name="friend/requests" options={{ title: t('screens.friend_requests') }} />
        <Stack.Screen name="friend/qr" options={{ title: t('screens.friend_qr') }} />
        <Stack.Screen name="friend/scan" options={{ title: t('screens.friend_scan') }} />
        <Stack.Screen name="friend/add" options={{ title: t('screens.friend_add') }} />

        <Stack.Screen name="invite/[token]" options={{ title: t('screens.meetup_invite') }} />

        <Stack.Screen name="place/[placeId]/index" options={{ title: t('fe2.place_detail.screen_title') }} />
        <Stack.Screen
          name="place/[placeId]/explanation"
          options={{
            headerShown: false,
            presentation: 'transparentModal',
            animation: 'fade',
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
        <Stack.Screen name="history" options={{ title: t('screens.history') }} />
        <Stack.Screen name="favorites" options={{ title: t('screens.favorites') }} />

        <Stack.Screen name="settings/location" options={{ title: t('fe2.location.screen_title') }} />
        <Stack.Screen name="settings/nearby" options={{ title: t('fe2.nearby.screen_title') }} />

        <Stack.Protected guard={isAdmin}>
          <Stack.Screen name="admin/users" options={{ title: t('screens.admin_users') }} />
          {/* BE chưa có /admin/reports → chỉ mở màn Báo cáo khi dùng mock. TODO BE-19 */}
          <Stack.Protected guard={ADMIN_DIRECTORY_API_ENABLED}>
            <Stack.Screen name="admin/reports" options={{ title: t('screens.admin_reports') }} />
          </Stack.Protected>
        </Stack.Protected>

        <Stack.Protected guard={__DEV__}>
          <Stack.Screen name="dev/components" options={{ title: t('screens.dev_components') }} />
          <Stack.Screen name="dev/auth" options={{ title: 'Auth session (FE-01)' }} />
        </Stack.Protected>
      </Stack>
      {/* FE-19: báo mất mạng / mất realtime cho mọi màn đã đăng nhập */}
      <ConnectivityBanner />
      {/* FE-13/32: banner thông báo đẩy trong app khi nhận push ở foreground */}
      <ForegroundPushBanner />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});