/** Real-time Web Audio synthesizer for vacuum suction, ocean surf, and Monad chimes (0 KB external assets). */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private vacOsc: OscillatorNode | null = null;
  private vacGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private lastPopMs = 0;

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.vacGain && this.surfGain) {
      const t = this.ctx.currentTime;
      this.surfGain.gain.setTargetAtTime(this.muted ? 0 : 0.025, t, 0.08);
      if (this.muted) {
        this.vacGain.gain.setTargetAtTime(0, t, 0.05);
      }
    }
    return this.muted;
  }

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupAmbience();
    }
    if (this.ctx.state !== "running") {
      void this.ctx.resume().catch(() => {});
    }
  }

  private setupAmbience(): void {
    if (!this.ctx) return;

    // Gentle filtered ocean noise bed
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 2.8;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = "lowpass";
    surfFilter.frequency.value = 380;

    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = this.muted ? 0 : 0.024;

    noise.connect(surfFilter);
    surfFilter.connect(this.surfGain);
    this.surfGain.connect(this.ctx.destination);
    noise.start();

    // Continuous vacuum turbine hum (modulated during suction)
    this.vacOsc = this.ctx.createOscillator();
    this.vacOsc.type = "sawtooth";
    this.vacOsc.frequency.value = 92;

    const vacFilter = this.ctx.createBiquadFilter();
    vacFilter.type = "bandpass";
    vacFilter.frequency.value = 260;
    vacFilter.Q.value = 1.8;

    this.vacGain = this.ctx.createGain();
    this.vacGain.gain.value = 0;

    this.vacOsc.connect(vacFilter);
    vacFilter.connect(this.vacGain);
    this.vacGain.connect(this.ctx.destination);
    this.vacOsc.start();
  }

  setVacuumLoad(intensity: number): void {
    if (!this.ctx || !this.vacOsc || !this.vacGain) return;
    if (this.ctx.state !== "running" && !this.muted) {
      void this.ctx.resume().catch(() => {});
    }
    const t = this.ctx.currentTime;
    const clamped = this.muted ? 0 : Math.max(0, Math.min(1, intensity));
    this.vacGain.gain.setTargetAtTime(clamped * 0.055, t, 0.06);
    this.vacOsc.frequency.setTargetAtTime(88 + clamped * 96, t, 0.07);
  }

  playPickup(weightKg: number, overdrive: boolean): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = overdrive ? "triangle" : "sine";
    const baseFreq = weightKg >= 25 ? 240 : weightKg >= 15 ? 320 : 410;
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 2.1, t + 0.14);

    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(t);
    osc.stop(t + 0.18);
  }

  playOverdrive(): void {
    if (this.muted || !this.ctx) return;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playReceiptChime(): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(987.77, t);
    osc.frequency.setValueAtTime(1318.51, t + 0.06);
    gain.gain.setValueAtTime(0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(t);
    osc.stop(t + 0.19);
  }

  playTrashPop(streakRatio: number): void {
    if (this.muted || !this.ctx) return;
    const nowPerf = performance.now();
    if (nowPerf - this.lastPopMs < 55) return;
    this.lastPopMs = nowPerf;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const ratio = Math.max(0, Math.min(1, streakRatio));
    const startFreq = 290 + ratio * 260;

    osc.type = "triangle";
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 2.35, t + 0.045);

    gain.gain.setValueAtTime(0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(t);
    osc.stop(t + 0.06);
  }

  playUpgradeChime(): void {
    if (this.muted || !this.ctx) return;
    const notes = [523.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  playLobbyJoin(): void {
    if (this.muted || !this.ctx) return;
    const notes = [587.33, 880.0];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.065, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }

  playCountdownTick(isGo = false): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isGo ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(isGo ? 880 : 440, t);
    if (isGo) osc.frequency.exponentialRampToValueAtTime(1174.66, t + 0.12);
    gain.gain.setValueAtTime(isGo ? 0.11 : 0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (isGo ? 0.34 : 0.16));
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(t);
    osc.stop(t + (isGo ? 0.36 : 0.18));
  }

  playPodiumFanfare(): void {
    if (this.muted || !this.ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.08;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  playRushAlarm(): void {
    if (this.muted || !this.ctx) return;
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.075, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  playSectorBonus(): void {
    if (this.muted || !this.ctx) return;
    const notes = [659.25, 820.0, 987.77];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.05;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }
}

export const soundEngine = new SoundEngine();
