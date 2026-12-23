import type { KitchenDensity } from '~/utils/kitchen'

const DENSITY_KEY = 'zeno:kitchen-density'

/** Kiểu phiếu của màn bếp trên máy này (Gọn / Đầy đủ). Lưu trong localStorage: mỗi máy một lựa chọn, mặc định đầy đủ. */
export function useKitchenDensity() {
  const density = useState<KitchenDensity>('kitchen-density', () => 'full')
  onMounted(() => {
    try { density.value = localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'full' }
    catch { /* Không đọc được bộ nhớ máy: giữ kiểu đầy đủ. */ }
  })
  const compact = computed(() => density.value === 'compact')
  function toggleDensity() {
    density.value = compact.value ? 'full' : 'compact'
    try { localStorage.setItem(DENSITY_KEY, density.value) }
    catch { /* Giữ lựa chọn cho lần mở này. */ }
  }
  return { density, compact, toggleDensity }
}
