import type { BoardOrder } from '#shared/types/orders'
import { autoPrintKey, markPrinted } from '~/utils/auto-print'

/** In tem ly bằng tay: "In tem" (mọi ly) và "In lại tem" (ly đã chọn, có dòng "In lại HH:mm"). */
export function useCupLabelPrinting() {
  const printer = usePrinter()
  const toast = useToast()

  async function run(order: BoardOrder, opts: { cupNos?: number[], reprintedAt?: string } = {}) {
    const ok = await printer.printLabels(order, opts)
    if (!ok) {
      const noPrinter = printer.method.value === 'bluetooth' && !printer.connection.value
      toast.add({
        color: 'warning',
        title: 'Chưa in được tem, kiểm tra máy in',
        description: noPrinter ? 'Kết nối máy in Bluetooth ở nút "Máy in" rồi thử lại.' : undefined,
      })
    }
    return ok
  }

  return {
    /** In mọi tem của đơn. Ghi vào danh sách đã in để tự in tem không in thêm lần nữa khi đơn bắt đầu làm. */
    printAll(order: BoardOrder) {
      markPrinted(autoPrintKey('labels', order.id))
      return run(order)
    },
    /** In lại các ly đã chọn: luôn in, không bị và không ghi vào danh sách chống in đúp. */
    reprint(order: BoardOrder, cupNos: number[]) {
      return run(order, { cupNos, reprintedAt: new Date().toISOString() })
    },
  }
}
