import { afterEach, describe, expect, it, vi } from 'vitest'
import { createChime } from '~/utils/chime'

function fakeAudio() {
  const frequency = { setValueAtTime: vi.fn() }
  const oscillator = { type: '', frequency, connect: vi.fn(function (this: unknown) { return this }), start: vi.fn(), stop: vi.fn() }
  const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn(() => ({})) }
  const context = { currentTime: 10, destination: {}, resume: vi.fn(), close: vi.fn(), createOscillator: vi.fn(() => oscillator), createGain: vi.fn(() => gain) }
  const Ctor = vi.fn(function () { return context })
  return { Ctor, context, oscillator, frequency }
}

afterEach(() => vi.unstubAllGlobals())

describe('createChime', () => {
  it('plays a different tone per pattern on one shared audio context', () => {
    const audio = fakeAudio()
    vi.stubGlobal('AudioContext', audio.Ctor)
    Object.defineProperty(window, 'AudioContext', { value: audio.Ctor, configurable: true })
    const chime = createChime()

    chime.play('new')
    const newTone = audio.frequency.setValueAtTime.mock.calls.map(([hz]) => hz)
    audio.frequency.setValueAtTime.mockClear()
    chime.play('cancel')
    const cancelTone = audio.frequency.setValueAtTime.mock.calls.map(([hz]) => hz)

    expect(newTone).toEqual([880, 1175])
    expect(cancelTone).toEqual([660, 440, 330])
    expect(audio.Ctor).toHaveBeenCalledTimes(1)
    expect(audio.context.resume).toHaveBeenCalledTimes(2)
    expect(audio.oscillator.start).toHaveBeenCalledTimes(2)
    expect(audio.oscillator.stop).toHaveBeenCalledWith(10.45)
  })

  it('stays silent and does not throw without WebAudio or when audio fails', () => {
    Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true })
    expect(() => createChime().play('new')).not.toThrow()

    const broken = vi.fn(function () { throw new Error('blocked') })
    Object.defineProperty(window, 'AudioContext', { value: broken, configurable: true })
    expect(() => createChime().play('ready')).not.toThrow()
  })

  it('closes the context once and opens a fresh one on the next play', () => {
    const audio = fakeAudio()
    Object.defineProperty(window, 'AudioContext', { value: audio.Ctor, configurable: true })
    const chime = createChime()
    chime.play('new')
    chime.close()
    chime.close()
    expect(audio.context.close).toHaveBeenCalledTimes(1)
    chime.play('new')
    expect(audio.Ctor).toHaveBeenCalledTimes(2)
  })

  it('unlock opens and resumes the audio context inside the gesture, without making a sound', () => {
    const audio = fakeAudio()
    Object.defineProperty(window, 'AudioContext', { value: audio.Ctor, configurable: true })
    const chime = createChime()
    chime.unlock()
    expect(audio.Ctor).toHaveBeenCalledTimes(1)
    expect(audio.context.resume).toHaveBeenCalledTimes(1)
    expect(audio.oscillator.start).not.toHaveBeenCalled()
    chime.play('ready')
    expect(audio.Ctor).toHaveBeenCalledTimes(1)
    expect(audio.oscillator.start).toHaveBeenCalledTimes(1)
  })

  it('unlock never throws without WebAudio or when audio is blocked', () => {
    Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true })
    expect(() => createChime().unlock()).not.toThrow()
    Object.defineProperty(window, 'AudioContext', { value: vi.fn(function () { throw new Error('blocked') }), configurable: true })
    expect(() => createChime().unlock()).not.toThrow()
  })

  it('plays the "ready" tone as three rising notes', () => {
    const audio = fakeAudio()
    Object.defineProperty(window, 'AudioContext', { value: audio.Ctor, configurable: true })
    createChime().play('ready')
    expect(audio.frequency.setValueAtTime.mock.calls.map(([hz]) => hz)).toEqual([784, 988, 1319])
  })
})
