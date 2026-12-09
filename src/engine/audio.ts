/**
 * Procedural Web Audio synthesizer for 120mm mortar firing, bore drop & striker clack,
 * propellant roar, valley echo, shell whistle, HE detonation, and mechanical sight clicks.
 * Zero external audio assets.
 */
class MortarAudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: AudioNode | null = null;
  private driveCurve: Float32Array<ArrayBuffer> | null = null;
  public muted = false;

  private getDriveCurve(): Float32Array<ArrayBuffer> {
    if (!this.driveCurve) {
      const samples = 256;
      const buf = new ArrayBuffer(samples * 4);
      const curve = new Float32Array(buf);
      for (let i = 0; i < samples; i++) {
        const x = (i * 2) / samples - 1;
        curve[i] = Math.tanh(x * 2.4);
      }
      this.driveCurve = curve;
    }
    return this.driveCurve;
  }

  private getReadyContext(onReady: (ctx: AudioContext, out: AudioNode) => void): void {
    if (this.muted || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-14, this.ctx.currentTime);
      comp.knee.setValueAtTime(18, this.ctx.currentTime);
      comp.ratio.setValueAtTime(6, this.ctx.currentTime);
      comp.attack.setValueAtTime(0.003, this.ctx.currentTime);
      comp.release.setValueAtTime(0.18, this.ctx.currentTime);

      const master = this.ctx.createGain();
      master.gain.setValueAtTime(0.95, this.ctx.currentTime);
      comp.connect(master);
      master.connect(this.ctx.destination);
      this.masterBus = comp;
    }

    const out = this.masterBus ?? this.ctx.destination;
    if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (this.ctx && !this.muted) {
            onReady(this.ctx, out);
          }
        })
        .catch(() => {});
    } else {
      onReady(this.ctx, out);
    }
  }

  /**
   * Pre-unlocks Web Audio on initial pointer/keyboard interaction so firing sound
   * triggers instantaneously with zero suspension delay.
   */
  public unlock(): void {
    this.getReadyContext(() => {});
  }

  public playDialClick(pitchMul = 1): void {
    this.getReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620 * pitchMul, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.035);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.045);
    });
  }

  public playMortarFire(charge: number): void {
    this.getReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const powerScale = 0.72 + (charge / 6) * 0.45;

      // 1. Shell sliding down 120mm steel bore (0.00s .. 0.12s)
      const slideLen = Math.floor(ctx.sampleRate * 0.12);
      const slideBuf = ctx.createBuffer(1, slideLen, ctx.sampleRate);
      const slideData = slideBuf.getChannelData(0);
      for (let i = 0; i < slideLen; i++) {
        slideData[i] = (Math.random() * 2 - 1) * 0.25;
      }
      const slideSrc = ctx.createBufferSource();
      slideSrc.buffer = slideBuf;
      const slideFilter = ctx.createBiquadFilter();
      slideFilter.type = 'bandpass';
      slideFilter.frequency.setValueAtTime(920, now);
      slideFilter.frequency.exponentialRampToValueAtTime(420, now + 0.11);
      slideFilter.Q.setValueAtTime(5.0, now);
      const slideGain = ctx.createGain();
      slideGain.gain.setValueAtTime(0.12, now);
      slideGain.gain.exponentialRampToValueAtTime(0.02, now + 0.11);
      slideSrc.connect(slideFilter);
      slideFilter.connect(slideGain);
      slideGain.connect(out);
      slideSrc.start(now);

      // 2. Metallic primer striker clink at bottom of tube (0.11s)
      const clink = ctx.createOscillator();
      const clinkGain = ctx.createGain();
      clink.type = 'triangle';
      clink.frequency.setValueAtTime(1480, now + 0.1);
      clink.frequency.exponentialRampToValueAtTime(460, now + 0.14);
      clinkGain.gain.setValueAtTime(0.18, now + 0.1);
      clinkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
      clink.connect(clinkGain);
      clinkGain.connect(out);
      clink.start(now + 0.1);
      clink.stop(now + 0.15);

      // 3. Heavy 120mm Mortar Ignition & Muzzle Blast ("THOOMP-CRACK") at 0.13s
      const fireTime = now + 0.13;

      // 3a. Saturated sub-bass chest thump (175 Hz -> 28 Hz)
      const thump = ctx.createOscillator();
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.getDriveCurve();
      const thumpGain = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(175 * (0.95 + Math.random() * 0.1), fireTime);
      thump.frequency.exponentialRampToValueAtTime(28, fireTime + 0.42);
      thumpGain.gain.setValueAtTime(0.75 * powerScale, fireTime);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, fireTime + 0.48);
      thump.connect(shaper);
      shaper.connect(thumpGain);
      thumpGain.connect(out);
      thump.start(fireTime);
      thump.stop(fireTime + 0.5);

      // 3b. Sharp propellant ignition crack (mid-high snap, 80ms)
      const crackLen = Math.floor(ctx.sampleRate * 0.14);
      const crackBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
      const crackData = crackBuf.getChannelData(0);
      for (let i = 0; i < crackLen; i++) {
        crackData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.028));
      }
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = crackBuf;
      const crackFilter = ctx.createBiquadFilter();
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(1250, fireTime);
      crackFilter.Q.setValueAtTime(0.9, fireTime);
      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.65 * powerScale, fireTime);
      crackGain.gain.exponentialRampToValueAtTime(0.001, fireTime + 0.13);
      crackSrc.connect(crackFilter);
      crackFilter.connect(crackGain);
      crackGain.connect(out);
      crackSrc.start(fireTime);

      // 3c. Propellant gas roar & tube resonance (0.75s)
      const roarLen = Math.floor(ctx.sampleRate * 0.85);
      const roarBuf = ctx.createBuffer(1, roarLen, ctx.sampleRate);
      const roarData = roarBuf.getChannelData(0);
      for (let i = 0; i < roarLen; i++) {
        roarData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.18));
      }
      const roarSrc = ctx.createBufferSource();
      roarSrc.buffer = roarBuf;
      const roarFilter = ctx.createBiquadFilter();
      roarFilter.type = 'lowpass';
      roarFilter.frequency.setValueAtTime(1450, fireTime);
      roarFilter.frequency.exponentialRampToValueAtTime(135, fireTime + 0.72);
      const roarGain = ctx.createGain();
      roarGain.gain.setValueAtTime(0.62 * powerScale, fireTime);
      roarGain.gain.exponentialRampToValueAtTime(0.001, fireTime + 0.82);
      roarSrc.connect(roarFilter);
      roarFilter.connect(roarGain);
      roarGain.connect(out);
      roarSrc.start(fireTime);

      // 3d. Distant steppe hills echo reflections (+0.29s and +0.64s)
      for (const [delay, amp, cutoff] of [
        [0.29, 0.22 * powerScale, 480],
        [0.64, 0.11 * powerScale, 300],
      ]) {
        const echoSrc = ctx.createBufferSource();
        echoSrc.buffer = roarBuf;
        const echoLpf = ctx.createBiquadFilter();
        echoLpf.type = 'lowpass';
        echoLpf.frequency.setValueAtTime(cutoff, fireTime + delay);
        const echoGain = ctx.createGain();
        echoGain.gain.setValueAtTime(amp, fireTime + delay);
        echoGain.gain.exponentialRampToValueAtTime(0.001, fireTime + delay + 0.65);
        echoSrc.connect(echoLpf);
        echoLpf.connect(echoGain);
        echoGain.connect(out);
        echoSrc.start(fireTime + delay);
      }

      // 4. Departing shell aerodynamic air-rush whistle (0.18s .. 0.85s)
      const depart = ctx.createOscillator();
      const departGain = ctx.createGain();
      depart.type = 'sine';
      depart.frequency.setValueAtTime(360, fireTime + 0.04);
      depart.frequency.exponentialRampToValueAtTime(880, fireTime + 0.65);
      departGain.gain.setValueAtTime(0.001, fireTime + 0.04);
      departGain.gain.linearRampToValueAtTime(0.065 * powerScale, fireTime + 0.16);
      departGain.gain.exponentialRampToValueAtTime(0.001, fireTime + 0.72);
      depart.connect(departGain);
      departGain.connect(out);
      depart.start(fireTime + 0.04);
      depart.stop(fireTime + 0.75);
    });
  }

  public playImpactExplosion(distanceFromCameraFactor = 1): void {
    this.getReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const vol = Math.max(0.3, Math.min(1, distanceFromCameraFactor));

      // Descending incoming whistle right before detonation
      const whistle = ctx.createOscillator();
      const whistleGain = ctx.createGain();
      whistle.type = 'sine';
      whistle.frequency.setValueAtTime(840, now);
      whistle.frequency.exponentialRampToValueAtTime(220, now + 0.22);
      whistleGain.gain.setValueAtTime(0.001, now);
      whistleGain.gain.linearRampToValueAtTime(0.11 * vol, now + 0.12);
      whistleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      whistle.connect(whistleGain);
      whistleGain.connect(out);
      whistle.start(now);
      whistle.stop(now + 0.24);

      // Detonation rumble
      const boomTime = now + 0.18;
      const sub = ctx.createOscillator();
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.getDriveCurve();
      const subGain = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(118, boomTime);
      sub.frequency.exponentialRampToValueAtTime(24, boomTime + 0.7);
      subGain.gain.setValueAtTime(0.68 * vol, boomTime);
      subGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 0.76);
      sub.connect(shaper);
      shaper.connect(subGain);
      subGain.connect(out);
      sub.start(boomTime);
      sub.stop(boomTime + 0.78);

      const bufLen = Math.floor(ctx.sampleRate * 1.15);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.28));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(1600, boomTime);
      lpf.frequency.exponentialRampToValueAtTime(110, boomTime + 1.0);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.68 * vol, boomTime);
      nGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 1.1);
      noise.connect(lpf);
      lpf.connect(nGain);
      nGain.connect(out);
      noise.start(boomTime);
    });
  }
}

export const mortarAudio = new MortarAudioEngine();
