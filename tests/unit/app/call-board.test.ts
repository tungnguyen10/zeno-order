import { describe, expect, it } from 'vitest'
import { diffCalls, READY_WAIT_LATE_MIN, readyWaitLabel, readyWaitLevel, readyWaitMinutes, speakText } from '../../../app/utils/call-board'
import type { CallItem } from '../../../shared/types/orders'

const item = (id: string, over: Partial<CallItem> = {}): CallItem => ({ id, dailyNumber: 42, readyAt: '2026-12-15T03:00:00Z', lastCalledAt: null, ...over })

describe('diffCalls', () => {
  it('stays silent on the first load', () => {
    expect(diffCalls(null, { ready: [item('a')] })).toEqual({ newlyReady: [], recalled: [] })
  })

  it('reports numbers that just became ready', () => {
    expect(diffCalls({ ready: [item('a')] }, { ready: [item('b'), item('a')] })).toEqual({ newlyReady: [item('b')], recalled: [] })
  })

  it('reports a recall when lastCalledAt changes, but not when it stays the same', () => {
    const before = { ready: [item('a', { lastCalledAt: '2026-12-15T03:01:00Z' })] }
    expect(diffCalls(before, before)).toEqual({ newlyReady: [], recalled: [] })
    const again = item('a', { lastCalledAt: '2026-12-15T03:05:00Z' })
    expect(diffCalls(before, { ready: [again] })).toEqual({ newlyReady: [], recalled: [again] })
    const first = item('b', { lastCalledAt: '2026-12-15T03:05:00Z' })
    expect(diffCalls({ ready: [item('b')] }, { ready: [first] }).recalled).toEqual([first])
  })

  it('ignores numbers that left the ready column', () => {
    expect(diffCalls({ ready: [item('a')] }, { ready: [] })).toEqual({ newlyReady: [], recalled: [] })
  })
})

describe('speakText', () => {
  it('reads every digit of the padded call number', () => {
    expect(speakText({ dailyNumber: 42 })).toBe('Mời số không không bốn hai nhận món')
    expect(speakText({ dailyNumber: 10005 })).toBe('Mời số một không không không năm nhận món')
  })
})

describe('ready wait', () => {
  const at = '2026-12-15T03:00:00Z'
  const plus = (minutes: number, seconds = 0) => Date.parse(at) + minutes * 60_000 + seconds * 1000

  it('counts whole minutes since ready, never negative', () => {
    expect(readyWaitMinutes(at, plus(0, 59))).toBe(0)
    expect(readyWaitMinutes(at, plus(6, 30))).toBe(6)
    expect(readyWaitMinutes(at, plus(-1))).toBe(0)
    expect(readyWaitMinutes(null, plus(5))).toBe(0)
    expect(readyWaitMinutes('nope', plus(5))).toBe(0)
  })

  it(`turns late at ${READY_WAIT_LATE_MIN} minutes`, () => {
    expect(readyWaitLevel(READY_WAIT_LATE_MIN - 1)).toBe('ok')
    expect(readyWaitLevel(READY_WAIT_LATE_MIN)).toBe('late')
  })

  it('labels the wait in Vietnamese', () => {
    expect(readyWaitLabel(0)).toBe('Vừa xong')
    expect(readyWaitLabel(6)).toBe('Xong 6 phút trước')
    expect(readyWaitLabel(60)).toBe('Xong 1 giờ trước')
    expect(readyWaitLabel(65)).toBe('Xong 1 giờ 5 phút trước')
  })
})
