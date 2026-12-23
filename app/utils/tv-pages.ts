/**
 * Màn bếp trên TV không cuộn được: phiếu của một cột được xếp thành nhiều trang, tự lật.
 * Giữ thứ tự (chờ lâu nhất trước): mỗi phiếu vào cột con đang thấp nhất của trang; không còn vừa thì sang trang mới.
 * Trả về trang → cột con → chỉ số phiếu.
 */
export function paginateColumns(heights: readonly number[], columns: number, maxHeight: number, gap: number): number[][][] {
  const count = Math.max(1, Math.floor(columns))
  const empty = () => Array.from({ length: count }, () => [] as number[])
  // Chưa đo được chiều cao khung (vừa mở, hoặc môi trường không có bố cục): một trang, chia đều theo lượt.
  if (maxHeight <= 0) {
    const page = empty()
    heights.forEach((_, index) => page[index % count]!.push(index))
    return [page]
  }
  const pages: number[][][] = []
  let page = empty()
  let used = Array.from({ length: count }, () => 0)
  pages.push(page)
  heights.forEach((height, index) => {
    let column = used.indexOf(Math.min(...used))
    const fits = used[column]! + (page[column]!.length ? gap : 0) + height <= maxHeight
    // Phiếu cao hơn cả khung vẫn có chỗ: đứng một mình trên trang của nó (bị cắt phần dưới).
    if (!fits && page.some(items => items.length > 0)) {
      page = empty()
      used = Array.from({ length: count }, () => 0)
      pages.push(page)
      column = 0
    }
    used[column] = used[column]! + (page[column]!.length ? gap : 0) + height
    page[column]!.push(index)
  })
  return pages
}

/** Số cột con vừa bề ngang cột (ít nhất 1, nhiều nhất `max`), mỗi cột con rộng ít nhất `minWidth`. */
export function columnsFor(width: number, minWidth: number, gap: number, max = 3): number {
  if (width <= 0 || minWidth <= 0) return 1
  return Math.min(max, Math.max(1, Math.floor((width + gap) / (minWidth + gap))))
}

/** Thời gian mỗi trang trên TV trước khi tự lật. */
export const TV_PAGE_MS = 8000
