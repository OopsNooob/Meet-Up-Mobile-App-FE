# Hướng dẫn Tích hợp API Backend & Tình trạng Hoàn thiện Excel (FE1 & FE2)

> **Tài liệu đối chiếu chuẩn từ Backend & Frontend (cập nhật 12/12/2026):**
> - **Backend chính (`main` / `feat/hao_phase_2`):** commit `30cd4eb` (gồm PR #19, PR #20 `a55401e`, và các commit sau PR #20: Phase 9.6 rời meetup sau chốt `bc86e85`..`186e0b3`, voting/AI song ngữ `3a25522`, shared media upload `999ebe4`, và Phase 9.7–9.9 Moments/Video/Mixed Media `8875baf`..`30cd4eb`) — [`fe-api-integration.md`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-integration.md), [`fe-api-types.ts`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-types.ts), [`25_moments_backend_contract.md`](../../Meet-Up-Mobile-App-BE/docs/25_moments_backend_contract.md).
> - **Backend PR #18 (`hao/feat`):** commit `26a90e7` (`GET .../place-details`) hiện **chưa merge vào `main`** — FE2 đã tự bỏ qua lỗi `404` khi gọi endpoint này.
> - **Frontend hiện tại (`5c9a967` + bản cập nhật FE2 mới nhất):**
>   - **FE1** đã hoàn thiện **14 / 16 hạng mục (110 / 126 điểm)**: Auth, Profile + upload avatar, Friends + QR, Meetup 2 nhánh + Time Poll thật (`FE-30`), Preference + scope/privacy, Vote/Finalize theo `activeRecommendationRunId`, History/Favorites (kèm phân trang), Invite Links (`FE-28`), Admin Lock/Unlock (`FE-18`), App shell & Error states (`FE-19`, `FE-21`). **Chỉ còn 2 hạng mục P0 cần gắn API thật là `FE-34` và `FE-35` (Khoảnh khắc Album & Bảng tin).**
>   - **FE2** đã hoàn thành **20 / 20 hạng mục (141 / 141 điểm)**: vừa hoàn tất gắn API thật **12 endpoints Moments** cho `FE-36` ([`services/momentsService.ts`](../services/momentsService.ts), [`types/api.ts`](../types/api.ts), `moments-media.tsx`), chuẩn hóa đầy đủ `FE-33` (rời sau chốt, `MeetupMemberChanged.v1` theo `membershipStatus`, không ẩn nhầm bạn bè khỏi Bản đồ bạn bè), và `FE-15` (khóa chat `403 CHAT_FORBIDDEN` & `EmptyState`).
> - **Phân công gốc:** [`MeetUp_Frontend_Assignment.md`](./MeetUp_Frontend_Assignment.md).

---

## 1. Tóm tắt nhanh để đánh dấu File Excel & Test liên thông

### 1.1. Phần FE2 — ĐÃ HOÀN THÀNH 20 / 20 hạng mục (141 / 141 điểm)

Có thể đánh dấu **Hoàn thành / Done** toàn bộ 20 mã sau trong file Excel:

| Mã FE2 | Tên chức năng | Điểm | Trạng thái & Ghi chú kiểm chứng |
|---|---|---:|---|
| `FE-04` | Quyền GPS và cài đặt chia sẻ vị trí | 8 | **Xong** — Đã gắn `locationService` + `privacyService`, Retry, đồng bộ `Map` & `PrivacySettings` |
| `FE-05` | Bản đồ bạn bè realtime | 13 | **Xong** — Đã gắn `GET /location/friends`, stale >5 phút, approximate 1km, tự định vị, tối ưu re-render & theme token `colors.purple` |
| `FE-06` | Socket client và vòng đời location | 8 | **Xong** — Singleton `/realtime`, JWT refresh, deduplicate listener, hỗ trợ `friend:location:*` & `MeetupMemberChanged.v1` |
| `FE-10` | Kết quả gợi ý địa điểm | 13 | **Xong** — Đã gắn run engine, ETA nhóm & từng người, nhãn exact/batch/cluster, skeleton, scroll mượt |
| `FE-11` | Chi tiết địa điểm và lọc đang mở cửa | 5 | **Xong** — Lọc `openAtMeetup`, chi tiết theo `placeId` (bỏ qua `404` nếu PR #18 chưa merge), mở Google Maps theo place thay vì tọa độ thô |
| `FE-13` | FCM, nhắc lịch và deep link | 8 | **Xong** — Native FCM/APNs `getDevicePushTokenAsync`, đăng ký device, deep link foreground/background/cold start, chặn lặp banner đang mở chat |
| `FE-15` | Chat nhóm trong Meetup | 8 | **Xong** — Chat realtime, upload ảnh/tệp, gửi vị trí, phân trang cursor, khóa chỉ đọc khi `403 CHAT_FORBIDDEN` / đã rời / đã hủy, `EmptyState` |
| `FE-16` | AI giải thích đề xuất | 5 | **Xong** — Modal "Vì sao gợi ý?", truyền language `vi`/`en` đồng bộ hệ thống, fallback khi AI timeout/lỗi |
| `FE-17` | Phát hiện bạn ở gần | 5 | **Xong** — Bật/tắt opt-in qua `privacyService`, lắng nghe event realtime & hiển thị quy tắc 3km/cooldown của server |
| `FE-20` | Hiệu năng mobile và chuẩn bị demo | 8 | **Xong** — Bỏ màn debug thừa, dùng Lucide icons thống nhất, `useSinglePress`, Dark/Light mode đầy đủ, `SkeletonBox` & `RefreshControl` |
| `FE-22` | Impression và feedback gợi ý | 5 | **Xong** — Gửi `RecommendationShown` 1 lần/run, liên kết feedback với vote/finalize/favorite/maps |
| `FE-23` | Giờ gặp (`scheduledAt`) và opening theo giờ gặp | 8 | **Xong** — Hiển thị `OPEN`/`CLOSED`/`UNKNOWN` tại `scheduledAt`, xử lý `STALE_CONTEXT` |
| `FE-24` | Phương tiện theo thành viên và nhãn traffic | 5 | **Xong** — Lưu `TWO_WHEELER`/`DRIVE` qua `PATCH .../preferences`, hiển thị traffic-aware & fallback cảnh báo |
| `FE-25` | Cảnh báo thời tiết và lọc địa điểm outdoor | 5 | **Xong** — Hiển thị cảnh báo thời tiết từ BE, thông báo nới lọc outdoor, ẩn khi Weather OFF |
| `FE-26` | Cảnh báo sắp đóng cửa | 3 | **Xong** — Badge `CLOSING_SOON` theo BE, không tự sắp xếp lại danh sách |
| `FE-27` | Kết quả gợi ý theo người xem | 5 | **Xong** — Chỉ hiện preference/utility của viewer hiện tại, giữ ETA toàn nhóm |
| `FE-31` | Đổi giờ hẹn và cập nhật gợi ý địa điểm | 8 | **Xong** — `RescheduleSheet` (`PATCH .../schedule`), `StartNewCollectionSheet` (`POST .../start-new`), `ReopenPreferenceRoundModal`, `close-early`, cập nhật gợi ý `refresh: true` |
| `FE-32` | Push thông báo lịch hẹn và nhắc trước 30 phút | 5 | **Xong** — Xử lý `meetup.time_confirmed`, `meetup.schedule_changed`, `meetup.reminder`, `meetup.cancelled`; tự hủy nhắc lịch cũ khi đổi giờ/hủy/rời meetup |
| `FE-33` | Danh sách thành viên mở rộng và rời meetup sau chốt | 8 | **Xong** — Nút rời sau chốt (`POST .../leave`), xử lý `MeetupMemberChanged.v1` qua `membershipStatus: 'left'`, hiển thị lỗi server thật thay vì nuốt lỗi, không ẩn bạn bè khỏi Map |
| `FE-36` | Khoảnh khắc: Video và tệp hỗn hợp ảnh/video | 8 | **Xong** — Đã gắn thật với [`services/momentsService.ts`](../services/momentsService.ts) (`/moments/capabilities`, album, multipart upload tối đa 5 tệp / 60s video / tự kiểm tra `videoEnabled`, cursor pagination, lazy `/url` refresh, `/thumbnail` kèm Bearer, `SkeletonBox`, `RefreshControl`, `useSinglePress`) |

---

### 1.2. Phần FE1 — Cần làm gì để hoàn thiện File Excel & Test trọn vẹn FE2?

Kiểm tra trực tiếp mã nguồn hiện tại cho thấy FE1 **đã xong 14 / 16 hạng mục (110 / 126 điểm)**:
- `FE-01`, `FE-02` (đã gắn cả upload avatar qua `POST /api/v1/media/uploads`), `FE-03`, `FE-07`, `FE-08`, `FE-09`, `FE-12`, `FE-14` (Lịch sử đã có nút *Xem khoảnh khắc* ở [`HistoryCard.tsx`](../components/meetup/HistoryCard.tsx), Yêu thích đã có phân trang), `FE-18`, `FE-19`, `FE-21`, `FE-28`, `FE-29`, `FE-30` (đã thay mock `FE-30` trong [`services/meetupTimePollService.ts`](../services/meetupTimePollService.ts) sang gọi API thật khi `!USE_MOCK_API`).

**Những việc FE1 cần làm còn lại (để đóng 2 mã cuối trên Excel & mở luồng test thật `FE-34` ↔ `FE-35` ↔ `FE-36`):**

| Mức độ | Mã Excel | Hạng mục & File FE1 cần sửa | Việc cần làm cụ thể | Vì sao ảnh hưởng tới test FE2 (`FE-36`) |
|---|---|---|---|---|
| **P0** | `FE-34` | **Album riêng của Meetup** — `app/(app)/meetup/[meetupId]/moments/index.tsx`, `moments/new.tsx`, `components/moments/MomentDeleteDialog.tsx`, `components/meetup/MeetupFeatureLinks.tsx` | Thay các action mock của `useMomentsMediaStore` (`loadAlbum`, `publishDraft`, `deletePost`, `toggleLike`, `retryPostMedia`) sang [`services/momentsService.ts`](../services/momentsService.ts) (hoặc các action server đã dựng sẵn trong `useMomentsMediaStore`); ẩn khung tester giả lập khi `!USE_MOCK_API`; chỉ cho mở/bấm *Khoảnh khắc* trong `MeetupFeatureLinks.tsx` khi `meetup.status` là `selected` hoặc `finished` | Hiện tại thành viên bấm *Khoảnh khắc* (tab album chính của meetup) hoặc đăng bài từ `moments/new.tsx` vẫn lưu/đọc trên RAM mock chứ không lên server PostgreSQL/Cloudinary thật |
| **P0** | `FE-35` | **Bảng tin (Newsfeed) & Chi tiết bài / Bình luận / Deep link** — `app/(app)/(tabs)/feed.tsx`, `app/(app)/moment/[postId].tsx`, `components/moments/MomentDeleteDialog.tsx` | Thay `loadFeed` mock trong `feed.tsx` bằng `momentsService.listFeed({ cursor, limit: 20 })` + phân trang + `RefreshControl` + ẩn `FeedTester` khi `!USE_MOCK_API`; thay mock trong `moment/[postId].tsx` bằng `getPost`, `likePost`/`unlikePost`, `changeAudience`, `deletePost`, `listComments`, `addComment`, `deleteComment` và xử lý lỗi `403`/`404` qua `getApiErrorText` | Bấm vào bài viết từ `moments-media.tsx` (`routes.momentPost(post.id)`), thích/bình luận/đổi quyền xem/chia sẻ link bạn bè đang không đọc được bài thật trên Backend nếu `FE-35` chưa gắn API |
| **P2** | *(Tùy chọn)* | **Mở rộng không chặn Excel chính / theo cờ BE** — `PreferenceAiAssistant.tsx`, `profileService.ts`, `googleAuth.ts`, `admin/users.tsx` | Voice `audioBase64` cho AI gợi ý sở thích; hiển thị nhóm tag 2 cấp theo `parentActivityTagId`; Google OAuth mobile redirect & Admin Directory phụ thuộc cấu hình/flag Backend | Không chặn việc test `FE-01` → `FE-36` hay đánh dấu các mã Core/Planned chính trên Excel |

---

## 2. Chi tiết kỹ thuật gắn `FE-34` & `FE-35` cho FE1 (dùng chung `services/momentsService.ts`)

FE2 đã khai báo sẵn toàn bộ DTO trong [`types/api.ts`](../types/api.ts) và cài đặt đầy đủ **12 HTTP endpoints Moments** trong [`services/momentsService.ts`](../services/momentsService.ts) (có sẵn xử lý MIME/tên tệp khớp strict rule Backend, lazy refresh URL hết hạn, header Bearer cho thumbnail). FE1 **chỉ cần tái sử dụng, không cần viết lại HTTP client**.

### 2.1. Danh sách 12 Endpoints Moments Backend (`moments.controller.ts`)

| STT | Endpoint | Auth | Service method có sẵn trong [`momentsService.ts`](../services/momentsService.ts) | Ghi chú quy tắc Backend quan trọng |
|---:|---|---|---|---|
| 1 | `GET /api/v1/moments/capabilities` | Bearer | `momentsService.getCapabilities()` | Trả về `maxFiles` (`5`), `maxPhotoBytes` (`10 MiB`), `maxVideoBytes` (`20 MiB`), `maxTotalBytes` (`50 MiB`), `maxVideoDurationSeconds` (`60`), `videoEnabled` (mặc định `false` nếu BE chưa bật `MOMENTS_VIDEO_ENABLED=true`) |
| 2 | `GET /api/v1/meetups/:meetupId/moments` | Bearer | `momentsService.listAlbum(meetupId, { cursor, limit })` | `limit` hợp lệ `1..30`; chỉ trả bài của meetup đã `selected`/`finished` cho thành viên đang hợp lệ |
| 3 | `POST /api/v1/meetups/:meetupId/moments` | Bearer | `momentsService.createMoment(meetupId, req)` | Throttle `5 req/phút`. Gửi `multipart/form-data` với field tệp tên **`files`** (`toMomentUploadFiles(...)` tự chuẩn hóa `.jpg`/`.png`/`.webp`/`.mp4`/`.webm` khớp MIME), `clientRequestId` (UUID v4 để idempotent), `content?` (`0..2000`), `audience?` (`'members' \| 'friends'`). Tệp không được đồng thời rỗng cả `content` và `files` |
| 4 | `GET /api/v1/moments/feed` | Bearer | `momentsService.listFeed({ cursor, limit })` | Trả bài viết `members`/`friends` hợp quyền của chính mình & bạn bè |
| 5 | `GET /api/v1/moments/:postId` | Bearer | `momentsService.getPost(postId)` | Trả `403` / `404` nếu bị xóa, đổi về `members`, hoặc hủy kết bạn — FE1 phải mở từ deep link `mobile://moment/:postId` và xử lý lỗi qua `getApiErrorText` |
| 6 | `PUT /api/v1/moments/:postId/audience` | Bearer | `momentsService.changeAudience(postId, audience)` | Chỉ tác giả được đổi `'members'` ↔ `'friends'` |
| 7 | `DELETE /api/v1/moments/:postId` | Bearer | `momentsService.deletePost(postId)` | Chỉ tác giả được xóa bài |
| 8 | `PUT /api/v1/moments/:postId/like` | Bearer | `momentsService.likePost(postId)` | Idempotent; trả lại `MomentPostResponse` mới |
| 9 | `DELETE /api/v1/moments/:postId/like` | Bearer | `momentsService.unlikePost(postId)` | Idempotent; trả lại `MomentPostResponse` mới |
| 10 | `GET /api/v1/moments/:postId/comments` | Bearer | `momentsService.listComments(postId, { cursor, limit })` | Phân trang cursor cho bình luận |
| 11 | `POST /api/v1/moments/:postId/comments` | Bearer | `momentsService.addComment(postId, content)` | `content` từ `1..1000` ký tự |
| 12 | `DELETE /api/v1/moments/comments/:commentId` | Bearer | `momentsService.deleteComment(commentId)` | Chỉ tác giả bình luận hoặc tác giả bài đăng xóa được |
| 13 | `GET /api/v1/moments/attachments/:attachmentId/url` | Bearer | `momentsService.getAttachmentUrl(attachmentId)` | Cấp signed URL + `expiresAt` khi mở xem ảnh/video chi tiết |
| 14 | `GET /api/v1/moments/attachments/:attachmentId/thumbnail` | Bearer | `momentsService.getAttachmentThumbnailSource(attachmentId)` | Endpoint bảo vệ cần header **`Authorization: Bearer <token>`** (đã đóng gói sẵn trong helper trả về `{ uri, headers }`) |

### 2.2. Checklist cụ thể khi sửa 5 file FE1

1. **`app/(app)/meetup/[meetupId]/moments/index.tsx` (`FE-34`):**
   - Kiểm tra `isServerMode = !USE_MOCK_API && UUID_REGEX.test(meetupId)` tương tự `moments-media.tsx` (hoặc chuyển hẳn sang API thật theo `USE_MOCK_API`).
   - Khi `!USE_MOCK_API`: nạp album qua `momentsService.listAlbum(meetupId, { limit: 20 })` / action server trong `useMomentsMediaStore`, hỗ trợ kéo xuống làm mới (`RefreshControl`), phân trang tải thêm theo `nextCursor`, trạng thái `403`/`409`/`empty`/`loading`/`error`, và **ẩn khung test mock** (`Tester`).
   - Lưu ý giữ trải nghiệm ảnh/video nhất quán (có thể tái sử dụng `MomentPostCard` + `mapMomentPostResponseToUi`).

2. **`app/(app)/meetup/[meetupId]/moments/new.tsx` (`FE-34`):**
   - Gọi `momentsService.getCapabilities()` khi mở màn để biết `maxFiles`, `maxPhotoBytes`, `videoEnabled`.
   - Sinh `clientRequestId = generateUuidV4()` **giữ nguyên trong suốt các lần bấm "Thử lại"** cùng một nháp (chỉ tạo UUID mới khi đăng thành công hoặc tạo nháp mới) để tận dụng idempotency trên Backend.
   - Đẩy ảnh lên qua `momentsService.createMoment(meetupId, { clientRequestId, content, audience: visibilityToAudience(draftVisibility), files: toMomentUploadFiles(draftMedia) })`.
   - Ẩn switch `simulatePartialFailure` khi `!USE_MOCK_API`.

3. **`components/moments/MomentDeleteDialog.tsx` (`FE-34` / `FE-35`):**
   - Khi `!USE_MOCK_API`, gọi `await momentsService.deletePost(post.id)` (kèm cập nhật xóa bài khỏi state album/feed) thay vì chỉ gọi hàm mock `deletePost` trong store, hiển thị lỗi qua `getApiErrorText(t, err)` và chặn bấm đúp bằng `useSinglePress` / `loading`.

4. **`components/meetup/MeetupFeatureLinks.tsx` (`FE-34`):**
   - Kiểm tra `meetup.status === 'selected' || meetup.status === 'finished'` trước khi bật hoặc điều hướng sang Khoảnh khắc (`meetupMoments`, `meetupMomentsMedia`), vì Backend từ chối (`409`) tạo/xem album ở trạng thái `inviting` / `choosing` / `cancelled`.

5. **`app/(app)/(tabs)/feed.tsx` & `app/(app)/moment/[postId].tsx` (`FE-35`):**
   - **`feed.tsx`:** Khi `!USE_MOCK_API`, gọi `momentsService.listFeed({ cursor, limit: 20 })`, lưu `nextCursor`, hỗ trợ `RefreshControl` & load more, ẩn toàn bộ `FeedTester` (các nút `friend_post_1`/`friend_post_3` mock). Chú ý thẻ bài trên Bảng tin **không hiển thị thông tin riêng tư của meetup** nếu người xem chỉ là bạn bè ngoài meetup (Backend đã lược trừ dữ liệu nhạy cảm, FE không tự ghép thêm).
   - **`moment/[postId].tsx`:** Khi `!USE_MOCK_API`, gọi `momentsService.getPost(postId)` và `momentsService.listComments(postId, { cursor, limit: 20 })`. Thích/bỏ thích gọi `likePost`/`unlikePost`; đổi chế độ xem gọi `changeAudience`; thêm/xóa bình luận gọi `addComment`/`deleteComment`. Với attachment không có URL công khai sẵn, dùng `getAttachmentThumbnailSource` / `getAttachmentUrl` giống `MomentPostCard`.

---

## 3. Tài nguyên & Quy ước dùng chung toàn App

FE1 khi hoàn thiện `FE-34` & `FE-35` cần tuân thủ đúng quy ước dự án:
- **Song ngữ 100% qua i18n:** Chỉ dùng `useTranslation()` + `locales/vi.json` & `locales/en.json` (tuyệt đối không dùng `isVi`/`isEn`, giữ 2 file khớp key 100%).
- **Dark / Light mode:** Đọc màu từ `useTheme()`, không hardcode hex trong component mới.
- **UX & Chống lặp thao tác:** Có `SkeletonBox` / `LoadingState`, `RefreshControl` kéo để làm mới, và bọc thao tác API/chuyển màn hình bằng `useSinglePress` hoặc `disabled={pending}`.
- **Xử lý lỗi chuẩn Backend:** Dùng `getApiErrorText(t, err)` từ [`utils/apiError.ts`](../utils/apiError.ts).

---

## 4. Hướng dẫn Setup Local & Test E2E sau khi gắn xong `FE-34` & `FE-35`

1. **Khởi động Backend mới nhất (`30cd4eb`):**
   - Kiểm tra Redis & Postgres đang chạy.
   - Chạy migration đủ tới `1792450000000-create-moments.ts` (**42 migration**):
     ```powershell
     npm run migration:run
     npm run start:dev
     ```
   - Trong `.env` của `Meet-Up-Mobile-App-BE`, bảo đảm đã bật:
     - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(bắt buộc để upload ảnh avatar & Moments)*
     - `MEETUP_TIME_POLL_CREATION_ENABLED=true`
     - `FIREBASE_ENABLED=true`
     - `RECOMMENDATION_PROVIDER_BUDGET_ENABLED=true`
     - `MOMENTS_VIDEO_ENABLED=true` *(bật nếu muốn test video `FE-36`; nếu để `false`, app tự chuyển sang chế độ chỉ chọn ảnh theo `/moments/capabilities`)*
2. **Khởi động Frontend (`EXPO_PUBLIC_USE_MOCK_API=false`):**
   - Chạy `pnpm start -c` để nạp sạch `.env`.
   - Kiểm tra kết nối bằng hai tài khoản thật (`User A`, `User B`) đã kết bạn và bật chia sẻ vị trí.
3. **Kịch bản E2E kiểm chứng liên thông cuối cùng:**
   - **Bước 1 (`FE-01`..`FE-12`, `FE-30`..`FE-32`):** Tạo meetup bình chọn giờ hoặc hẹn ngay → bình chọn/chốt giờ → nhập sở thích + chọn phương tiện → tìm địa điểm → test đổi giờ/cập nhật gợi ý → vote & chốt địa điểm.
   - **Bước 2 (`FE-33` + `FE-15`):** Thành viên B bấm *Không tham gia nữa* sau khi đã chốt → xác nhận dừng chia sẻ vị trí meetup, bản đồ bạn bè **không xóa nhầm** người vẫn còn là bạn bè, và màn Chat nhóm của B khóa chỉ đọc (`403 CHAT_FORBIDDEN` / banner chỉ đọc).
   - **Bước 3 (`FE-34` + `FE-36`):** A & B vào Album Khoảnh khắc (`moments` & `moments-media`) → kiểm tra capabilities → đăng bài gồm chữ + ảnh (+ video nếu `MOMENTS_VIDEO_ENABLED=true`), thử retry khi rớt mạng → kiểm tra mở bài từ Lịch sử meetup (`HistoryCard`).
   - **Bước 4 (`FE-35`):** User A đăng 1 bài `members` và 1 bài `friends` → mở Bảng tin (`feed.tsx`) từ tài khoản bạn bè C (không tham gia meetup) để xác nhận chỉ thấy bài `friends`, không lộ chi tiết meetup → test like, comment, xóa comment, đổi audience `friends` → `members`, và mở deep link khi bài đã bị xóa hoặc mất quyền xem.

---

## 5. Bảng tổng hợp 36/36 hạng mục cho File Excel

*(Tổng 267 điểm: FE2 141 điểm [20 mã] — FE1 126 điểm [16 mã])*

| Mã | Phụ trách | Điểm | Trạng thái hiện tại (12/12/2026) | Ghi chú đánh dấu Excel |
|---|---|---:|---|---|
| `FE-01` | FE1 | 8 | **Đã xong** | Auth Register/Login/Refresh/Logout/Me *(Google OAuth theo flag BE)* |
| `FE-02` | FE1 | 5 | **Đã xong** | Profile + Preferences + Upload Avatar qua `/media/uploads` |
| `FE-03` | FE1 | 8 | **Đã xong** | Tìm bạn, lời mời, accept/reject, unfriend, mở chat |
| `FE-04` | FE2 | 8 | **Đã xong** | Quyền GPS, bật/tắt chia sẻ vị trí, retry & sync với Map |
| `FE-05` | FE2 | 13 | **Đã xong** | Bản đồ bạn bè realtime, stale, approximate, optimize lag/theme |
| `FE-06` | FE2 | 8 | **Đã xong** | Socket `/realtime`, reconnect, presence, location & meetup events |
| `FE-07` | FE1 | 13 | **Đã xong** | Tạo/sửa/hủy Meetup, phân trang, detail canonical |
| `FE-08` | FE1 | 5 | **Đã xong** | Lời mời Meetup, accept/reject, trạng thái thành viên |
| `FE-09` | FE1 | 5 | **Đã xong** | Sở thích meetup, `expectedCollectionCycle`/`Round`, AI draft chữ |
| `FE-10` | FE2 | 13 | **Đã xong** | Top K địa điểm, ETA nhóm/cá nhân, scale label, skeleton/scroll |
| `FE-11` | FE2 | 5 | **Đã xong** | Chi tiết địa điểm, lọc `openAtMeetup`, Google Maps place URI |
| `FE-12` | FE1 | 8 | **Đã xong** | Vote realtime & Finalize theo `activeRecommendationRunId` |
| `FE-13` | FE2 | 8 | **Đã xong** | Native FCM token, deep link, Foreground suppression |
| `FE-14` | FE1 | 8 | **Đã xong** | Lịch sử (có phân trang & link album), Yêu thích (có phân trang) |
| `FE-15` | FE2 | 8 | **Đã xong** | Chat nhóm realtime, file/ảnh/GPS, khóa chỉ đọc `403`/rời nhóm, `EmptyState` |
| `FE-16` | FE2 | 5 | **Đã xong** | AI giải thích đề xuất song ngữ + fallback |
| `FE-17` | FE2 | 5 | **Đã xong** | Phát hiện bạn ở gần ~3km qua `privacyService` + Socket |
| `FE-18` | FE1 | 5 | **Đã xong** | Admin tối giản (khóa/mở khóa qua `adminService`) |
| `FE-19` | FE1 | 8 | **Đã xong** | Trạng thái lỗi, offline, GPS/privacy & banner |
| `FE-20` | FE2 | 8 | **Đã xong** | Polish hiệu năng, Lucide icons, xóa dev menu thừa |
| `FE-21` | FE1 | 8 | **Đã xong** | App shell, tabs, theme Dark/Light, common components |
| `FE-22` | FE2 | 5 | **Đã xong** | Impression `RecommendationShown` & feedback events |
| `FE-23` | FE2 | 8 | **Đã xong** | `scheduledAt` & opening tại giờ hẹn, `STALE_CONTEXT` |
| `FE-24` | FE2 | 5 | **Đã xong** | Phương tiện `TWO_WHEELER`/`DRIVE` & nhãn traffic |
| `FE-25` | FE2 | 5 | **Đã xong** | Cảnh báo thời tiết & lọc outdoor nới lỏng |
| `FE-26` | FE2 | 3 | **Đã xong** | Badge `CLOSING_SOON` theo dữ liệu Backend |
| `FE-27` | FE2 | 5 | **Đã xong** | Projection kết quả theo từng viewer |
| `FE-28` | FE1 | 8 | **Đã xong** | Invite link tạo/thu hồi/preview/accept |
| `FE-29` | FE1 | 8 | **Đã xong** | QR kết bạn public handle & temporary QR session |
| `FE-30` | FE1 | 13 | **Đã xong** | Hẹn ngay / Bình chọn giờ rảnh (`meetupTimePollService` API thật) |
| `FE-31` | FE2 | 8 | **Đã xong** | Đổi giờ hẹn, mở lại vòng, đóng sớm, tạo mới chu kỳ |
| `FE-32` | FE2 | 5 | **Đã xong** | Push lịch hẹn (`time_confirmed`, `schedule_changed`, `reminder`, `cancelled`) |
| `FE-33` | FE2 | 8 | **Đã xong** | Danh sách thành viên & Rời meetup sau chốt (BE 9.6 + `MeetupMemberChanged.v1`) |
| `FE-34` | **FE1** | **8** | **Còn lại (Mock)** | Cần gắn `moments/index.tsx`, `moments/new.tsx`, `MomentDeleteDialog`, guard `MeetupFeatureLinks` sang `momentsService` |
| `FE-35` | **FE1** | **8** | **Còn lại (Mock)** | Cần gắn `feed.tsx`, `moment/[postId].tsx`, `MomentDeleteDialog` sang `momentsService` |
| `FE-36` | FE2 | 8 | **Đã xong** | Khoảnh khắc Video & Tệp hỗn hợp gắn API thật `momentsService` (BE 9.9) |
