import type { OrderStatus } from '../enums'
import type { DisplayKind } from '../schemas/displays'
import type { BoardOrder } from './orders'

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

export type PublicDisplayLive =
  | { kind: 'KITCHEN', waiting: BoardOrder[], preparing: BoardOrder[], done: BoardOrder[], pausedUntil: string | null, serverTime: string }
  | { kind: 'MENU', tables: DisplayTableOrder[], isAcceptingOrders: boolean, pausedUntil: string | null, serverTime: string }
