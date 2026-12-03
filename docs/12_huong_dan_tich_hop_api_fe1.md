# Hướng dẫn Tích hợp API Backend cho Frontend 1 (FE1)

> **Tài liệu đối chiếu chuẩn từ Backend & Frontend (cập nhật 29/11/2026):**
> - **Backend:** tới PR #17 (`05128ca`) & PR #18 (`26a90e7`) — [`fe-api-integration.md`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-integration.md) & [`fe-api-types.ts`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-types.ts)
> - **Frontend hiện tại:** đã merge PR #23 (`FE-08` lời mời), PR #24 (`FE-09` sở thích meetup cơ bản), PR #25 (`FE-12` bình chọn & chốt địa điểm) và bản cập nhật FE2 (`GET .../place-details` + đồng bộ 72 mã lỗi API song ngữ)
> - **TypeScript Contracts dùng chung:** `types/api.ts` (đã đồng bộ Preference Draft v2 từ PR #17 + `RecommendationPlaceDetailsResponse` từ PR #18 + 0 warning ESLint)
> - **Tài liệu ngân sách & AI preference draft v2:** `Meet-Up-Mobile-App-BE/docs/22_places_budget_ai_preferences.md`
> - **Phân công màn hình FE1 vs FE2:** `docs/MeetUp_Frontend_Assignment_v2.md`

---

## 1. Điều kiện tiên quyết & nguyên nhân lỗi khi đăng nhập để test với Backend thật

### 1.1. Kiểm tra trạng thái Backend local & Database
Backend hiện tại đã chạy đủ migration trên PostgreSQL local/Neon (`GET /api/v1/health` → `200`, `GET /api/v1/health/ready` → `200`, `POST /api/v1/auth/login` hoạt động chuẩn và trả `401 INVALID_CREDENTIALS` nếu sai mật khẩu, không còn lỗi `500`).

Khi chạy local ở `Meet-Up-Mobile-App-BE`:
```powershell
docker compose up -d redis postgres
npm run migration:run
npm run start:dev
```
*(Nếu cần bật AI gợi ý sở thích `POST .../preferences/suggest` với cấu hình đầy đủ của PR #17, xem thêm 5 biến tùy chọn `MEETUP_PREFERENCE_AI_MODEL`, `MEETUP_PREFERENCE_AI_TIMEOUT_MS`, `MEETUP_PREFERENCE_AI_SESSION_TTL_SECONDS`, `MEETUP_PREFERENCE_AI_REQUESTS_PER_MINUTE`, `MEETUP_PREFERENCE_AI_REQUESTS_PER_DAY` trong `.env.example` của Backend.)*

### 1.2. Cấu hình Frontend `.env`, Metro & lưu ý khi đăng nhập
- Đặt `EXPO_PUBLIC_USE_MOCK_API=false`.
- Android Emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api/v1`.
- Thiết bị thật cùng Wi-Fi: `EXPO_PUBLIC_API_URL=http://<IP-LAN-may-dev>:3000/api/v1`. *(Trình duyệt Web không gọi được `10.0.2.2` và BE chưa bật CORS — hãy test trên Android Emulator hoặc thiết bị thật.)*
- Sau mỗi lần đổi `.env`, khởi động lại Metro kèm xóa cache:
  ```powershell
  pnpm start -c
  ```
- **Lưu ý khi đăng nhập/đăng ký để test:**
  1. **Không dùng tài khoản mock (`user@meetup.dev`)** khi `EXPO_PUBLIC_USE_MOCK_API=false` — hãy mở màn **Đăng ký** (`POST /api/v1/auth/register`) để tạo 2 tài khoản thật trên DB.
  2. **Không dùng nút "Tiếp tục với Google" lúc này:** `services/googleAuth.ts` chủ động ném `google_unavailable` khi `USE_MOCK_API=false`, còn `services/authService.ts` đang gọi `POST /auth/google` trong khi BE dùng OAuth redirect `GET /api/v1/auth/google`.
  3. **Lỗi xảy ra ngay SAU khi đăng nhập thành công:** Ngay khi vào app, tab layout & tab Bản đồ gọi `useFriendRequestsSync()` và `useFriends()` trong `services/friendshipService.ts` (đang gọi `res.data.map(...)` trên `OffsetPage` và gửi `?direction=incoming|outgoing` → BE trả `400 INVALID_INPUT`), và tab Cá nhân gọi `/users/me/preferences` → BE trả `404`. Sửa **P0 & P1** bên dưới sẽ hết ngay lỗi này.

---

## 2. Lộ trình ưu tiên còn lại cho FE1 (để test đầy đủ FE2)

*(FE1 đã hoàn thành trong PR #23–#25: danh sách & phản hồi lời mời meetup `FE-08`, `POST /meetups/:meetupId/invitations`, sở thích meetup cơ bản `FE-09`, bình chọn & chốt địa điểm `FE-12`.)*

| Mức độ | Hạng mục & File còn lại | Lý do ưu tiên | Mở khóa cho tính năng FE2 nào |
|---|---|---|---|
| **P0** | **Bạn bè (`FE-03`)** — `services/friendshipService.ts`, `store/useFriendStore.ts` | Đang lệch hoàn toàn shape response (`res.data.map` vs `OffsetPage.items`), lệch query param (`incoming\|outgoing` vs `received\|sent`), lệch body `{ recipientId }` và `:friendshipId` → gây lỗi ngay sau khi đăng nhập | Hết lỗi ở tab Bản đồ (`FE-05`), Chọn bạn chia sẻ vị trí (`FE-04`), Chat 1-1 (`FE-15`), hiển thị tên thật trong ETA & Map gợi ý (`FE-10`) |
| **P1** | **Hồ sơ, Sở thích mặc định & Auth edge cases (`FE-01`, `FE-02`)** — `services/profileService.ts`, `services/authService.ts`, `services/googleAuth.ts` | `profileService.ts` đang gọi sai path `/users/*` (`404`); `GET /auth/me` không trả field `role`; Google OAuth chưa nối | Không còn `404` ở tab Cá nhân; đồng bộ tên/sở thích sang Recommendation & Chat |
| **P2** | **Rời/Kết thúc Meetup, Ngân sách & AI Draft v2** — `app/(app)/meetup/[meetupId]/index.tsx`, `app/(app)/meetup/[meetupId]/preferences.tsx` | Thiếu nút gọi `POST .../leave` (STT 41), `POST .../finish` (STT 44), UI nhập `budgetVnd` và AI Draft v2 `POST .../preferences/suggest` (`schemaVersion: 2`) | Test giới hạn lịch sử chat sau `leftAt` (`FE-15`), vòng đời kết thúc meetup, và nạp `budgetVnd` + `aiSuggestionRevision` |
| **P3** | **Favorites, History, Invite Links, QR kết bạn, Admin** — `favorites.tsx`, `history.tsx`, `admin/users.tsx`, `FE-28`, `FE-29` | Còn là `PlaceholderScreen` hoặc chưa dựng UI (nút Favorite trong chi tiết quán của FE2 đã gắn sẵn API) | Hoàn chỉnh lịch sử, danh sách yêu thích, link mời, QR kết bạn, khóa tài khoản admin |

---

## 3. Chi tiết các lỗi lệch Contract & ESLint còn lại ở file FE1

### 3.1. `services/friendshipService.ts` & `store/useFriendStore.ts` (`FE-03` ↔ `BE-03`)

| Vị trí hiện tại | Code FE1 đang viết | Contract Backend thật (`fe-api-integration.md`) | Cần sửa thành |
|---|---|---|---|
| `search`, `listFriends`, `listRequests` | Đọc mảng phẳng `res.data.map(...)` | Trả về pagination `OffsetPage<T>`: `{ items, total, offset, limit }` (`FriendSearchResponse`, `FriendshipListResponse`) | Đọc `res.data.items.map(...)` và dùng type từ `@/types/api` |
| `listRequests` + `useFriendStore.ts` (`L184-185`) | Query `direction=incoming \| outgoing` | BE chỉ chấp nhận `direction?: 'received' \| 'sent'` (`FriendRequestsParams`) | Map `'incoming' → 'received'`, `'outgoing' → 'sent'` ở service |
| `sendRequest` (`L137`) | Body `{ targetUserId }` | BE bật `whitelist + forbidNonWhitelisted` và yêu cầu `{ recipientId }` (`SendFriendRequest`) | Gửi `{ recipientId: targetUserId }` |
| `sendRequest` response (`L138-140`) | Trông đợi `{ status: 'pending', request }` hoặc `{ status: 'accepted', friend }` | `POST /friends/requests` trả `FriendshipResponse` (`id, userAId, userBId, requestedById, status, requestedAt, ...`) khi dùng `recipientId` | Chuẩn hóa adapter theo `FriendshipResponse` (hoặc gọi `loadFriends()` / `loadRequests()` để đồng bộ `user`) |
| `unfriend` (`L38`, `L160`) | `DELETE /friends/${userId}` | BE nhận `:friendshipId` (`DELETE /api/v1/friends/:friendshipId`), không nhận `userId` | Lưu `friendshipId` trong model `Friend` (từ `FriendshipListItemResponse.id`) và truyền `friendshipId` |
| `cancelRequest` (`L154-157`) | `DELETE /friends/requests/${requestId}` | BE không có endpoint hủy lời mời gửi đi (chỉ có `accept` / `reject` cho người nhận) | Ẩn/khóa thao tác hủy lời mời gửi đi hoặc kiểm tra với BE nếu cần bổ sung |
| `FRIEND_SERVER_CODES` (`L62-69`) | `SELF_FRIEND_REQUEST`, `FRIEND_REQUEST_EXISTS`, `ALREADY_FRIENDS`, `USER_NOT_FOUND`, `FRIEND_REQUEST_NOT_FOUND` | BE trả `SELF_FRIENDSHIP`, `FRIEND_USER_NOT_FOUND`, `FRIENDSHIP_ALREADY_EXISTS`, `FRIENDSHIP_RESPONSE_FORBIDDEN`, `FRIENDSHIP_NOT_FOUND`, `FRIENDSHIP_NOT_PENDING`, `FRIENDSHIP_NOT_ACCEPTED` | Cập nhật `FRIEND_SERVER_CODES` khớp mã lỗi thật từ BE hoặc dùng `getApiErrorText` từ `utils/apiError.ts` |

### 3.2. `services/profileService.ts` (`FE-02` ↔ `BE-02`)

| Vị trí hiện tại | Code FE1 đang viết | Contract Backend thật | Cần sửa thành |
|---|---|---|---|
| `PROFILE_PATHS.me` (`L23`) | `PATCH /users/me` | `PATCH /auth/profile` (hoặc `/auth/me`) nhận `UpdateProfileRequest` (`{ displayName?, avatarUrl?, preferences? }`) | Đổi path sang `/auth/profile` |
| `PROFILE_PATHS.preferences` (`L25`) | `GET` / `PUT /users/me/preferences` | `GET /auth/preferences`, `PUT /auth/preferences` (`{ tags: PreferenceInput[] }`) trả `UserPreferenceResponse` | Đổi path sang `/auth/preferences` |
| `PROFILE_PATHS.activityTags` (`L26`) | `GET /activity-tags` | Public endpoint `GET /auth/activity-tags` (`ActivityTagResponse[]`) | Đổi path sang `/auth/activity-tags` |
| `PROFILE_PATHS.avatar` (`L24`) | `POST /users/me/avatar` (multipart) | BE chưa có endpoint upload avatar riêng; `PATCH /auth/profile` nhận `avatarUrl?: string \| null` | Tạm ẩn upload file avatar hoặc cho phép nhập/xóa `avatarUrl` qua `PATCH /auth/profile` |

### 3.3. `services/authService.ts` (`FE-01` ↔ `BE-01`)

| Vị trí | Chi tiết cần lưu ý |
|---|---|
| `toUser` (`L46-55`) | `GET /api/v1/auth/me` của BE trả `{ id, email, displayName, avatarUrl }`, **không có field `role`**. Nên đặt fallback `role: dto.role ?? 'user'` để tránh `user.role === undefined`. |
| `loginWithGoogle` (`L74-77`) & `services/googleAuth.ts` | FE1 đang gọi `POST /auth/google` với `{ idToken }`, nhưng BE triển khai Passport OAuth Web Redirect `GET /api/v1/auth/google` → `GET /api/v1/auth/google/callback` (STT 3–4). Cần chốt với BE luồng deep link callback hoặc giữ đăng nhập Email trong lúc test. |

### 3.4. Lưu ý Breaking Change: Preference Draft v2 (BE PR #17 — `FE-09`)
Trong `types/api.ts`, `SuggestMeetupPreferencesRequest` và `SuggestMeetupPreferencesResponse` đã được đồng bộ lên **schemaVersion 2**:
- Không gửi mảng `conversation` từ client nữa; BE tự giữ session trên Redis (`suggestionId`, `revision`, `skipBudget?: boolean`, hỗ trợ thêm `'audio/m4a'`).
- Hiển thị `effectivePreferences` (bao gồm profile fallback), chỉ gửi `PUT /meetups/:meetupId/preferences` khi người dùng xác nhận rõ ràng, truyền kèm cả `aiSuggestionId` **và** `aiSuggestionRevision` lấy từ `confirmation`.
- Nếu cần xử lý lỗi đặc thù của draft AI (`PREFERENCE_DRAFT_NOT_FOUND`, `PREFERENCE_DRAFT_CONFLICT`, `PREFERENCE_DRAFT_STALE`, `PREFERENCE_DRAFT_UNAVAILABLE`), toàn bộ thông báo song ngữ đã có sẵn trong `locales/vi.json` & `locales/en.json` qua `getApiErrorText`.

### 3.5. Hai lỗi ESLint React Compiler đang tồn tại ở file FE1
Khi chạy `pnpm lint`, vẫn còn 2 lỗi `react-hooks/set-state-in-effect` nằm trong file thuộc phạm vi FE1 (FE2 giữ nguyên để không đụng code FE1):
- `hooks/useAsyncResource.ts:26` — gọi `reload()` chứa `setState` đồng bộ trong `useEffect`.
- `hooks/useMeetupDetail.ts:42` — gọi `void reload()` chứa `setState` đồng bộ trong `useEffect`.

*(Khuyến nghị sửa: tách hàm thuần `async` trả về Promise ra ngoài hoặc chạy qua async IIFE / `.then().catch()`, gọi `setState` trong callback async có cờ `active` cleanup.)*

---

## 4. Bảng toàn bộ API & Socket Events thuộc phạm vi FE1

### 4.1. Auth & Profile (`FE-01`, `FE-02`)

| STT | Endpoint | Auth | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|---|
| 1 | `POST /api/v1/auth/register` | Public | `RegisterRequest` → `AuthResponse` | `services/authService.ts` *(đã gắn)* |
| 2 | `POST /api/v1/auth/login` | Public | `LoginRequest` → `AuthResponse` | `services/authService.ts` *(đã gắn)* |
| 3–4 | `GET /api/v1/auth/google` & `/callback` | Public | OAuth browser/deep link → `AuthResponse` | `services/googleAuth.ts`, `services/authService.ts` *(chưa gắn)* |
| 5 | `POST /api/v1/auth/refresh` | Public | `RefreshTokenRequest` → `AuthResponse` | `services/authService.ts` *(đã gắn)* |
| 6 | `POST /api/v1/auth/logout` | Public | `RefreshTokenRequest` → `204` | `services/authService.ts` *(đã gắn)* |
| 7 | `GET /api/v1/auth/me` | Bearer | → `UserProfileResponse` | `services/authService.ts` *(cần thêm fallback `role`)* |
| 8–9 | `PATCH /api/v1/auth/profile` *(hoặc `/auth/me`)* | Bearer | `UpdateProfileRequest` → `UserProfileResponse` | `services/profileService.ts` *(cần sửa path)* |
| 10 | `GET /api/v1/auth/preferences` | Bearer | → `UserPreferenceResponse` | `services/profileService.ts` *(cần sửa path)* |
| 11 | `PUT /api/v1/auth/preferences` | Bearer | `SaveUserPreferencesRequest` → `UserPreferenceResponse` | `services/profileService.ts` *(cần sửa path)* |
| 12 | `GET /api/v1/auth/activity-tags` | Public | → `ActivityTagResponse[]` | `services/profileService.ts` *(cần sửa path)* |

### 4.2. Bạn bè & QR kết bạn (`FE-03`, `FE-29`)

| STT | Endpoint | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|
| 19 | `GET /api/v1/friends/search` | `SearchFriendsParams` → `FriendSearchResponse` | `services/friendshipService.ts` *(cần sửa `OffsetPage`)* |
| 20 | `GET /api/v1/friends` | `FriendPageParams` → `FriendshipListResponse` | `services/friendshipService.ts` *(cần sửa `OffsetPage`)* |
| 21 | `GET /api/v1/friends/requests` | `FriendRequestsParams` (`received \| sent`) → `FriendshipListResponse` | `services/friendshipService.ts` *(cần sửa param + `OffsetPage`)* |
| 29 | `POST /api/v1/friends/requests` | `SendFriendRequest` → `FriendshipResponse \| QrFriendRequestResponse` | `services/friendshipService.ts` *(cần sửa body `{ recipientId }`)* |
| 30 | `POST /api/v1/friends/requests/:requestId/accept` | → `FriendshipResponse` | `services/friendshipService.ts` *(cần khớp response DTO)* |
| 31 | `POST /api/v1/friends/requests/:requestId/reject` | → `FriendshipResponse` | `services/friendshipService.ts` |
| 32 | `DELETE /api/v1/friends/:friendshipId` | Param là `friendshipId` → `204` | `services/friendshipService.ts` *(cần sửa sang `friendshipId`)* |
| 22–28 | QR kết bạn: `GET/DELETE /friends/public-handle`, `POST /friends/public-handle/rotate`, `GET /friends/qr-profiles/:publicHandle`, `POST /friends/qr-sessions`, `GET /friends/qr-sessions/:token`, `DELETE /friends/qr-sessions/:sessionId`, `POST /friends/requests { recipientPublicHandle \| qrSessionToken }` | `PublicQrProfileResponse`, `TemporaryQrProfileResponse`, `CreateFriendQrSessionResponse`, `PublicHandleResponse` | `services/friendQrService.ts`, `app/(app)/friend/{qr,scan,add}.tsx` (`FE-29`, *đã gắn, path khớp `friends.controller.ts`*) |

### 4.3. Meetup, Lời mời, Sở thích + Ngân sách/AI v2, Vote/Finish & Invite Links (`FE-07`, `FE-08`, `FE-09`, `FE-12`, `FE-28`)

| STT | Endpoint | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|
| 33 | `POST /api/v1/meetups` | `CreateMeetupRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 34 | `GET /api/v1/meetups` | `MeetupPageParams` → `MeetupListResponse` | `services/meetupService.ts` *(đã gắn)* |
| 35 | `GET /api/v1/meetups/history` | `MeetupPageParams` → `MeetupHistoryListResponse` | `meetupService.listHistory` + `app/(app)/history.tsx` (`FE-14`, *đã gắn*) |
| 36 | `GET /api/v1/meetups/:meetupId` | → `MeetupDetailResponse` *(participants có `budgetVnd`)* | `services/meetupService.ts` *(đã gắn)* |
| 37 | `PATCH /api/v1/meetups/:meetupId` | `UpdateMeetupRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 38 | `POST /api/v1/meetups/:meetupId/invitations` | `InviteParticipantsRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn PR #23)* |
| 39 | `POST /api/v1/meetups/:meetupId/invitations/accept` | → `MeetupDetailResponse` | `app/(app)/meetup/invitations.tsx` *(đã gắn PR #23)* |
| 40 | `POST /api/v1/meetups/:meetupId/invitations/reject` | → `MeetupDetailResponse` | `app/(app)/meetup/invitations.tsx` *(đã gắn PR #23)* |
| 41 | `POST /api/v1/meetups/:meetupId/leave` | → `MeetupDetailResponse` | `app/(app)/meetup/[meetupId]/index.tsx` *(chưa gắn)* |
| 42 | `DELETE /api/v1/meetups/:meetupId/participants/:userId` | → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 43 | `POST /api/v1/meetups/:meetupId/cancel` | → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 44 | `POST /api/v1/meetups/:meetupId/finish` | → `MeetupDetailResponse` | Màn chi tiết / vote meetup *(chưa gắn)* |
| 45 | `GET /api/v1/meetups/:meetupId/preferences` | → `MeetupMemberPreferenceResponse` *(có `budgetVnd`)* | `services/meetupPreferenceService.ts` *(đã gắn PR #24)* |
| 46 | `PUT /api/v1/meetups/:meetupId/preferences` | `SetMeetupPreferencesRequest` (`preferences`, `budgetVnd?`, `aiSuggestionId?`, `aiSuggestionRevision?`) → `MeetupMemberPreferenceResponse` | `services/meetupPreferenceService.ts` *(đã gắn tags, UI `budgetVnd` và gửi kèm `aiSuggestionId` + `aiSuggestionRevision` khi lưu từ bản nháp AI)* |
| 47 | `GET /api/v1/meetups/:meetupId/preferences/summary` | → `MeetupPreferenceSummaryResponse` | `services/meetupPreferenceService.ts` *(đã gắn PR #24)* |
| 47a | `POST /api/v1/meetups/:meetupId/preferences/suggest` | `SuggestMeetupPreferencesRequest` → `SuggestMeetupPreferencesResponse` (`schemaVersion: 2`) | `services/meetupPreferenceService.ts` + `components/meetup/PreferenceAiAssistant.tsx` *(đã gắn: nhập chữ; chưa gửi giọng nói `audioBase64`)* |
| 48 | `PUT /api/v1/meetups/:meetupId/recommendation-runs/:runId/vote` | `CastMeetupVoteRequest` → `CastMeetupVoteResponse` | `services/meetupVoteService.ts` & `vote.tsx` *(đã gắn PR #25)* |
| 49 | `POST /api/v1/meetups/:meetupId/recommendation-runs/:runId/finalize` | `FinalizeMeetupRequest` → `FinalizeMeetupResponse` | `services/meetupVoteService.ts` & `vote.tsx` *(đã gắn PR #25)* |
| 50–53 | Bộ endpoint Invite links (`/meetups/:id/invite-links*`, `/meetup-invites/:token/*`) | `CreateMeetupInviteLinkRequest`, `MeetupInviteLinkResponse`, `MeetupInvitePreviewResponse`, `AcceptMeetupInviteResponse` | `services/meetupInviteService.ts`, `components/meetup/InviteLinkSection.tsx`, `app/(app)/invite/[token].tsx` (`FE-28`, *đã gắn — path revoke/preview chờ BE-33 xác nhận*) |

### 4.4. Favorites & Admin (`FE-14`, `FE-18`)

| STT | Endpoint | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|
| 61–63 | `GET/POST/DELETE /api/v1/favorites/places` | `AddFavoritePlaceRequest`, `FavoritePlaceResponse` | `store/useFavoriteStore.ts` + `app/(app)/favorites.tsx` (`FE-14`, *đã gắn*) |
| 71–72 | `POST/DELETE /api/v1/admin/accounts/:accountId/lock` | `AdminAccountLockRequest` → `AdminAccountLockResponse` | `services/adminService.ts` + `app/(app)/admin/users.tsx` (`FE-18`, *đã gắn*; list tài khoản/báo cáo/số liệu là API **đề xuất**, chờ BE-19) |

### 4.5. Socket.IO `/realtime` Events liên quan tới FE1

| Event | Ý nghĩa cho FE1 |
|---|---|
| `MeetupCreated.v1`, `MeetupUpdated.v1`, `MeetupCancelled.v1`, `MeetupFinished.v1` | Cập nhật `useMeetupStore` / danh sách lời mời & chi tiết meetup (`hooks/useMeetupRealtime.ts` đã lắng nghe) |
| `MeetupMemberChanged.v1`, `MeetupInviteLinkAccepted.v1` | Refetch chi tiết meetup để cập nhật danh sách thành viên |
| `PreferenceUpdated.v1` | Refetch `GET /meetups/:meetupId/preferences/summary` |
| `VoteUpdated.v1`, `MeetupFinalized.v1` | Refetch run / cập nhật số phiếu và trạng thái chốt địa điểm |

---

## 5. Tài nguyên dùng chung đã có sẵn (FE1 tái sử dụng trực tiếp)

Để tránh trùng lặp code và xung đột, FE1 **không cần viết lại** các module sau:
- **`types/api.ts`:** Đầy đủ toàn bộ request/response DTO tới Backend PR #17 & PR #18 (bao gồm `SuggestMeetupPreferences*` v2, `RecommendationPlaceDetailsResponse`, `NormalizedPlaceOpeningHours`, `PlacePriceLevel`, `PlaceBusinessStatus`, `latestRecommendationRunId?`).
- **`utils/apiError.ts` + `locales/vi.json` / `locales/en.json` (`api_errors.*`):** Chứa `normalizeApiError(err)` (giữ nguyên `serverCode` và `status` qua interceptor) và `getApiErrorText(t, err)` dịch tự động toàn bộ **72 mã lỗi Backend** sang song ngữ Việt/Anh (`api_errors.*` + fallback HTTP `429`/`503` + `errors.*`). FE1 có thể dùng chung trực tiếp cho mọi form/màn hình mới.
- **`utils/placeDetails.ts`:** Các helper `formatOpeningPeriods`, `getPriceLevelLabel`, `getBusinessStatusInfo`, `toSafeExternalUrl`, `toSafePhoneUri` — dùng lại được cho màn Favorites / History nếu hiển thị chi tiết địa điểm.
- **`services/recommendationService.ts` & `store/useRecommendationStore.ts`:** Đã có sẵn `castVote`, `finalizeMeetup`, `listFavorites`, `addFavorite`, `removeFavorite`, `recordFeedback`, và `getRunPlaceDetails`.
- **`hooks/useSocket.ts` & `hooks/useMeetupRealtime.ts`:** Socket singleton `/realtime` kèm JWT auth tự làm mới, heartbeat và `joinMeetup`.
- **`services/systemService.ts`:** Service kiểm tra `getHealth()` và `getReadiness()`.
- **Quy ước bắt buộc toàn app:**
  - Song ngữ **chỉ** thông qua `locales/vi.json` & `locales/en.json` + `useTranslation()` (tuyệt đối không dùng `isVi`/`isEn`).
  - Hỗ trợ Dark/Light mode đầy đủ qua `useTheme()`.
  - Có Skeleton loading, Pull-to-Refresh (`RefreshControl`), và chặn double-tap bằng `useSinglePress` / `disabled`.

---

## 6. Kịch bản Test E2E liên thông FE1 ↔ FE2 (sau khi sửa P0–P1)

1. **Khởi động Backend:** Chạy `docker compose up -d redis postgres`, `npm run migration:run`, `npm run start:dev` ở `Meet-Up-Mobile-App-BE`; vào màn Dev Hiệu năng ở FE kiểm tra thẻ Backend System Status hiện `PostgreSQL: Hoạt động`, `Redis: Hoạt động`, `Outbox Worker: Hoạt động`.
2. **Tạo 2 tài khoản thật (FE1):** Đăng ký `User A` và `User B` trên 2 thiết bị/máy ảo.
3. **Kết bạn (FE1 P0):** `User A` tìm kiếm `User B`, gửi lời mời kết bạn (`POST /friends/requests { recipientId }`), `User B` chấp nhận (`POST /friends/requests/:requestId/accept`).
4. **Chia sẻ vị trí & Bản đồ bạn bè (FE2):** Cả hai bật chia sẻ vị trí ở *Cài đặt vị trí*; kiểm tra trên *Bản đồ bạn bè* thấy marker thật (tự cập nhật realtime qua `friend:location:updated`, đổi sang `Chế độ vị trí gần đúng ~1.1km` thấy tọa độ làm tròn).
5. **Tạo Meetup & Nhận lời mời (FE1 PR #23):** `User A` tạo Meetup mời `User B`; `User B` mở màn Lời mời nhấn Chấp nhận (`POST .../invitations/accept`).
6. **Sở thích nhóm (FE1 PR #24 / P2):** Cả hai chọn sở thích (hoặc thêm `budgetVnd` + AI draft v2) và lưu qua `PUT .../preferences`.
7. **Gợi ý địa điểm, Live Place Details & AI Giải thích (FE2 + BE PR #18):** Mở màn Gợi ý địa điểm từ chi tiết Meetup → kiểm tra Top 5 hiển thị tên thật, loại địa điểm, mức giá, trạng thái kinh doanh; mở màn Chi tiết địa điểm thấy thẻ *Thông tin địa điểm & Liên hệ* (nút gọi điện, website), *Lịch mở cửa hàng tuần*, và nút *Chỉ đường* mở đúng `googleMapsUri`; mở *Vì sao gợi ý?* xem giải thích Gemini AI (`source === 'ai'` hoặc fallback).
8. **Bình chọn, Chốt, Chat nhóm & Chat 1-1 (FE1 PR #25 + FE2):** Vote thử địa điểm, chốt địa điểm, nhắn tin kèm ảnh/tệp/vị trí trong Chat nhóm Meetup và Chat 1-1 giữa `User A` và `User B`.
