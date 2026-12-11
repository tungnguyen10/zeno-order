import { describe, expect, it } from 'vitest'
import { formatVnd } from '#shared/money'
import { FULFILLMENT_LABELS } from '#shared/order-flow'
import { buildOrderNotification, buildTransferPendingNotification } from '../../../server/services/push/notify'

describe('buildOrderNotification', () => {
  it('summarises a new order for the push payload', () => {
    expect(buildOrderNotification({ publicCode: 'A1B2C3', fulfillmentType: 'PICKUP', totalVnd: 70_000 })).toEqual({
      title: 'Đơn mới #A1B2C3',
      body: `${FULFILLMENT_LABELS.PICKUP} · ${formatVnd(70_000)}`,
      url: '/app/orders',
      tag: 'order-A1B2C3',
    })
  })

  it('labels delivery orders with their fulfillment', () => {
    expect(buildOrderNotification({ publicCode: 'X', fulfillmentType: 'DELIVERY', totalVnd: 0 }).body).toContain(FULFILLMENT_LABELS.DELIVERY)
  })
})

describe('buildTransferPendingNotification', () => {
  it('builds the pending-transfer notification', () => {
    expect(buildTransferPendingNotification({ publicCode: 'A12', totalVnd: 70_000 }, false)).toEqual({
      title: 'Đơn #A12 chờ xác nhận chuyển khoản',
      body: '70.000đ · Mở app ngân hàng để kiểm tra',
      url: '/app/orders',
      tag: 'transfer-A12',
    })
  })

  it('announces a customer-reported transfer', () => {
    expect(buildTransferPendingNotification({ publicCode: 'A12', totalVnd: 70_000 }, true).title).toBe('Khách báo đã chuyển · Đơn #A12')
  })
})
