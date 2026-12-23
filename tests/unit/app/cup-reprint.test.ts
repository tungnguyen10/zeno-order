import { describe, expect, it } from 'vitest'
import { itemSelection, reprintButtonLabel, toggleCup, toggleItem } from '../../../app/utils/cup-reprint'

describe('reprint selection', () => {
  it('reports a dish as fully, partly or not chosen', () => {
    expect(itemSelection(new Set(), [1, 2])).toBe(false)
    expect(itemSelection(new Set([2]), [1, 2])).toBe('mixed')
    expect(itemSelection(new Set([1, 2, 5]), [1, 2])).toBe(true)
  })

  it('choosing a dish selects all its cups; tapping again clears them, leaving other dishes alone', () => {
    const one = toggleItem(new Set([5]), [1, 2])
    expect([...one].sort()).toEqual([1, 2, 5])
    expect([...toggleItem(one, [1, 2])]).toEqual([5])
    // A partly chosen dish fills up first.
    expect([...toggleItem(new Set([2]), [1, 2])].sort()).toEqual([1, 2])
  })

  it('toggles a single cup without touching the input', () => {
    const start = new Set([3])
    expect([...toggleCup(start, 4)].sort()).toEqual([3, 4])
    expect([...toggleCup(start, 3)]).toEqual([])
    expect([...start]).toEqual([3])
  })

  it('says how many labels will print', () => {
    expect(reprintButtonLabel(1)).toBe('In 1 tem')
    expect(reprintButtonLabel(3)).toBe('In 3 tem')
  })
})
