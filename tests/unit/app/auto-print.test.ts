import { beforeEach, describe, expect, it } from 'vitest'
import { AUTO_PRINT_TTL_MS, autoPrintKey, markPrinted, parseRegistry, readPrinted, wasPrinted } from '../../../app/utils/auto-print'

const NOW = Date.parse('2026-12-17T03:00:00Z')

describe('parseRegistry', () => {
  it('keeps fresh entries and drops expired, malformed or future ones', () => {
    const raw = JSON.stringify({ 'ticket:a': NOW - 1000, 'labels:b': NOW - AUTO_PRINT_TTL_MS, 'labels:c': 'x', 'ticket:d': NOW + 3_600_000 })
    expect(parseRegistry(raw, NOW)).toEqual({ 'ticket:a': NOW - 1000 })
  })

  it('treats missing or broken storage as empty', () => {
    expect(parseRegistry(null, NOW)).toEqual({})
    expect(parseRegistry('{', NOW)).toEqual({})
    expect(parseRegistry('[1,2]', NOW)).toEqual({})
  })
})

describe('printed registry in localStorage', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    } as Storage
  })

  it('remembers what was printed, per kind, and forgets it after 24 hours', () => {
    markPrinted(autoPrintKey('labels', 'o1'), NOW)
    expect(wasPrinted('labels:o1', NOW + 1000)).toBe(true)
    expect(wasPrinted('ticket:o1', NOW + 1000)).toBe(false)
    expect(wasPrinted('labels:o1', NOW + AUTO_PRINT_TTL_MS)).toBe(false)
  })

  it('prunes old entries when writing a new one', () => {
    markPrinted('ticket:old', NOW)
    markPrinted('ticket:new', NOW + AUTO_PRINT_TTL_MS + 1)
    expect(Object.keys(readPrinted(NOW + AUTO_PRINT_TTL_MS + 1))).toEqual(['ticket:new'])
    expect(Object.keys(JSON.parse(store.get('zeno:autoprint:printed')!))).toEqual(['ticket:new'])
  })
})
