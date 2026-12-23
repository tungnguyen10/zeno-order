import type { OrderStatus } from '../enums'
import type { DisplayKind } from '../schemas/displays'
import type { BoardOrder, BoardOrderItem } from './orders'

/** Một link TV trong Cài đặt. Mã của link chỉ có trong `url`, và chỉ lúc vừa tạo. */
export interface DisplayLinkDTO {
  id: string
  kind: DisplayKind
  name: string
  createdAt: string
  lastSeenAt: string | null
}

export interface DisplayLinkWithUrl extends DisplayLinkDTO {
  url: string
}

/** Thông tin chung của TV mở bằng link: loại màn và cửa hàng. */
export interface PublicDisplayInfo {
  kind: DisplayKind
  store: { name: string, slug: string }
}

/** Đơn tại bàn trên TV bảng món: chỉ bàn, số đơn và bước làm (không có món, tên hay SĐT). */
export interface DisplayTableOrder {
  id: string
  tableName: string
  dailyNumber: number
  status: Extract<OrderStatus, 'NEW' | 'PREPARING' | 'READY' | 'DELIVERING'>
  cupsDone: number
  cupsTotal: number
}

/** Một món trên TV bếp: tên, số lượng, tuỳ chọn, ghi chú và tiến độ ly. Không có giá. */
export type KitchenDisplayItem = Pick<BoardOrderItem, 'id' | 'name' | 'qty' | 'options' | 'note' | 'cups'>

/**
 * Một đơn trên TV bếp: chỉ những gì màn TV hiện. TV mở bằng link không cần đăng nhập, nên không có tên, SĐT, địa chỉ,
 * phường/khu giao, tiền, thanh toán, mã tra cứu hay số đơn đầy đủ. `flags` chỉ có ở TV đăng nhập tài khoản nhân viên.
 * `BoardOrder` khớp kiểu này, nên TV đăng nhập dùng chung được các component.
 */
export interface KitchenDisplayOrder extends Pick<BoardOrder, 'id' | 'dailyNumber' | 'status' | 'fulfillmentType' | 'tableName' | 'notes' | 'createdAt' | 'cupsDone' | 'cupsTotal' | 'readyAt' | 'flags'> {
  items: KitchenDisplayItem[]
}

export type PublicDisplayLive =
  | { kind: 'KITCHEN', waiting: KitchenDisplayOrder[], preparing: KitchenDisplayOrder[], done: KitchenDisplayOrder[], pausedUntil: string | null, serverTime: string }
  | { kind: 'MENU', tables: DisplayTableOrder[], isAcceptingOrders: boolean, pausedUntil: string | null, serverTime: string }
