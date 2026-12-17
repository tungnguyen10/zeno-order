<script setup lang="ts">
import { cupCode, shortOrderNumber } from '#shared/order-number'
import type { BoardOrder } from '#shared/types/orders'
import { itemSelection, reprintButtonLabel, toggleCup, toggleItem } from '~/utils/cup-reprint'

/**
 * In lại tem khi bếp lỡ làm rách, dính nước hoặc in mờ (Giai đoạn 2, F8): tất cả, theo món hoặc theo ly.
 * Tách khỏi ô tick ly trên thẻ bếp, vì bấm ô đó là đánh dấu xong. In lỗi thì giữ bảng để bấm lại.
 */
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ order: BoardOrder | null }>()

const labels = useCupLabelPrinting()
const selected = ref<Set<number>>(new Set())
const printing = ref(false)

watch(open, (value) => {
  if (value) selected.value = new Set()
})

const callNumber = computed(() => (props.order ? shortOrderNumber(props.order.dailyNumber) : ''))
const lines = computed(() => (props.order?.items ?? []).map(item => ({ ...item, cupNos: item.cups.map(cup => cup.cupNo) })))
const allCupNos = computed(() => lines.value.flatMap(line => line.cupNos))

async function print(cupNos: number[]) {
  if (!props.order || printing.value || cupNos.length === 0) return
  printing.value = true
  try {
    if (await labels.reprint(props.order, [...cupNos].sort((a, b) => a - b))) open.value = false
  }
  finally {
    printing.value = false
  }
}

const OPTION = 'flex min-h-11 items-center gap-2 rounded-md border-2 px-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
const ON = 'border-primary bg-primary/10 text-default'
const OFF = 'border-accented bg-(--zeno-surface-inset) text-default'
</script>

<template>
  <ZSheet v-model:open="open" title="In lại tem" :description="order ? `Đơn ${callNumber}: chọn tem bị hỏng để in lại.` : undefined">
    <div v-if="order" class="flex flex-col gap-5" data-testid="reprint-sheet">
      <ZButton size="lg" block icon="i-lucide-printer" :loading="printing" :disabled="printing" @click="print(allCupNos)">
        In lại tất cả {{ allCupNos.length }} tem
      </ZButton>

      <section class="flex flex-col gap-2" aria-labelledby="reprint-by-item">
        <h3 id="reprint-by-item" class="text-sm font-semibold text-muted">Theo món</h3>
        <button
          v-for="line in lines"
          :key="line.id"
          type="button"
          role="checkbox"
          :aria-checked="itemSelection(selected, line.cupNos)"
          :class="[OPTION, itemSelection(selected, line.cupNos) === true ? ON : OFF]"
          @click="selected = toggleItem(selected, line.cupNos)"
        >
          <UIcon
            :name="itemSelection(selected, line.cupNos) === true ? 'i-lucide-square-check' : itemSelection(selected, line.cupNos) === 'mixed' ? 'i-lucide-square-minus' : 'i-lucide-square'"
            class="size-5 shrink-0"
            aria-hidden="true"
          />
          <span class="min-w-0">{{ line.name }}<span v-if="line.options.length" class="text-sm text-muted"> · {{ line.options.join(', ') }}</span> · {{ line.cupNos.length }} tem</span>
        </button>
      </section>

      <section class="flex flex-col gap-2" aria-labelledby="reprint-by-cup">
        <h3 id="reprint-by-cup" class="text-sm font-semibold text-muted">Theo ly</h3>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="cupNo in allCupNos"
            :key="cupNo"
            type="button"
            role="checkbox"
            :aria-checked="selected.has(cupNo)"
            :class="[OPTION, 'min-w-11 justify-center font-mono font-semibold', selected.has(cupNo) ? ON : OFF]"
            @click="selected = toggleCup(selected, cupNo)"
          >
            <UIcon v-if="selected.has(cupNo)" name="i-lucide-check" class="size-4" aria-hidden="true" />
            {{ cupCode(order.dailyNumber, cupNo) }}
          </button>
        </div>
      </section>
    </div>

    <template #footer>
      <ZButton block size="lg" :disabled="selected.size === 0 || printing" :loading="printing" @click="print([...selected])">
        {{ selected.size ? reprintButtonLabel(selected.size) : 'Chọn tem để in lại' }}
      </ZButton>
    </template>
  </ZSheet>
</template>
