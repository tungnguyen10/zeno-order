import { describe, expect, it } from 'vitest'
import { savePendingReorder, takePendingReorder } from '../../../app/utils/pending-reorder'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
    size: () => data.size,
  }
}

const items = [{ productId: 'p1', name: 'Cà phê', optionValueIds: ['v1'], quantity: 2, note: 'ít đá' }]

describe('pending re-order handoff', () => {
  it('returns the saved lines once for the same store', () => {
    const storage = memoryStorage()
    savePendingReorder(storage, 'quan-a', items, 1_000)
    expect(takePendingReorder(storage, 'quan-a', 2_000)).toEqual(items)
    expect(takePendingReorder(storage, 'quan-a', 2_000)).toBeNull()
  })

  it('drops entries for another store, stale entries and garbage, and always clears them', () => {
    const storage = memoryStorage()
    savePendingReorder(storage, 'quan-a', items, 0)
    expect(takePendingReorder(storage, 'quan-b', 1)).toBeNull()
    expect(storage.size()).toBe(0)

    savePendingReorder(storage, 'quan-a', items, 0)
    expect(takePendingReorder(storage, 'quan-a', 10 * 60_000 + 1)).toBeNull()

    storage.setItem('zeno:pending-reorder', '{not json')
    expect(takePendingReorder(storage, 'quan-a', 0)).toBeNull()
    expect(storage.size()).toBe(0)
  })
})
