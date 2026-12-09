// Nạp bản chụp dữ liệu hành chính 2 cấp (sau sáp nhập 07/2025). Chạy tay: npm run data:vn-admin
// Nguồn không công bố giấy phép; đây là mã/tên đơn vị hành chính công khai. Chưa đối chiếu từng mã với danh mục của Tổng cục Thống kê. Mã đã bỏ số 0 đầu.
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
