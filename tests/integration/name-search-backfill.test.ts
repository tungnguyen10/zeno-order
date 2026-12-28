import { readFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { customerNameSearch } from '#shared/order-number'
import { closeDb, getDb } from '../../server/db/client'

afterAll(async () => {
  await closeDb()
})

// Migration 0012 backfills customer_name_search in SQL; new orders fill it with customerNameSearch() in JS.
// Both must agree, or old orders would not be found by name. This runs the migration's own expression.
const MIGRATION = readFileSync(new URL('../../drizzle/0012_order_number_customers.sql', import.meta.url), 'utf8')
const backfill = MIGRATION.match(/SET "customer_name_search" = ([\s\S]+?)\nWHERE "customer_name" IS NOT NULL/)?.[1]

const NAMES: (string | null)[] = [
  'Nguyễn Văn Hùng',
  'Nguyễn Văn Hùng'.normalize('NFD'),
  'ĐẶNG  THỊ   Đào ',
  '  Trần\tBảo\nNgọc  ',
  'Lê Thị Ánh Tuyết',
  'Phạm Ỷ Lan',
  'Võ Ưng Ơn',
  'chị Hà (bàn 3)',
  'O\'Neil',
  // Dấu ngoài tiếng Việt và khoảng trắng Unicode: JS bỏ/gộp hết, SQL phải làm y hệt.
  'Zoë\tJosé  Müller',
  'Çağrı Øyvind',
  'Bé\u00A0Na',
  '\u3000Mai\u2003Anh\uFEFF',
  'İnci Ñuñez',
  '   ',
  '',
  null,
]

describe('customer_name_search backfill (migration 0012)', () => {
  it('is found in the migration', () => {
    expect(backfill).toContain('"customer_name"')
  })

  it('folds every sample name exactly like customerNameSearch()', async () => {
    const values = NAMES.map((name, i) => `(${i}, ${name === null ? 'null::text' : `'${name.replaceAll('\'', '\'\'')}'`})`).join(', ')
    const expr = backfill!.replaceAll('"customer_name"', 'v.name')
    const result = await getDb().execute(sql.raw(`select v.i, ${expr} as folded from (values ${values}) as v(i, name) order by v.i`))
    const folded = (result.rows as { i: number, folded: string | null }[]).map(row => row.folded)
    expect(folded).toEqual(NAMES.map(name => customerNameSearch(name)))
  })
})
