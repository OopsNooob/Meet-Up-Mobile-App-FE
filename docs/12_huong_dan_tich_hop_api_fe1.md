# Hướng dẫn Tích hợp API Backend & Tình trạng Hoàn thiện Excel (FE1 & FE2)

> **Tài liệu đối chiếu chuẩn từ Backend & Frontend (cập nhật 14/12/2026):**
> - **Backend chính (`main`):** commit `a446e62` (PR #21 gồm `c7ac34b` Auth/Google ID Token/Admin lock/Re-friend và `a9f7fee` `BE-30` Chính sách thời tiết theo từng run; nối tiếp PR #20 `a55401e` và Moments/Video/Mixed Media `30cd4eb`) — [`fe-api-integration.md`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-integration.md), [`fe-api-types.ts`](../../Meet-Up-Mobile-App-BE/docs/fe-integration/fe-api-types.ts), [`25_moments_backend_contract.md`](../../Meet-Up-Mobile-App-BE/docs/25_moments_backend_contract.md).
> - **Backend PR #18 (`hao/feat`):** `GET .../place-details` — nếu môi trường BE chưa có endpoint này, FE đã tự bỏ qua lỗi `404`.
> - **Frontend hiện tại (`50b7e5d` PR #48 + bản hoàn thiện mới nhất):**
>   - **Toàn bộ 36 / 36 hạng mục Excel (267 / 267 điểm) ĐÃ HOÀN THÀNH:**
>     - **FE1 (16 / 16 hạng mục — 126 / 126 điểm):** Auth/Google ID Token/Admin lock/Re-friend (đã merge ở PR #48 `50b7e5d`) + **FE-34** & **FE-35** (đã được FE2 hỗ trợ gắn đầy đủ API thật qua [`services/momentsService.ts`](../services/momentsService.ts) & [`store/useMomentsMediaStore.ts`](../store/useMomentsMediaStore.ts) để sẵn sàng test liên thông ngay).
>     - **FE2 (20 / 20 hạng mục — 141 / 141 điểm):** đã hoàn tất cả `FE-25` / `BE-30` (chính sách thời tiết `OFF | WARN_ONLY | FILTER_OUTDOOR` gửi theo run trong `FilterSortModal`, đồng bộ `weatherPolicyRequested` / `weatherPolicyEffective`, bỏ lọc client trùng khi chạy server, chỉ Organizer được chỉnh, banner nhắc bấm *Cập nhật gợi ý* khi đổi policy trên run đã có) và `FE-36` (chia sẻ Moments Album & Newsfeed), đồng thời gỡ mục Dev menu khỏi tab Cá nhân.
> - **Phân công gốc:** [`MeetUp_Frontend_Assignment.md`](./MeetUp_Frontend_Assignment.md).

---

> [!IMPORTANT]
> **Lưu ý quan trọng gửi FE1 (tránh làm trùng / conflict code):**
> 1. **API thời tiết của Huy (`BE-30` trong BE PR #21 `a9f7fee`) thuộc hạng mục `FE-25` (phần FE2)** và **FE2 đã tích hợp hoàn chỉnh** trong [`types/api.ts`](../types/api.ts), [`store/useRecommendationStore.ts`](../store/useRecommendationStore.ts), [`components/meetup/FilterSortModal.tsx`](../components/meetup/FilterSortModal.tsx), [`recommendations.tsx`](../app/(app)/meetup/[meetupId]/recommendations.tsx), và [`place/[placeId]/index.tsx`](../app/(app)/place/[placeId]/index.tsx). **FE1 KHÔNG cần gắn thêm API thời tiết này nữa để tránh merge conflict.**
> 2. **`FE-34` và `FE-35` (Khoảnh khắc Album, Tạo bài, Bảng tin, Chi tiết & Bình luận, Deep link)** cũng đã được FE2 gắn trọn vẹn 12 endpoint thật từ [`services/momentsService.ts`](../services/momentsService.ts) và [`store/useMomentsMediaStore.ts`](../store/useMomentsMediaStore.ts).
> 3. Hiện tại **KHÔNG còn API FE1 bắt buộc nào chặn việc test E2E FE2** — cả hai team có thể đánh dấu **Done toàn bộ 36/36 mã trên Excel**. Nếu muốn bổ sung thêm ngoài phần chính, chỉ còn 2 nâng cấp tùy chọn P2 ở Mục 1.2 bên dưới.

---

## 1. Tóm tắt nhanh để đánh dấu File Excel & Test liên thông

### 1.1. Phần FE2 — ĐÃ HOÀN THÀNH 20 / 20 hạng mục (141 / 141 điểm)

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
| `FE-20` | Hiệu năng mobile và chuẩn bị demo | 8 | **Xong** — Gỡ Dev menu trên Profile & ẩn tester mock khi `!USE_MOCK_API`, dùng Lucide icons thống nhất, `useSinglePress`, Dark/Light mode đầy đủ, `SkeletonBox` & `RefreshControl` |
| `FE-22` | Impression và feedback gợi ý | 5 | **Xong** — Gửi `RecommendationShown` 1 lần/run, liên kết feedback với vote/finalize/favorite/maps |
| `FE-23` | Giờ gặp (`scheduledAt`) và opening theo giờ gặp | 8 | **Xong** — Hiển thị `OPEN`/`CLOSED`/`UNKNOWN` tại `scheduledAt`, xử lý `STALE_CONTEXT` |
| `FE-24` | Phương tiện theo thành viên và nhãn traffic | 5 | **Xong** — Lưu `TWO_WHEELER`/`DRIVE` qua `PATCH .../preferences`, hiển thị traffic-aware & fallback cảnh báo |
| `FE-25` | Cảnh báo thời tiết và lọc outdoor (`BE-30`) | 5 | **Xong** — Gửi `filters.weatherPolicy` (`OFF` / `WARN_ONLY` / `FILTER_OUTDOOR`) + `Idempotency-Key` riêng khi đổi policy; tách `weatherPolicyRequested` vs `weatherPolicyEffective`; bỏ lọc client trùng khi chạy server; chỉ Organizer được sửa; banner nhắc *Cập nhật gợi ý* khi đổi lựa chọn |
| `FE-26` | Cảnh báo sắp đóng cửa | 3 | **Xong** — Badge `CLOSING_SOON` theo BE, không tự sắp xếp lại danh sách |
| `FE-27` | Kết quả gợi ý theo người xem | 5 | **Xong** — Chỉ hiện preference/utility của viewer hiện tại, giữ ETA toàn nhóm |
| `FE-31` | Đổi giờ hẹn và cập nhật gợi ý địa điểm | 8 | **Xong** — `RescheduleSheet` (`PATCH .../schedule`), `StartNewCollectionSheet` (`POST .../start-new`), `ReopenPreferenceRoundModal`, `close-early`, cập nhật gợi ý `refresh: true` |
| `FE-32` | Push thông báo lịch hẹn và nhắc trước 30 phút | 5 | **Xong** — Xử lý `meetup.time_confirmed`, `meetup.schedule_changed`, `meetup.reminder`, `meetup.cancelled`; tự hủy nhắc lịch cũ khi đổi giờ/hủy/rời meetup |
| `FE-33` | Danh sách thành viên mở rộng và rời meetup sau chốt | 8 | **Xong** — Nút rời sau chốt (`POST .../leave`), xử lý `MeetupMemberChanged.v1` qua `membershipStatus: 'left'`, hiển thị lỗi server thật thay vì nuốt lỗi, không ẩn bạn bè khỏi Map |
| `FE-36` | Khoảnh khắc: Video và tệp hỗn hợp ảnh/video | 8 | **Xong** — Đã gắn thật với [`services/momentsService.ts`](../services/momentsService.ts), hỗ trợ xóa bài, đổi quyền xem và mở chi tiết/bình luận đồng bộ với `FE-34` & `FE-35` |

---

### 1.2. Phần FE1 — ĐÃ HOÀN THÀNH 16 / 16 hạng mục (126 / 126 điểm)

- **`FE-01`..`FE-03`, `FE-07`..`FE-09`, `FE-12`, `FE-14`, `FE-18`, `FE-19`, `FE-21`, `FE-28`..`FE-30`:** FE1 đã hoàn thiện và merge vào `main` (gồm cả PR #48 `50b7e5d` cho Google ID Token `/auth/google/id-token`, `role` trên `/auth/me`, lý do khóa tài khoản admin, và kết bạn lại sau unfriend).
- **`FE-34` (Album riêng & Đăng bài) & `FE-35` (Bảng tin & Chi tiết bài/Bình luận/Deep link):** FE2 đã hỗ trợ hoàn tất việc gắn API thật toàn bộ màn hình `moments/index.tsx`, `moments/new.tsx`, `feed.tsx`, `moment/[postId].tsx`, `MomentDeleteDialog.tsx`, `MomentPostCard.tsx` và guard `MeetupFeatureLinks.tsx` dùng chung [`services/momentsService.ts`](../services/momentsService.ts) & [`store/useMomentsMediaStore.ts`](../store/useMomentsMediaStore.ts).
- **Nâng cấp tùy chọn P2 (không bắt buộc cho Excel / không chặn test E2E):**

| Mức độ | Hạng mục & File tham khảo | Việc có thể làm thêm (tùy chọn) | Ghi chú |
|---|---|---|---|
| **P2** | `components/meetup/PreferenceAiAssistant.tsx` | Hỗ trợ ghi âm gửi `audioBase64` cho AI gợi ý sở thích | AI text (`text`) đã hoạt động đầy đủ |
| **P2** | Màn chọn tag sở thích profile / meetup | Hiển thị nhóm cây tag 2 cấp theo `parentActivityTagId` | Danh sách tag phẳng từ `GET /profile/tags` đã hoạt động đầy đủ |

---

## 2. Chi tiết kiến trúc Moments dùng chung (`FE-34`, `FE-35`, `FE-36`)

Toàn bộ luồng Khoảnh khắc dùng chung DTO trong [`types/api.ts`](../types/api.ts), client HTTP trong [`services/momentsService.ts`](../services/momentsService.ts) và state đồng bộ đa màn hình trong [`store/useMomentsMediaStore.ts`](../store/useMomentsMediaStore.ts):

| STT | Endpoint Backend | Service method | Nơi đã gắn trên App |
|---:|---|---|---|
| 1 | `GET /api/v1/moments/capabilities` | `getCapabilities()` | `moments/new.tsx`, `moments-media.tsx` (`maxAttachments`, `maxPhotoBytes`, `maxVideoBytes`, `maxTotalBytes`, `videoEnabled`) |
| 2 | `GET /api/v1/meetups/:meetupId/moments` | `listAlbum()` | `moments/index.tsx`, `moments-media.tsx` (cursor pagination, `RefreshControl`, `SkeletonBox`, chặn khi chưa `selected`/`finished`) |
| 3 | `POST /api/v1/meetups/:meetupId/moments` | `createMoment()` | `moments/new.tsx`, `moments-media.tsx` (multipart `files`, giữ `clientRequestId` khi retry, caption `0..2000`) |
| 4 | `GET /api/v1/moments/feed` | `listFeed()` | `app/(app)/(tabs)/feed.tsx` (cursor pagination, chỉ hiện ngữ cảnh bạn bè để giữ riêng tư meetup) |
| 5 | `GET /api/v1/moments/:postId` | `getPost()` | `app/(app)/moment/[postId].tsx` (xử lý `404` bài đã xóa/không tồn tại, `403` thiếu quyền, và `ErrorState` khi rớt mạng) |
| 6 | `PUT /api/v1/moments/:postId/audience` | `changeAudience()` | Menu `MomentPostCard` ở `feed.tsx`, `moments/index.tsx`, `moments-media.tsx`, `moment/[postId].tsx` |
| 7 | `DELETE /api/v1/moments/:postId` | `deletePost()` | `MomentDeleteDialog.tsx` + đồng bộ xóa ở album, bảng tin và chi tiết bài |
| 8–9 | `PUT` / `DELETE /api/v1/moments/:postId/like` | `likePost()` / `unlikePost()` | Optimistic UI + đồng bộ số lượt thích trên Album, Bảng tin và Chi tiết bài |
| 10–12 | `GET`/`POST .../comments`, `DELETE .../comments/:id` | `listComments()`, `addComment()`, `deleteComment()` | `app/(app)/moment/[postId].tsx` (tối đa `1000` ký tự, phân trang cursor, xóa bình luận với `ConfirmDialog`) |
| 13–14 | `GET .../attachments/:id/url` & `/thumbnail` | `getAttachmentUrl()`, `getAttachmentThumbnailSource()` | `MomentPostCard`, `MomentVideoPlayer` và Fullscreen Viewer trong `moment/[postId].tsx` & `moments-media.tsx` |

---

## 3. Tài nguyên & Quy ước dùng chung toàn App

- **Song ngữ 100% qua i18n:** Chỉ dùng `useTranslation()` + [`locales/vi.json`](../locales/vi.json) & [`locales/en.json`](../locales/en.json) (không dùng `isVi`/`isEn`, giữ 2 file khớp key 100%).
- **Dark / Light mode:** Đọc màu từ `useTheme()`, không hardcode hex giao diện trong component mới.
- **UX & Chống lặp thao tác:** Có `SkeletonBox` / `LoadingState`, `RefreshControl` kéo để làm mới, và bọc thao tác API/chuyển màn hình bằng `useSinglePress` hoặc `disabled`.
- **Xử lý lỗi chuẩn Backend:** Dùng `getApiErrorText(t, err)` từ [`utils/apiError.ts`](../utils/apiError.ts).

---

## 4. Hướng dẫn Setup Local & Test E2E cuối cùng

1. **Khởi động Backend mới nhất (`a446e62`):**
   - Kiểm tra Redis & Postgres đang chạy.
   - Chạy đủ **44 migration** hiện có:
     ```powershell
     npm run migration:run
     npm run start:dev
     ```
   - Trong `.env` của `Meet-Up-Mobile-App-BE`, bảo đảm đã bật các biến cần thiết:
     - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(bắt buộc cho upload avatar & Moments)*
     - `MEETUP_TIME_POLL_CREATION_ENABLED=true`
     - `FIREBASE_ENABLED=true`
     - `RECOMMENDATION_PROVIDER_BUDGET_ENABLED=true`
     - `MOMENTS_VIDEO_ENABLED=true` *(bật nếu muốn test upload video ở `FE-36`; nếu để `false`, app tự chuyển sang chỉ chọn ảnh theo `/moments/capabilities`)*
     - *(Lưu ý: `BE-30` Weather Policy không còn dùng cờ env bật/tắt — cấu hình trực tiếp theo từng lần chạy qua `filters.weatherPolicy`)*
2. **Khởi động Frontend (`EXPO_PUBLIC_USE_MOCK_API=false`):**
   - Chạy `pnpm start -c` để nạp sạch `.env`.
   - Kiểm tra bằng hai tài khoản thật (`User A`, `User B`) đã kết bạn và bật chia sẻ vị trí.
3. **Kịch bản E2E kiểm chứng liên thông:**
   - **Bước 1 (`FE-01`..`FE-12`, `FE-25`/`BE-30`, `FE-30`..`FE-32`):** Tạo meetup → chọn giờ → chọn sở thích & phương tiện → mở *Bộ lọc & Sắp xếp* chọn `Chính sách thời tiết` (`WARN_ONLY` / `FILTER_OUTDOOR` / `OFF`) → bấm *Tìm địa điểm* hoặc *Cập nhật gợi ý* → kiểm tra pill thời tiết, banner `WEATHER_FILTER_RELAXED` (nếu nới lọc), và ẩn/hiện phần thời tiết ở card + chi tiết địa điểm → vote & chốt địa điểm.
   - **Bước 2 (`FE-33` + `FE-15`):** Thành viên B rời meetup sau chốt → xác nhận dừng chia sẻ vị trí meetup, bản đồ bạn bè vẫn giữ bạn bè, và màn Chat nhóm của B khóa chỉ đọc.
   - **Bước 3 (`FE-34` + `FE-36`):** A & B vào Album Khoảnh khắc từ chi tiết meetup (`selected`/`finished`) hoặc Lịch sử → đăng bài chữ + ảnh (+ video nếu `MOMENTS_VIDEO_ENABLED=true`), kiểm tra retry khi mất mạng.
   - **Bước 4 (`FE-35`):** A đăng bài ở chế độ bạn bè rồi đổi sang chỉ thành viên (và ngược lại) → kiểm tra trên Bảng tin (`feed.tsx`), like, bình luận, xóa bình luận, xem ảnh/video toàn màn hình, xóa bài, và mở deep link khi thiếu quyền / đã xóa.

---

## 5. Bảng tổng hợp 36/36 hạng mục cho File Excel

*(Tổng 267 điểm: FE2 141 điểm [20 mã] — FE1 126 điểm [16 mã] — **Hoàn thành 36 / 36 mã**)*

| Mã | Phụ trách | Điểm | Trạng thái hiện tại (14/12/2026) | Ghi chú đánh dấu Excel |
|---|---|---:|---|---|
| `FE-01` | FE1 | 8 | **Đã xong** | Auth Register/Login/Google ID Token/Refresh/Logout/Me |
| `FE-02` | FE1 | 5 | **Đã xong** | Profile + Preferences + Upload Avatar qua `/media/uploads` |
| `FE-03` | FE1 | 8 | **Đã xong** | Tìm bạn, lời mời, accept/reject, unfriend (kết bạn lại được), mở chat |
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
| `FE-18` | FE1 | 5 | **Đã xong** | Admin tối giản (khóa/mở khóa kèm `publicMessage` qua `adminService`) |
| `FE-19` | FE1 | 8 | **Đã xong** | Trạng thái lỗi, offline, GPS/privacy & banner |
| `FE-20` | FE2 | 8 | **Đã xong** | Polish hiệu năng, Lucide icons, gỡ Dev menu khỏi Profile |
| `FE-21` | FE1 | 8 | **Đã xong** | App shell, tabs, theme Dark/Light, common components |
| `FE-22` | FE2 | 5 | **Đã xong** | Impression `RecommendationShown` & feedback events |
| `FE-23` | FE2 | 8 | **Đã xong** | `scheduledAt` & opening tại giờ hẹn, `STALE_CONTEXT` |
| `FE-24` | FE2 | 5 | **Đã xong** | Phương tiện `TWO_WHEELER`/`DRIVE` & nhãn traffic |
| `FE-25` | FE2 | 5 | **Đã xong** | `BE-30`: Gửi `weatherPolicy` theo run, tách requested/effective, lọc indoor/outdoor theo BE |
| `FE-26` | FE2 | 3 | **Đã xong** | Badge `CLOSING_SOON` theo dữ liệu Backend |
| `FE-27` | FE2 | 5 | **Đã xong** | Projection kết quả theo từng viewer |
| `FE-28` | FE1 | 8 | **Đã xong** | Invite link tạo/thu hồi/preview/accept |
| `FE-29` | FE1 | 8 | **Đã xong** | QR kết bạn public handle & temporary QR session |
| `FE-30` | FE1 | 13 | **Đã xong** | Hẹn ngay / Bình chọn giờ rảnh (`meetupTimePollService` API thật) |
| `FE-31` | FE2 | 8 | **Đã xong** | Đổi giờ hẹn, mở lại vòng, đóng sớm, tạo mới chu kỳ |
| `FE-32` | FE2 | 5 | **Đã xong** | Push lịch hẹn (`time_confirmed`, `schedule_changed`, `reminder`, `cancelled`) |
| `FE-33` | FE2 | 8 | **Đã xong** | Danh sách thành viên & Rời meetup sau chốt (BE 9.6 + `MeetupMemberChanged.v1`) |
| `FE-34` | FE1 | 8 | **Đã xong** | Album riêng, tạo bài + `/capabilities`, xóa bài, guard `MeetupFeatureLinks` gắn API thật |
| `FE-35` | FE1 | 8 | **Đã xong** | Bảng tin, chi tiết bài/ảnh/video fullscreen, like, bình luận + xóa bình luận, đổi audience, deep link `403`/`404` |
| `FE-36` | FE2 | 8 | **Đã xong** | Khoảnh khắc Video & Tệp hỗn hợp gắn API thật `momentsService` (BE 9.9) |
