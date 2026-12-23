import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { DISPLAY_KIND_LABELS, DISPLAY_LINK_LIMIT, type CreateDisplayLinkInput, type DisplayKind } from '#shared/schemas/displays'
import type { DisplayLinkDTO, DisplayLinkWithUrl, DisplayTableOrder, PublicDisplayInfo, PublicDisplayLive } from '#shared/types/displays'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx } from '../../db/client'
import { displayLinks, orderCupProgress, orderItems, orders, stores } from '../../db/schema'
import { listLatestReadyAt } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { generateToken, hashToken } from '../../utils/tokens'
import { listKitchenDisplay } from '../ordering/board'
import { activeOrderSince } from '../ordering/constants'
import { attachCups } from '../ordering/cups'

const notFound = () => new AppError('NOT_FOUND', 'Không tìm thấy')
// Mã do `generateToken()` sinh (32 byte base64url = 43 ký tự). Sai dạng thì không băm, không truy vấn.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,64}$/
/** Ghi "lần cuối mở" thưa thôi: TV hỏi 5 giây một lần, không cần ghi mỗi lần. */
const LAST_SEEN_EVERY_MS = 5 * 60_000
/** Đơn tại bàn tối đa trên TV bảng món. */
const TABLE_ORDERS_LIMIT = 12
const TABLE_STATUSES = ['NEW', 'PREPARING', 'READY', 'DELIVERING'] as const
/** Đơn xong hiện trên TV bảng món bao lâu sau lúc xong (cùng ngưỡng 15 phút với cột "Xong" của TV bếp). */
const READY_SHOWN_MS = 15 * 60_000
// Món xong (đang mang ra) lên đầu: khách nhìn TV để biết món mình sắp tới.
const STATUS_ORDER: Record<(typeof TABLE_STATUSES)[number], number> = { READY: 0, DELIVERING: 0, PREPARING: 1, NEW: 2 }

export function buildDisplayUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/tv/${token}`
}

function toDTO(row: typeof displayLinks.$inferSelect): DisplayLinkDTO {
  return { id: row.id, kind: row.kind, name: row.name, createdAt: row.createdAt.toISOString(), lastSeenAt: row.lastSeenAt?.toISOString() ?? null }
}

const inStore = (ctx: Pick<StoreContext, 'orgId' | 'storeId'>) => and(eq(displayLinks.orgId, ctx.orgId), eq(displayLinks.storeId, ctx.storeId))

/** Link còn dùng của cửa hàng (link đã thu hồi không hiện lại), mới nhất trước. */
export async function listDisplayLinks(db: DbOrTx, ctx: StoreContext): Promise<DisplayLinkDTO[]> {
  const rows = await db
    .select()
    .from(displayLinks)
    .where(and(inStore(ctx), isNull(displayLinks.revokedAt)))
    .orderBy(desc(displayLinks.createdAt), desc(displayLinks.id))
  return rows.map(toDTO)
}

export async function createDisplayLink(db: Db, ctx: StoreContext, input: CreateDisplayLinkInput, baseUrl: string): Promise<DisplayLinkWithUrl> {
  const token = generateToken()
  const row = await db.transaction(async (tx) => {
    // Đếm rồi thêm dưới cùng một khoá: hai lần bấm "Tạo link" cùng lúc không vượt giới hạn.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`display-links:${ctx.storeId}`}, 0))`)
    const [{ count } = { count: 0 }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(displayLinks)
      .where(and(inStore(ctx), isNull(displayLinks.revokedAt)))
    if (count >= DISPLAY_LINK_LIMIT) {
      throw new AppError('VALIDATION_FAILED', `Mỗi cửa hàng dùng tối đa ${DISPLAY_LINK_LIMIT} link TV, hãy thu hồi link không dùng nữa`, { reason: 'DISPLAY_LINK_LIMIT' })
    }
    const [created] = await tx
      .insert(displayLinks)
      .values({ orgId: ctx.orgId, storeId: ctx.storeId, kind: input.kind, name: input.name ?? DISPLAY_KIND_LABELS[input.kind], tokenHash: hashToken(token), createdBy: ctx.userId })
      .returning()
    return created!
  })
  return { ...toDTO(row), url: buildDisplayUrl(baseUrl, token) }
}

/** Thu hồi: TV đang mở link thôi hiện dữ liệu ở lần cập nhật kế tiếp. Thu hồi lại link đã thu hồi thì báo không tìm thấy. */
export async function revokeDisplayLink(db: DbOrTx, ctx: StoreContext, displayId: string): Promise<{ id: string, revoked: true }> {
  const [row] = await db
    .update(displayLinks)
    .set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(and(inStore(ctx), eq(displayLinks.id, displayId), isNull(displayLinks.revokedAt)))
    .returning({ id: displayLinks.id })
  if (!row) throw notFound()
  return { id: row.id, revoked: true }
}

interface ResolvedDisplay {
  id: string
  kind: DisplayKind
  orgId: string
  storeId: string
  store: { name: string, slug: string, isAcceptingOrders: boolean, pausedUntil: Date | null }
}

/** Link còn hiệu lực của một cửa hàng đang hoạt động; mã sai, đã thu hồi hay cửa hàng bị khoá đều là "không tìm thấy". */
async function resolveDisplay(db: DbOrTx, token: string, now: Date): Promise<ResolvedDisplay> {
  if (!TOKEN_SHAPE.test(token)) throw notFound()
  const [row] = await db
    .select({
      id: displayLinks.id,
      kind: displayLinks.kind,
      orgId: displayLinks.orgId,
      storeId: displayLinks.storeId,
      lastSeenAt: displayLinks.lastSeenAt,
      name: stores.name,
      slug: stores.slug,
      isAcceptingOrders: stores.isAcceptingOrders,
      pausedUntil: stores.pausedUntil,
    })
    .from(displayLinks)
    .innerJoin(stores, and(eq(stores.orgId, displayLinks.orgId), eq(stores.id, displayLinks.storeId)))
    .where(and(eq(displayLinks.tokenHash, hashToken(token)), isNull(displayLinks.revokedAt), eq(stores.status, 'ACTIVE')))
    .limit(1)
  if (!row) throw notFound()
  if (!row.lastSeenAt || now.getTime() - row.lastSeenAt.getTime() >= LAST_SEEN_EVERY_MS) {
    await db
      .update(displayLinks)
      .set({ lastSeenAt: now })
      .where(and(eq(displayLinks.id, row.id), or(isNull(displayLinks.lastSeenAt), lt(displayLinks.lastSeenAt, new Date(now.getTime() - LAST_SEEN_EVERY_MS)))))
  }
  return {
    id: row.id,
    kind: row.kind,
    orgId: row.orgId,
    storeId: row.storeId,
    store: { name: row.name, slug: row.slug, isAcceptingOrders: row.isAcceptingOrders, pausedUntil: row.pausedUntil },
  }
}

export async function getDisplayInfo(db: DbOrTx, token: string, now = new Date()): Promise<PublicDisplayInfo> {
  const display = await resolveDisplay(db, token, now)
  return { kind: display.kind, store: { name: display.store.name, slug: display.store.slug } }
}

/**
 * Đơn tại bàn đang làm hoặc vừa xong của cửa hàng: chỉ bàn, số đơn, bước làm và tiến độ ly. Chỉ đơn đặt trong 12 giờ qua,
 * mới nhất trước, và đơn xong chỉ trong `READY_SHOWN_MS` sau lúc xong: đơn xong lên đầu, nên đơn xong từ lâu mà nhân viên
 * quên bấm "Hoàn tất" sẽ chiếm hết chỗ trên TV nếu không bỏ đi. Đơn không có sự kiện sang READY coi như vừa xong.
 */
async function listTableOrders(db: DbOrTx, scope: { orgId: string, storeId: string }, now: Date): Promise<DisplayTableOrder[]> {
  const rows = await db
    .select({ id: orders.id, tableName: orders.tableLabel, dailyNumber: orders.dailyNumber, status: orders.status, createdAt: orders.createdAt })
    .from(orders)
    .where(and(
      eq(orders.orgId, scope.orgId),
      eq(orders.storeId, scope.storeId),
      eq(orders.fulfillmentType, 'DINE_IN'),
      inArray(orders.status, [...TABLE_STATUSES]),
      sql`${orders.tableLabel} is not null`,
      gte(orders.createdAt, activeOrderSince(now)),
    ))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(60)
  const ids = rows.map(row => row.id)
  const [items, cups] = ids.length === 0
    ? [[], []]
    : await Promise.all([
        db.select({ id: orderItems.id, orderId: orderItems.orderId, qty: orderItems.qty, position: orderItems.position })
          .from(orderItems)
          .where(and(eq(orderItems.storeId, scope.storeId), inArray(orderItems.orderId, ids))),
        db.select({ orderId: orderCupProgress.orderId, cupNo: orderCupProgress.cupNo })
          .from(orderCupProgress)
          .where(and(eq(orderCupProgress.storeId, scope.storeId), inArray(orderCupProgress.orderId, ids))),
      ])
  const itemsBy = new Map<string, typeof items>()
  for (const item of items) itemsBy.set(item.orderId, [...(itemsBy.get(item.orderId) ?? []), item])
  const cupsBy = new Map<string, Set<number>>()
  for (const cup of cups) cupsBy.set(cup.orderId, (cupsBy.get(cup.orderId) ?? new Set()).add(cup.cupNo))
  const readyAt = await listLatestReadyAt(db, scope, rows.filter(row => row.status === 'READY' || row.status === 'DELIVERING').map(row => row.id))
  const servedLongAgo = (id: string) => {
    const at = readyAt.get(id)
    return at !== undefined && now.getTime() - at.getTime() >= READY_SHOWN_MS
  }
  return rows
    .filter(row => !servedLongAgo(row.id))
    .map((row) => {
      const { cupsDone, cupsTotal } = attachCups(row.status, itemsBy.get(row.id) ?? [], cupsBy.get(row.id) ?? new Set())
      return { id: row.id, tableName: row.tableName!, dailyNumber: row.dailyNumber, status: row.status as DisplayTableOrder['status'], cupsDone, cupsTotal, at: row.createdAt.getTime() }
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.at - b.at)
    .slice(0, TABLE_ORDERS_LIMIT)
    .map(({ at: _at, ...order }) => order)
}

export async function getDisplayLive(db: DbOrTx, token: string, now = new Date()): Promise<PublicDisplayLive> {
  const display = await resolveDisplay(db, token, now)
  const scope = { orgId: display.orgId, storeId: display.storeId }
  const pausedUntil = display.store.pausedUntil && display.store.pausedUntil > now ? display.store.pausedUntil.toISOString() : null
  if (display.kind === 'KITCHEN') {
    const lanes = await listKitchenDisplay(db, scope)
    return { kind: 'KITCHEN', ...lanes, pausedUntil, serverTime: now.toISOString() }
  }
  return { kind: 'MENU', tables: await listTableOrders(db, scope, now), isAcceptingOrders: display.store.isAcceptingOrders, pausedUntil, serverTime: now.toISOString() }
}
