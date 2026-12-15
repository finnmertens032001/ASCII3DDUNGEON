/**
 * Procedural Web Audio synthesizer for CRT hardware sounds:
 * - Microcontroller OSD square-wave blip (980Hz -> 1180Hz)
 * - Degauss coil heavy low-frequency THUNK + decaying 60Hz hum
 * - Subtle high-voltage flyback power-on / power-off pulse
 */
export class CrtAudio {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playOsdBlip(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.setValueAtTime(1180, now + 0.022);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.056);
  }

  public playDegauss(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Heavy coil relay THUNK (pitch-dropping low triangle + filtered noise transient)
    const thunkOsc = ctx.createOscillator();
    const thunkGain = ctx.createGain();
    thunkOsc.type = 'triangle';
    thunkOsc.frequency.setValueAtTime(145, now);
    thunkOsc.frequency.exponentialRampToValueAtTime(38, now + 0.14);

    thunkGain.gain.setValueAtTime(0.001, now);
    thunkGain.gain.linearRampToValueAtTime(0.32, now + 0.006);
    thunkGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);

    thunkOsc.connect(thunkGain);
    thunkGain.connect(ctx.destination);
    thunkOsc.start(now);
    thunkOsc.stop(now + 0.24);

    // 2. Decaying 60Hz AC coil hum + 120Hz harmonic over 1.55s
    const humOsc1 = ctx.createOscillator();
    const humOsc2 = ctx.createOscillator();
    const humGain = ctx.createGain();
    const lpf = ctx.createBiquadFilter();

    humOsc1.type = 'sawtooth';
    humOsc1.frequency.setValueAtTime(60, now);
    humOsc2.type = 'sine';
    humOsc2.frequency.setValueAtTime(120, now);

    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(260, now);

    humGain.gain.setValueAtTime(0.001, now);
    humGain.gain.linearRampToValueAtTime(0.16, now + 0.025);
    humGain.gain.exponentialRampToValueAtTime(0.028, now + 0.45);
    humGain.gain.exponentialRampToValueAtTime(0.0005, now + 1.55);

    humOsc1.connect(lpf);
    humOsc2.connect(lpf);
    lpf.connect(humGain);
    humGain.connect(ctx.destination);

    humOsc1.start(now);
    humOsc2.start(now);
    humOsc1.stop(now + 1.58);
    humOsc2.stop(now + 1.58);
  }

  public playPowerToggle(on: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(on ? 80 : 1200, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 4200 : 120, now + (on ? 0.24 : 0.18));

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (on ? 0.26 : 0.20));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
