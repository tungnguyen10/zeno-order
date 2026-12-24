import { z } from 'zod'
import { CHECKOUT_LIMITS } from '#shared/schemas/checkout'
import { recentOrderItemSchema, type RecentOrderItem } from './recent-orders'

const KEY = 'zeno:pending-reorder'
const MAX_AGE_MS = 10 * 60_000

const entrySchema = z.object({
  slug: z.string().min(1).max(64),
  savedAt: z.number().int(),
  items: z.array(recentOrderItemSchema).max(CHECKOUT_LIMITS.maxLines),
})

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** "Sửa đơn": hand the cancelled order's lines to the menu page, which reloads them into the cart. */
export function savePendingReorder(storage: KeyValueStorage, slug: string, items: RecentOrderItem[], now = Date.now()): void {
  try {
    storage.setItem(KEY, JSON.stringify({ slug, savedAt: now, items }))
  }
  catch {
    // Storage full or blocked: the guest can still re-add items by hand.
  }
}

/** Read once: the entry is removed whatever happens, and ignored for another store or when older than 10 minutes. */
export function takePendingReorder(storage: KeyValueStorage, slug: string, now = Date.now()): RecentOrderItem[] | null {
  let raw: string | null
  try {
    raw = storage.getItem(KEY)
    storage.removeItem(KEY)
  }
  catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = entrySchema.safeParse(JSON.parse(raw))
    if (!parsed.success || parsed.data.slug !== slug || now - parsed.data.savedAt > MAX_AGE_MS) return null
    return parsed.data.items
  }
  catch {
    return null
  }
}
