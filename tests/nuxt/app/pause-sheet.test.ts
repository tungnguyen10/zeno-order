import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import PauseSheet from '~/components/app/PauseSheet.vue'

const global = { stubs: { ZSheet: { props: ['open', 'title'], template: '<div v-if="open" role="dialog" :aria-label="title"><slot /><slot name="footer" /></div>' } } }
const NOW = Date.parse('2026-12-11T07:00:00Z')

describe('PauseSheet', () => {
  it('offers 30 minutes and 1 hour, and emits the choice', async () => {
    const { emitted } = await renderSuspended(PauseSheet, { props: { open: true, pausedUntil: null, now: NOW }, global })
    expect(screen.getByRole('dialog', { name: 'Tạm ngưng nhận đơn' })).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Tạm ngưng 30 phút' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Tạm ngưng 1 giờ' }))
    expect(emitted().pause).toEqual([[30], [60]])
  })

  it('does not offer "Mở lại" when ordering is not paused', async () => {
    await renderSuspended(PauseSheet, { props: { open: true, pausedUntil: null, now: NOW }, global })
    expect(screen.queryByRole('button', { name: 'Mở lại nhận đơn' })).toBeNull()
    expect(screen.queryByText(/Đang tạm ngưng/)).toBeNull()
  })

  it('while paused, says until when and offers to resume (emits 0)', async () => {
    const { emitted } = await renderSuspended(PauseSheet, { props: { open: true, pausedUntil: '2026-12-11T08:00:00.000Z', now: NOW }, global })
    expect(screen.getByText('Đang tạm ngưng đến 15:00.')).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Mở lại nhận đơn' }))
    expect(emitted().pause).toEqual([[0]])
  })

  it('treats a pause in the past as not paused', async () => {
    await renderSuspended(PauseSheet, { props: { open: true, pausedUntil: '2026-12-11T06:00:00.000Z', now: NOW }, global })
    expect(screen.queryByRole('button', { name: 'Mở lại nhận đơn' })).toBeNull()
  })

  it('disables the choices while saving', async () => {
    await renderSuspended(PauseSheet, { props: { open: true, pausedUntil: null, now: NOW, saving: true }, global })
    expect((screen.getByRole('button', { name: 'Tạm ngưng 30 phút' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Tạm ngưng 1 giờ' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
