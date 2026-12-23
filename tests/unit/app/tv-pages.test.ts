import { describe, expect, it } from 'vitest'
import { columnsFor, paginateColumns } from '../../../app/utils/tv-pages'

describe('paginateColumns', () => {
  it('fills the shortest column first, keeping the longest wait at the top left', () => {
    // Two columns, 500px tall, 10px gap.
    expect(paginateColumns([200, 100, 150, 100], 2, 500, 10)).toEqual([[[0, 3], [1, 2]]])
  })

  it('starts a new page when the next ticket fits nowhere, and keeps the order', () => {
    expect(paginateColumns([300, 300, 300, 100, 250], 2, 500, 10)).toEqual([
      [[0], [1]],
      // Page 2: 300 | 100, so the 250px ticket joins the shorter column.
      [[2], [3, 4]],
    ])
  })

  it('gives a ticket taller than the screen a page of its own', () => {
    expect(paginateColumns([100, 900, 100], 1, 500, 10)).toEqual([[[0]], [[1]], [[2]]])
  })

  it('counts the gap between tickets, not before the first one', () => {
    expect(paginateColumns([250, 250], 1, 500, 0)).toEqual([[[0, 1]]])
    expect(paginateColumns([250, 250], 1, 500, 10)).toEqual([[[0]], [[1]]])
  })

  it('keeps everything on one page, dealt round-robin, until the screen has been measured', () => {
    expect(paginateColumns([300, 300, 300], 2, 0, 10)).toEqual([[[0, 2], [1]]])
  })

  it('always returns at least one (empty) page', () => {
    expect(paginateColumns([], 2, 500, 10)).toEqual([[[], []]])
    expect(paginateColumns([], 2, 0, 10)).toEqual([[[], []]])
  })
})

describe('columnsFor', () => {
  it('fits as many columns of the minimum width as the lane allows, capped', () => {
    expect(columnsFor(657, 300, 16)).toBe(2)
    expect(columnsFor(500, 300, 16)).toBe(1)
    expect(columnsFor(2000, 300, 16)).toBe(3)
    expect(columnsFor(2000, 300, 16, 2)).toBe(2)
  })

  it('falls back to one column before the lane is measured', () => {
    expect(columnsFor(0, 300, 16)).toBe(1)
  })
})
