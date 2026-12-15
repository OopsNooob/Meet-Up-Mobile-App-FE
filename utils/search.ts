/**
 * Chuẩn hóa chuỗi tìm kiếm tiếng Việt (bỏ dấu, quy đ/Đ → d, viết thường, cắt khoảng trắng 2 đầu).
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

/**
 * So khớp chuỗi mục tiêu theo từ khóa tìm kiếm (không phân biệt hoa/thường và dấu tiếng Việt).
 */
export function matchesSearchQuery(
  target: string | null | undefined,
  query: string,
): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;
  if (!target) return false;
  return normalizeSearchText(target).includes(normalizedQuery);
}

