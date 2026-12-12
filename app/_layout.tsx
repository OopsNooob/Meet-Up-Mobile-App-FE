import { useEffect } from 'react';
import { Stack, ThemeProvider, DarkTheme, DefaultTheme, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import '@/locales/i18n';
import { ToastProvider } from '@/components/common';
import { useFCM, usePendingNotification } from '@/hooks/useFCM';
import { usePendingMeetupInvite } from '@/hooks/usePendingMeetupInvite';
import { useTheme } from '@/hooks/useTheme';
import { selectIsLoggedIn, useAuthStore } from '@/store/useAuthStore';

// Web: popup đăng nhập Google quay về trang này → gửi kết quả cho cửa sổ chính rồi tự đóng (điện thoại: không làm gì)
WebBrowser.maybeCompleteAuthSession();

// Navigator phải render ngay lần đầu; splash che màn hình tới khi hydrate xong
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const isLoggedIn = useAuthStore(selectIsLoggedIn);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const { colors, isDark } = useTheme();

  useFCM();
  // FE-28: link mời mở khi chưa đăng nhập → mở lại màn xem trước sau khi đăng nhập
  usePendingMeetupInvite(isLoggedIn, isHydrated);
  // FE-13 / FE-32: đợi auth hydrate + đăng nhập trước khi điều hướng deep link từ push
  usePendingNotification(isLoggedIn, isHydrated);

  useEffect(() => {
    // Đọc phiên đã lưu + xác minh với server; splash che tới khi xong → vào (app) hoặc (auth)
    void useAuthStore.getState().hydrate();
  }, []);

  useEffect(() => {
    if (isHydrated) SplashScreen.hideAsync();
  }, [isHydrated]);

  const base = isDark ? DarkTheme : DefaultTheme;
  const navTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.danger,
    },
  };

  return (
    <ThemeProvider value={navTheme}>
      <ToastProvider>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={isLoggedIn}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
          <Stack.Protected guard={!isLoggedIn}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
        </Stack>
      </ToastProvider>
    </ThemeProvider>
  );
}