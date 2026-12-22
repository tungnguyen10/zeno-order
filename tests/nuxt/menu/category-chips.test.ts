import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import MenuCategoryChips from '~/components/menu/CategoryChips.vue'

const items = [{ id: 'tea', name: 'Trà sữa' }, { id: 'coffee', name: 'Cà phê' }, { id: null, name: 'Khác' }]

describe('MenuCategoryChips', () => {
  it.each([false, true])('marks the category in view and emits the picked one (vertical: %s)', async (vertical) => {
    const { emitted } = await renderSuspended(MenuCategoryChips, { props: { items, active: 'coffee', vertical } })
    const nav = screen.getByRole('navigation', { name: 'Danh mục' })
    expect(nav.getAttribute('data-testid')).toBe(vertical ? 'category-rail' : null)
    expect(screen.getByRole('button', { name: 'Cà phê' }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: 'Trà sữa' }).getAttribute('aria-current')).toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'Khác' }))
    expect(emitted().select).toEqual([[null]])
  })
})
