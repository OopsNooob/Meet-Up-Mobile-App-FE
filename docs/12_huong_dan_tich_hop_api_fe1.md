# Hướng dẫn Tích hợp API Backend cho Frontend 1 (FE1)

> **Tài liệu đối chiếu chuẩn từ Backend & Frontend (cập nhật 08/12/2026):**
> - **Backend chính (`main`):** commit `a39cf5c` (**Merge PR #19 — Phase 9.1–9.5**: Lịch hẹn 2 nhánh, Time Poll, Đổi giờ/Cập nhật gợi ý, Tạo mới chu kỳ, Đóng thu thập sớm, Push 9.5) — [`fe-api-integration.md`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-integration.md) & [`fe-api-types.ts`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-types.ts)
> - **Backend PR #18 (`hao/feat`):** commit `26a90e7` (`GET .../place-details`) hiện **chưa merge vào `main`** — FE2 đã tự bỏ qua lỗi `404` khi gọi endpoint này.
> - **Frontend hiện tại (`main` `8c4c1d2` + bản cập nhật FE2 mới nhất):** đã merge PR #23–#25, PR #29, PR #31, PR #38 (mock FE-30/34/35), cùng bản gắn API PR #19 & sửa lỗi Push 9.5 cho **FE2** (`changeSchedule`, `startNewCollection`, `closePreferenceCollectionEarly`, `reopen` có hạn mới, `refresh: true`, `getDevicePushTokenAsync`, `chatForegroundTracker`, 97 mã lỗi song ngữ).
> - **TypeScript Contracts & Lỗi dùng chung:** [`types/api.ts`](../types/api.ts), [`services/meetupSchedulingService.ts`](../services/meetupSchedulingService.ts) & [`utils/apiError.ts`](../utils/apiError.ts) (**97 mã lỗi API** song ngữ Việt/Anh qua `locales/vi.json` & `locales/en.json`).
> - **Phân công màn hình FE1 vs FE2:** [`MeetUp_Frontend_Assignment.md`](./MeetUp_Frontend_Assignment.md)

---

## 1. Giải đáp lỗi khi đăng nhập để test với Backend thật

**Tóm tắt ngắn gọn:** FE1 **đã gắn xong API Đăng nhập, Hồ sơ và Kết bạn từ PR #29 & PR #31** (`services/authService.ts`, `services/profileService.ts`, `services/friendshipService.ts`, `services/friendQrService.ts`). Vì vậy nếu bạn bị lỗi ngay lúc đăng nhập hoặc vừa vào app để test FE2, nguyên nhân thường không phải do thiếu `POST /auth/login` ở FE1 mà đến từ **4 điểm hạ tầng / contract** sau:

### 1.1. 5 migration Backend mới ở PR #19 + cấu hình `.env`
Nhánh Backend `main` (`a39cf5c`, PR #19) đã thêm tiếp **5 migration mới** (`1792400000000` đến `1792440000000`) nối sau 8 migration trước đó (`1792320000000` → `1792390000000`). Nếu Postgres local chưa chạy migration mới nhất, các truy vấn meetup / time poll / notification deliveries sẽ lỗi.

Khi khởi động Backend local ở `Meet-Up-Mobile-App-BE`:
```powershell
npm run migration:run
npm run start:dev
```
*(Đảm bảo Redis đang chạy khớp `REDIS_URL`, và `.env` của BE đã bật `RECOMMENDATION_PROVIDER_BUDGET_ENABLED=true`, `CLOUDINARY_ENABLED=true`, `MEETUP_TIME_POLL_CREATION_ENABLED=true`, `FIREBASE_ENABLED=true`.)*
Kiểm tra nhanh `GET /api/v1/health` → `200` và `GET /api/v1/health/ready` → `200` (hoặc xem thẻ **Backend System Status** trong app).

### 1.2. Dùng tài khoản mock hoặc quên xóa cache Metro sau khi đổi `.env`
- Khi `EXPO_PUBLIC_USE_MOCK_API=false`, **không đăng nhập bằng tài khoản mock** (`user@meetup.dev`) vì user đó không tồn tại trong Postgres local. Hãy vào màn **Đăng ký** (`POST /api/v1/auth/register`) để tạo tối thiểu 2 tài khoản thật (`User A`, `User B`).
- **Không dùng nút "Tiếp tục với Google"** khi chạy test nhanh vì BE dùng Passport OAuth redirect (`GET /api/v1/auth/google` → `/callback`, phụ thuộc `GOOGLE_LOGIN_ENABLED`), chưa khớp luồng token trực tiếp trên mobile.
- Sau mỗi lần sửa `.env`, khởi động lại Metro kèm xóa cache:
  ```powershell
  pnpm start -c
  ```

### 1.3. Chạy trên Web Browser (bị chặn CORS / sai `10.0.2.2`)
`src/configure-app.ts` của Backend chưa bật `enableCors()`, và trình duyệt Web không truy cập được IP máy ảo `10.0.2.2`:
- **Android Emulator:** `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api/v1`
- **Thiết bị thật cùng Wi-Fi:** `EXPO_PUBLIC_API_URL=http://<IP-LAN-may-dev>:3000/api/v1`

### 1.4. Vào được app nhưng lỗi/lệch khi đi từ Meetup sang FE2
Ngay cả khi đăng nhập thành công, luồng **Tạo Meetup (1 giờ hoặc Poll giờ) → Bình chọn/Chốt giờ → Sở thích theo chu kỳ/vòng → Gợi ý địa điểm (FE2) → Bình chọn/Chốt quán** vẫn cần FE1 cập nhật **6 đầu việc theo BE PR #19** ở Mục 2 & Mục 3 bên dưới.

---

## 2. 6 đầu việc FE1 cần gắn/cập nhật theo Backend PR #19 (`a39cf5c`) để test thông suốt FE2

*(Ghi chú: FE1 đã hoàn thành Auth, Profile, Friends, QR ở PR #29, Admin/Budget/AI cơ bản ở PR #31, và mockup FE-30/34/35 ở PR #38. Bảng dưới đây tổng hợp các API FE1 **cần gắn thật hoặc cập nhật contract** để test liên thông với FE2.)*

| Mức độ | Hạng mục & File FE1 | Thay đổi ở Backend (`a39cf5c` — PR #19) | Ảnh hưởng tới test FE2 |
|---|---|---|---|
| **P0** | **Tạo Meetup 2 nhánh + Hạn phản hồi (API 33)** — `services/meetupService.ts`, `app/(app)/meetup/create.tsx` | `POST /api/v1/meetups` hỗ trợ trực tiếp nhánh **Hẹn ngay** (`scheduledAt`, `preferenceDeadlineAt?`) **hoặc** nhánh **Bình chọn giờ** (`timePoll: { options }`, `preferenceDeadlineAt`); có cờ `MEETUP_TIME_POLL_CREATION_ENABLED` (`409 MEETUP_TIME_POLL_UNAVAILABLE`) | Tạo meetup thật có poll & hạn sở thích ngay từ BE thay vì `useTimePollStore.create` mock |
| **P0** | **Đọc Canonical Detail & Active Run** — `services/meetupService.ts`, `types/meetup.ts` | `MeetupDetailResponse` dùng `activeRecommendationRunId`, `scheduledAt: string \| null`, `scheduleStatus?: 'PENDING'`, `scheduleRevision`, `collectionCycle`, `preferenceCollectionStatus`, `preferenceRound`, `preferenceDeadlineAt`, `preferenceClosedAt`, `preferenceDeadlinePassed`, `timePoll` | FE2 cần đầy đủ metadata chu kỳ/vòng/lịch để hiển thị đúng 4 trạng thái sở thích, đổi giờ, đóng sớm và gợi ý |
| **P0** | **Thay Mock `FE-30` Bình chọn & Chốt giờ bằng API thật** — `services/meetupTimePollService.ts`, `store/useTimePollStore.ts`, `time-poll.tsx` | BE đã có `PUT .../time-poll/votes/me`, `POST .../time-poll/finalize`, và `POST .../preference-collection/close-early` (chốt giờ + đóng sớm khi poll còn mở). Service dùng chung [`meetupSchedulingService.ts`](../services/meetupSchedulingService.ts) **đã dựng sẵn** | Cho phép User A & B bình chọn giờ thật, host chốt giờ chính thức để mở khóa **Tìm địa điểm** của FE2 |
| **P0** | **Sở thích nhóm theo Privacy & Vòng/Đợt mới** — `services/meetupPreferenceService.ts`, `types/preference.ts`, `preferences.tsx` | Bỏ `submittedCount`/`fallbackCount` ở summary; thêm `maxTravelSeconds` (1–10.800s), `travelMode` (`TWO_WHEELER` \| `DRIVE`), AI `travel_limit`/`travel_mode`, tag 2 cấp `parentActivityTagId`, và bắt buộc gửi `expectedCollectionCycle` + `expectedPreferenceRound` sau khi **Tạo mới** (`start-new`), xử lý khóa form khi quá hạn/đóng sớm/khóa vòng | Cho phép thành viên nhập lại sở thích khi FE2 mở vòng (`reopen`) hoặc tạo đợt mới (`start-new`), không crash vì thiếu field privacy |
| **P1** | **Preview link mời khi `PENDING`** — `services/meetupInviteService.ts`, `app/(app)/invite/[token].tsx` | `GET /meetup-invites/:token/preview` trả `scheduledAt: null` + `scheduleStatus: 'PENDING'` thay vì `timeSelection` mock | Người nhận link khi meetup đang chọn giờ vào thẳng luồng bình chọn giờ rảnh thật |
| **P1** | **Vote & Finalize theo Active Run** — `services/meetupVoteService.ts`, `hooks/useMeetupVote.ts` | Dùng `meetup.activeRecommendationRunId`, chỉ vote/finalize khi `run.status === 'COMPLETED' && run.preferenceRound !== null && run.contextStatus === 'CURRENT_CONTEXT'` | Sau khi FE2 đổi giờ (`PATCH .../schedule`) + cập nhật gợi ý (`refresh: true`), FE1 vote/finalize đúng run mới |
| **P2** | **Tùy chọn (không chặn test FE2)** — `PreferenceAiAssistant.tsx`, `googleAuth.ts`, `admin/users.tsx`, `moments/*`, `feed.tsx` | Voice `audioBase64`, Google OAuth redirect, Admin Directory; **Khoảnh khắc (`FE-34`) & Bảng tin (`FE-35`)** tiếp tục giữ mock vì BE Phase 9.7–9.8 chưa phát hành | Chỉ mở rộng trải nghiệm, không chặn test FE2 hiện tại |

---

## 3. Chi tiết kỹ thuật 6 cập nhật cho FE1 (theo BE `a39cf5c`)

### 3.1. `services/meetupService.ts` & `app/(app)/meetup/create.tsx` — Tạo Meetup 2 nhánh & Canonical Detail
- Trong `create.tsx` & `meetupService.ts` (`L204`): chuyển payload sang `CreateMeetupV2Request` (`CreateMeetupRequest | CreateMeetupWithTimePollRequest`); khi `scheduleMode === 'poll'`, gửi `timePoll: { options: timeOptions.map(d => d.toISOString()) }` + `preferenceDeadlineAt` ngay trong `POST /api/v1/meetups`, và bỏ gọi `useTimePollStore.getState().create(...)` mock phía sau. Khi `scheduleMode === 'fixed'`, gửi `scheduledAt` + `preferenceDeadlineAt?`. Nếu gặp `409 MEETUP_TIME_POLL_UNAVAILABLE` (`getApiErrorText`), giữ nguyên dữ liệu form để Organizer chuyển sang hẹn 1 giờ.
- Trong `meetupService.ts` (`toMeetup` quanh `L141` & `toDetail`): đổi từ `dto.latestRecommendationRunId` sang **`dto.activeRecommendationRunId ?? dto.latestRecommendationRunId ?? null`**, đồng thời map đủ `scheduleStatus`, `scheduleRevision`, `collectionCycle`, `preferenceCollectionStatus`, `preferenceRound`, `preferenceDeadlineAt`, `preferenceClosedAt`, `preferenceDeadlinePassed`, `timePoll` (và chú ý `scheduledAt` có thể `null` khi `PENDING`).

### 3.2. Thay Mock `FE-30` bằng `meetupSchedulingService` (`services/meetupTimePollService.ts`, `store/useTimePollStore.ts`, `time-poll.tsx`)
- Xóa `AsyncStorage` mock trong `meetupTimePollService.ts`, tái sử dụng trực tiếp [`services/meetupSchedulingService.ts`](../services/meetupSchedulingService.ts):
  - `replaceTimePollVotes(meetupId, { optionIds, expectedCollectionCycle })` → `PUT /api/v1/meetups/:meetupId/time-poll/votes/me` (`[]` để bỏ chọn hết; truyền `expectedCollectionCycle` khi `collectionCycle > 1`).
  - `finalizeTimePoll(meetupId, { optionId, expectedCollectionCycle?, invitationDeadlineAt?, voteDeadlineAt? })` → `POST /api/v1/meetups/:meetupId/time-poll/finalize` (kèm xử lý xung đột `409 MEETUP_TIME_DEADLINE_CONFLICT`).
  - Khi poll đang mở mà Host muốn chốt giờ & đóng thu thập sớm ngay: gọi `closePreferenceCollectionEarly(meetupId, { expectedRound, expectedCollectionCycle?, optionId, invitationDeadlineAt?, voteDeadlineAt? })`.
- Đọc dữ liệu `timePoll` (`status`: `'OPEN' | 'AWAITING_FINALIZATION' | 'FINALIZED' | 'EXPIRED' | 'CLOSED'`, `options[].voteCount` chỉ có với Host, `myOptionIds`, `chosenOptionId`, `closedAt`) từ `GET /api/v1/meetups/:meetupId` và lắng nghe `MeetupTimeConfirmed.v1` / `MeetupScheduleChanged.v1` / `PreferenceCollectionChanged.v1` để refetch.

### 3.3. Privacy Contract & Sở thích theo Vòng/Chu kỳ (`services/meetupPreferenceService.ts`, `types/preference.ts`, `preferences.tsx`)
- Gỡ phụ thuộc vào `submittedCount` và `fallbackCount` (đã bị BE xóa khỏi `GET .../preferences/summary`) và coi trường cá nhân của thành viên khác là optional.
- Bổ sung `maxTravelSeconds` (`1–10.800` giây), `travelMode` (`'TWO_WHEELER' | 'DRIVE' | null`), AI `travelLimitAction` / `travelModeAction` / `clarification: 'travel_limit' | 'travel_mode'`, cây tag 2 cấp qua `parentActivityTagId`.
- **Phạm vi vòng & chu kỳ mới (`MeetupPreferenceWriteScope`):** Đọc `collectionCycle` & `preferenceRound` từ detail và truyền kèm `expectedCollectionCycle` + `expectedPreferenceRound` trong `PUT /meetups/:meetupId/preferences` & `POST .../preferences/suggest` (bắt buộc sau khi Host bấm **Tạo mới** ở FE2!).
- Chuyển form sở thích sang chỉ đọc khi `preferenceDeadlinePassed === true`, `preferenceClosedAt` có giá trị, hoặc `preferenceCollectionStatus === 'LOCKED'`, và xử lý các mã `409` qua `getApiErrorText`.

### 3.4. `services/meetupInviteService.ts` & `app/(app)/invite/[token].tsx` — Preview Link mời khi `PENDING`
- Cập nhật UI kiểm tra `data.scheduleStatus === 'PENDING' || !data.scheduledAt` để hiển thị **Đang chọn giờ** (thay cho field mock `data.timeSelection`), và sau khi `accept` thì mở chi tiết meetup bằng Bearer token để tải `timePoll`.

### 3.5. `services/meetupVoteService.ts` & `hooks/useMeetupVote.ts` — Vote & Finalize đúng Run hiện hành
- Đọc `runId` từ `meetup.activeRecommendationRunId`.
- Chỉ cho phép vote/finalize khi `run.status === 'COMPLETED' && run.preferenceRound !== null && run.contextStatus === 'CURRENT_CONTEXT'` (và khớp `scheduleRevisionSnapshot` / `collectionCycleSnapshot`).

### 3.6. Hạng mục tùy chọn (chưa chặn test FE2)
- **Voice AI (`audioBase64`):** `components/meetup/PreferenceAiAssistant.tsx` có thể bổ sung thu âm `audio/m4a`.
- **Google OAuth (`services/googleAuth.ts`) & Admin Directory (`app/(app)/admin/users.tsx`):** phụ thuộc flag BE (`GOOGLE_LOGIN_ENABLED`, `ADMIN_DIRECTORY_API_ENABLED`).
- **Khoảnh khắc & Bảng tin (`FE-34`, `FE-35` ở PR #38):** tiếp tục giữ mock cục bộ cho tới khi Backend phát hành Phase 9.7–9.8.
- **Lưu ý Push & Socket dùng chung:** FE2 đã sửa `hooks/useFCM.ts` lấy native FCM/APNs token (`getDevicePushTokenAsync`), đợi auth hydrate trong `app/_layout.tsx`, hợp nhất tin nhắn theo `messageId` & `clientMessageId`, và bổ sung `MeetupTimeConfirmed.v1`, `MeetupScheduleChanged.v1`, `PreferenceCollectionChanged.v1` vào `hooks/useMeetupRealtime.ts`.

---

## 4. Bảng toàn bộ API & Socket Events thuộc phạm vi FE1

### 4.1. Auth & Profile (`FE-01`, `FE-02`)

| STT | Endpoint | Auth | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|---|
| 1 | `POST /api/v1/auth/register` | Public | `RegisterRequest` → `AuthResponse` | `services/authService.ts` *(đã gắn)* |
| 2 | `POST /api/v1/auth/login` | Public | `LoginRequest` → `AuthResponse` | `services/authService.ts` *(đã gắn)* |
| 3–4 | `GET /api/v1/auth/google` & `/callback` | Public | OAuth browser/deep link → `AuthResponse` | `services/googleAuth.ts` *(chờ flag `GOOGLE_LOGIN_ENABLED`)* |
| 5 | `POST /api/v1/auth/refresh` | Public | `RefreshTokenRequest` → `AuthResponse` | `services/authService.ts` *(đã gắn)* |
| 6 | `POST /api/v1/auth/logout` | Public | `RefreshTokenRequest` → `204` | `services/authService.ts` *(đã gắn)* |
| 7 | `GET /api/v1/auth/me` | Bearer | → `UserProfileResponse` | `services/authService.ts` *(đã gắn + probe role)* |
| 8–9 | `PATCH /api/v1/auth/profile` *(hoặc `/auth/me`)* | Bearer | `UpdateProfileRequest` → `UserProfileResponse` | `services/profileService.ts` *(đã gắn PR #29)* |
| 10 | `GET /api/v1/auth/preferences` | Bearer | → `UserPreferenceResponse` | `services/profileService.ts` *(đã gắn PR #29)* |
| 11 | `PUT /api/v1/auth/preferences` | Bearer | `SaveUserPreferencesRequest` → `UserPreferenceResponse` | `services/profileService.ts` *(đã gắn PR #29)* |
| 12 | `GET /api/v1/auth/activity-tags` | Public | → `ActivityTagResponse[]` *(thêm `parentActivityTagId?`, `aliases?`)* | `services/profileService.ts` *(cần hỗ trợ cây 2 cấp)* |

### 4.2. Bạn bè & QR kết bạn (`FE-03`, `FE-29`)

| STT | Endpoint | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|
| 19 | `GET /api/v1/friends/search` | `SearchFriendsParams` → `FriendSearchResponse` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 20 | `GET /api/v1/friends` | `FriendPageParams` → `FriendshipListResponse` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 21 | `GET /api/v1/friends/requests` | `FriendRequestsParams` (`received \| sent`) → `FriendshipListResponse` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 29 | `POST /api/v1/friends/requests` | `SendFriendRequest` → `FriendshipResponse \| QrFriendRequestResponse` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 30 | `POST /api/v1/friends/requests/:requestId/accept` | → `FriendshipResponse` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 31 | `POST /api/v1/friends/requests/:requestId/reject` | → `FriendshipResponse` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 32 | `DELETE /api/v1/friends/:friendshipId` | Param là `friendshipId` → `204` | `services/friendshipService.ts` *(đã gắn PR #29)* |
| 22–28 | QR kết bạn: `GET/DELETE /friends/public-handle`, `POST /friends/public-handle/rotate`, `GET /friends/qr-profiles/:publicHandle`, `POST /friends/qr-sessions`, `GET /friends/qr-sessions/:token`, `DELETE /friends/qr-sessions/:sessionId`, `POST /friends/requests { recipientPublicHandle \| qrSessionToken }` | `PublicQrProfileResponse`, `TemporaryQrProfileResponse`, `CreateFriendQrSessionResponse`, `PublicHandleResponse` | `services/friendQrService.ts`, `app/(app)/friend/{qr,scan,add}.tsx` (`FE-29`, *đã gắn, path khớp `friends.controller.ts`*) |

### 4.3. Meetup, Lời mời, Sở thích + Ngân sách/AI v2, Vote/Finish & Invite Links (`FE-07`, `FE-08`, `FE-09`, `FE-12`, `FE-28`)

| STT | Endpoint | Request / Response Type (`@/types/api`) | File đích FE1 / Trạng thái |
|---|---|---|---|
| 33 | `POST /api/v1/meetups` | `CreateMeetupV2Request` (`CreateMeetupRequest` \| `CreateMeetupWithTimePollRequest`) → `MeetupDetailResponse` | `services/meetupService.ts` & `create.tsx` *(cần gắn thêm nhánh `timePoll` + `preferenceDeadlineAt`)* |
| 34 | `GET /api/v1/meetups` | `MeetupPageParams` → `MeetupListResponse` | `services/meetupService.ts` *(đã gắn)* |
| 35 | `GET /api/v1/meetups/history` | `MeetupPageParams` → `MeetupHistoryListResponse` | `meetupService.listHistory` + `app/(app)/history.tsx` (`FE-14`, *đã gắn*) |
| 36 | `GET /api/v1/meetups/:meetupId` | → `MeetupDetailResponse` *(thêm `scheduleStatus?`, `scheduleRevision`, `collectionCycle`, `preferenceCollectionStatus`, `preferenceRound`, `preferenceDeadlineAt?`, `preferenceClosedAt?`, `preferenceDeadlinePassed?`, `timePoll?`, `activeRecommendationRunId`)* | `services/meetupService.ts` *(cần đổi sang `activeRecommendationRunId` & map field mới)* |
| 36a | `PUT /api/v1/meetups/:meetupId/time-poll/votes/me` | `ReplaceTimePollVotesRequest` → `ReplaceTimePollVotesResponse` | [`meetupSchedulingService.ts`](../services/meetupSchedulingService.ts) *(đã dựng sẵn service cho FE1 thay mock `meetupTimePollService.ts`)* |
| 36b | `POST /api/v1/meetups/:meetupId/time-poll/finalize` | `FinalizeTimePollRequest` → `FinalizeTimePollResponse` | [`meetupSchedulingService.ts`](../services/meetupSchedulingService.ts) *(đã dựng sẵn service cho FE1)* |
| 36c | `POST /api/v1/meetups/:meetupId/preference-collection/close-early` | `ClosePreferenceCollectionEarlyRequest` (kèm `optionId` khi đóng sớm cả poll) → `ClosePreferenceCollectionEarlyResponse` | **FE2 đã gắn** cho case đã có giờ; FE1 gọi thêm từ `meetupSchedulingService` khi chốt giờ lúc poll còn mở |
| 37 | `PATCH /api/v1/meetups/:meetupId` | `UpdateMeetupRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 37a | `PATCH /api/v1/meetups/:meetupId/schedule` | `ChangeMeetupScheduleRequest` → `ChangeMeetupScheduleResponse` | **FE2 đã gắn** ở màn Gợi ý (`RescheduleSheet` + `meetupSchedulingService.changeSchedule`) |
| 37b | `POST /api/v1/meetups/:meetupId/start-new` | `StartNewMeetupCollectionRequest` + header `Idempotency-Key` (UUID v4) → `StartNewMeetupCollectionResponse` | **FE2 đã gắn** (`StartNewCollectionSheet` + `meetupSchedulingService.startNewCollection`) |
| 38 | `POST /api/v1/meetups/:meetupId/invitations` | `InviteParticipantsRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn PR #23)* |
| 39 | `POST /api/v1/meetups/:meetupId/invitations/accept` | → `MeetupDetailResponse` | `app/(app)/meetup/invitations.tsx` *(đã gắn PR #23)* |
| 40 | `POST /api/v1/meetups/:meetupId/invitations/reject` | → `MeetupDetailResponse` | `app/(app)/meetup/invitations.tsx` *(đã gắn PR #23)* |
| 41 | `POST /api/v1/meetups/:meetupId/leave` | → `MeetupDetailResponse` | `app/(app)/meetup/[meetupId]/index.tsx` *(chưa gắn)* |
| 42 | `DELETE /api/v1/meetups/:meetupId/participants/:userId` | → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 43 | `POST /api/v1/meetups/:meetupId/cancel` | → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 44 | `POST /api/v1/meetups/:meetupId/finish` | → `MeetupDetailResponse` | Màn chi tiết / vote meetup *(chưa gắn)* |
| 45 | `GET /api/v1/meetups/:meetupId/preferences` | → `MeetupMemberPreferenceResponse` *(có `budgetVnd`, `maxTravelSeconds`, `travelMode`)* | `services/meetupPreferenceService.ts` *(cần thêm `maxTravelSeconds`, `travelMode`)* |
| 46 | `PUT /api/v1/meetups/:meetupId/preferences` | `SetMeetupPreferencesRequest` (`preferences`, `budgetVnd?`, `maxTravelSeconds?`, `travelMode?`, `expectedCollectionCycle?`, `expectedPreferenceRound?`, `aiSuggestionId?`, `aiSuggestionRevision?`) → `MeetupMemberPreferenceResponse` | `services/meetupPreferenceService.ts` *(cần thêm `maxTravelSeconds`, `travelMode`, write-scope & xử lý `409`)* |
| 47 | `GET /api/v1/meetups/:meetupId/preferences/summary` | → `MeetupPreferenceSummaryResponse` *(bỏ `submittedCount`/`fallbackCount`, bảo vệ privacy)* | `services/meetupPreferenceService.ts` *(cần gỡ đọc `submittedCount`/`fallbackCount`)* |
| 47a | `POST /api/v1/meetups/:meetupId/preferences/suggest` | `SuggestMeetupPreferencesRequest` (kèm `expectedCollectionCycle?`, `expectedPreferenceRound?`) → `SuggestMeetupPreferencesResponse` (`schemaVersion: 2`, thêm `travelLimitAction`, `travelModeAction`) | `services/meetupPreferenceService.ts` + `PreferenceAiAssistant.tsx` *(chữ đã gắn; còn thiếu `travel_limit`/`travel_mode`, write-scope & `audioBase64`)* |
| 48 | `PUT /api/v1/meetups/:meetupId/recommendation-runs/:runId/vote` | `CastMeetupVoteRequest` → `CastMeetupVoteResponse` | `services/meetupVoteService.ts` & `hooks/useMeetupVote.ts` *(cần lấy `activeRecommendationRunId` + check `COMPLETED` & `preferenceRound`)* |
| 49 | `POST /api/v1/meetups/:meetupId/recommendation-runs/:runId/finalize` | `FinalizeMeetupRequest` → `FinalizeMeetupResponse` | `services/meetupVoteService.ts` & `hooks/useMeetupVote.ts` *(như trên)* |
| 55a | `POST /api/v1/meetups/:meetupId/preference-collection/reopen` | `ReopenPreferenceCollectionRequest` (`expectedRound`, `preferenceDeadlineAt?`) → `ReopenPreferenceCollectionResponse` | **FE2 đã gắn** ở màn Gợi ý (`ReopenPreferenceRoundModal` + `reopenPreferenceCollection`) |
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
| `MeetupTimeConfirmed.v1`, `MeetupScheduleChanged.v1` | Giờ gặp chính thức được chốt từ poll hoặc vừa được Host đổi (`scheduleRevision`) → refetch chi tiết meetup & đồng bộ khối lịch (`useMeetupRealtime.ts` đã thêm sẵn) |
| `MeetupMemberChanged.v1`, `MeetupInviteLinkAccepted.v1` | Refetch chi tiết meetup để cập nhật danh sách thành viên |
| `PreferenceUpdated.v1` | Refetch `GET /meetups/:meetupId/preferences/summary` |
| `PreferenceCollectionChanged.v1` | Vòng sở thích chuyển trạng thái (`COLLECTING` ↔ `LOCKED`), đóng sớm hoặc tăng `round` → refetch chi tiết meetup + preference summary, mở/khóa form nhập sở thích (`useMeetupRealtime.ts` & FE2 đã lắng nghe) |
| `VoteUpdated.v1`, `MeetupFinalized.v1` | Refetch run / cập nhật số phiếu và trạng thái chốt địa điểm |

---

## 5. Tài nguyên dùng chung đã có sẵn (FE1 tái sử dụng trực tiếp)

Để tránh trùng lặp code và xung đột, FE1 **không cần viết lại** các module sau:
- **`types/api.ts`:** Đầy đủ toàn bộ request/response DTO tới Backend `main` (`a39cf5c`, PR #19) & PR #18 (`26a90e7`), bao gồm `CreateMeetupV2Request` (`CreateMeetupRequest | CreateMeetupWithTimePollRequest`), `MeetupTimePollResponse`, `ChangeMeetupSchedule*`, `StartNewMeetupCollection*`, `ClosePreferenceCollectionEarly*`, `ReopenPreferenceCollection*` (`preferenceDeadlineAt?`), `MeetupPreferenceWriteScope`, `SchedulingAndChatPushData`, `MeetupScheduleEventV1`.
- **`services/meetupSchedulingService.ts`:** Service HTTP dùng chung cho toàn bộ `MeetupSchedulingController` (`changeSchedule`, `startNewCollection`, `closePreferenceCollectionEarly`, `replaceTimePollVotes`, `finalizeTimePoll`) — FE1 tái sử dụng thẳng cho `FE-30`.
- **`utils/apiError.ts` + `locales/vi.json` / `locales/en.json` (`api_errors.*`):** Chứa `normalizeApiError(err)` và `getApiErrorText(t, err)` dịch tự động toàn bộ **97 mã lỗi Backend** (bao gồm 16 mã mới từ Phase 9.1–9.3) sang song ngữ Việt/Anh.
- **`utils/placeDetails.ts`:** Các helper `formatOpeningPeriods`, `getPriceLevelLabel`, `getBusinessStatusInfo`, `toSafeExternalUrl`, `toSafePhoneUri` — dùng lại được cho màn Favorites / History nếu hiển thị chi tiết địa điểm.
- **`services/recommendationService.ts` & `store/useRecommendationStore.ts`:** Đã có sẵn `reopenPreferenceCollection`, `closePreferenceCollectionEarlyOnServer`, `startNewCollectionOnServer`, `castVote`, `finalizeMeetup`, `listFavorites`, `addFavorite`, `removeFavorite`, `recordFeedback`, và `getRunPlaceDetails` (tự bỏ qua `404`).
- **`hooks/useSocket.ts` & `hooks/useMeetupRealtime.ts`:** Socket singleton `/realtime` kèm JWT auth tự làm mới, heartbeat và `joinMeetup` (đã thêm `MeetupTimeConfirmed.v1`, `MeetupScheduleChanged.v1`, `PreferenceCollectionChanged.v1`).
- **`services/systemService.ts`:** Service kiểm tra `getHealth()` và `getReadiness()`.
- **Quy ước bắt buộc toàn app:**
  - Song ngữ **chỉ** thông qua `locales/vi.json` & `locales/en.json` + `useTranslation()` (tuyệt đối không dùng `isVi`/`isEn`).
  - Hỗ trợ Dark/Light mode đầy đủ qua `useTheme()`.
  - Có Skeleton loading, Pull-to-Refresh (`RefreshControl`), và chặn double-tap bằng `useSinglePress` / `disabled`.

---

## 6. Kịch bản Test E2E liên thông FE1 ↔ FE2 (sau khi cập nhật 6 đầu việc)

1. **Khởi động Backend (`main` `a39cf5c`):** Chạy Redis, `npm run migration:run` (bảo đảm đủ 5 migration mới `1792400000000`–`1792440000000`), kiểm tra `.env` đã bật `RECOMMENDATION_PROVIDER_BUDGET_ENABLED=true`, `CLOUDINARY_ENABLED=true`, `MEETUP_TIME_POLL_CREATION_ENABLED=true`, `FIREBASE_ENABLED=true`, chạy `npm run start:dev`.
2. **Tạo 2 tài khoản thật & kết bạn:** Đăng ký `User A` và `User B` trên Android Dev Build (có `google-services.json`); xác nhận `POST /notifications/devices` nhận native FCM token (`201`); kết bạn qua Bạn bè hoặc QR.
3. **Chia sẻ vị trí & Bản đồ bạn bè (FE2):** Cả hai bật chia sẻ vị trí ở *Cài đặt vị trí*; kiểm tra trên *Bản đồ bạn bè* thấy marker thật (realtime `friend:location:updated`).
4. **Tạo Meetup Bình chọn giờ & Nhận lời mời (FE1):** `User A` tạo Meetup chọn **Bình chọn giờ rảnh** (≥2 khung giờ + `preferenceDeadlineAt`), mời `User B`; `User B` chấp nhận và mở preview link mời (trạng thái *Đang chọn giờ*).
5. **Bình chọn giờ, Sở thích & Chốt giờ / Đóng thu thập sớm (FE1 + FE2):**
   - Hai thành viên tick chọn khung giờ (`PUT .../time-poll/votes/me`) và lưu sở thích + ngân sách + phương tiện (`PUT .../preferences`) ở hai khu vực độc lập.
   - `User A` bấm **Chốt giờ** hoặc **Kết thúc thu thập sớm** (`close-early`).
6. **Gợi ý địa điểm, Đổi giờ, Mở lại vòng & Tạo mới chu kỳ (FE2):**
   - `User A` bấm **Tìm địa điểm** (`POST .../recommendation-runs` kèm 3 scope fields) → danh sách hiển thị Top K theo nhóm.
   - `User A` bấm **Đổi giờ** → **Lưu giờ** (`PATCH .../schedule`) → cả hai thấy nhãn *Gợi ý theo giờ cũ*, vote/chốt bị khóa → `User A` bấm **Cập nhật gợi ý** (`refresh: true`) → ra danh sách & lượt vote mới.
   - Kiểm tra **Mở lại vòng sở thích** (chọn hạn mới → `User B` sửa lại sở thích → chạy lại) và **Tạo mới** (`POST .../start-new` → chuyển về *Đang chọn giờ* ở `collectionCycle + 1`).
7. **Bình chọn, Chốt địa điểm, Chat & Push 9.5 (FE1 + FE2):** Vote trên run đang hoạt động (`activeRecommendationRunId`, `COMPLETED`, `preferenceRound !== null`, khớp `scheduleRevision`), chốt địa điểm, test nhận push & chạm thông báo `meetup.time_confirmed`, `meetup.schedule_changed`, `meetup.reminder`, `chat.meetup_message`, `chat.direct_message` ở foreground/background/cold start.
