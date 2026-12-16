<script setup lang="ts">
/**
 * Số đơn đầy đủ (`Q7-261216-0042`, tối đa khoảng 19 ký tự) cho phép xuống dòng ngay sau dấu `-`.
 * Trình duyệt không tự ngắt giữa `-` và chữ số (UAX #14), nên ở màn 360px số dài sẽ tràn ngang; `<wbr>` thêm
 * điểm ngắt mà không đổi nội dung chữ (copy và test `toHaveText` vẫn ra đúng số), và không cắt giữa một cụm.
 */
const props = defineProps<{ value: string }>()

const parts = computed(() => props.value.split('-'))
</script>

<template>
  <span class="font-mono"><template v-for="(part, index) in parts" :key="index">{{ part }}<template v-if="index < parts.length - 1">-<wbr></template></template></span>
</template>
