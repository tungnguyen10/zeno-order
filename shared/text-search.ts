/** Lowercase, bỏ dấu tiếng Việt, gộp khoảng trắng: "Bến Thành" khớp "ben thanh". */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Mọi từ của truy vấn phải xuất hiện trong nhãn; truy vấn rỗng trả lại toàn bộ. */
export function filterByQuery<T>(items: T[], query: string, labelOf: (item: T) => string): T[] {
  const tokens = normalizeSearch(query).split(' ').filter(Boolean)
  if (tokens.length === 0) return items
  return items.filter((item) => {
    const label = normalizeSearch(labelOf(item))
    return tokens.every(token => label.includes(token))
  })
}
