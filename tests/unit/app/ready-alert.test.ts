import { describe, expect, it } from 'vitest'
import { ORDER_STATUSES } from '../../../shared/enums'
import { becameReady, READY_VIBRATION, readyMessage } from '../../../app/utils/ready-alert'

describe('becameReady', () => {
  it.each(['NEW', 'PREPARING', 'AWAITING_PAYMENT'] as const)('is true when %s becomes READY', (prev) => {
    expect(becameReady(prev, 'READY')).toBe(true)
  })

  it('is false on the first load, even when the order is already READY', () => {
    expect(becameReady(null, 'READY')).toBe(false)
  })

  it('is false while it stays READY, and when it is not READY', () => {
    expect(becameReady('READY', 'READY')).toBe(false)
    for (const next of ORDER_STATUSES.filter(status => status !== 'READY')) expect(becameReady('NEW', next)).toBe(false)
    expect(becameReady('NEW', null)).toBe(false)
  })

  it('does not fire again after READY moves on', () => {
    expect(becameReady('READY', 'COMPLETED')).toBe(false)
    expect(becameReady('READY', 'DELIVERING')).toBe(false)
  })
})

describe('readyMessage', () => {
  it('tells the guest what happens next in each fulfillment mode', () => {
    expect(readyMessage('PICKUP')).toBe('Mời bạn ra quầy nhận món')
    expect(readyMessage('DINE_IN')).toBe('Nhân viên đang mang món ra bàn')
    expect(readyMessage('DELIVERY')).toBe('Món đã xong, đang chờ giao')
  })
})

describe('READY_VIBRATION', () => {
  it('is two short pulses', () => {
    expect(READY_VIBRATION).toEqual([200, 100, 200])
  })
})
