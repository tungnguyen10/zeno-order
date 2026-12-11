import type { ProductDTO } from '#shared/types/catalog'

/** Danh sách món đang bán của quán và nút "hết món / còn món" cho nhân viên. */
export function useProductAvailability(storeId: Ref<string | null>) {
  const api = useApi()
  const toast = useToast()
  const products = ref<ProductDTO[]>([])
  const loading = ref(false)
  const loadError = ref<string | null>(null)
  const pendingIds = ref<Set<string>>(new Set())
  let generation = 0

  async function load() {
    const id = storeId.value
    const mine = ++generation
    loadError.value = null
    if (!id) {
      products.value = []
      return
    }
    loading.value = true
    try {
      const res = await api<{ products: ProductDTO[] }>(`/api/stores/${id}/products`)
      if (mine !== generation || id !== storeId.value) return
      products.value = res.products.filter(product => product.active)
    }
    catch (err) {
      if (mine === generation) loadError.value = extractApiError(err).message
    }
    finally {
      if (mine === generation) loading.value = false
    }
  }

  function setPending(id: string, on: boolean) {
    const next = new Set(pendingIds.value)
    if (on) next.add(id)
    else next.delete(id)
    pendingIds.value = next
  }

  const patch = (id: string, isAvailable: boolean) => {
    products.value = products.value.map(item => (item.id === id ? { ...item, isAvailable } : item))
  }

  async function toggle(product: ProductDTO, isAvailable: boolean = !product.isAvailable) {
    const id = storeId.value
    if (!id || pendingIds.value.has(product.id)) return
    const previous = product.isAvailable
    setPending(product.id, true)
    patch(product.id, isAvailable)
    try {
      await api(`/api/stores/${id}/products/${product.id}/availability`, { method: 'PATCH', body: { isAvailable } })
    }
    catch (err) {
      if (id === storeId.value) {
        patch(product.id, previous)
        toast.add({ color: 'error', title: `Chưa đổi được "${product.name}"`, description: extractApiError(err).message })
      }
    }
    finally {
      setPending(product.id, false)
    }
  }

  return { products, loading, loadError, pendingIds, load, toggle }
}
