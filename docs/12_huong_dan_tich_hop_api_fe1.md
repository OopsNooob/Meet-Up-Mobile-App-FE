# Hướng dẫn Tích hợp API Backend cho Frontend 1 (FE1)

> **Tài liệu đối chiếu chuẩn từ Backend & Frontend (cập nhật 06/12/2026):**
> - **Backend chính (`huy/feat`):** commit `e265974` (**11 commits sau PR #17 `05128ca`**, Release 8.8) — [`fe-api-integration.md`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-integration.md) & [`fe-api-types.ts`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-types.ts)
> - **Backend PR #18 (`hao/feat`):** commit `26a90e7` (`GET .../place-details`) hiện **chưa merge vào `huy/feat`** — FE2 đã tự bỏ qua lỗi `404` khi gọi endpoint này trên `huy/feat`.
> - **Frontend hiện tại (`khang/feat`):** đã merge PR #23–#25, PR #29 (`Auth`, `Profile`, `Friends`, `QR`), PR #31 (`Admin`, `Budget/AI Preferences` cơ bản) và bản cập nhật **FE2** mới nhất (đồng bộ vòng sở thích + `reopen`, `categoryMode`, E3 `searchRadius`, E4 `weatherWarning`, Release 8.8 ETA, privacy contract, polling `RUNNING`).
> - **TypeScript Contracts & Lỗi dùng chung:** [`types/api.ts`](../types/api.ts) & [`utils/apiError.ts`](../utils/apiError.ts) (đã đồng bộ **81 mã lỗi API** song ngữ Việt/Anh qua `locales/vi.json` & `locales/en.json`).
> - **Phân công màn hình FE1 vs FE2:** [`MeetUp_Frontend_Assignment_v2.md`](./MeetUp_Frontend_Assignment_v2.md)

---

## 1. Giải đáp lỗi khi đăng nhập để test với Backend thật

**Tóm tắt ngắn gọn:** FE1 **đã gắn xong API Đăng nhập, Hồ sơ và Kết bạn từ PR #29 & PR #31** (`services/authService.ts`, `services/profileService.ts`, `services/friendshipService.ts`, `services/friendQrService.ts`). Vì vậy nếu bạn bị lỗi ngay lúc đăng nhập hoặc vừa vào app để test FE2, nguyên nhân thường không phải do thiếu `POST /auth/login` ở FE1 mà đến từ **4 điểm hạ tầng / contract** sau:

### 1.1. 8 migration Backend mới sau PR #17 chưa được chạy
Nhánh Backend `huy/feat` (`05128ca` → `e265974`) đã thêm **8 migration mới** (`1792320000000` đến `1792390000000`). Nếu Postgres local chưa chạy migration mới nhất, các truy vấn tài khoản / meetup / sở thích sẽ thất bại hoặc lệch schema.

Khi khởi động Backend local ở `Meet-Up-Mobile-App-BE`:
```powershell
docker compose up -d redis postgres
npm run migration:run
npm run start:dev
```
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
Ngay cả khi đăng nhập thành công, luồng **tạo Meetup → nhập Sở thích → Gợi ý địa điểm (FE2) → Bình chọn/Chốt** vẫn cần FE1 cập nhật **5 điểm contract mới sau BE PR #17** ở Mục 2 & Mục 3 bên dưới.

---

## 2. 5 đầu việc FE1 cần cập nhật theo Backend sau PR #17 (`e265974`)

*(Ghi chú: FE1 đã hoàn thành Auth, Profile, Friends, QR kết bạn ở PR #29 và Admin lock + Budget/AI Preferences cơ bản ở PR #31. Bảng dưới đây chỉ liệt kê phần **còn lại / vừa thay đổi sau BE PR #17** để test thông suốt FE2.)*

| Mức độ | Hạng mục & File FE1 | Thay đổi ở Backend (`05128ca` → `e265974`) | Ảnh hưởng tới test FE2 |
|---|---|---|---|
| **P0** | **Meetup Active Run & Round** — `services/meetupService.ts` | `MeetupSummaryResponse` dùng **`activeRecommendationRunId`**, **`preferenceCollectionStatus`** (`COLLECTING` \| `LOCKED`) và **`preferenceRound`** làm chuẩn thay cho `latestRecommendationRunId` | FE2 cần `activeRecommendationRunId` & trạng thái vòng hiện tại để hiển thị đúng run mới nhất và cho phép Organizer khóa/mở lại vòng |
| **P0** | **Privacy Contract ở Summary** — `services/meetupPreferenceService.ts`, `types/preference.ts` | BE đã **xóa `submittedCount` và `fallbackCount`** khỏi `GET /meetups/:meetupId/preferences/summary`; chỉ trả chi tiết sở thích/ngân sách/di chuyển cho đúng người gọi | Tránh crash/hiển thị sai khi đọc `submittedCount` / `fallbackCount` `undefined` hoặc giả định có `travelMode`/`budget` của thành viên khác |
| **P0** | **Sở thích vòng khóa, Di chuyển & Tag 2 cấp** — `services/meetupPreferenceService.ts`, `types/preference.ts`, `preferences.tsx` | Thêm `maxTravelSeconds` (`1–10.800` giây), `travelMode` (`TWO_WHEELER` \| `DRIVE` \| `null`), AI draft `travelLimitAction` / `travelModeAction` / `clarification: 'travel_limit' \| 'travel_mode'`, `parentActivityTagId`, và lỗi `409 PREFERENCE_COLLECTION_CLOSED` + socket `PreferenceCollectionChanged.v1` | Cho phép User A & B nhập đủ sở thích + giới hạn di chuyển và xử lý đúng khi vòng sở thích chuyển sang `LOCKED` lúc Organizer chạy gợi ý |
| **P1** | **Vote & Finalize theo Active Run** — `services/meetupVoteService.ts`, `hooks/useMeetupVote.ts` | Bắt buộc dùng `meetup.activeRecommendationRunId` và kiểm tra `run.status === 'COMPLETED' && run.preferenceRound !== null` | Sau khi FE2 tạo run theo vòng mới (`reopen` → chạy lại), FE1 vote và finalize đúng trên run mới thay vì run cũ bị khóa |
| **P2** | **Tùy chọn (không chặn test FE2)** — `PreferenceAiAssistant.tsx`, `googleAuth.ts`, `admin/users.tsx` | Voice `audioBase64` (`audio/m4a`), Google OAuth redirect (`GOOGLE_LOGIN_ENABLED`), Admin directory (`ADMIN_DIRECTORY_API_ENABLED`) | Chỉ ảnh hưởng các nút mở rộng (nhập giọng nói AI, login Google, danh sách user admin) |

---

## 3. Chi tiết kỹ thuật 5 cập nhật cho FE1 (theo BE `e265974`)

### 3.1. `services/meetupService.ts` — Chuyển sang `activeRecommendationRunId` & trạng thái vòng sở thích
- Ở hàm mapping chi tiết/danh sách meetup (quanh dòng `141` đang đọc `dto.latestRecommendationRunId`), đổi sang ưu tiên **`dto.activeRecommendationRunId ?? dto.latestRecommendationRunId ?? null`**.
- Expose thêm **`preferenceCollectionStatus`** (`'COLLECTING' | 'LOCKED'`) và **`preferenceRound`** (`number`) để màn chi tiết Meetup & màn Sở thích biết vòng nào đang mở.

### 3.2. `services/meetupPreferenceService.ts` & `types/preference.ts` — Bỏ `submittedCount` / `fallbackCount` (Privacy Contract)
- Backend PR sau `#17` đã bỏ `submittedCount` và `fallbackCount` khỏi `MeetupPreferenceSummaryResponse` (`GET /meetups/:meetupId/preferences/summary`) và ẩn `budgetVnd`, `maxTravelSeconds`, `travelMode`, `preferences` của các thành viên khác vì lý do riêng tư.
- Cập nhật `services/meetupPreferenceService.ts` (quanh dòng `158–159`) và `types/preference.ts`: không đọc hoặc bắt buộc `submittedCount` / `fallbackCount`; chỉ hiển thị thông tin tổng hợp an toàn (`participantCount`, trạng thái vòng sở thích `collecting`/`locked`, và chi tiết riêng của chính user đang đăng nhập).

### 3.3. Sở thích di chuyển, Tag 2 cấp & Khóa vòng (`PUT /meetups/:meetupId/preferences`, `SuggestMeetupPreferences*`, `PreferenceCollectionChanged.v1`)
- **`SetMeetupPreferencesRequest` & `MeetupMemberPreferenceResponse` (`types/api.ts`):** Hỗ trợ thêm `maxTravelSeconds?: number | null` (`1–10800`) và `travelMode?: 'TWO_WHEELER' | 'DRIVE' | null`.
- **`SuggestMeetupPreferencesResponse` (AI Draft v2):** Khi chatbot AI hỏi làm rõ, xử lý thêm `clarification: 'travel_limit' | 'travel_mode'` và đọc `travelLimitAction` / `travelModeAction` để áp dụng/tạo mới giới hạn di chuyển.
- **`ActivityTagResponse` (`GET /auth/activity-tags`):** Đọc `parentActivityTagId?: string | null` và `aliases?: string[]` nếu nhóm tag theo danh mục cha–con.
- **Vòng sở thích bị khóa (`LOCKED`):** Khi FE2 kích hoạt `POST .../recommendation-runs`, BE chuyển `preferenceCollectionStatus` sang `'LOCKED'` và phát socket `PreferenceCollectionChanged.v1`. FE1 cần lắng nghe sự kiện này để refetch chi tiết/summary, khóa form chỉnh sửa (hoặc hiển thị thông báo rõ ràng khi gặp `409 PREFERENCE_COLLECTION_CLOSED` thông qua `getApiErrorText(t, err)`).

### 3.4. `services/meetupVoteService.ts` & `hooks/useMeetupVote.ts` — Vote & Finalize đúng Run hiện hành
- Đọc `runId` từ `meetup.activeRecommendationRunId` (thay vì `latestRecommendationRunId`).
- Chỉ cho phép vote/finalize khi run đã hoàn tất và gắn với vòng hiện hành (`run.status === 'COMPLETED' && run.preferenceRound !== null`); run cũ (`legacy`) khi vòng bị khóa/mở lại sẽ không nhận vote/finalize nữa (`RECOMMENDATION_RUN_NOT_COMPLETED` / `MEETUP_INACTIVE`).

### 3.5. Hạng mục tùy chọn (không chặn test FE2)
- **Voice AI (`audioBase64`):** `components/meetup/PreferenceAiAssistant.tsx` hiện mới gửi text; có thể bổ sung thu âm `audio/m4a` gửi kèm `audioBase64` + `audioMimeType`.
- **Google OAuth (`services/googleAuth.ts`) & Admin Directory (`app/(app)/admin/users.tsx`):** Chỉ gắn thêm khi BE bật flag `GOOGLE_LOGIN_ENABLED` / `ADMIN_DIRECTORY_API_ENABLED`.
- **Role probe ở `services/authService.ts`:** BE `GET /auth/me` chưa trả field `role`, FE1 hiện đang probe quyền admin qua `DELETE /admin/accounts/role-probe/lock` — giữ nguyên hoạt động trong lúc test.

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
| 33 | `POST /api/v1/meetups` | `CreateMeetupRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 34 | `GET /api/v1/meetups` | `MeetupPageParams` → `MeetupListResponse` | `services/meetupService.ts` *(đã gắn)* |
| 35 | `GET /api/v1/meetups/history` | `MeetupPageParams` → `MeetupHistoryListResponse` | `meetupService.listHistory` + `app/(app)/history.tsx` (`FE-14`, *đã gắn*) |
| 36 | `GET /api/v1/meetups/:meetupId` | → `MeetupDetailResponse` *(thêm `preferenceCollectionStatus`, `preferenceRound`, `activeRecommendationRunId`; `participants` ẩn field riêng tư của người khác)* | `services/meetupService.ts` *(cần đổi sang `activeRecommendationRunId`)* |
| 37 | `PATCH /api/v1/meetups/:meetupId` | `UpdateMeetupRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 38 | `POST /api/v1/meetups/:meetupId/invitations` | `InviteParticipantsRequest` → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn PR #23)* |
| 39 | `POST /api/v1/meetups/:meetupId/invitations/accept` | → `MeetupDetailResponse` | `app/(app)/meetup/invitations.tsx` *(đã gắn PR #23)* |
| 40 | `POST /api/v1/meetups/:meetupId/invitations/reject` | → `MeetupDetailResponse` | `app/(app)/meetup/invitations.tsx` *(đã gắn PR #23)* |
| 41 | `POST /api/v1/meetups/:meetupId/leave` | → `MeetupDetailResponse` | `app/(app)/meetup/[meetupId]/index.tsx` *(chưa gắn)* |
| 42 | `DELETE /api/v1/meetups/:meetupId/participants/:userId` | → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 43 | `POST /api/v1/meetups/:meetupId/cancel` | → `MeetupDetailResponse` | `services/meetupService.ts` *(đã gắn)* |
| 44 | `POST /api/v1/meetups/:meetupId/finish` | → `MeetupDetailResponse` | Màn chi tiết / vote meetup *(chưa gắn)* |
| 45 | `GET /api/v1/meetups/:meetupId/preferences` | → `MeetupMemberPreferenceResponse` *(có `budgetVnd`, `maxTravelSeconds`, `travelMode`)* | `services/meetupPreferenceService.ts` *(cần thêm `maxTravelSeconds`, `travelMode`)* |
| 46 | `PUT /api/v1/meetups/:meetupId/preferences` | `SetMeetupPreferencesRequest` (`preferences`, `budgetVnd?`, `maxTravelSeconds?`, `travelMode?`, `aiSuggestionId?`, `aiSuggestionRevision?`) → `MeetupMemberPreferenceResponse` | `services/meetupPreferenceService.ts` *(cần thêm `maxTravelSeconds`, `travelMode` & xử lý `409 PREFERENCE_COLLECTION_CLOSED`)* |
| 47 | `GET /api/v1/meetups/:meetupId/preferences/summary` | → `MeetupPreferenceSummaryResponse` *(bỏ `submittedCount`/`fallbackCount`, bảo vệ privacy)* | `services/meetupPreferenceService.ts` *(cần gỡ đọc `submittedCount`/`fallbackCount`)* |
| 47a | `POST /api/v1/meetups/:meetupId/preferences/suggest` | `SuggestMeetupPreferencesRequest` → `SuggestMeetupPreferencesResponse` (`schemaVersion: 2`, thêm `travelLimitAction`, `travelModeAction`) | `services/meetupPreferenceService.ts` + `PreferenceAiAssistant.tsx` *(chữ đã gắn; còn thiếu `travel_limit`/`travel_mode` & `audioBase64`)* |
| 48 | `PUT /api/v1/meetups/:meetupId/recommendation-runs/:runId/vote` | `CastMeetupVoteRequest` → `CastMeetupVoteResponse` | `services/meetupVoteService.ts` & `hooks/useMeetupVote.ts` *(cần lấy `activeRecommendationRunId` + check `COMPLETED` & `preferenceRound`)* |
| 49 | `POST /api/v1/meetups/:meetupId/recommendation-runs/:runId/finalize` | `FinalizeMeetupRequest` → `FinalizeMeetupResponse` | `services/meetupVoteService.ts` & `hooks/useMeetupVote.ts` *(như trên)* |
| 55a | `POST /api/v1/meetups/:meetupId/preference-collection/reopen` | `ReopenPreferenceCollectionRequest` (`expectedRound?`) → `ReopenPreferenceCollectionResponse` | **FE2 đã gắn** ở màn Gợi ý (`reopenPreferenceCollection`) để mở lại vòng sở thích cho FE1 nhập tiếp |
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
| `PreferenceCollectionChanged.v1` | Vòng sở thích chuyển trạng thái (`COLLECTING` ↔ `LOCKED`) hoặc tăng `round` → refetch chi tiết meetup + preference summary, mở/khóa form nhập sở thích tương ứng *(FE2 đã lắng nghe)* |
| `VoteUpdated.v1`, `MeetupFinalized.v1` | Refetch run / cập nhật số phiếu và trạng thái chốt địa điểm |

---

## 5. Tài nguyên dùng chung đã có sẵn (FE1 tái sử dụng trực tiếp)

Để tránh trùng lặp code và xung đột, FE1 **không cần viết lại** các module sau:
- **`types/api.ts`:** Đầy đủ toàn bộ request/response DTO tới Backend `huy/feat` (`e265974`) & PR #18 (`26a90e7`), bao gồm `PreferenceCollectionState`, `ReopenPreferenceCollection*`, `CreateRecommendationRunRequest` (`group_preferences` \| `legacy`), `maxTravelSeconds`, `travelMode`, `parentActivityTagId`, `RecommendationRunStatus`, `weatherWarning`, `PreferenceCollectionChanged.v1`.
- **`utils/apiError.ts` + `locales/vi.json` / `locales/en.json` (`api_errors.*`):** Chứa `normalizeApiError(err)` và `getApiErrorText(t, err)` dịch tự động toàn bộ **81 mã lỗi Backend** (bao gồm 9 mã mới như `MEETUP_INACTIVE`, `PREFERENCE_COLLECTION_CLOSED`, `PREFERENCE_ROUND_MISMATCH`, `PREFERENCE_DRAFT_RATE_LIMITED`, `CATEGORY_MODE_UNAVAILABLE`, `RECOMMENDATION_RUN_TIMEOUT`, `EVENT_SCHEMA_INVALID`, `EVENT_ALREADY_PROCESSED`, `OUTBOX_DELIVERY_FAILED`) sang song ngữ Việt/Anh.
- **`utils/placeDetails.ts`:** Các helper `formatOpeningPeriods`, `getPriceLevelLabel`, `getBusinessStatusInfo`, `toSafeExternalUrl`, `toSafePhoneUri` — dùng lại được cho màn Favorites / History nếu hiển thị chi tiết địa điểm.
- **`services/recommendationService.ts` & `store/useRecommendationStore.ts`:** Đã có sẵn `reopenPreferenceCollection`, `castVote`, `finalizeMeetup`, `listFavorites`, `addFavorite`, `removeFavorite`, `recordFeedback`, và `getRunPlaceDetails` (tự bỏ qua `404` khi chạy với `huy/feat` chưa merge PR #18).
- **`hooks/useSocket.ts` & `hooks/useMeetupRealtime.ts`:** Socket singleton `/realtime` kèm JWT auth tự làm mới, heartbeat và `joinMeetup` (đã thêm `PreferenceCollectionChanged.v1`).
- **`services/systemService.ts`:** Service kiểm tra `getHealth()` và `getReadiness()`.
- **Quy ước bắt buộc toàn app:**
  - Song ngữ **chỉ** thông qua `locales/vi.json` & `locales/en.json` + `useTranslation()` (tuyệt đối không dùng `isVi`/`isEn`).
  - Hỗ trợ Dark/Light mode đầy đủ qua `useTheme()`.
  - Có Skeleton loading, Pull-to-Refresh (`RefreshControl`), và chặn double-tap bằng `useSinglePress` / `disabled`.

---

## 6. Kịch bản Test E2E liên thông FE1 ↔ FE2 (sau khi cập nhật 5 đầu việc)

1. **Khởi động Backend (`huy/feat`):** Chạy `docker compose up -d redis postgres`, `npm run migration:run` (bảo đảm đủ 8 migration mới sau PR #17), `npm run start:dev` ở `Meet-Up-Mobile-App-BE`; vào màn Dev Hiệu năng ở FE kiểm tra thẻ Backend System Status hiện `PostgreSQL: Hoạt động`, `Redis: Hoạt động`, `Outbox Worker: Hoạt động`.
2. **Tạo 2 tài khoản thật & kết bạn:** Đăng ký `User A` và `User B` trên Android Emulator / thiết bị thật; tìm kiếm và kết bạn qua màn Bạn bè hoặc QR.
3. **Chia sẻ vị trí & Bản đồ bạn bè (FE2):** Cả hai bật chia sẻ vị trí ở *Cài đặt vị trí*; kiểm tra trên *Bản đồ bạn bè* thấy marker thật (tự cập nhật realtime qua `friend:location:updated`).
4. **Tạo Meetup & Nhận lời mời (FE1):** `User A` (Organizer) tạo Meetup mời `User B`; `User B` nhấn Chấp nhận (`POST .../invitations/accept`).
5. **Sở thích nhóm, Ngân sách & Giới hạn di chuyển (FE1):** Cả hai chọn sở thích, nhập `budgetVnd`, `maxTravelSeconds`, `travelMode` (hoặc dùng AI Draft v2) và lưu qua `PUT .../preferences`.
6. **Gợi ý địa điểm, Khóa/Mở lại vòng sở thích & Tracking Run (FE2):**
   - `User B` mở màn Gợi ý trước khi chạy → thấy trạng thái `IDLE` chờ Organizer kích hoạt.
   - `User A` bấm *Tạo gợi ý* (`categoryMode: 'group_preferences'`, mặc định không gửi `filters.categories`; có thể đổi sang chế độ Legacy 1–3 danh mục trong bộ lọc).
   - Quan sát vòng sở thích tự chuyển sang **`LOCKED`** (`PreferenceCollectionChanged.v1`), danh sách hiển thị skeleton/tiến trình khi run `RUNNING` (tự polling mỗi 3 giây đến `COMPLETED`), hiện banner mở rộng bán kính E3 / cảnh báo mưa `POSSIBLE_RAIN` (E4) nếu có, và ETA ghi rõ *"Thời gian di chuyển ước tính"* (ẩn `travelMode` của thành viên khác).
   - `User A` bấm **Mở lại vòng sở thích** (`POST .../preference-collection/reopen`, vòng tăng lên `+1`) → `User B` chỉnh thêm sở thích → `User A` bấm **Mở lại & cập nhật gợi ý** để chạy run mới (`activeRecommendationRunId` cập nhật).
   - *(Lưu ý: Thẻ thông tin/lịch mở cửa từ `GET .../place-details` sẽ hiển thị khi nhánh PR #18 `hao/feat` được merge vào Backend; khi chạy trên `huy/feat`, FE2 bỏ qua `404` mà không báo lỗi đỏ.)*
7. **Bình chọn, Chốt địa điểm & Chat (FE1 + FE2):** Vote trên run đang hoạt động (`activeRecommendationRunId`, `COMPLETED`, `preferenceRound !== null`), chốt địa điểm, và nhắn tin kèm ảnh/tệp/vị trí trong Chat nhóm & Chat 1-1.
