import { useEffect, useRef, useState } from 'react';
import * as Linking from 'expo-linking';
import { router, usePathname } from 'expo-router';
import { routes } from '@/constants/routes';
import { parseScannedPayload } from '@/utils/qrPayload';

/**
 * FE-28 — giữ link mời meetup mở lúc chưa đăng nhập / đang khôi phục phiên.
 *
 * `invite/[token]` nằm trong nhóm `(app)` (Stack.Protected), nên khi chưa đăng nhập router đẩy sang
 * `(auth)` và token bị mất. Hook này nhớ token rồi mở lại màn xem trước ngay khi đăng nhập xong.
 * Token chỉ giữ trong bộ nhớ (ref) — KHÔNG lưu xuống máy, KHÔNG log.
 */
export function usePendingMeetupInvite(isLoggedIn: boolean, isHydrated: boolean) {
  const ready = isHydrated && isLoggedIn;
  const readyRef = useRef(ready);
  const pending = useRef<string | null>(null);
  const [captured, setCaptured] = useState(0);
  const pathname = usePathname();

  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  useEffect(() => {
    const capture = (url: string | null, always: boolean) => {
      // Đang đăng nhập sẵn thì router tự mở màn invite — không cần giữ
      if (!url || (!always && readyRef.current)) return;
      const payload = parseScannedPayload(url);
      if (payload?.kind !== 'meetup_invite') return;
      pending.current = payload.token;
      setCaptured((n) => n + 1);
    };
    // Mở nguội (cold start): guard chưa biết đã đăng nhập hay chưa → luôn giữ, lúc mở lại sẽ bỏ qua nếu đã ở màn invite
    void Linking.getInitialURL().then((url) => capture(url, true));
    const sub = Linking.addEventListener('url', ({ url }) => capture(url, false));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const token = pending.current;
    if (!ready || !token) return;
    pending.current = null;
    if (pathname.startsWith('/invite/')) return;
    router.push(routes.meetupInvite(token));
  }, [ready, captured, pathname]);
}
