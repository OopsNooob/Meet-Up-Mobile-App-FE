# Hướng dẫn sử dụng Bộ Phân Trang Dùng Chung (FE1 & FE2)

Tài liệu này mô tả bộ hook và component phân trang dùng chung nằm ở `hooks/` và `components/common/` (đã hỗ trợ sẵn Light/Dark theme qua `useTheme`, chống double-tap qua `useSinglePress`, và song ngữ 100% qua namespace `pagination.*` trong `locales/vi.json` & `locales/en.json`).

---

## 1. Tổng quan thành phần dùng chung

| File | Loại phân trang | Dùng khi nào? |
| :--- | :--- | :--- |
| `hooks/usePagedList.ts` *(đã có sẵn cho FE1)* | Offset (`{ items, total, offset, limit }`) | Lịch sử (`history.tsx`), Admin (`admin/users.tsx`, `admin/reports.tsx`), danh sách Meetups |
| `hooks/useCursorList.ts` *(mới)* | Cursor (`before`, `beforeId`, `after`...) | Chat nhóm, Chat 1-1, Album khoảnh khắc (`FE-34`), Newsfeed bạn bè (`FE-35`), luồng bình luận |
| `hooks/useClientPagination.ts` *(mới)* | Cắt trang phía client + tự cleanup timer | Picker bạn bè (`FriendSelectionModal`), danh sách thành viên (`MeetupMembersSection`), nhận xét, mục đã chọn local |
| `components/common/PaginationFooter.tsx` *(mới)* | Footer cuối danh sách (`mode="infinite"` hoặc `mode="button"`) | Gắn vào `ListFooterComponent` của `FlatList` hoặc bên dưới danh sách trong `ScrollView`; hỗ trợ inline error + Retry, Skeleton và đếm số mục còn lại |
| `components/common/PaginationHeader.tsx` *(mới)* | Header đầu danh sách ngược thời gian | Gắn vào `ListHeaderComponent` của `FlatList` cho chat hoặc thread tin nhắn/bình luận cũ hơn |

Tất cả UI component đã được export tại `@/components/common`.

---

## 2. Gắn `PaginationFooter` vào `usePagedList` (cho màn hình FE1)

Ở các màn đang dùng `hooks/usePagedList.ts` (ví dụ `app/(app)/history.tsx`, `app/(app)/admin/users.tsx`, `app/(app)/admin/reports.tsx`), FE1 chỉ cần thay nút "Xem thêm" thủ công bằng `PaginationFooter`:

```tsx
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PaginationFooter } from '@/components/common';
import { usePagedList } from '@/hooks/usePagedList';

const { t } = useTranslation();
const { state, total, hasMore, loadingMore, loadMore } = usePagedList(...);
const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

const handleLoadMore = async () => {
  setLoadMoreError(null);
  const err = await loadMore();
  if (err) {
    setLoadMoreError(t(`errors.${err.code}.description`));
  }
};

// Trong FlatList:
<FlatList
  data={state.status === 'ready' ? state.data : []}
  onEndReached={handleLoadMore}
  onEndReachedThreshold={0.35}
  ListFooterComponent={
    <PaginationFooter
      mode="infinite" // hoặc mode="button" nếu muốn ưu tiên nút bấm tay
      hasMore={hasMore}
      isLoadingMore={loadingMore}
      onLoadMore={handleLoadMore}
      errorMessage={loadMoreError}
      itemCount={state.status === 'ready' ? state.data.length : 0}
      totalCount={total}
    />
  }
/>
```

---

## 3. Dùng `useCursorList` + `PaginationFooter` cho Feed mới (`FE-34` / `FE-35`)

Với Album khoảnh khắc (`FE-34`) hoặc Newsfeed bạn bè (`FE-35`) dùng cursor theo `createdAt` + `id`:

```tsx
import { PaginationFooter } from '@/components/common';
import { useCursorList } from '@/hooks/useCursorList';

const {
  items,
  isInitialLoading,
  isRefreshing,
  isLoadingMore,
  hasMore,
  initialError,
  loadMoreError,
  loadMore,
  refresh,
  retryInitial,
} = useCursorList<FeedItem, { before: string; beforeId: string }>({
  scopeKey: meetupId ?? 'friends-feed',
  pageSize: 20,
  fetchPage: (cursor, limit) =>
    feedService.list({
      before: cursor?.before,
      beforeId: cursor?.beforeId,
      limit,
    }),
  getNextCursor: (currentItems) => {
    const oldest = currentItems[currentItems.length - 1];
    return oldest ? { before: oldest.createdAt, beforeId: oldest.id } : null;
  },
  mergeItems: (existing, incoming, direction) =>
    direction === 'older'
      ? mergeDedupeNewestFirst(existing, incoming)
      : mergeDedupeNewestFirst(incoming, existing),
});
```

Đặc điểm quan trọng của `useCursorList`:
- Khi kéo làm mới (`refresh()`) hoặc nhận sự kiện realtime (`refreshLatest()`), trạng thái `hasMore === false` sau khi đã tải hết lịch sử sẽ **không bị reset ngược lại**.
- `loadMore()` có khóa in-flight (`loadingMoreRef`) chống gọi trùng khi `onEndReached` kích hoạt liên tiếp.
- Lỗi khi tải trang kế tiếp nằm ở `loadMoreError`, tách biệt khỏi `initialError` để không che mất danh sách đã tải.

---

## 4. Dùng `useClientPagination` cho danh sách local / picker

```tsx
import { PaginationFooter } from '@/components/common';
import { useClientPagination } from '@/hooks/useClientPagination';

const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(items, {
  initialCount: 8,
  pageSize: 8,
  delayMs: 250, // đặt 0 nếu không cần hiệu ứng skeleton giả lập
  resetKey: searchQuery, // tự reset về trang đầu và dọn dẹp timer khi search đổi
});
```

---

## 5. Bộ key song ngữ dùng chung (`pagination.*`)

Cả FE1 & FE2 đều có thể dùng trực tiếp các key sau (đã khai báo đầy đủ trong `locales/vi.json` và `locales/en.json`):
- `pagination.load_more`
- `pagination.load_more_remaining` *(param `{{count}}`)*
- `pagination.loading_more`
- `pagination.all_loaded` *(param `{{count}}`)*
- `pagination.load_older`
- `pagination.loading_older`
- `pagination.all_older_loaded`
- `pagination.retry`
- `pagination.load_more_error`

