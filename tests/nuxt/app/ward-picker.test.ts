import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import WardPicker from '~/components/settings/WardPicker.vue'

const render = (props: Record<string, unknown> = {}) =>
  renderSuspended(WardPicker, { props: { modelValue: [], takenBy: {}, initialProvince: '79', ...props } })

describe('SettingsWardPicker', () => {
  it('lists the wards of the chosen province and emits the toggled code', async () => {
    const { emitted } = await render()
    await fireEvent.click(screen.getByRole('checkbox', { name: /Phường Bến Thành/ }))
    expect(emitted()['update:modelValue']).toEqual([[['26743']]])
  })

  it('removes a selected ward from the chips', async () => {
    const { emitted } = await render({ modelValue: ['26743'] })
    await fireEvent.click(screen.getByRole('button', { name: 'Bỏ Phường Bến Thành' }))
    expect(emitted()['update:modelValue']).toEqual([[[]]])
  })

  it('disables a ward held by another zone and says which one', async () => {
    await render({ takenBy: { 26740: 'Trung tâm' } })
    const box = screen.getByRole('checkbox', { name: /Phường Sài Gòn/ }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    expect(screen.getByText(/Trung tâm/)).toBeTruthy()
  })

  it('finds wards without diacritics (Review Focus #5)', async () => {
    await render()
    await fireEvent.update(screen.getByLabelText('Tìm phường/xã'), 'BEN  thanh')
    expect(screen.getByRole('checkbox', { name: /Phường Bến Thành/ })).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: /Phường Sài Gòn/ })).toBeNull()
  })

  it('says so when nothing matches', async () => {
    await render()
    await fireEvent.update(screen.getByLabelText('Tìm phường/xã'), 'zzzz')
    expect(screen.getByText('Không tìm thấy phường/xã phù hợp.')).toBeTruthy()
  })
})
