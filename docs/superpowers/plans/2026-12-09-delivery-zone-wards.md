# Khu vực giao hàng theo Phường/Xã — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chủ quán gom nhiều Phường/Xã (dữ liệu hành chính 2 cấp mới nhất) vào một khu vực với một mức phí chung; khách chọn Phường/Xã của mình để ra phí; khu vực gõ tay cũ vẫn chạy.

**Architecture:** Dữ liệu hành chính là một file JSON tĩnh trong repo (`shared/vn-admin/wards.json`) cùng module tra cứu thuần. Bảng mới `delivery_zone_wards` gắn mã phường vào zone (unique theo store); `orders` lưu bản chụp phường. Server giữ nguyên luồng `deliveryZoneId` + phí tính phía server, chỉ thêm `deliveryWardCode` để kiểm tra và lưu bản chụp. Trang khách nhận danh sách phường qua API công khai nên không tải dữ liệu hành chính.

**Tech Stack:** Nuxt 4 / Vue 3, Nitro, Drizzle ORM + drizzle-kit (Postgres/Neon), zod 4, Vitest (projects `unit`, `integration`, `nuxt`), Playwright.

**Spec:** [docs/superpowers/specs/2026-12-09-delivery-zone-wards-design.md](../specs/2026-12-09-delivery-zone-wards-design.md)

## Global Constraints

- Không gọi API ngoài lúc chạy; dữ liệu hành chính là bản chụp tĩnh trong repo.
- Chỉ cấu trúc hai cấp (tỉnh/thành, phường/xã); không dùng quận/huyện, không dùng `dvhcvn` (GPL-3.0, dữ liệu 3 cấp cũ).
- Mã phường khớp `^\d{1,8}$`; tối đa **200** phường mỗi khu vực; tên khu vực tối đa **60** ký tự.
- Một phường chỉ thuộc một khu vực của cùng quán (`UNIQUE (store_id, ward_code)`); trùng trả `409 WARD_TAKEN`.
- Phí luôn tính phía server từ zone; client không gửi phí quyết định.
- Khu vực cũ (không có phường) và đơn cũ không cần backfill, vẫn hoạt động.
- Mã lỗi khi phường không hợp lệ lúc đặt đơn: `INVALID_ZONE` (422), giữ nguyên thông báo "Khu vực giao hàng không còn được hỗ trợ" ở client.
- Không kiểm tra địa chỉ gõ tay, không bản đồ, không geocoding.
- UI tiếng Việt; control tối thiểu 44px; mọi màn có loading/empty/error.
- Migration tên `0010_delivery_zone_wards.sql`, sinh bằng `drizzle-kit`.
- Commit nhỏ, theo kiểu `feat(...)`/`test(...)`/`chore(...)`; chỉ `git add` đúng file của task.

## Review Focus

Các điều spec ngầm hiểu nhưng không task nào tự nhiên kiểm tra; mỗi dòng đã được gắn một test ở task chủ:

1. Khách đã chọn phường, chủ quán xóa phường đó khỏi khu vực trước khi đặt → `INVALID_ZONE`, không tạo đơn (Task 5).
2. Hai chủ quán/hai thiết bị cùng lưu một phường vào hai khu vực đồng thời → đúng một bên thắng, bên kia `WARD_TAKEN`, không để lại zone mồ côi (Task 4).
3. Giỏ cũ trong `localStorage` chưa có `deliveryWardCode` → đọc được, không bị xóa mất (Task 6).
4. Khu vực có phường nhưng đơn không gửi phường, hoặc gửi phường của khu vực khác → `INVALID_ZONE` (Task 5).
5. Tìm phường gõ không dấu, viết hoa, thừa khoảng trắng, nhiều từ ("BEN  thanh") vẫn ra đúng (Task 1).
6. Khu vực cũ không phường + mã phường thừa trong body → đơn vẫn tạo, bản chụp phường là null (Task 5).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `scripts/build-vn-admin.ts` (mới) | Tải bản chụp dữ liệu hành chính một lần, kiểm tính toàn vẹn, ghi JSON |
| `shared/vn-admin/wards.json` (mới, sinh tự động) | Dữ liệu 34 tỉnh/thành + phường/xã |
| `shared/vn-admin.ts` (mới) | Tra cứu thuần: tỉnh, phường theo tỉnh, phường theo mã |
| `shared/text-search.ts` (mới) | Chuẩn hóa/lọc tìm kiếm không dấu (không import dữ liệu) |
| `shared/zone-name.ts` (mới) | Sắp xếp phường, sinh tên khu vực tự động |
| `shared/schemas/fulfillment.ts` | Thêm `wardCodes` vào create/update zone |
| `shared/schemas/checkout.ts` | Thêm `deliveryWardCode` |
| `shared/errors.ts` | Thêm `WARD_TAKEN` |
| `shared/types/catalog.ts`, `shared/types/order.ts`, `shared/types/orders.ts` | DTO có phường / tên phường |
| `server/db/schema/catalog.ts`, `ordering.ts` | Bảng `delivery_zone_wards`, cột bản chụp trên `orders` |
| `drizzle/0010_delivery_zone_wards.sql` + `meta/` (sinh tự động) | Migration |
| `server/repositories/catalog.ts` | `listZoneWardRows`, `groupWardsByZone` |
| `server/services/catalog/delivery-zones.ts` | CRUD zone kèm phường, kiểm trùng, transaction |
| `server/services/catalog/public-fulfillment.ts` | Trả phường trong API công khai |
| `server/services/ordering/create-order.ts`, `public-view.ts`, `board.ts` | Kiểm phường, lưu/hiện bản chụp |
| `app/utils/delivery-place.ts` (mới) | Danh sách chọn Phường/Xã + ánh xạ ngược sang zone |
| `app/components/z/SearchSelect.vue` (mới) | Select có ô tìm không dấu |
| `app/components/settings/WardPicker.vue` (mới) | Chọn nhiều phường cho chủ quán |
| `app/components/settings/FulfillmentTab.vue` | Form/danh sách khu vực dùng WardPicker |
| `app/components/order/CheckoutSheet.vue`, `app/utils/cart-storage.ts`, `app/utils/checkout-body.ts`, `app/composables/useCart.ts` | Khách chọn phường |
| `app/utils/order-labels.ts`, `app/components/app/OrderDetailSlideover.vue` | Hiển thị tên phường |

---

## Preflight

- [ ] **Step 1: Tách bản sửa mô tả còn dở ra khỏi các task**

`app/components/settings/FulfillmentTab.vue` đang có thay đổi chưa commit (mô tả khu vực mới). Task 7 sẽ viết lại file này, nên commit trước để lịch sử sạch.

```bash
git status --short
git add app/components/settings/FulfillmentTab.vue
git commit -m "feat(settings): clarify delivery zone copy"
```

Expected: `git status --short` không còn dòng `M app/components/settings/FulfillmentTab.vue`. (`.env` bị gitignore, đừng add.)

- [ ] **Step 2: Xác nhận baseline xanh**

Run: `npm run test:unit && npm run test:nuxt`
Expected: PASS. Nếu có test đỏ sẵn, ghi lại tên để không nhầm với lỗi do thay đổi mới.

---

### Task 1: Dữ liệu hành chính và tra cứu

**Files:**
- Create: `scripts/build-vn-admin.ts`
- Create (sinh tự động): `shared/vn-admin/wards.json`
- Create: `shared/text-search.ts`
- Create: `shared/vn-admin.ts`
- Modify: `package.json` (thêm script `data:vn-admin`)
- Test: `tests/unit/shared/text-search.test.ts`, `tests/unit/shared/vn-admin.test.ts`

**Interfaces:**
- Produces (`shared/text-search.ts`):
  - `normalizeSearch(text: string): string`
  - `filterByQuery<T>(items: T[], query: string, labelOf: (item: T) => string): T[]`
- Produces (`shared/vn-admin.ts`):
  - `interface VnProvince { code: string, name: string }`
  - `interface VnWard { code: string, name: string }`
  - `listProvinces(): VnProvince[]`
  - `listWards(provinceCode: string): VnWard[]`
  - `findWard(code: string): (VnWard & { provinceCode: string }) | null`
  - `VN_ADMIN_META: { source: string, generatedAt: string }`

- [ ] **Step 1: Viết test tìm kiếm không dấu (sẽ fail)**

`tests/unit/shared/text-search.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { filterByQuery, normalizeSearch } from '#shared/text-search'

describe('normalizeSearch', () => {
  it('lowercases, strips diacritics, maps đ and collapses spaces', () => {
    expect(normalizeSearch('  Phường  Bến Thành ')).toBe('phuong ben thanh')
    expect(normalizeSearch('Đặc khu Côn Đảo')).toBe('dac khu con dao')
  })
  it('treats composed and decomposed input the same', () => {
    expect(normalizeSearch('Bến'.normalize('NFD'))).toBe(normalizeSearch('Bến'.normalize('NFC')))
  })
})

describe('filterByQuery', () => {
  const items = [{ name: 'Phường Bến Thành' }, { name: 'Phường Sài Gòn' }, { name: 'Xã Củ Chi' }]
  const labelOf = (item: { name: string }) => item.name

  it('matches without diacritics, in any case, with extra spaces', () => {
    expect(filterByQuery(items, 'BEN  thanh', labelOf)).toEqual([items[0]])
    expect(filterByQuery(items, 'cu chi', labelOf)).toEqual([items[2]])
  })
  it('requires every token to match', () => {
    expect(filterByQuery(items, 'phuong sai', labelOf)).toEqual([items[1]])
    expect(filterByQuery(items, 'phuong chi', labelOf)).toEqual([])
  })
  it('returns everything for an empty or blank query', () => {
    expect(filterByQuery(items, '', labelOf)).toEqual(items)
    expect(filterByQuery(items, '   ', labelOf)).toEqual(items)
  })
})
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run --project unit tests/unit/shared/text-search.test.ts`
Expected: FAIL (module `#shared/text-search` không tồn tại).

- [ ] **Step 3: Viết `shared/text-search.ts`**

```ts
/** Lowercase, bỏ dấu tiếng Việt, gộp khoảng trắng: "Bến Thành" khớp "ben thanh". */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Mọi từ của truy vấn phải xuất hiện trong nhãn; truy vấn rỗng trả lại toàn bộ. */
export function filterByQuery<T>(items: T[], query: string, labelOf: (item: T) => string): T[] {
  const tokens = normalizeSearch(query).split(' ').filter(Boolean)
  if (tokens.length === 0) return items
  return items.filter((item) => {
    const label = normalizeSearch(labelOf(item))
    return tokens.every(token => label.includes(token))
  })
}
```

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `npx vitest run --project unit tests/unit/shared/text-search.test.ts`
Expected: PASS.

- [ ] **Step 5: Viết script nạp dữ liệu**

`scripts/build-vn-admin.ts`:

```ts
// Nạp bản chụp dữ liệu hành chính 2 cấp (sau sáp nhập 07/2025). Chạy tay: npm run data:vn-admin
import { writeFile } from 'node:fs/promises'

const SOURCE = 'https://provinces.open-api.vn/api/v2'
const EXPECTED_PROVINCES = 34

interface ApiProvince { code: number, name: string }
interface ApiWard { code: number, name: string }

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${SOURCE}${path}`)
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
  return await res.json() as T
}

const provinces = await getJson<ApiProvince[]>('/')
if (provinces.length !== EXPECTED_PROVINCES) {
  throw new Error(`Cần ${EXPECTED_PROVINCES} tỉnh/thành, nguồn trả ${provinces.length}. Đối chiếu danh mục của Tổng cục Thống kê trước khi sửa hằng số.`)
}

const seen = new Set<string>()
const out: { code: string, name: string, wards: { code: string, name: string }[] }[] = []
for (const province of provinces) {
  const detail = await getJson<{ wards: ApiWard[] }>(`/p/${province.code}?depth=2`)
  const wards = detail.wards
    .map(ward => ({ code: String(ward.code), name: ward.name.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  for (const ward of wards) {
    if (!/^\d{1,8}$/.test(ward.code) || !ward.name) throw new Error(`Phường không hợp lệ: ${JSON.stringify(ward)}`)
    if (seen.has(ward.code)) throw new Error(`Trùng mã phường ${ward.code}`)
    seen.add(ward.code)
  }
  out.push({ code: String(province.code), name: province.name.trim(), wards })
}

const file = { source: SOURCE, generatedAt: new Date().toISOString().slice(0, 10), provinces: out }
await writeFile(new URL('../shared/vn-admin/wards.json', import.meta.url), `${JSON.stringify(file)}\n`)
console.log(`✓ ${out.length} tỉnh/thành, ${seen.size} phường/xã`)
```

`package.json`: thêm sau dòng `"db:check": "drizzle-kit check",`:

```json
    "data:vn-admin": "tsx scripts/build-vn-admin.ts",
```

- [ ] **Step 6: Chạy script và kiểm kết quả**

```bash
mkdir -p shared/vn-admin
npm run data:vn-admin
```

Expected: `✓ 34 tỉnh/thành, <số> phường/xã` (khoảng 3.300). Nếu sandbox chặn mạng, chạy lại với quyền mạng; không tự soạn dữ liệu bằng tay. Nếu nguồn trả số tỉnh khác 34, dừng lại và báo người dùng, không sửa hằng số.

**Trước khi commit dữ liệu:** (a) mở https://github.com/hongquan/vn-open-api-provinces và ghi giấy phép của nguồn vào mô tả commit; nếu giấy phép không cho phép tái phân phối, dừng và báo người dùng; (b) đối chiếu 34 tỉnh/thành với danh mục chính thức của Tổng cục Thống kê (https://danhmuchanhchinh.gso.gov.vn).

- [ ] **Step 7: Viết test cho `vn-admin` (sẽ fail)**

`tests/unit/shared/vn-admin.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { findWard, listProvinces, listWards, VN_ADMIN_META } from '#shared/vn-admin'

describe('vn-admin dataset', () => {
  it('has the 34 provinces of the two-tier structure', () => {
    expect(listProvinces()).toHaveLength(34)
    expect(listProvinces().find(p => p.code === '79')?.name).toBe('Thành phố Hồ Chí Minh')
  })

  it('has unique ward codes in the accepted format, each with a name', () => {
    const codes = new Set<string>()
    for (const province of listProvinces()) {
      for (const ward of listWards(province.code)) {
        expect(ward.code).toMatch(/^\d{1,8}$/)
        expect(ward.name.length).toBeGreaterThan(0)
        expect(codes.has(ward.code)).toBe(false)
        codes.add(ward.code)
      }
    }
    expect(codes.size).toBeGreaterThan(3000)
  })

  it('records where and when the snapshot was taken', () => {
    expect(VN_ADMIN_META.source).toContain('provinces.open-api.vn')
    expect(VN_ADMIN_META.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('findWard', () => {
  it('returns the ward with its province', () => {
    expect(findWard('26743')).toEqual({ code: '26743', name: 'Phường Bến Thành', provinceCode: '79' })
  })
  it('returns null for unknown or malformed codes', () => {
    expect(findWard('0')).toBeNull()
    expect(findWard('abc')).toBeNull()
    expect(findWard('')).toBeNull()
  })
})

describe('listWards', () => {
  it('lists the wards of one province and nothing for an unknown one', () => {
    expect(listWards('79').some(w => w.code === '26743')).toBe(true)
    expect(listWards('999')).toEqual([])
  })
})
```

Run: `npx vitest run --project unit tests/unit/shared/vn-admin.test.ts`
Expected: FAIL (module không tồn tại).

- [ ] **Step 8: Viết `shared/vn-admin.ts`**

```ts
import data from './vn-admin/wards.json'

export interface VnProvince { code: string, name: string }
export interface VnWard { code: string, name: string }

interface Dataset {
  source: string
  generatedAt: string
  provinces: { code: string, name: string, wards: VnWard[] }[]
}

const dataset = data as Dataset

export const VN_ADMIN_META = { source: dataset.source, generatedAt: dataset.generatedAt }

let index: Map<string, VnWard & { provinceCode: string }> | null = null

function wardIndex() {
  if (!index) {
    index = new Map()
    for (const province of dataset.provinces) {
      for (const ward of province.wards) index.set(ward.code, { ...ward, provinceCode: province.code })
    }
  }
  return index
}

export function listProvinces(): VnProvince[] {
  return dataset.provinces.map(({ code, name }) => ({ code, name }))
}

export function listWards(provinceCode: string): VnWard[] {
  return dataset.provinces.find(province => province.code === provinceCode)?.wards ?? []
}

export function findWard(code: string): (VnWard & { provinceCode: string }) | null {
  return wardIndex().get(code) ?? null
}
```

- [ ] **Step 9: Chạy test, xác nhận pass**

Run: `npx vitest run --project unit tests/unit/shared/vn-admin.test.ts tests/unit/shared/text-search.test.ts`
Expected: PASS. Nếu `findWard('26743')` không phải `Phường Bến Thành` thuộc tỉnh `79`, dữ liệu nguồn đã đổi: dừng lại và báo người dùng thay vì sửa test.

- [ ] **Step 10: Commit**

```bash
git add scripts/build-vn-admin.ts shared/vn-admin shared/vn-admin.ts shared/text-search.ts package.json tests/unit/shared/text-search.test.ts tests/unit/shared/vn-admin.test.ts
git commit -m "feat(data): vietnam two-tier administrative snapshot and lookup"
```

---

### Task 2: Tên khu vực tự sinh, schema và mã lỗi

**Files:**
- Create: `shared/zone-name.ts`
- Modify: `shared/schemas/fulfillment.ts`
- Modify: `shared/errors.ts`
- Test: `tests/unit/shared/zone-name.test.ts`, `tests/unit/shared/fulfillment-schemas.test.ts`

**Interfaces:**
- Produces (`shared/zone-name.ts`):
  - `ZONE_NAME_MAX = 60`
  - `byName(a: { name: string }, b: { name: string }): number`
  - `sortWards<T extends { name: string }>(wards: T[]): T[]`
  - `zoneNameFromWards(names: string[]): string` (giả định `names` đã sắp xếp)
  - `autoZoneName(wards: { name: string }[]): string`
- Produces (`shared/schemas/fulfillment.ts`): `MAX_WARDS_PER_ZONE = 200`; `createZoneInputSchema` nhận `{ name?, feeVnd, wardCodes? }`; `updateZoneInputSchema` nhận thêm `wardCodes?`.
- Produces (`shared/errors.ts`): mã `WARD_TAKEN` (409).

- [ ] **Step 1: Viết test (sẽ fail)**

`tests/unit/shared/zone-name.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { autoZoneName, sortWards, ZONE_NAME_MAX, zoneNameFromWards } from '#shared/zone-name'

describe('zoneNameFromWards', () => {
  it('is empty for no wards and the bare name for one', () => {
    expect(zoneNameFromWards([])).toBe('')
    expect(zoneNameFromWards(['Phường Bến Thành'])).toBe('Phường Bến Thành')
  })
  it('joins up to three names and counts the rest', () => {
    expect(zoneNameFromWards(['Phường A', 'Phường B', 'Phường C'])).toBe('Phường A, Phường B, Phường C')
    expect(zoneNameFromWards(['Phường A', 'Phường B', 'Phường C', 'Phường D', 'Phường E'])).toBe('Phường A, Phường B, Phường C +2')
  })
  it('shows fewer names when the label would exceed the limit', () => {
    const long = 'Phường ' + 'x'.repeat(23)
    const label = zoneNameFromWards([long, long, long, long])
    expect(label).toBe(`${long} +3`)
    expect(label.length).toBeLessThanOrEqual(ZONE_NAME_MAX)
  })
  it('truncates a single oversized name with an ellipsis and keeps the count', () => {
    const label = zoneNameFromWards(['y'.repeat(100), 'Phường B'])
    expect(label).toHaveLength(ZONE_NAME_MAX)
    expect(label.endsWith('… +1')).toBe(true)
    expect(zoneNameFromWards(['y'.repeat(100)])).toHaveLength(ZONE_NAME_MAX)
  })
})

describe('sortWards / autoZoneName', () => {
  it('sorts Vietnamese names alphabetically without mutating the input', () => {
    const wards = [{ name: 'Phường Sài Gòn' }, { name: 'Phường Bến Thành' }]
    expect(sortWards(wards).map(w => w.name)).toEqual(['Phường Bến Thành', 'Phường Sài Gòn'])
    expect(wards[0]!.name).toBe('Phường Sài Gòn')
  })
  it('builds the same name whatever order the wards arrive in', () => {
    expect(autoZoneName([{ name: 'Phường Sài Gòn' }, { name: 'Phường Bến Thành' }])).toBe('Phường Bến Thành, Phường Sài Gòn')
  })
})
```

Thêm vào `tests/unit/shared/fulfillment-schemas.test.ts` (trong `describe('delivery zone schemas', ...)`, trước dấu `})` cuối):

```ts
  it('create accepts wardCodes without a name', () => {
    expect(createZoneInputSchema.parse({ feeVnd: 15000, wardCodes: ['26743'] })).toEqual({ feeVnd: 15000, wardCodes: ['26743'] })
  })
  it('create needs a name or at least one ward', () => {
    expect(createZoneInputSchema.safeParse({ feeVnd: 1000 }).success).toBe(false)
    expect(createZoneInputSchema.safeParse({ feeVnd: 1000, wardCodes: [] }).success).toBe(false)
  })
  it('rejects duplicate, malformed and oversized wardCodes', () => {
    expect(createZoneInputSchema.safeParse({ feeVnd: 1000, wardCodes: ['26743', '26743'] }).success).toBe(false)
    expect(createZoneInputSchema.safeParse({ feeVnd: 1000, wardCodes: ['abc'] }).success).toBe(false)
    expect(createZoneInputSchema.safeParse({ feeVnd: 1000, wardCodes: Array.from({ length: 201 }, (_, i) => String(i + 1)) }).success).toBe(false)
    expect(createZoneInputSchema.safeParse({ feeVnd: 1000, wardCodes: Array.from({ length: 200 }, (_, i) => String(i + 1)) }).success).toBe(true)
  })
  it('update accepts wardCodes alone, including an empty list', () => {
    expect(updateZoneInputSchema.safeParse({ wardCodes: ['26743'] }).success).toBe(true)
    expect(updateZoneInputSchema.safeParse({ wardCodes: [] }).success).toBe(true)
  })
```

Run: `npx vitest run --project unit tests/unit/shared/zone-name.test.ts tests/unit/shared/fulfillment-schemas.test.ts`
Expected: FAIL.

- [ ] **Step 2: Viết `shared/zone-name.ts`**

```ts
export const ZONE_NAME_MAX = 60

export const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, 'vi')

export function sortWards<T extends { name: string }>(wards: T[]): T[] {
  return [...wards].sort(byName)
}

/** Tối đa 3 tên rồi "+N"; rút bớt tên cho vừa giới hạn, cắt "…" nếu một tên vẫn quá dài. */
export function zoneNameFromWards(names: string[]): string {
  if (names.length === 0) return ''
  for (let shown = Math.min(names.length, 3); shown >= 1; shown--) {
    const rest = names.length - shown
    const label = names.slice(0, shown).join(', ') + (rest > 0 ? ` +${rest}` : '')
    if (label.length <= ZONE_NAME_MAX) return label
  }
  const suffix = names.length > 1 ? ` +${names.length - 1}` : ''
  return names[0]!.slice(0, ZONE_NAME_MAX - suffix.length - 1) + '…' + suffix
}

export function autoZoneName(wards: { name: string }[]): string {
  return zoneNameFromWards(sortWards(wards).map(ward => ward.name))
}
```

Kiểm tay trường hợp cắt: tên 100 ký tự + một tên khác → `suffix=' +1'` (3 ký tự) → cắt còn 56 ký tự + `…` + `' +1'` = 60. ✓

- [ ] **Step 3: Sửa `shared/schemas/fulfillment.ts`**

Thay hai schema zone (từ dòng `export const createZoneInputSchema` đến hết `export type UpdateZoneInput`) bằng:

```ts
export const MAX_WARDS_PER_ZONE = 200

const wardCodesSchema = z
  .array(z.string().regex(/^\d{1,8}$/, 'Mã phường/xã không hợp lệ'))
  .max(MAX_WARDS_PER_ZONE, `Tối đa ${MAX_WARDS_PER_ZONE} phường/xã mỗi khu vực`)
  .refine(codes => new Set(codes).size === codes.length, 'Phường/xã bị chọn trùng')

export const createZoneInputSchema = z.object({
  name: nameField(60).optional(),
  feeVnd: vndSchema,
  wardCodes: wardCodesSchema.optional(),
}).refine(
  value => value.name !== undefined || (value.wardCodes?.length ?? 0) > 0,
  { path: ['name'], message: 'Nhập tên khu vực hoặc chọn phường/xã' },
)
export type CreateZoneInput = z.output<typeof createZoneInputSchema>

export const updateZoneInputSchema = z.object({
  name: nameField(60).optional(),
  feeVnd: vndSchema.optional(),
  active: z.boolean().optional(),
  position: positionSchema.optional(),
  wardCodes: wardCodesSchema.optional(),
}).refine(hasChange, NO_CHANGE)
export type UpdateZoneInput = z.output<typeof updateZoneInputSchema>
```

- [ ] **Step 4: Thêm mã lỗi**

`shared/errors.ts`: thêm dòng sau `ORG_EXISTS: 409,`:

```ts
  WARD_TAKEN: 409,
```

- [ ] **Step 5: Chạy test**

Run: `npx vitest run --project unit tests/unit/shared/zone-name.test.ts tests/unit/shared/fulfillment-schemas.test.ts`
Expected: PASS. Nếu test cũ `createZoneInputSchema.parse({ name: ' Quận 1 ', feeVnd: 15000 })` đỏ vì có khóa `wardCodes: undefined`, dùng `toMatchObject` hoặc xóa khóa undefined; không đổi hành vi schema.

- [ ] **Step 6: Commit**

```bash
git add shared/zone-name.ts shared/schemas/fulfillment.ts shared/errors.ts tests/unit/shared/zone-name.test.ts tests/unit/shared/fulfillment-schemas.test.ts
git commit -m "feat(shared): zone name from wards, wardCodes schema, WARD_TAKEN"
```

---

### Task 3: Bảng dữ liệu và migration

**Files:**
- Modify: `server/db/schema/catalog.ts`, `server/db/schema/ordering.ts`
- Create (sinh tự động): `drizzle/0010_delivery_zone_wards.sql`, `drizzle/meta/0010_snapshot.json`; sửa `drizzle/meta/_journal.json`
- Modify: `tests/support/fixtures.ts`
- Test: `tests/integration/delivery-zone-wards-schema.test.ts`

**Interfaces:**
- Produces: `deliveryZoneWards` (drizzle table: `id, orgId, storeId, zoneId, wardCode, wardName, createdAt, updatedAt`); `orders.deliveryWardCode`, `orders.deliveryWardName` (nullable text); fixture `addZoneWards(store, zoneId, wards: { code: string, name: string }[]): Promise<void>`.

- [ ] **Step 1: Viết test ràng buộc (sẽ fail)**

Thêm fixture trước, vì test dùng nó. Trong `tests/support/fixtures.ts`:

(a) dòng import 3 thành `import { categories, deliveryZones, deliveryZoneWards, organizationMembers, organizations, productOptionGroups, productOptionValues, products, storeMembers, storeTables, stores, userProfiles } from '../../server/db/schema'`

(b) thêm cuối file:

```ts
export async function addZoneWards(store: StoreRef, zoneId: string, wards: { code: string, name: string }[]) {
  await getDb().insert(deliveryZoneWards).values(wards.map(ward => ({
    orgId: store.orgId,
    storeId: store.id,
    zoneId,
    wardCode: ward.code,
    wardName: ward.name,
  })))
}
```

`tests/integration/delivery-zone-wards-schema.test.ts`:

```ts
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { isUniqueViolation } from '../../server/db/errors'
import { deliveryZones, deliveryZoneWards } from '../../server/db/schema'
import { resetDb } from '../support/db'
import { addZoneWards, createTenant, createZone } from '../support/fixtures'

const BEN_THANH = { code: '26743', name: 'Phường Bến Thành' }

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

describe('delivery_zone_wards', () => {
  it('rejects the same ward in two zones of one store', async () => {
    const t = await createTenant('wa')
    const first = await createZone(t.store, { name: 'A' })
    const second = await createZone(t.store, { name: 'B' })
    await addZoneWards(t.store, first.id, [BEN_THANH])
    const error = await addZoneWards(t.store, second.id, [BEN_THANH]).then(() => null, (e: unknown) => e)
    expect(isUniqueViolation(error, 'delivery_zone_wards_store_ward_uq')).toBe(true)
  })

  it('lets two different stores use the same ward', async () => {
    const a = await createTenant('wb1')
    const b = await createTenant('wb2')
    await addZoneWards(a.store, (await createZone(a.store)).id, [BEN_THANH])
    await addZoneWards(b.store, (await createZone(b.store)).id, [BEN_THANH])
    expect(await getDb().select().from(deliveryZoneWards)).toHaveLength(2)
  })

  it('removes a zone\'s wards when the zone is deleted', async () => {
    const t = await createTenant('wc')
    const zone = await createZone(t.store)
    await addZoneWards(t.store, zone.id, [BEN_THANH])
    await getDb().delete(deliveryZones).where(eq(deliveryZones.id, zone.id))
    expect(await getDb().select().from(deliveryZoneWards)).toEqual([])
  })
})
```

Run: `npx vitest run --project integration tests/integration/delivery-zone-wards-schema.test.ts`
Expected: FAIL (schema chưa có `deliveryZoneWards`; typecheck/import lỗi).

- [ ] **Step 2: Thêm bảng vào `server/db/schema/catalog.ts`**

Ngay sau định nghĩa `deliveryZones` (kết thúc bằng `index('delivery_zones_store_idx')...])`):

```ts
export const deliveryZoneWards = pgTable('delivery_zone_wards', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  zoneId: uuid('zone_id').notNull(),
  wardCode: text('ward_code').notNull(),
  // Bản chụp tên lúc chọn; không phụ thuộc dữ liệu hành chính đổi về sau.
  wardName: text('ward_name').notNull(),
  ...timestamps,
}, t => [
  unique('delivery_zone_wards_store_ward_uq').on(t.storeId, t.wardCode),
  foreignKey({ name: 'delivery_zone_wards_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  foreignKey({ name: 'delivery_zone_wards_zone_fk', columns: [t.storeId, t.zoneId], foreignColumns: [deliveryZones.storeId, deliveryZones.id] }).onDelete('cascade'),
  index('delivery_zone_wards_zone_idx').on(t.zoneId),
])
```

(`text`, `index`, `unique`, `foreignKey`, `timestamps`, `stores` đã được import trong file này vì `deliveryZones` dùng chúng; nếu thiếu `text` thì thêm vào import từ `drizzle-orm/pg-core`.)

- [ ] **Step 3: Thêm cột bản chụp vào `server/db/schema/ordering.ts`**

Sau dòng `deliveryZoneName: text('delivery_zone_name'),`:

```ts
  deliveryWardCode: text('delivery_ward_code'),
  deliveryWardName: text('delivery_ward_name'),
```

- [ ] **Step 4: Sinh migration và kiểm nội dung**

```bash
npm run db:generate -- --name delivery_zone_wards
```

Expected: tạo `drizzle/0010_delivery_zone_wards.sql`. Mở file, xác nhận có `CREATE TABLE "delivery_zone_wards"`, `ALTER TABLE "orders" ADD COLUMN "delivery_ward_code" text`, `ADD COLUMN "delivery_ward_name" text`, ràng buộc `delivery_zone_wards_store_ward_uq` và hai FK có `ON DELETE cascade`. Không được có `DROP`/`ALTER ... DROP`. Nếu drizzle-kit đặt tên khác, đổi tên file và `tag` trong `drizzle/meta/_journal.json` cho khớp, rồi chạy `npm run db:check`.

- [ ] **Step 5: Áp migration lên DB test và chạy test**

```bash
ENV_FILE=.env.test npx drizzle-kit migrate
npx vitest run --project integration tests/integration/delivery-zone-wards-schema.test.ts
```

Expected: migrate xong không lỗi; test PASS (3 test).

- [ ] **Step 6: Áp migration lên nhánh dev (cần người dùng đồng ý trước)**

`npm run db:migrate` ghi vào nhánh Neon dev trong `.env`. Hỏi người dùng xác nhận trước khi chạy. Nếu chưa chạy, trang cài đặt khu vực sẽ lỗi trên dev server cho tới khi migrate.

- [ ] **Step 7: Commit**

```bash
git add server/db/schema/catalog.ts server/db/schema/ordering.ts drizzle tests/support/fixtures.ts tests/integration/delivery-zone-wards-schema.test.ts
git commit -m "feat(db): delivery zone wards table and order ward snapshot"
```

---

### Task 4: Service khu vực giao kèm phường

**Files:**
- Modify: `shared/types/catalog.ts`
- Modify: `server/repositories/catalog.ts`
- Modify: `server/services/catalog/delivery-zones.ts`
- Test: `tests/integration/catalog-zone-wards.test.ts`

**Interfaces:**
- Consumes: `findWard` (Task 1), `autoZoneName`, `sortWards` (Task 2), `deliveryZoneWards` (Task 3), `WARD_TAKEN`.
- Produces:
  - `shared/types/catalog.ts`: `interface ZoneWardDTO { code: string, name: string }`; `DeliveryZoneDTO` có thêm `wards: ZoneWardDTO[]` (đã sắp theo tên).
  - `server/repositories/catalog.ts`: `listZoneWardRows(db: DbOrTx, scope: CatalogScope, zoneIds: string[])`, `groupWardsByZone(rows): Map<string, ZoneWardDTO[]>`.
  - `createZone(db: Db, ctx, input: CreateZoneInput): Promise<DeliveryZoneDTO>`, `updateZone(db: Db, ctx, zoneId, patch: UpdateZoneInput): Promise<DeliveryZoneDTO>`, `listZones(db: DbOrTx, scope)`.

- [ ] **Step 1: Viết test (sẽ fail)**

`tests/integration/catalog-zone-wards.test.ts`:

```ts
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { createZone, listZones, updateZone } from '../../server/services/catalog/delivery-zones'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'

const BEN_THANH = '26743'
const SAI_GON = '26740'
const TAN_DINH = '26737'

const ctxOf = (t: { owner: { userId: string }, org: { id: string } }, store: { id: string }): StoreContext => ({
  userId: t.owner.userId, orgId: t.org.id, storeId: store.id, role: 'OWNER',
})

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

describe('zones with wards', () => {
  it('names the zone from its wards (sorted) when no name is given', async () => {
    const t = await createTenant('zn')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { feeVnd: 15000, wardCodes: [SAI_GON, BEN_THANH] })
    expect(zone.name).toBe('Phường Bến Thành, Phường Sài Gòn')
    expect(zone.wards).toEqual([{ code: BEN_THANH, name: 'Phường Bến Thành' }, { code: SAI_GON, name: 'Phường Sài Gòn' }])
  })

  it('keeps an explicit name and lists wards back', async () => {
    const t = await createTenant('zk')
    await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 15000, wardCodes: [BEN_THANH] })
    const [zone] = await listZones(getDb(), ctxOf(t, t.store))
    expect(zone).toMatchObject({ name: 'Trung tâm', wards: [{ code: BEN_THANH, name: 'Phường Bến Thành' }] })
  })

  it('still creates a legacy zone without wards', async () => {
    const t = await createTenant('zl')
    expect(await createZone(getDb(), ctxOf(t, t.store), { name: 'Cũ', feeVnd: 10000 })).toMatchObject({ name: 'Cũ', wards: [] })
  })

  it('rejects an unknown ward code and creates nothing', async () => {
    const t = await createTenant('zu')
    await expect(createZone(getDb(), ctxOf(t, t.store), { feeVnd: 1000, wardCodes: ['99999999'] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect(await listZones(getDb(), ctxOf(t, t.store))).toEqual([])
  })

  it('refuses a ward that already belongs to another zone, naming it, and rolls the zone back', async () => {
    const t = await createTenant('zt')
    await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 15000, wardCodes: [BEN_THANH] })
    const error = await createZone(getDb(), ctxOf(t, t.store), { name: 'Khác', feeVnd: 20000, wardCodes: [SAI_GON, BEN_THANH] }).then(() => null, (e: unknown) => e)
    expect(error).toMatchObject({ code: 'WARD_TAKEN' })
    expect((error as Error).message).toContain('Phường Bến Thành')
    expect((error as Error).message).toContain('Trung tâm')
    expect(await listZones(getDb(), ctxOf(t, t.store))).toHaveLength(1)
  })

  it('replaces the ward set on update and frees removed wards for other zones', async () => {
    const t = await createTenant('zr')
    const a = await createZone(getDb(), ctxOf(t, t.store), { name: 'A', feeVnd: 1000, wardCodes: [BEN_THANH, SAI_GON] })
    const b = await createZone(getDb(), ctxOf(t, t.store), { name: 'B', feeVnd: 2000, wardCodes: [TAN_DINH] })
    expect((await updateZone(getDb(), ctxOf(t, t.store), a.id, { wardCodes: [BEN_THANH] })).wards.map(w => w.code)).toEqual([BEN_THANH])
    expect((await updateZone(getDb(), ctxOf(t, t.store), b.id, { wardCodes: [TAN_DINH, SAI_GON] })).wards.map(w => w.code).sort()).toEqual([SAI_GON, TAN_DINH].sort())
  })

  it('does not touch wards when updating only the fee, and keeps the name when wards change', async () => {
    const t = await createTenant('zf')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 1000, wardCodes: [BEN_THANH] })
    expect((await updateZone(getDb(), ctxOf(t, t.store), zone.id, { feeVnd: 2000 })).wards).toHaveLength(1)
    expect(await updateZone(getDb(), ctxOf(t, t.store), zone.id, { wardCodes: [BEN_THANH, SAI_GON] })).toMatchObject({ name: 'Trung tâm' })
  })

  it('turns a zone back into a legacy zone with an empty wardCodes list', async () => {
    const t = await createTenant('ze')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 1000, wardCodes: [BEN_THANH] })
    expect(await updateZone(getDb(), ctxOf(t, t.store), zone.id, { wardCodes: [] })).toMatchObject({ name: 'Trung tâm', wards: [] })
  })

  it('lets two stores use the same ward and hides a foreign zone', async () => {
    const a = await createTenant('zs1')
    const b = await createTenant('zs2')
    await createZone(getDb(), ctxOf(a, a.store), { name: 'A', feeVnd: 1000, wardCodes: [BEN_THANH] })
    const theirs = await createZone(getDb(), ctxOf(b, b.store), { name: 'B', feeVnd: 1000, wardCodes: [BEN_THANH] })
    await expect(updateZone(getDb(), ctxOf(a, a.store), theirs.id, { wardCodes: [SAI_GON] })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await listZones(getDb(), ctxOf(a, a.store)))[0]!.wards).toHaveLength(1)
  })

  it('lets only one of two concurrent zones claim the same ward (Review Focus #2)', async () => {
    const t = await createTenant('zc')
    const results = await Promise.allSettled([
      createZone(getDb(), ctxOf(t, t.store), { name: 'A', feeVnd: 1000, wardCodes: [BEN_THANH] }),
      createZone(getDb(), ctxOf(t, t.store), { name: 'B', feeVnd: 1000, wardCodes: [BEN_THANH] }),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toMatchObject({ code: 'WARD_TAKEN' })
    expect(await listZones(getDb(), ctxOf(t, t.store))).toHaveLength(1)
  })
})
```

Run: `npx vitest run --project integration tests/integration/catalog-zone-wards.test.ts`
Expected: FAIL.

- [ ] **Step 2: Cập nhật kiểu**

`shared/types/catalog.ts`: thay `DeliveryZoneDTO` và thêm `ZoneWardDTO` ngay trên nó:

```ts
export interface ZoneWardDTO {
  code: string
  name: string
}

export interface DeliveryZoneDTO {
  id: string
  name: string
  feeVnd: number
  active: boolean
  position: number
  wards: ZoneWardDTO[]
}
```

Và đổi dòng `deliveryZones: { id: string, name: string, feeVnd: number }[]` trong `PublicFulfillment` thành:

```ts
  deliveryZones: { id: string, name: string, feeVnd: number, wards: ZoneWardDTO[] }[]
```

- [ ] **Step 3: Repository**

`server/repositories/catalog.ts`: dòng import `../db/schema` thêm `deliveryZoneWards`:

```ts
import { categories, deliveryZones, deliveryZoneWards, productOptionGroups, productOptionValues, products } from '../db/schema'
```

Thêm cuối file:

```ts
export async function listZoneWardRows(db: DbOrTx, scope: CatalogScope, zoneIds: string[]) {
  if (zoneIds.length === 0) return []
  return db
    .select()
    .from(deliveryZoneWards)
    .where(and(inStore(deliveryZoneWards, scope), inArray(deliveryZoneWards.zoneId, zoneIds)))
}

export function groupWardsByZone(rows: { zoneId: string, wardCode: string, wardName: string }[]): Map<string, { code: string, name: string }[]> {
  const grouped = new Map<string, { code: string, name: string }[]>()
  for (const row of rows) {
    const list = grouped.get(row.zoneId) ?? []
    list.push({ code: row.wardCode, name: row.wardName })
    grouped.set(row.zoneId, list)
  }
  return grouped
}
```

(Không `orderBy` trong SQL: thứ tự do `sortWards` trong JS quyết định để server và client nhất quán.)

- [ ] **Step 4: Viết lại `server/services/catalog/delivery-zones.ts`**

```ts
import { and, eq, inArray, max, ne } from 'drizzle-orm'
import type { CreateZoneInput, UpdateZoneInput } from '#shared/schemas/fulfillment'
import type { DeliveryZoneDTO, ZoneWardDTO } from '#shared/types/catalog'
import { findWard } from '#shared/vn-admin'
import { autoZoneName, sortWards } from '#shared/zone-name'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx, Tx } from '../../db/client'
import { isUniqueViolation } from '../../db/errors'
import { deliveryZones, deliveryZoneWards } from '../../db/schema'
import { groupWardsByZone, inStore, listZoneRows, listZoneWardRows, type CatalogScope } from '../../repositories/catalog'
import { AppError } from '../../utils/errors'

const WARD_UNIQUE = 'delivery_zone_wards_store_ward_uq'

function toDTO(row: typeof deliveryZones.$inferSelect, wards: ZoneWardDTO[]): DeliveryZoneDTO {
  return { id: row.id, name: row.name, feeVnd: row.feeVnd, active: row.active, position: row.position, wards: sortWards(wards) }
}

function resolveWards(codes: string[]): ZoneWardDTO[] {
  return codes.map((code) => {
    const ward = findWard(code)
    if (!ward) throw new AppError('VALIDATION_FAILED', 'Phường/xã không hợp lệ', { field: 'wardCodes', code })
    return { code, name: ward.name }
  })
}

/** Kiểm trước để báo rõ tên khu vực đang giữ phường; unique index vẫn là chốt chặn cho trường hợp đua. */
async function assertWardsFree(tx: Tx, ctx: StoreContext, wards: ZoneWardDTO[], zoneId?: string): Promise<void> {
  if (wards.length === 0) return
  const [taken] = await tx
    .select({ wardName: deliveryZoneWards.wardName, zoneName: deliveryZones.name })
    .from(deliveryZoneWards)
    .innerJoin(deliveryZones, and(eq(deliveryZones.storeId, deliveryZoneWards.storeId), eq(deliveryZones.id, deliveryZoneWards.zoneId)))
    .where(and(
      inStore(deliveryZoneWards, ctx),
      inArray(deliveryZoneWards.wardCode, wards.map(ward => ward.code)),
      zoneId ? ne(deliveryZoneWards.zoneId, zoneId) : undefined,
    ))
    .limit(1)
  if (taken) throw new AppError('WARD_TAKEN', `${taken.wardName} đã thuộc khu vực "${taken.zoneName}"`, { wardName: taken.wardName, zoneName: taken.zoneName })
}

async function insertWards(tx: Tx, ctx: StoreContext, zoneId: string, wards: ZoneWardDTO[]): Promise<void> {
  if (wards.length === 0) return
  await tx.insert(deliveryZoneWards).values(wards.map(ward => ({
    orgId: ctx.orgId, storeId: ctx.storeId, zoneId, wardCode: ward.code, wardName: ward.name,
  })))
}

async function guardWardRace<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  }
  catch (err) {
    if (isUniqueViolation(err, WARD_UNIQUE)) throw new AppError('WARD_TAKEN', 'Phường/xã vừa được khu vực khác sử dụng, vui lòng tải lại')
    throw err
  }
}

export async function listZones(db: DbOrTx, scope: CatalogScope): Promise<DeliveryZoneDTO[]> {
  const rows = await listZoneRows(db, scope)
  const grouped = groupWardsByZone(await listZoneWardRows(db, scope, rows.map(row => row.id)))
  return rows.map(row => toDTO(row, grouped.get(row.id) ?? []))
}

export async function createZone(db: Db, ctx: StoreContext, input: CreateZoneInput): Promise<DeliveryZoneDTO> {
  const wards = resolveWards(input.wardCodes ?? [])
  const name = input.name ?? autoZoneName(wards)
  if (!name) throw new AppError('VALIDATION_FAILED', 'Nhập tên khu vực hoặc chọn phường/xã', { field: 'name' })
  return guardWardRace(() => db.transaction(async (tx) => {
    await assertWardsFree(tx, ctx, wards)
    const [last] = await tx.select({ top: max(deliveryZones.position) }).from(deliveryZones).where(inStore(deliveryZones, ctx))
    const [row] = await tx.insert(deliveryZones)
      .values({ orgId: ctx.orgId, storeId: ctx.storeId, name, feeVnd: input.feeVnd, position: (last?.top ?? -1) + 1 })
      .returning()
    await insertWards(tx, ctx, row!.id, wards)
    return toDTO(row!, wards)
  }))
}

export async function updateZone(db: Db, ctx: StoreContext, zoneId: string, patch: UpdateZoneInput): Promise<DeliveryZoneDTO> {
  const { wardCodes, ...columns } = patch
  const wards = wardCodes ? resolveWards(wardCodes) : undefined
  return guardWardRace(() => db.transaction(async (tx) => {
    const [row] = await tx.update(deliveryZones).set({ ...columns, updatedAt: new Date() })
      .where(and(eq(deliveryZones.id, zoneId), inStore(deliveryZones, ctx))).returning()
    if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy')
    if (wards) {
      await assertWardsFree(tx, ctx, wards, zoneId)
      await tx.delete(deliveryZoneWards).where(and(inStore(deliveryZoneWards, ctx), eq(deliveryZoneWards.zoneId, zoneId)))
      await insertWards(tx, ctx, zoneId, wards)
    }
    const current = wards ?? groupWardsByZone(await listZoneWardRows(tx, ctx, [zoneId])).get(zoneId) ?? []
    return toDTO(row, current)
  }))
}
```

Kiểm: các route `server/api/stores/[storeId]/delivery-zones/*.ts` gọi bằng `getDb()` (kiểu `Db`), không cần sửa. Nếu nơi nào khác gọi `createZone`/`updateZone` với `DbOrTx`, `get_errors`/typecheck sẽ báo; sửa chỗ gọi truyền `Db`.

- [ ] **Step 5: Chạy test**

Run: `npx vitest run --project integration tests/integration/catalog-zone-wards.test.ts tests/integration/catalog-fulfillment.test.ts`
Expected: PASS cả hai (test cũ `catalog-fulfillment` vẫn xanh).

- [ ] **Step 6: Commit**

```bash
git add shared/types/catalog.ts server/repositories/catalog.ts server/services/catalog/delivery-zones.ts tests/integration/catalog-zone-wards.test.ts
git commit -m "feat(catalog): delivery zones with wards, uniqueness and rollback"
```

---

### Task 5: API công khai và đặt đơn kiểm phường

**Files:**
- Modify: `server/services/catalog/public-fulfillment.ts`
- Modify: `shared/schemas/checkout.ts`
- Modify: `server/services/ordering/create-order.ts`
- Modify: `shared/types/order.ts`, `server/services/ordering/public-view.ts`
- Test: `tests/integration/public-fulfillment.test.ts`, `tests/integration/create-order.test.ts`, `tests/integration/public-view.test.ts`, `tests/unit/shared/checkout-schema.test.ts`

**Interfaces:**
- Consumes: `listZoneWardRows`, `groupWardsByZone`, `ZoneWardDTO` (Task 4); `orders.deliveryWardCode/Name` (Task 3).
- Produces: `PublicFulfillment.deliveryZones[].wards`; `CheckoutInput.deliveryWardCode: string | null`; `CheckoutBody` có `deliveryWardCode?`; `PublicOrderView.deliveryWardName: string | null`.

- [ ] **Step 1: Viết test (sẽ fail)**

(a) `tests/integration/public-fulfillment.test.ts`: dòng 9 thêm `addZoneWards`:

```ts
import { addZoneWards, createTable as seedTable, createTenant, createZone } from '../support/fixtures'
```

Sửa dòng khẳng định khóa (hiện là `.toEqual(['feeVnd', 'id', 'name'])`):

```ts
    expect(Object.keys(on.deliveryZones[0]!).sort()).toEqual(['feeVnd', 'id', 'name', 'wards'])
```

Thêm test mới vào `describe('getPublicFulfillment — modes and zones', ...)` (lấy cách gọi `getPublicFulfillment` và `db()` giống test lân cận):

```ts
  it('includes each active zone\'s wards, sorted, and an empty list for legacy zones', async () => {
    const t = await createTenant('wards')
    const zone = await createZone(t.store, { name: 'Trung tâm', feeVnd: 15000 })
    await addZoneWards(t.store, zone.id, [{ code: '26740', name: 'Phường Sài Gòn' }, { code: '26743', name: 'Phường Bến Thành' }])
    await createZone(t.store, { name: 'Cũ', feeVnd: 20000, position: 1 })
    await db().update(stores).set({ deliveryEnabled: true }).where(eq(stores.id, t.store.id))
    const res = await getPublicFulfillment(db(), t.store.slug, undefined)
    expect(res.deliveryZones.map(z => [z.name, z.wards.map(w => w.code)])).toEqual([['Trung tâm', ['26743', '26740']], ['Cũ', []]])
  })
```

(b) `tests/unit/shared/checkout-schema.test.ts`: thêm (dùng helper `body(...)` đã có trong file; xem cách file gọi để đặt đúng tên):

```ts
  it('keeps deliveryWardCode for delivery and drops it otherwise', () => {
    const delivery = checkoutInputSchema.parse(body({ fulfillmentType: 'DELIVERY', deliveryZoneId: UUID_C, deliveryWardCode: '26743', customer: { name: 'Lan', phone: '0912345678', address: '12 Lê Lợi' } }))
    expect(delivery.deliveryWardCode).toBe('26743')
    const pickup = checkoutInputSchema.parse(body({ fulfillmentType: 'PICKUP', deliveryWardCode: '26743' }))
    expect(pickup.deliveryWardCode).toBeNull()
  })
  it('rejects a malformed deliveryWardCode', () => {
    expect(checkoutInputSchema.safeParse(body({ fulfillmentType: 'DELIVERY', deliveryZoneId: UUID_C, deliveryWardCode: 'abc', customer: { name: 'Lan', phone: '0912345678', address: 'x' } })).success).toBe(false)
  })
```

(Nếu helper `body` hay tên `UUID_C`/`checkoutInputSchema` khác trong file, đọc đầu file `checkout-schema.test.ts` và dùng đúng tên đang có.)

(c) `tests/integration/create-order.test.ts`: import dòng 7 thêm `deliveryZoneWards`; dòng 14 thêm `createZone`:

```ts
import { deliveryZones, deliveryZoneWards, orderEvents, orderItems, orders, productOptionValues, products, rateLimits, storeTables, stores } from '../../server/db/schema'
...
import { addZoneWards, createTenant, createStore, createZone } from '../support/fixtures'
```

Thêm cuối file một `describe` mới:

```ts
describe('createOrder — delivery wards', () => {
  const BEN_THANH = { code: '26743', name: 'Phường Bến Thành' }
  beforeEach(async () => { await addZoneWards(tenant.store, menu.zone.id, [BEN_THANH]) })

  it('stores the ward snapshot next to the zone', async () => {
    await place(deliveryBody(menu, { deliveryWardCode: BEN_THANH.code }))
    const [order] = await getDb().select().from(orders)
    expect(order).toMatchObject({ deliveryZoneId: menu.zone.id, deliveryWardCode: '26743', deliveryWardName: 'Phường Bến Thành', deliveryFeeVnd: 15_000 })
  })

  it('422 INVALID_ZONE when a zone with wards gets no ward or a ward of another zone (Review Focus #4)', async () => {
    expect((await appError(place(deliveryBody(menu)))).code).toBe('INVALID_ZONE')
    expect((await appError(place(deliveryBody(menu, { deliveryWardCode: '26740' })))).code).toBe('INVALID_ZONE')
    expect(await countOf(orders)).toBe(0)
  })

  it('422 INVALID_ZONE when the owner removed the ward after the customer picked it (Review Focus #1)', async () => {
    await getDb().delete(deliveryZoneWards)
    expect((await appError(place(deliveryBody(menu, { deliveryWardCode: BEN_THANH.code })))).code).toBe('INVALID_ZONE')
    expect(await countOf(orders)).toBe(0)
  })

  it('keeps legacy zones working and ignores a stray ward code (Review Focus #6)', async () => {
    const legacy = await createZone(tenant.store, { name: 'Cũ', feeVnd: 15_000, position: 1 })
    await place(deliveryBody(menu, { deliveryZoneId: legacy.id, deliveryWardCode: '26740' }))
    const [order] = await getDb().select().from(orders)
    expect(order).toMatchObject({ deliveryZoneId: legacy.id, deliveryZoneName: 'Cũ', deliveryWardCode: null, deliveryWardName: null })
  })
})
```

(d) `tests/integration/public-view.test.ts`: trong khẳng định `toEqual` của test "returns the customer-facing view of a delivery order", thêm dòng `deliveryWardName: null,` ngay sau `deliveryZoneName: 'Quận 1',`; trong test `toMatchObject({ fulfillmentType: 'DINE_IN', ... deliveryZoneName: null, ...})` thêm `deliveryWardName: null`. Thêm test:

```ts
  it('exposes the ward snapshot for ward-based delivery', async () => {
    await addZoneWards(tenant.store, menu.zone.id, [{ code: '26743', name: 'Phường Bến Thành' }])
    const { response } = await place(deliveryBody(menu, { deliveryWardCode: '26743' }))
    expect(await getPublicOrderView(getDb(), response.guestToken)).toMatchObject({ deliveryZoneName: 'Quận 1', deliveryWardName: 'Phường Bến Thành' })
  })
```

và import `addZoneWards` từ `'../support/fixtures'` (dòng `import { createTenant } from '../support/fixtures'` → `import { addZoneWards, createTenant } from '../support/fixtures'`).

Run: `npx vitest run --project unit tests/unit/shared/checkout-schema.test.ts` và `npx vitest run --project integration tests/integration/public-fulfillment.test.ts tests/integration/create-order.test.ts tests/integration/public-view.test.ts`
Expected: FAIL.

- [ ] **Step 2: `server/services/catalog/public-fulfillment.ts`**

Thay import repository và phần trả về:

```ts
import { groupWardsByZone, listZoneRows, listZoneWardRows } from '../../repositories/catalog'
```

```ts
  const wardsByZone = store.deliveryEnabled
    ? groupWardsByZone(await listZoneWardRows(db, scope, zones.map(zone => zone.id)))
    : new Map<string, { code: string, name: string }[]>()

  return {
    modes: buildModes(store, zones.length),
    deliveryZones: store.deliveryEnabled
      ? zones.map(({ id, name, feeVnd }) => ({ id, name, feeVnd, wards: sortWards(wardsByZone.get(id) ?? []) }))
      : [],
    table,
    tableError,
  }
```

và thêm `import { sortWards } from '#shared/zone-name'` ở đầu file.

- [ ] **Step 3: `shared/schemas/checkout.ts`**

Trong `baseSchema`, sau `deliveryZoneId: z.uuid().nullish(),`:

```ts
  deliveryWardCode: z.string().regex(/^\d{1,8}$/, 'Phường/Xã không hợp lệ').nullish(),
```

Trong `interface CheckoutInput`, sau `deliveryZoneId: string | null`:

```ts
  deliveryWardCode: string | null
```

Trong `.transform`, sau dòng `deliveryZoneId: value.fulfillmentType === 'DELIVERY' ? (value.deliveryZoneId ?? null) : null,`:

```ts
    deliveryWardCode: value.fulfillmentType === 'DELIVERY' ? (value.deliveryWardCode ?? null) : null,
```

- [ ] **Step 4: `server/services/ordering/create-order.ts`**

Import: thêm `deliveryZoneWards` vào dòng import `../../db/schema`.

`interface Place`: thêm

```ts
  wardCode: string | null
  wardName: string | null
```

Trong `resolvePlace`, đổi `const none` và nhánh DELIVERY:

```ts
  const none: Place = { tableId: null, tableLabel: null, zoneId: null, zoneName: null, wardCode: null, wardName: null, deliveryFeeVnd: 0 }
```

```ts
    if (!zone) throw new AppError('INVALID_ZONE', 'Khu vực giao hàng không hợp lệ')
    const zoneWards = await tx
      .select({ code: deliveryZoneWards.wardCode, name: deliveryZoneWards.wardName })
      .from(deliveryZoneWards)
      .where(and(eq(deliveryZoneWards.storeId, store.id), eq(deliveryZoneWards.zoneId, zone.id)))
    // Khu vực có phường thì bắt buộc chọn đúng một phường của chính khu vực đó; khu vực cũ bỏ qua mã thừa.
    const ward = zoneWards.length > 0 ? (zoneWards.find(item => item.code === input.deliveryWardCode) ?? null) : null
    if (zoneWards.length > 0 && !ward) throw new AppError('INVALID_ZONE', 'Phường/Xã giao hàng không hợp lệ')
    return { ...none, zoneId: zone.id, zoneName: zone.name, wardCode: ward?.code ?? null, wardName: ward?.name ?? null, deliveryFeeVnd: zone.feeVnd }
```

(thay dòng `return { ...none, zoneId: zone.id, zoneName: zone.name, deliveryFeeVnd: zone.feeVnd }` cũ).

Trong `.values({...})` của `insert(orders)`, sau `deliveryZoneName: place.zoneName,`:

```ts
        deliveryWardCode: place.wardCode,
        deliveryWardName: place.wardName,
```

- [ ] **Step 5: Bản chụp phường ở view công khai**

`shared/types/order.ts`: sau `deliveryZoneName: string | null` (dòng 65) thêm `deliveryWardName: string | null`.

`server/services/ordering/public-view.ts`: trong `select`, sau `deliveryZoneName: orders.deliveryZoneName,` thêm `deliveryWardName: orders.deliveryWardName,`; trong object trả về, sau `deliveryZoneName: order.deliveryZoneName,` thêm `deliveryWardName: order.deliveryWardName,`.

- [ ] **Step 6: Chạy test**

Run: `npx vitest run --project unit tests/unit/shared/checkout-schema.test.ts` và `npx vitest run --project integration tests/integration/public-fulfillment.test.ts tests/integration/create-order.test.ts tests/integration/public-view.test.ts`
Expected: PASS. Nếu test cũ so sánh `toEqual` toàn bộ `CheckoutInput`/view và đỏ chỉ vì khóa mới, thêm khóa mới vào kỳ vọng.

- [ ] **Step 7: Commit**

```bash
git add server/services/catalog/public-fulfillment.ts shared/schemas/checkout.ts server/services/ordering/create-order.ts shared/types/order.ts server/services/ordering/public-view.ts tests/integration/public-fulfillment.test.ts tests/integration/create-order.test.ts tests/integration/public-view.test.ts tests/unit/shared/checkout-schema.test.ts
git commit -m "feat(ordering): validate delivery ward and snapshot it on orders"
```

---

### Task 6: Khách chọn Phường/Xã

**Files:**
- Create: `app/utils/delivery-place.ts`
- Create: `app/components/z/SearchSelect.vue`
- Modify: `app/utils/cart-storage.ts`, `app/composables/useCart.ts`, `app/utils/checkout-body.ts`, `app/components/order/CheckoutSheet.vue`
- Test: `tests/unit/app/delivery-place.test.ts`, `tests/unit/app/cart-storage.test.ts`, `tests/unit/app/checkout-body.test.ts`, `tests/nuxt/app/checkout-payment.test.ts`

**Interfaces:**
- Consumes: `formatVnd` (`#shared/money`), `filterByQuery`/`normalizeSearch` (Task 1), `PublicFulfillment.deliveryZones` shape (Task 4).
- Produces (`app/utils/delivery-place.ts`):
  - `interface PlaceZone { id: string, name: string, feeVnd: number, wards: { code: string, name: string }[] }`
  - `interface PlaceChoice { zoneId: string, wardCode: string | null }`
  - `placeItems(zones: PlaceZone[]): { label: string, value: string }[]` (giá trị `w:<code>` hoặc `z:<id>`)
  - `parsePlace(value: string | undefined, zones: PlaceZone[]): PlaceChoice | null`
  - `placeValue(zoneId: string | null, wardCode: string | null, zones: PlaceZone[]): string | undefined`
  - `placeLabel(zones: PlaceZone[]): 'Phường/Xã' | 'Khu vực giao'`
- Produces: `CartState.deliveryWardCode: string | null` (mặc định null cho giỏ cũ); `useCart().deliveryWardCode`; `CheckoutForm.deliveryWardCode?: string | null`; `CheckoutPayload.deliveryWardCode?`; component `ZSearchSelect` (`v-model: string | undefined`, props `items`, `placeholder`, `size`).

- [ ] **Step 1: Viết test `delivery-place` (sẽ fail)**

`tests/unit/app/delivery-place.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { formatVnd } from '#shared/money'
import { parsePlace, placeItems, placeLabel, placeValue, type PlaceZone } from '../../../app/utils/delivery-place'

const zones: PlaceZone[] = [
  { id: 'z1', name: 'Trung tâm', feeVnd: 15000, wards: [{ code: '26743', name: 'Phường Bến Thành' }, { code: '26740', name: 'Phường Sài Gòn' }] },
  { id: 'z2', name: 'Khu cũ', feeVnd: 20000, wards: [] },
]

describe('placeItems', () => {
  it('lists each ward with its zone fee and legacy zones by name', () => {
    expect(placeItems(zones)).toEqual([
      { label: `Phường Bến Thành · ${formatVnd(15000)}`, value: 'w:26743' },
      { label: `Phường Sài Gòn · ${formatVnd(15000)}`, value: 'w:26740' },
      { label: `Khu cũ · ${formatVnd(20000)}`, value: 'z:z2' },
    ])
  })
})

describe('parsePlace', () => {
  it('maps a ward back to its zone and a legacy zone to itself', () => {
    expect(parsePlace('w:26740', zones)).toEqual({ zoneId: 'z1', wardCode: '26740' })
    expect(parsePlace('z:z2', zones)).toEqual({ zoneId: 'z2', wardCode: null })
  })
  it('returns null for empty, unknown or malformed values', () => {
    expect(parsePlace(undefined, zones)).toBeNull()
    expect(parsePlace('w:1', zones)).toBeNull()
    expect(parsePlace('z:z1', zones)).toBeNull()
    expect(parsePlace('nonsense', zones)).toBeNull()
  })
})

describe('placeValue', () => {
  it('prefers the ward and falls back to a legacy zone', () => {
    expect(placeValue('z1', '26743', zones)).toBe('w:26743')
    expect(placeValue('z2', null, zones)).toBe('z:z2')
  })
  it('is undefined when the remembered choice no longer exists', () => {
    expect(placeValue('z1', '99999', zones)).toBeUndefined()
    expect(placeValue('z1', null, zones)).toBeUndefined()
    expect(placeValue('gone', null, zones)).toBeUndefined()
    expect(placeValue(null, null, zones)).toBeUndefined()
  })
})

describe('placeLabel', () => {
  it('says Phường/Xã only when every zone has wards', () => {
    expect(placeLabel([zones[0]!])).toBe('Phường/Xã')
    expect(placeLabel(zones)).toBe('Khu vực giao')
    expect(placeLabel([])).toBe('Khu vực giao')
  })
})
```

Run: `npx vitest run --project unit tests/unit/app/delivery-place.test.ts`
Expected: FAIL.

- [ ] **Step 2: Viết `app/utils/delivery-place.ts`**

```ts
import { formatVnd } from '#shared/money'

export interface PlaceZone { id: string, name: string, feeVnd: number, wards: { code: string, name: string }[] }
export interface PlaceChoice { zoneId: string, wardCode: string | null }

const WARD = 'w:'
const ZONE = 'z:'

/** Mỗi phường là một mục; khu vực cũ chưa có phường hiện theo tên. */
export function placeItems(zones: PlaceZone[]): { label: string, value: string }[] {
  return zones.flatMap(zone => zone.wards.length > 0
    ? zone.wards.map(ward => ({ label: `${ward.name} · ${formatVnd(zone.feeVnd)}`, value: `${WARD}${ward.code}` }))
    : [{ label: `${zone.name} · ${formatVnd(zone.feeVnd)}`, value: `${ZONE}${zone.id}` }])
}

export function parsePlace(value: string | undefined, zones: PlaceZone[]): PlaceChoice | null {
  if (!value) return null
  if (value.startsWith(WARD)) {
    const code = value.slice(WARD.length)
    const zone = zones.find(item => item.wards.some(ward => ward.code === code))
    return zone ? { zoneId: zone.id, wardCode: code } : null
  }
  if (value.startsWith(ZONE)) {
    const id = value.slice(ZONE.length)
    const zone = zones.find(item => item.id === id && item.wards.length === 0)
    return zone ? { zoneId: zone.id, wardCode: null } : null
  }
  return null
}

export function placeValue(zoneId: string | null, wardCode: string | null, zones: PlaceZone[]): string | undefined {
  if (!zoneId) return undefined
  const zone = zones.find(item => item.id === zoneId)
  if (!zone) return undefined
  if (zone.wards.length === 0) return `${ZONE}${zone.id}`
  return wardCode && zone.wards.some(ward => ward.code === wardCode) ? `${WARD}${wardCode}` : undefined
}

export function placeLabel(zones: PlaceZone[]): 'Phường/Xã' | 'Khu vực giao' {
  return zones.length > 0 && zones.every(zone => zone.wards.length > 0) ? 'Phường/Xã' : 'Khu vực giao'
}
```

Run: `npx vitest run --project unit tests/unit/app/delivery-place.test.ts`
Expected: PASS.

- [ ] **Step 3: Test giỏ cũ và payload (sẽ fail)**

Thêm vào `tests/unit/app/cart-storage.test.ts` (dùng các import đang có trong file; xem đầu file để biết tên `parseStoredCart`, `emptyCart`, `updateForm`, `clearAfterSuccess`):

```ts
describe('deliveryWardCode', () => {
  it('reads a cart saved before the field existed as null (Review Focus #3)', () => {
    const legacy = JSON.stringify({ version: 1, lines: [], pendingIdempotencyKey: null, pendingFingerprint: null, fulfillmentType: 'DELIVERY', customer: { name: 'Lan', phone: '0912345678', address: 'x' }, deliveryZoneId: 'z1', note: '' })
    expect(parseStoredCart(legacy)).toMatchObject({ deliveryZoneId: 'z1', deliveryWardCode: null, fulfillmentType: 'DELIVERY' })
  })
  it('stores the ward with the form and keeps it after a successful order', () => {
    const cart = updateForm(emptyCart(), { deliveryZoneId: 'z1', deliveryWardCode: '26743' })
    expect(clearAfterSuccess(cart)).toMatchObject({ deliveryZoneId: 'z1', deliveryWardCode: '26743' })
  })
})
```

Thêm vào `tests/unit/app/checkout-body.test.ts`:

```ts
describe('deliveryWardCode', () => {
  const base = { lines: [], tableToken: null, paymentMethod: 'PAY_ON_RECEIPT' as const, deliveryFeeVnd: 15000 }
  const form = { customer: { name: 'Lan', phone: '0912345678', address: '12 Lê Lợi' }, deliveryZoneId: 'z1', deliveryWardCode: '26743', note: '' }
  it('is sent for delivery and left out for pickup', () => {
    expect(buildCheckoutPayload({ ...base, form, fulfillmentType: 'DELIVERY' })).toMatchObject({ deliveryZoneId: 'z1', deliveryWardCode: '26743' })
    expect(buildCheckoutPayload({ ...base, form, fulfillmentType: 'PICKUP' })).not.toHaveProperty('deliveryWardCode')
  })
  it('is left out when no ward was chosen', () => {
    expect(buildCheckoutPayload({ ...base, form: { ...form, deliveryWardCode: null }, fulfillmentType: 'DELIVERY' })).not.toHaveProperty('deliveryWardCode')
  })
})
```

Run: `npx vitest run --project unit tests/unit/app/cart-storage.test.ts tests/unit/app/checkout-body.test.ts`
Expected: FAIL (field chưa có).

- [ ] **Step 4: `app/utils/cart-storage.ts`, `useCart.ts`, `checkout-body.ts`**

`cart-storage.ts`:
- Trong `interface CartState`, sau `deliveryZoneId: string | null` thêm `deliveryWardCode: string | null`.
- `CartFormPatch`: đổi thành `Partial<Pick<CartState, 'fulfillmentType' | 'customer' | 'deliveryZoneId' | 'deliveryWardCode' | 'note'>>`.
- Trong `cartSchema`, sau `deliveryZoneId: z.string().max(64).nullable(),` thêm `deliveryWardCode: z.string().max(16).nullable().default(null),`.
- Trong `emptyCart()`, sau `deliveryZoneId: null,` thêm `deliveryWardCode: null,`.
- `clearAfterSuccess`: `return { ...emptyCart(), fulfillmentType: state.fulfillmentType, customer: state.customer, deliveryZoneId: state.deliveryZoneId, deliveryWardCode: state.deliveryWardCode }`.

`useCart.ts`: sau dòng `deliveryZoneId: computed(() => state.value.deliveryZoneId),` thêm `deliveryWardCode: computed(() => state.value.deliveryWardCode),`.

`checkout-body.ts`:
- `CheckoutForm`: sau `deliveryZoneId: string | null` thêm `deliveryWardCode?: string | null`.
- Sau dòng `...(isDelivery && form.deliveryZoneId ? { deliveryZoneId: form.deliveryZoneId } : {}),` thêm `...(isDelivery && form.deliveryWardCode ? { deliveryWardCode: form.deliveryWardCode } : {}),`.

Run: `npx vitest run --project unit tests/unit/app`
Expected: PASS. Test cũ nào so khớp `toEqual` toàn bộ trạng thái giỏ (ví dụ quanh dòng 173-179 của `cart-storage.test.ts`) mà đỏ chỉ vì khóa `deliveryWardCode: null` thì thêm khóa đó vào kỳ vọng.

- [ ] **Step 5: Kiểm API của `USelectMenu` trước khi viết `ZSearchSelect`**

```bash
grep -n "ignoreFilter\|searchInput\|valueKey\|searchTerm" node_modules/@nuxt/ui/dist/runtime/components/SelectMenu.vue.d.ts | head -20
```

Expected: thấy `ignoreFilter`, `searchInput`, `valueKey` trong props và `searchTerm` trong model. Nếu tên khác ở 4.12, điều chỉnh component bên dưới cho khớp, không đoán.

- [ ] **Step 6: Viết `app/components/z/SearchSelect.vue`**

```vue
<script setup lang="ts">
import { filterByQuery } from '#shared/text-search'

const model = defineModel<string | undefined>()

const props = withDefaults(defineProps<{
  items: Array<{ label: string, value: string }>
  placeholder?: string
  searchPlaceholder?: string
  size?: 'md' | 'lg'
}>(), { size: 'md', searchPlaceholder: 'Tìm…' })

const term = ref('')
const visible = computed(() => filterByQuery(props.items, term.value, item => item.label))

const ui = computed(() => ({
  base: [
    'w-full rounded-md bg-(--zeno-surface-inset) text-base text-default shadow-inset ring-0',
    'hover:bg-(--zeno-surface-inset-hover) dark:inset-ring dark:inset-ring-(--zeno-border)',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
    props.size === 'lg' ? 'min-h-[52px] ps-4 pe-10' : 'min-h-12 ps-3.5 pe-10',
  ].join(' '),
  value: 'text-base font-medium',
  trailingIcon: 'size-5 text-muted',
  content: 'bg-(--zeno-surface) ring-default',
  item: 'min-h-11 items-center text-base',
}))
</script>

<template>
  <USelectMenu
    v-model="model"
    v-model:search-term="term"
    :items="visible"
    value-key="value"
    ignore-filter
    :placeholder="placeholder"
    :search-input="{ placeholder: searchPlaceholder }"
    variant="none"
    size="lg"
    :ui="ui"
  />
</template>
```

- [ ] **Step 7: Sửa `app/components/order/CheckoutSheet.vue`**

Import: thêm dòng `import { parsePlace, placeItems, placeLabel, placeValue } from '~/utils/delivery-place'` (cạnh các import `~/utils/...`).

Kiểu `Zone` (dòng 11): `interface Zone { id: string, name: string, feeVnd: number, wards: { code: string, name: string }[] }`.

Form (dòng 33): `const form = reactive<CheckoutForm>({ customer: { name: '', phone: '', address: '' }, deliveryZoneId: null, deliveryWardCode: null, note: '' })`.

Thay hai computed `zone` và `zoneItems` (dòng 48-49) bằng:

```ts
const zone = computed(() => props.deliveryZones.find(item => item.id === form.deliveryZoneId) ?? null)
const placeOptions = computed(() => placeItems(props.deliveryZones))
const placeFieldLabel = computed(() => placeLabel(props.deliveryZones))
const placeModel = computed<string | undefined>({
  get: () => placeValue(form.deliveryZoneId, form.deliveryWardCode ?? null, props.deliveryZones),
  set: (value) => {
    const choice = parsePlace(value, props.deliveryZones)
    form.deliveryZoneId = choice?.zoneId ?? null
    form.deliveryWardCode = choice?.wardCode ?? null
  },
})
```

Trong `hydrateForm()`, thay khối từ `const remembered = ...` đến hết phép gán `form.deliveryZoneId = ...` bằng:

```ts
  const rememberedValue = placeValue(cart.deliveryZoneId.value, cart.deliveryWardCode.value, props.deliveryZones)
  const options = placeItems(props.deliveryZones)
  const choice = parsePlace(rememberedValue ?? (options.length === 1 ? options[0]!.value : undefined), props.deliveryZones)
  form.deliveryZoneId = choice?.zoneId ?? null
  form.deliveryWardCode = choice?.wardCode ?? null
```

Trong `watch(form, ...)`: `cart.updateForm({ customer: { ...form.customer }, deliveryZoneId: form.deliveryZoneId, deliveryWardCode: form.deliveryWardCode ?? null, note: form.note })`.

`const FORM_FIELDS = ['customer', 'deliveryZoneId', 'deliveryWardCode', 'tableToken', 'note']`.

Template: thay khối `ZFormField label="Khu vực giao"` (dòng 328-337) bằng:

```vue
            <ZFormField :label="placeFieldLabel" name="deliveryZoneId">
              <ZSearchSelect
                v-model="placeModel"
                :aria-label="placeFieldLabel"
                size="lg"
                :placeholder="`Chọn ${placeFieldLabel === 'Phường/Xã' ? 'Phường/Xã' : 'khu vực'}`"
                search-placeholder="Tìm theo tên…"
                :items="placeOptions"
              />
            </ZFormField>
```

Giữ nguyên dòng tóm tắt phí (`zone ? formatVnd(deliveryFeeVnd) : 'Chọn khu vực'`).

- [ ] **Step 8: Cập nhật mock giỏ trong test nuxt**

`tests/nuxt/app/checkout-payment.test.ts` dòng 16: thêm `deliveryWardCode: ref(null),` cạnh `deliveryZoneId: ref(null),` (nếu thiếu, `hydrateForm` đọc `undefined.value` và test vỡ).

- [ ] **Step 9: Chạy test và kiểm tay trên trình duyệt**

Run: `npm run test:unit && npm run test:nuxt`
Expected: PASS.

Kiểm tay (dev server đang chạy ở http://localhost:3000, cần DB đã migrate ở Task 3 Step 6): mở `/s/<slug>`, bật Giao hàng, tạo khu vực không phường (đã có) và kiểm tra: ô "Khu vực giao" hiện như cũ, gõ không dấu tìm được, đặt đơn thành công. Đợi Task 7 để tạo khu vực có phường rồi kiểm lại phần "Phường/Xã". Chạy e2e giao hàng hiện có nếu môi trường cho phép: `npx playwright test tests/e2e --grep -i "giao|delivery"` (combobox `Khu vực giao` phải vẫn tìm được vì khu vực cũ giữ nhãn cũ).

- [ ] **Step 10: Commit**

```bash
git add app/utils/delivery-place.ts app/components/z/SearchSelect.vue app/utils/cart-storage.ts app/composables/useCart.ts app/utils/checkout-body.ts app/components/order/CheckoutSheet.vue tests/unit/app/delivery-place.test.ts tests/unit/app/cart-storage.test.ts tests/unit/app/checkout-body.test.ts tests/nuxt/app/checkout-payment.test.ts
git commit -m "feat(checkout): pick delivery ward with searchable select"
```

---

### Task 7: Chủ quán chọn Phường/Xã

**Files:**
- Create: `app/components/settings/WardPicker.vue`
- Modify (viết lại toàn file): `app/components/settings/FulfillmentTab.vue`
- Test: `tests/nuxt/app/ward-picker.test.ts`, `tests/nuxt/app/fulfillment-tab.test.ts`

**Interfaces:**
- Consumes: `listProvinces`, `listWards`, `findWard` (Task 1); `filterByQuery`; `autoZoneName` (Task 2); `MAX_WARDS_PER_ZONE`; `DeliveryZoneDTO.wards` (Task 4).
- Produces: `<SettingsWardPicker v-model="string[]" :taken-by="Record<string, string>" :initial-province? />` (`takenBy`: mã phường → tên khu vực khác đang giữ).

- [ ] **Step 1: Viết test `WardPicker` (sẽ fail)**

`tests/nuxt/app/ward-picker.test.ts`:

```ts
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
```

Run: `npx vitest run --project nuxt tests/nuxt/app/ward-picker.test.ts`
Expected: FAIL.

- [ ] **Step 2: Viết `app/components/settings/WardPicker.vue`**

```vue
<script setup lang="ts">
import { MAX_WARDS_PER_ZONE } from '#shared/schemas/fulfillment'
import { filterByQuery } from '#shared/text-search'
import { findWard, listProvinces, listWards } from '#shared/vn-admin'

const props = defineProps<{ takenBy: Record<string, string>, initialProvince?: string }>()
const selected = defineModel<string[]>({ required: true })

const PROVINCE_KEY = 'zeno-ward-province'
const provinces = listProvinces()
const firstSelectedProvince = selected.value[0] ? findWard(selected.value[0])?.provinceCode : undefined
const province = ref(props.initialProvince ?? firstSelectedProvince ?? provinces[0]!.code)
const query = ref('')

// Đọc ở onMounted để SSR và client render giống nhau.
onMounted(() => {
  if (props.initialProvince || firstSelectedProvince) return
  const remembered = localStorage.getItem(PROVINCE_KEY)
  if (remembered && provinces.some(item => item.code === remembered)) province.value = remembered
})
watch(province, (code) => {
  try { localStorage.setItem(PROVINCE_KEY, code) }
  catch { /* private mode */ }
})

const wards = computed(() => filterByQuery(listWards(province.value), query.value, ward => ward.name))
const chips = computed(() => selected.value.map(code => ({ code, name: findWard(code)?.name ?? code })))

function toggle(code: string) {
  selected.value = selected.value.includes(code) ? selected.value.filter(item => item !== code) : [...selected.value, code]
}

function isDisabled(code: string): boolean {
  if (selected.value.includes(code)) return false
  return !!props.takenBy[code] || selected.value.length >= MAX_WARDS_PER_ZONE
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <select
      v-model="province"
      aria-label="Tỉnh/Thành phố"
      class="min-h-12 w-full rounded-md bg-(--zeno-surface-inset) px-3.5 text-base text-default shadow-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <option v-for="item in provinces" :key="item.code" :value="item.code">
        {{ item.name }}
      </option>
    </select>

    <ZInput v-model="query" type="search" icon="i-lucide-search" aria-label="Tìm phường/xã" placeholder="Tìm phường/xã" autocomplete="off" />

    <ul v-if="chips.length > 0" class="flex flex-wrap gap-2" aria-label="Phường/xã đã chọn">
      <li v-for="chip in chips" :key="chip.code">
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-1 rounded-md bg-(--zeno-surface-inset) px-3 text-sm text-default"
          :aria-label="`Bỏ ${chip.name}`"
          @click="toggle(chip.code)"
        >
          {{ chip.name }}
          <UIcon name="i-lucide-x" class="size-4" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <p class="text-sm text-muted">
      Đã chọn {{ selected.length }}/{{ MAX_WARDS_PER_ZONE }} phường/xã
    </p>

    <ul class="max-h-72 overflow-y-auto rounded-md ring-1 ring-default" aria-label="Danh sách phường/xã">
      <li v-for="ward in wards" :key="ward.code">
        <label class="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1" :class="{ 'opacity-60': isDisabled(ward.code) }">
          <input
            type="checkbox"
            class="size-5 accent-(--ui-primary)"
            :checked="selected.includes(ward.code)"
            :disabled="isDisabled(ward.code)"
            @change="toggle(ward.code)"
          >
          <span class="text-sm text-default">{{ ward.name }}</span>
          <span v-if="takenBy[ward.code]" class="text-xs text-muted">đã thuộc “{{ takenBy[ward.code] }}”</span>
        </label>
      </li>
      <li v-if="wards.length === 0" class="px-3 py-3 text-sm text-muted">
        Không tìm thấy phường/xã phù hợp.
      </li>
    </ul>
  </div>
</template>
```

Run: `npx vitest run --project nuxt tests/nuxt/app/ward-picker.test.ts`
Expected: PASS (5 test). Nếu `renderSuspended` không phát `update:modelValue` khi prop truyền cứng, truyền thêm `'onUpdate:modelValue': () => {}` để biến thành controlled.

- [ ] **Step 3: Test `FulfillmentTab` (sẽ fail)**

Trong `tests/nuxt/app/fulfillment-tab.test.ts`:

(a) Đổi helper `zone` để luôn có `wards`:

```ts
const zone = (overrides = {}) => ({ id: 'z1', name: 'Quận 1', feeVnd: 15000, active: true, position: 0, wards: [], ...overrides })
```

(b) Trong `beforeEach`, thêm `localStorage.clear()` ở dòng đầu.

(c) Thêm test (trong `describe('SettingsFulfillmentTab', ...)`):

```ts
  it('adds a zone from chosen wards with a shared fee and no typed name', async () => {
    localStorage.setItem('zeno-ward-province', '79')
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'POST'
      ? zone({ name: 'Phường Bến Thành', wards: [{ code: '26743', name: 'Phường Bến Thành' }] })
      : url.endsWith('/delivery-zones') ? { zones: [] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(await screen.findByRole('checkbox', { name: /Phường Bến Thành/ }))
    await fireEvent.update(screen.getByLabelText('Phí giao (đ)'), '15k')
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones', { method: 'POST', body: { feeVnd: 15000, wardCodes: ['26743'] } }))
  })

  it('asks for a name or a ward before adding', async () => {
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.update(screen.getByLabelText('Phí giao (đ)'), '15k')
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực' }))
    expect(await screen.findByText('Nhập tên khu vực hoặc chọn phường/xã')).toBeTruthy()
    expect(api).not.toHaveBeenCalledWith('/api/stores/s1/delivery-zones', expect.objectContaining({ method: 'POST' }))
  })

  it('shows how many wards a zone covers and offers wards for legacy zones', async () => {
    api.mockImplementation(async (url: string) => (url.endsWith('/delivery-zones')
      ? { zones: [zone({ id: 'z1', name: 'Trung tâm', wards: [{ code: '26743', name: 'Phường Bến Thành' }] }), zone({ id: 'z2', name: 'Cũ', position: 1 })] }
      : {}))
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    expect(await screen.findByText(/1 phường\/xã/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sửa phường/xã' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Chọn phường/xã' })).toBeTruthy()
  })

  it('saves edited wards and regenerates an auto-generated name', async () => {
    const auto = zone({ id: 'z1', name: 'Phường Bến Thành', wards: [{ code: '26743', name: 'Phường Bến Thành' }] })
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'PATCH'
      ? zone({ id: 'z1', name: 'Phường Bến Thành, Phường Sài Gòn', wards: [{ code: '26743', name: 'Phường Bến Thành' }, { code: '26740', name: 'Phường Sài Gòn' }] })
      : url.endsWith('/delivery-zones') ? { zones: [auto] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(await screen.findByRole('button', { name: 'Sửa phường/xã' }))
    await fireEvent.click(screen.getByRole('checkbox', { name: /Phường Sài Gòn/ }))
    await fireEvent.click(screen.getByRole('button', { name: 'Lưu phường/xã' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones/z1', {
      method: 'PATCH',
      body: { wardCodes: ['26743', '26740'], name: 'Phường Bến Thành, Phường Sài Gòn' },
    }))
  })

  it('keeps a custom name when wards change', async () => {
    const custom = zone({ id: 'z1', name: 'Trung tâm', wards: [{ code: '26743', name: 'Phường Bến Thành' }] })
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'PATCH' ? custom : url.endsWith('/delivery-zones') ? { zones: [custom] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(await screen.findByRole('button', { name: 'Sửa phường/xã' }))
    await fireEvent.click(screen.getByRole('checkbox', { name: /Phường Sài Gòn/ }))
    await fireEvent.click(screen.getByRole('button', { name: 'Lưu phường/xã' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones/z1', { method: 'PATCH', body: { wardCodes: ['26743', '26740'] } }))
  })
```

Run: `npx vitest run --project nuxt tests/nuxt/app/fulfillment-tab.test.ts`
Expected: FAIL (các test mới); các test cũ cần vẫn đúng sau bước viết lại.

- [ ] **Step 4: Viết lại `app/components/settings/FulfillmentTab.vue`**

Thay toàn bộ file bằng:

```vue
<script setup lang="ts">
import { formatVnd, parseVndInput } from '#shared/money'
import { vndSchema } from '#shared/schemas/common'
import type { DeliveryZoneDTO } from '#shared/types/catalog'
import type { StoreDetail } from '#shared/types/identity'
import { findWard } from '#shared/vn-admin'
import { autoZoneName } from '#shared/zone-name'

type ModeKey = 'dineInEnabled' | 'pickupEnabled' | 'deliveryEnabled'

const props = defineProps<{ store: StoreDetail }>()
const emit = defineEmits<{ changed: [] }>()

const api = useApi()
const toast = useToast()

const modes = reactive<Record<ModeKey, boolean>>({
  dineInEnabled: props.store.dineInEnabled,
  pickupEnabled: props.store.pickupEnabled,
  deliveryEnabled: props.store.deliveryEnabled,
})
// The parent keys this component by store.id. Background refreshes for this
// store can be older than a pending toggle; they must not overwrite its draft.
const savingMode = ref(false)

const modeRows: { key: ModeKey, label: string, description: string }[] = [
  { key: 'dineInEnabled', label: 'Tại bàn', description: 'Khách quét QR trên bàn để gọi món.' },
  { key: 'pickupEnabled', label: 'Mang đi', description: 'Khách đặt trước rồi tới quán lấy.' },
  { key: 'deliveryEnabled', label: 'Giao hàng', description: 'Giao theo khu vực và phí bạn đặt bên dưới.' },
]

const zones = ref<DeliveryZoneDTO[]>([])
const zonesStatus = ref<'pending' | 'success' | 'error'>('pending')
const drafts = reactive<Record<string, { name: string, fee: string }>>({})
const newZone = reactive({ name: '', fee: '', wardCodes: [] as string[] })
const zoneErrors = reactive({ name: '', fee: '' })
const addingZone = ref(false)
const savingZoneId = ref<string | null>(null)
const editingWardsId = ref<string | null>(null)
const wardDraft = ref<string[]>([])
const savingWards = ref(false)

const zonesUrl = computed(() => `/api/stores/${props.store.id}/delivery-zones`)
const hasActiveZone = computed(() => zones.value.some(zone => zone.active))

function syncDraft(zone: DeliveryZoneDTO) {
  drafts[zone.id] = { name: zone.name, fee: String(zone.feeVnd) }
}

function replaceZone(zone: DeliveryZoneDTO) {
  zones.value = zones.value.map(item => (item.id === zone.id ? zone : item))
  syncDraft(zone)
}

// Phường đang thuộc khu vực khác (trừ khu vực đang sửa) → tên khu vực giữ nó.
function wardsTakenBy(excludeZoneId?: string): Record<string, string> {
  const taken: Record<string, string> = {}
  for (const zone of zones.value) {
    if (zone.id === excludeZoneId) continue
    for (const ward of zone.wards) taken[ward.code] = zone.name
  }
  return taken
}

function wardSummary(zone: DeliveryZoneDTO): string {
  return zone.wards.slice(0, 3).map(ward => ward.name).join(', ') + (zone.wards.length > 3 ? '…' : '')
}

async function loadZones() {
  zonesStatus.value = 'pending'
  try {
    const result = await api<{ zones: DeliveryZoneDTO[] }>(zonesUrl.value)
    zones.value = result.zones
    result.zones.forEach(syncDraft)
    zonesStatus.value = 'success'
  }
  catch {
    zonesStatus.value = 'error'
  }
}
loadZones()

async function setMode(key: ModeKey, value: boolean) {
  if (savingMode.value) return
  savingMode.value = true
  const previous = modes[key]
  modes[key] = value
  try {
    await api(`/api/stores/${props.store.id}/fulfillment`, { method: 'PATCH', body: { [key]: value } })
    emit('changed')
  }
  catch (err) {
    modes[key] = previous
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally { savingMode.value = false }
}

async function addZone() {
  if (addingZone.value) return
  const fee = parseVndInput(newZone.fee)
  const name = newZone.name.trim()
  zoneErrors.name = name || newZone.wardCodes.length > 0 ? '' : 'Nhập tên khu vực hoặc chọn phường/xã'
  zoneErrors.fee = fee !== null && vndSchema.safeParse(fee).success ? '' : 'Nhập phí giao hợp lệ, ví dụ 15k (nhập 0 nếu miễn phí)'
  if (zoneErrors.name || zoneErrors.fee || fee === null) return
  addingZone.value = true
  try {
    const created = await api<DeliveryZoneDTO>(zonesUrl.value, {
      method: 'POST',
      body: { feeVnd: fee, ...(name ? { name } : {}), ...(newZone.wardCodes.length > 0 ? { wardCodes: newZone.wardCodes } : {}) },
    })
    zones.value = [...zones.value, created]
    syncDraft(created)
    newZone.name = ''
    newZone.fee = ''
    newZone.wardCodes = []
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    addingZone.value = false
  }
}

function zoneDirty(zone: DeliveryZoneDTO): boolean {
  const draft = drafts[zone.id]
  return !!draft && (draft.name.trim() !== zone.name || parseVndInput(draft.fee) !== zone.feeVnd)
}

async function saveZone(zone: DeliveryZoneDTO) {
  const draft = drafts[zone.id]
  const fee = draft ? parseVndInput(draft.fee) : null
  if (!draft || !draft.name.trim() || fee === null || !vndSchema.safeParse(fee).success) {
    toast.add({ color: 'error', title: 'Kiểm tra lại tên và phí giao của khu vực' })
    return
  }
  savingZoneId.value = zone.id
  try {
    replaceZone(await api<DeliveryZoneDTO>(`${zonesUrl.value}/${zone.id}`, { method: 'PATCH', body: { name: draft.name.trim(), feeVnd: fee } }))
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    savingZoneId.value = null
  }
}

function startEditWards(zone: DeliveryZoneDTO) {
  editingWardsId.value = zone.id
  wardDraft.value = zone.wards.map(ward => ward.code)
}

async function saveWards(zone: DeliveryZoneDTO) {
  const codes = wardDraft.value
  // Chỉ đổi tên khi tên hiện tại đúng là tên tự sinh từ tập phường cũ; tên owner tự đặt được giữ nguyên.
  const wasAuto = zone.wards.length > 0 && zone.name === autoZoneName(zone.wards)
  const body: { wardCodes: string[], name?: string } = { wardCodes: codes }
  if (wasAuto && codes.length > 0) body.name = autoZoneName(codes.map(code => ({ name: findWard(code)?.name ?? code })))
  savingWards.value = true
  try {
    replaceZone(await api<DeliveryZoneDTO>(`${zonesUrl.value}/${zone.id}`, { method: 'PATCH', body }))
    editingWardsId.value = null
  }
  catch (err) {
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
  finally {
    savingWards.value = false
  }
}

async function setZoneActive(zone: DeliveryZoneDTO, active: boolean) {
  zones.value = zones.value.map(item => (item.id === zone.id ? { ...item, active } : item))
  try {
    await api(`${zonesUrl.value}/${zone.id}`, { method: 'PATCH', body: { active } })
  }
  catch (err) {
    zones.value = zones.value.map(item => (item.id === zone.id ? zone : item))
    toast.add({ color: 'error', title: extractApiError(err).message })
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ZCard title="Hình thức nhận món" description="Gạt là lưu ngay. Cần bật ít nhất một hình thức." padding="lg">
      <div class="flex flex-col gap-2">
        <ZSwitch
          v-for="row in modeRows"
          :key="row.key"
          :model-value="modes[row.key]"
          :label="row.label"
          :description="row.description"
          :disabled="savingMode"
          @update:model-value="setMode(row.key, $event)"
        />
      </div>
    </ZCard>

    <ZCard title="Khu vực giao hàng" description="Chọn các Phường/Xã quán giao tới và đặt một mức phí chung cho nhóm đó. Khách chọn Phường/Xã của mình, phí giao được cộng vào đơn, rồi nhập địa chỉ cụ thể." padding="lg">
      <div class="flex flex-col gap-4">
        <ul class="flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
          <li>Mỗi Phường/Xã chỉ thuộc một khu vực. Muốn phí khác nhau thì tạo nhiều khu vực.</li>
          <li>Chỉ khu vực đang bật “Đang giao” mới hiện cho khách. Nhập phí 0 nếu miễn phí.</li>
          <li>Khu vực cũ chưa chọn Phường/Xã vẫn dùng được; bấm “Chọn phường/xã” để cập nhật.</li>
        </ul>

        <ZAlert v-if="!modes.deliveryEnabled" color="info" title="Giao hàng đang tắt — khu vực chỉ áp dụng khi bạn bật Giao hàng ở trên." />

        <ZAlert v-if="modes.deliveryEnabled && zonesStatus === 'success' && !hasActiveZone" color="warning" title="Chưa có khu vực giao đang bật — khách chưa chọn được Giao hàng." />

        <ZAlert v-if="zonesStatus === 'error'" color="error" title="Không tải được khu vực giao">
          <template #actions>
            <ZButton variant="secondary" size="sm" icon="i-lucide-refresh-cw" @click="loadZones()">
              Thử lại
            </ZButton>
          </template>
        </ZAlert>

        <ul v-if="zones.length > 0" class="flex flex-col gap-3">
          <li v-for="zone in zones" :key="zone.id" class="flex flex-col gap-3 rounded-md p-3 ring-1 ring-default">
            <div class="flex items-center gap-2">
              <ZInput v-if="drafts[zone.id]" v-model="drafts[zone.id]!.name" aria-label="Sửa tên khu vực" autocomplete="off" class="flex-1" />
              <ZInput v-if="drafts[zone.id]" v-model="drafts[zone.id]!.fee" aria-label="Sửa phí giao" inputmode="numeric" autocomplete="off" class="w-28" />
            </div>

            <div class="flex flex-col gap-2">
              <p class="text-sm text-muted">
                {{ zone.wards.length > 0 ? `${zone.wards.length} phường/xã: ${wardSummary(zone)}` : 'Chưa chọn phường/xã — khách chọn theo tên khu vực.' }}
              </p>
              <ZButton v-if="editingWardsId !== zone.id" variant="secondary" size="sm" icon="i-lucide-map-pin" class="self-start" @click="startEditWards(zone)">
                {{ zone.wards.length > 0 ? 'Sửa phường/xã' : 'Chọn phường/xã' }}
              </ZButton>
              <template v-else>
                <SettingsWardPicker v-model="wardDraft" :taken-by="wardsTakenBy(zone.id)" />
                <div class="flex gap-2">
                  <ZButton size="sm" :loading="savingWards" @click="saveWards(zone)">
                    Lưu phường/xã
                  </ZButton>
                  <ZButton variant="secondary" size="sm" @click="editingWardsId = null">
                    Huỷ
                  </ZButton>
                </div>
              </template>
            </div>

            <div class="flex items-center justify-between gap-2">
              <ZSwitch :model-value="zone.active" label="Đang giao" @update:model-value="setZoneActive(zone, $event)" />
              <ZButton v-if="zoneDirty(zone)" size="sm" :loading="savingZoneId === zone.id" @click="saveZone(zone)">
                Lưu
              </ZButton>
              <span v-else class="font-mono text-sm text-muted">{{ formatVnd(zone.feeVnd) }}</span>
            </div>
          </li>
        </ul>

        <form class="flex flex-col gap-3" novalidate @submit.prevent="addZone">
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-1 text-sm font-medium text-default">
              Phường/Xã giao tới
            </legend>
            <SettingsWardPicker v-model="newZone.wardCodes" :taken-by="wardsTakenBy()" />
          </fieldset>
          <ZFormField label="Tên khu vực" hint="Bỏ trống để tự đặt theo phường/xã đã chọn" :error="zoneErrors.name">
            <ZInput v-model="newZone.name" placeholder="Ví dụ: Trung tâm" autocomplete="off" />
          </ZFormField>
          <ZFormField label="Phí giao (đ)" :error="zoneErrors.fee">
            <ZInput v-model="newZone.fee" inputmode="numeric" placeholder="15k" autocomplete="off" />
          </ZFormField>
          <ZButton type="submit" variant="secondary" icon="i-lucide-plus" :loading="addingZone">
            Thêm khu vực
          </ZButton>
        </form>
      </div>
    </ZCard>
  </div>
</template>
```

- [ ] **Step 5: Chạy test và kiểm tay**

Run: `npx vitest run --project nuxt tests/nuxt/app/ward-picker.test.ts tests/nuxt/app/fulfillment-tab.test.ts`
Expected: PASS, gồm các test cũ (`adds a zone from a short fee like 15k` vẫn gửi `{ name: 'Quận 1', feeVnd: 15000 }`).

Kiểm tay trên http://localhost:3000/app/settings?tab=fulfillment: tạo khu vực bằng vài phường (tỉnh nhớ lại sau khi tải trang), thử chọn phường đã thuộc khu vực khác (bị vô hiệu), sửa phường của khu vực, chuyển khu vực cũ sang phường. Sau đó mở `/s/<slug>`, chọn Giao hàng: ô nhãn "Phường/Xã", tìm không dấu, phí hiện đúng, đặt đơn thành công. Chụp ảnh màn hình ở 360px.

- [ ] **Step 6: Commit**

```bash
git add app/components/settings/WardPicker.vue app/components/settings/FulfillmentTab.vue tests/nuxt/app/ward-picker.test.ts tests/nuxt/app/fulfillment-tab.test.ts
git commit -m "feat(settings): choose delivery wards for each zone"
```

---

### Task 8: Hiển thị tên phường và kiểm tra toàn bộ

**Files:**
- Modify: `app/utils/order-labels.ts`
- Modify: `shared/types/orders.ts`, `server/services/ordering/board.ts`, `app/components/app/OrderDetailSlideover.vue`
- Modify: `tests/nuxt/app/payment-tracking.test.ts`
- Test: `tests/unit/app/order-labels.test.ts`, `tests/integration/order-board.test.ts`

**Interfaces:**
- Consumes: `orders.deliveryWardName/deliveryZoneName` (Task 3), `PublicOrderView.deliveryWardName` (Task 5).
- Produces: `fulfillmentSummary(view)` nhận thêm `deliveryWardName?`; `BoardOrder.deliveryZoneName`, `BoardOrder.deliveryWardName`.

- [ ] **Step 1: Viết test (sẽ fail)**

`tests/unit/app/order-labels.test.ts`: trong `describe('fulfillmentSummary', ...)` thêm:

```ts
    expect(fulfillmentSummary({ fulfillmentType: 'DELIVERY', tableLabel: null, deliveryZoneName: 'Trung tâm', deliveryWardName: 'Phường Bến Thành' })).toBe('Giao hàng · Phường Bến Thành')
    expect(fulfillmentSummary({ fulfillmentType: 'DELIVERY', tableLabel: null, deliveryZoneName: 'Quận 1', deliveryWardName: null })).toBe('Giao hàng · Quận 1')
```

`tests/integration/order-board.test.ts`: trong `describe('listBoard card data', ...)` thêm:

```ts
  it('carries the delivery zone and ward snapshot', async () => {
    const a = await createTenant('ward')
    await createOrderRow(a.store, { fulfillmentType: 'DELIVERY', deliveryZoneName: 'Trung tâm', deliveryWardName: 'Phường Bến Thành', addressSnapshot: '12 Lê Lợi' })
    const [card] = (await listBoard(getDb(), ctxOf(a), { tab: 'new' })).orders
    expect(card).toMatchObject({ deliveryZoneName: 'Trung tâm', deliveryWardName: 'Phường Bến Thành', address: '12 Lê Lợi' })
  })
```

Run: `npx vitest run --project unit tests/unit/app/order-labels.test.ts` và `npx vitest run --project integration tests/integration/order-board.test.ts`
Expected: FAIL.

- [ ] **Step 2: Nhãn và kiểu**

`app/utils/order-labels.ts`: thay hàm `fulfillmentSummary`:

```ts
export function fulfillmentSummary(
  view: Pick<PublicOrderView, 'fulfillmentType' | 'tableLabel' | 'deliveryZoneName'> & { deliveryWardName?: string | null },
): string {
  if (view.fulfillmentType === 'DINE_IN') return view.tableLabel ?? 'Tại bàn'
  if (view.fulfillmentType === 'PICKUP') return 'Mang đi'
  const place = view.deliveryWardName ?? view.deliveryZoneName
  return place ? `Giao hàng · ${place}` : 'Giao hàng'
}
```

`shared/types/orders.ts`: trong `interface BoardOrder`, sau `address: string | null` thêm:

```ts
  deliveryZoneName: string | null
  deliveryWardName: string | null
```

`server/services/ordering/board.ts`: trong `toBoardOrder`, sau dòng `address: ...,` thêm:

```ts
    deliveryZoneName: row.deliveryZoneName,
    deliveryWardName: row.deliveryWardName,
```

`app/components/app/OrderDetailSlideover.vue`: thay dòng `<p v-if="order.address" class="text-sm text-default">{{ order.address }}</p>` (dòng 148) bằng:

```vue
          <p v-if="order.deliveryWardName || order.deliveryZoneName" class="text-sm font-medium text-default">
            {{ order.deliveryWardName ?? order.deliveryZoneName }}
          </p>
          <p v-if="order.address" class="text-sm text-default">{{ order.address }}</p>
```

Và điều kiện `<section v-if="order.customerName || order.customerPhone || order.address || order.notes" ...>` thêm `|| order.deliveryWardName || order.deliveryZoneName`.

Nếu `getOrderDetail` hoặc nơi khác dựng `BoardOrder` thủ công, thêm hai khóa mới cho khớp kiểu (typecheck sẽ chỉ ra).

`tests/nuxt/app/payment-tracking.test.ts` dòng 13: thêm `deliveryWardName: null,` sau `deliveryZoneName: null,`.

- [ ] **Step 3: Chạy test**

Run: `npx vitest run --project unit tests/unit/app/order-labels.test.ts` và `npx vitest run --project integration tests/integration/order-board.test.ts`
Expected: PASS.

- [ ] **Step 4: Kiểm tra toàn bộ**

```bash
npm run lint
npm run typecheck
npm run test
npm run test:integration
npm run db:check
```

Expected: cả năm lệnh xanh. Sửa mọi lỗi lint/typecheck do thay đổi này (ví dụ chỗ dựng `PublicOrderView`/`BoardOrder` thiếu khóa mới). Lỗi có sẵn từ trước (ghi ở Preflight Step 2) không thuộc phạm vi.

- [ ] **Step 5: Kiểm tay cuối**

Quy trình đầu-cuối trên dev server: chủ quán tạo khu vực bằng phường → bật Giao hàng → khách chọn phường, đặt đơn → trang theo dõi đơn hiện "Giao hàng · <tên phường>" → thẻ đơn ở `/app/orders` hiện tên phường + địa chỉ. Kiểm thêm: xóa phường khỏi khu vực khi khách đang mở giỏ rồi đặt → thông báo "Khu vực giao hàng không còn được hỗ trợ", giỏ giữ nguyên.

- [ ] **Step 6: Commit**

```bash
git add app/utils/order-labels.ts shared/types/orders.ts server/services/ordering/board.ts app/components/app/OrderDetailSlideover.vue tests/nuxt/app/payment-tracking.test.ts tests/unit/app/order-labels.test.ts tests/integration/order-board.test.ts
git commit -m "feat(orders): show delivery ward on order views"
```

---

## Self-Review

**Spec coverage**
- Dữ liệu hành chính (snapshot tĩnh, 2 cấp, kiểm giấy phép/đối chiếu): Task 1.
- Mô hình dữ liệu (`delivery_zone_wards`, unique, `ward_name` snapshot, cột trên `orders`, migration `0010`): Task 3.
- API owner (`wardCodes`, 409, tên tự sinh, `wards` trong DTO, 400 mã sai): Task 2, 4.
- API công khai trả phường: Task 5. Checkout `deliveryWardCode`, `INVALID_ZONE`, lưu bản chụp: Task 5.
- UI chủ quán (tỉnh nhớ lại, chọn nhiều, tìm không dấu, vô hiệu phường bị chiếm, tên tùy chọn, zone cũ có nút chuyển): Task 7.
- UI khách (Phường/Xã tìm kiếm, phí tự ra, zone cũ như mục riêng, giỏ cũ tương thích, hiển thị tên phường): Task 6, 8.
- Tương thích ngược / lỗi (không backfill, đơn giữ bản chụp, phường bị xóa → INVALID_ZONE, lỗi tải dữ liệu): Task 4–7. Lỗi "mạng khi tải dữ liệu tỉnh" của spec không còn áp dụng vì dữ liệu nằm trong bundle owner (không tải qua mạng); đã thể hiện ở spec đã sửa.
- Rủi ro kích thước danh sách: dùng `max-h-72` cuộn + tìm kiếm; kiểm 360px ở Task 7 Step 5.

**Sai khác so với spec đã được duyệt:** spec ghi "tách file theo tỉnh"; plan dùng một file `wards.json` vì server cần toàn bộ dữ liệu để kiểm mã. Spec đã được sửa tương ứng.

**Placeholder scan:** không còn TBD/TODO; mọi bước mã đều có nội dung. Các chỗ "xem file để dùng đúng tên helper" (Task 5 Step 1b, Task 6 Step 3) trỏ rõ file cần đọc vì tên helper test hiện có không nằm trong ngữ cảnh plan.

**Type consistency:** `ZoneWardDTO`, `DeliveryZoneDTO.wards`, `PlaceZone.wards`, `CheckoutInput.deliveryWardCode`, `CartState.deliveryWardCode`, `BoardOrder.deliveryWardName`, `PublicOrderView.deliveryWardName` dùng đồng nhất; `autoZoneName`/`sortWards` định nghĩa ở Task 2 và dùng ở Task 4, 5, 7; `addZoneWards` định nghĩa ở Task 3 và dùng ở Task 5; `WARD_TAKEN` thêm ở Task 2 và dùng ở Task 4.

**Review Focus:** sáu dòng đều có test ở task chủ (1: T5, 2: T4, 3: T6, 4: T5, 5: T1/T7, 6: T5).
