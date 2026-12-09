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
