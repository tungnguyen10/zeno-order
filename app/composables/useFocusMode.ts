/**
 * Chế độ toàn màn hình cho tablet gắn cố định ở bếp: ẩn thanh điều hướng để phiếu có thêm chỗ.
 * Trạng thái dùng chung (layout đọc, trang bếp bật/tắt). Có Fullscreen API thì dùng thêm, không thì chỉ ẩn thanh điều hướng.
 */
export function useFocusMode() {
  const active = useState<boolean>('zeno:focus-mode', () => false)

  async function enter() {
    active.value = true
    try {
      await document.documentElement.requestFullscreen?.()
    }
    catch {
      // Trình duyệt từ chối hoặc không hỗ trợ (iPhone): vẫn ẩn thanh điều hướng.
    }
  }

  async function exit() {
    active.value = false
    if (!document.fullscreenElement) return
    try {
      await document.exitFullscreen()
    }
    catch {
      // Đã thoát rồi.
    }
  }

  const toggle = () => (active.value ? exit() : enter())

  return { active, enter, exit, toggle }
}

/** Chỉ trang bật chế độ này gọi: thoát toàn màn hình bằng phím Esc/cử chỉ thì tắt theo, rời trang thì trả lại giao diện. */
export function useFocusModeScope() {
  const focus = useFocusMode()

  function onFullscreenChange() {
    if (!document.fullscreenElement && focus.active.value) focus.active.value = false
  }

  onMounted(() => document.addEventListener('fullscreenchange', onFullscreenChange))
  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    void focus.exit()
  })
  return focus
}
