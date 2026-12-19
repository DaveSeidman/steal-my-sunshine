import { BEAT, BEATS_PER_BAR } from './flight.ts'

export class BeatClock {
  private audio?: AudioContext
  private master?: GainNode
  private origin = 0
  private next = 0
  private timer?: number
  private usingAudio = false

  async unlock() {
    try {
      this.audio ??= new AudioContext()
      await this.audio.resume()
    } catch {
      // The visual clock can still run if audio is unavailable.
    }
  }

  start(sound: boolean) {
    this.stop()
    this.usingAudio = this.audio?.state === 'running'
    if (this.usingAudio && this.audio) {
      this.master = this.audio.createGain()
      this.master.connect(this.audio.destination)
    }
    this.mute(!sound)
    this.next = 0
    this.origin = this.now + .09
    this.schedule()
    if (this.usingAudio) this.timer = window.setInterval(() => this.schedule(), 25)
  }

  private get now() {
    return this.usingAudio && this.audio ? this.audio.currentTime : performance.now() / 1000
  }

  get elapsed() { return this.now - this.origin }

  mute(muted: boolean) {
    if (this.master && this.audio) this.master.gain.setTargetAtTime(muted ? 0 : .5, this.audio.currentTime, .02)
  }

  stop() {
    window.clearInterval(this.timer)
    this.master?.disconnect()
    this.master = undefined
  }

  private schedule() {
    const audio = this.audio
    const output = this.master
    if (!audio || !output) return
    while (this.origin + this.next * BEAT < audio.currentTime + .15) {
      const time = this.origin + this.next * BEAT
      const step = this.next++ % BEATS_PER_BAR
      if (time < audio.currentTime - .03) continue
      this.tone(audio, output, time, step % 2 === 0 ? 88 : 172, step % 2 === 0 ? 42 : 95, .17, .36, 'sine')
      this.tone(audio, output, time + BEAT * .56, 760, 260, .048, .075, 'triangle')
      this.tone(audio, output, time + .045, [110, 130.81, 146.83, 130.81][step], undefined, .24, .15, 'triangle')
    }
  }

  private tone(audio: AudioContext, output: GainNode, time: number, frequency: number, end: number | undefined,
    duration: number, level: number, type: OscillatorType) {
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, time)
    if (end) oscillator.frequency.exponentialRampToValueAtTime(end, time + duration)
    gain.gain.setValueAtTime(.001, time)
    gain.gain.exponentialRampToValueAtTime(level, time + .008)
    gain.gain.exponentialRampToValueAtTime(.001, time + duration)
    oscillator.connect(gain).connect(output)
    oscillator.start(time)
    oscillator.stop(time + duration)
  }
}
