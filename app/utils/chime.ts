/** Distinct tones so staff can tell events apart without looking: new order, guest cancel, order ready, a table calling. */
export type ChimePattern = 'new' | 'cancel' | 'ready' | 'request'

const PATTERNS: Record<ChimePattern, { type: OscillatorType, notes: [hz: number, at: number][], length: number }> = {
  new: { type: 'sine', notes: [[880, 0], [1175, 0.15]], length: 0.45 },
  // Falling pair on a harsher wave: reads as "something was taken away".
  cancel: { type: 'triangle', notes: [[660, 0], [440, 0.18], [330, 0.36]], length: 0.6 },
  ready: { type: 'sine', notes: [[784, 0], [988, 0.15], [1319, 0.3]], length: 0.7 },
  // Same note twice, like a desk bell: "a table needs you".
  request: { type: 'square', notes: [[1047, 0], [700, 0.12], [1047, 0.24]], length: 0.5 },
}

export interface Chime {
  /** Gọi trong một thao tác của người dùng (chạm / phím) để trình duyệt cho phép phát tiếng về sau, nhất là iOS Safari. */
  unlock: () => void
  play: (pattern: ChimePattern) => void
  close: () => void
}

/** WebAudio chime with no audio files. Browsers allow sound only after a user gesture; callers gate on that. */
export function createChime(): Chime {
  let audio: AudioContext | null = null
  function context(): AudioContext | null {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    audio ??= new Ctor()
    void audio.resume()
    return audio
  }
  return {
    unlock() {
      try {
        context()
      }
      catch {
        // Không có âm thanh thì thôi; màn hình vẫn hoạt động.
      }
    },
    play(pattern) {
      try {
        const ctx = context()
        if (!ctx) return
        const spec = PATTERNS[pattern]
        const start = ctx.currentTime
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = spec.type
        for (const [hz, at] of spec.notes) osc.frequency.setValueAtTime(hz, start + at)
        gain.gain.setValueAtTime(0.0001, start)
        gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + spec.length - 0.05)
        osc.connect(gain).connect(ctx.destination)
        osc.start(start)
        osc.stop(start + spec.length)
      }
      catch {
        // Âm báo là phụ; thiếu WebAudio không được làm hỏng màn hình.
      }
    },
    close() {
      void audio?.close()
      audio = null
    },
  }
}
