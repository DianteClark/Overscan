/**
 * Sound for the runtime.
 *
 * Stage 1 synthesises GB Studio's built in sound effects (beep, tone,
 * crash) with WebAudio. Tracker music playback arrives with the sound
 * studio; until then music events are accepted and ignored.
 */
export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private warnedMusic = false;
  muted = false;

  private context(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.25;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Browsers only allow audio after a user gesture */
  unlock() {
    this.context();
  }

  playEffect(
    type: string,
    options: { pitch?: number; frequency?: number; duration?: number },
  ) {
    if (this.muted) return;
    const ctx = this.context();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const duration = Math.max(0.02, Math.min(2, options.duration ?? 0.25));
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.8, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    gain.connect(this.master);

    if (type === "crash") {
      const length = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 400 + (options.pitch ?? 4) * 300;
      src.connect(filter);
      filter.connect(gain);
      src.start(now);
      src.stop(now + duration);
      return;
    }

    const osc = ctx.createOscillator();
    osc.type = "square";
    if (type === "beep") {
      // GB Studio beep pitch 1..8, higher is higher
      osc.frequency.value = 220 * Math.pow(2, ((options.pitch ?? 4) - 1) / 2);
    } else {
      osc.frequency.value = options.frequency ?? 440;
    }
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + duration);
  }

  playMusic(_musicId: string, _loop: boolean) {
    if (!this.warnedMusic) {
      this.warnedMusic = true;
      console.info(
        "[Overscan] Music playback arrives with the sound studio stage; music events are skipped for now.",
      );
    }
  }

  stopMusic() {
    // Nothing playing yet
  }
}
