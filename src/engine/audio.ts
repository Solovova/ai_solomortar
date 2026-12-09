/**
 * Procedural Web Audio synthesizer for 120mm mortar firing, shell whistle,
 * distant/close HE detonation, and mechanical sight clicks. Zero external audio assets.
 */
class MortarAudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playDialClick(pitchMul = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620 * pitchMul, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.035);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public playMortarFire(charge: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Metallic drop clink inside tube (brief 0.14s before ignition)
    const clink = ctx.createOscillator();
    const clinkGain = ctx.createGain();
    clink.type = 'sine';
    clink.frequency.setValueAtTime(1320, now);
    clink.frequency.exponentialRampToValueAtTime(420, now + 0.06);
    clinkGain.gain.setValueAtTime(0.09, now);
    clinkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    clink.connect(clinkGain);
    clinkGain.connect(ctx.destination);
    clink.start(now);
    clink.stop(now + 0.08);

    // 2. Heavy 120mm mortar "THOOMP" (sub-bass punch + filtered noise blast)
    const fireTime = now + 0.14;
    const powerScale = 0.65 + (charge / 6) * 0.5;

    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(145 * (0.95 + Math.random() * 0.1), fireTime);
    thump.frequency.exponentialRampToValueAtTime(34, fireTime + 0.36);
    thumpGain.gain.setValueAtTime(0.45 * powerScale, fireTime);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, fireTime + 0.42);
    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(fireTime);
    thump.stop(fireTime + 0.45);

    // Filtered noise burst for propellant gas roar
    const bufferSize = Math.floor(ctx.sampleRate * 0.55);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.12));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, fireTime);
    filter.frequency.exponentialRampToValueAtTime(140, fireTime + 0.5);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.42 * powerScale, fireTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, fireTime + 0.52);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(fireTime);
  }

  public playImpactExplosion(distanceFromCameraFactor = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.25, Math.min(1, distanceFromCameraFactor));

    // Descending incoming whistle right before detonation
    const whistle = ctx.createOscillator();
    const whistleGain = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(780, now);
    whistle.frequency.exponentialRampToValueAtTime(240, now + 0.22);
    whistleGain.gain.setValueAtTime(0.001, now);
    whistleGain.gain.linearRampToValueAtTime(0.08 * vol, now + 0.12);
    whistleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    whistle.connect(whistleGain);
    whistleGain.connect(ctx.destination);
    whistle.start(now);
    whistle.stop(now + 0.24);

    // Detonation rumble
    const boomTime = now + 0.18;
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(110, boomTime);
    sub.frequency.exponentialRampToValueAtTime(26, boomTime + 0.65);
    subGain.gain.setValueAtTime(0.5 * vol, boomTime);
    subGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 0.72);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(boomTime);
    sub.stop(boomTime + 0.75);

    const bufLen = Math.floor(ctx.sampleRate * 1.1);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.28));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1400, boomTime);
    lpf.frequency.exponentialRampToValueAtTime(110, boomTime + 0.95);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.55 * vol, boomTime);
    nGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 1.05);
    noise.connect(lpf);
    lpf.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(boomTime);
  }
}

export const mortarAudio = new MortarAudioEngine();
