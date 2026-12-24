import type { Cue } from '@family-feud/types'

/** Every sound is synthesized, so the game needs no audio files or internet. */

let context: AudioContext | null = null

/** Browsers only allow audio after a click or key press. */
export function unlockSound() {
  context ??= new AudioContext()
  void context.resume()
}

function tone(
  frequency: number,
  at: number,
  length: number,
  { type = 'sine' as OscillatorType, volume = 0.25, slideTo = frequency } = {},
) {
  if (!context) return
  const start = context.currentTime + at
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, start)
  oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + length)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + length)
}

const bell = (frequency: number, at = 0) => {
  tone(frequency, at, 1.2, { volume: 0.3 })
  tone(frequency * 2.76, at, 0.5, { volume: 0.1 })
}
const honk = (length = 0.8) => {
  tone(110, 0, length, { type: 'sawtooth', volume: 0.3 })
  tone(116, 0, length, { type: 'square', volume: 0.16 })
}
const run = (notes: number[], step: number) =>
  notes.forEach((note, i) => tone(note, i * step, 0.45, { type: 'triangle' }))

export function playCue(cue: Cue) {
  switch (cue.cue) {
    case 'reveal':
      return bell(988)
    case 'fmReveal':
      return cue.points > 0 ? bell(988, 0.7) : tone(140, 0.7, 0.5, { type: 'square', volume: 0.15 })
    case 'strike':
      return honk()
    case 'fmDuplicate':
      return honk(0.35)
    case 'timeUp':
      return honk(1.2)
    case 'buzzerOpen':
      return run([392, 523], 0.12)
    case 'buzz':
      return tone(620, 0, 0.45, { type: 'square', volume: 0.2, slideTo: 540 })
    case 'steal':
      return run([330, 311, 294, 277], 0.18)
    case 'roundWin':
      return run([523, 659, 784, 1047], 0.12)
    case 'win':
      return run([523, 523, 659, 784, 659, 784, 1047, 1319], 0.14)
  }
}
