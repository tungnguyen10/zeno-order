import { renderSuspended } from '@nuxt/test-utils/runtime'
import { screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import AppCallNumberCard from '~/components/app/CallNumberCard.vue'
import type { CallItem } from '#shared/types/orders'

const READY_AT = '2026-12-15T03:00:00Z'
const item = (over: Partial<CallItem> = {}): CallItem => ({ id: 'o1', dailyNumber: 42, readyAt: READY_AT, lastCalledAt: null, ...over })
const after = (minutes: number) => Date.parse(READY_AT) + minutes * 60_000

describe('AppCallNumberCard', () => {
  it('shows the padded number and how long ago it was ready', async () => {
    await renderSuspended(AppCallNumberCard, { props: { item: item(), kind: 'ready', nowMs: after(6) } })
    const card = screen.getByTestId('call-ready-0042')
    expect(card.textContent).toContain('0042')
    expect(card.textContent).toContain('Xong 6 phút trước')
    expect(card.dataset.late).toBeUndefined()
  })

  it('warns in words, not only colour, once the number has waited 10 minutes', async () => {
    await renderSuspended(AppCallNumberCard, { props: { item: item(), kind: 'ready', nowMs: after(10) } })
    const card = screen.getByTestId('call-ready-0042')
    expect(card.dataset.late).toBe('true')
    expect(card.textContent).toContain('Chờ lâu · Xong 10 phút trước')
  })

  it('shows only the number while it is being made, and has nothing to tap', async () => {
    await renderSuspended(AppCallNumberCard, { props: { item: item({ readyAt: null }), kind: 'preparing', nowMs: after(30) } })
    const card = screen.getByTestId('call-preparing-0042')
    expect(card.textContent?.trim()).toBe('0042')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
