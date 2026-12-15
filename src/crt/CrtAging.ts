import * as THREE from 'three';
import { CrtInputSource } from './types';

const BURN_W = 256;
const BURN_H = 192;
const DEGAUSS_DURATION = 1.55;

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic 512x512 glass-wear map (edge dust, micro-scratches, oily smudges, patchy anti-glare wear).
 */
function createGlassWearTexture(): THREE.CanvasTexture {
  const size = 512;
  const rng = createSeededRng(19931105);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Edge dust halo
  const dustGrad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.34, size * 0.5, size * 0.5, size * 0.72);
  dustGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  dustGrad.addColorStop(0.68, 'rgba(145, 140, 128, 0.08)');
  dustGrad.addColorStop(1, 'rgba(170, 162, 145, 0.42)');
  ctx.fillStyle = dustGrad;
  ctx.fillRect(0, 0, size, size);

  // Patchy anti-glare coating wear & oily smudges
  for (let i = 0; i < 18; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = 24 + rng() * 68;
    const ry = 18 + rng() * 52;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry));
    const isSmudge = i < 7;
    g.addColorStop(0, isSmudge ? 'rgba(205, 200, 190, 0.11)' : 'rgba(130, 145, 160, 0.09)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine micro-scratches in R/G/B/A
  for (let i = 0; i < 65; i++) {
    const x0 = rng() * size;
    const y0 = rng() * size;
    const len = 8 + rng() * 34;
    const ang = rng() * Math.PI * 2;
    ctx.strokeStyle = `rgba(225, 222, 214, ${(0.06 + rng() * 0.14).toFixed(3)})`;
    ctx.lineWidth = 0.6 + rng() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface CrtAgingUniformState {
  age: number;
  cathodeGain: number;
  contrastMul: number;
  gammaShift: number;
  gunFade: THREE.Vector3;
  convergenceDrift: number;
  focusSoften: number;
  extraHalation: number;
  yellowing: number;
  hvSag: number;
  humBarStrength: number;
  capWobble: number;
  purityBlotch: number;
  degaussEnvelope: number;
  degaussPhase: number;
  cracklePulse: number;
  crackleY: number;
}

/**
 * Optional CRT Aging & Degauss Model (age in 0.0 .. 1.0, mapping 0..35 years).
 * Strictly neutral when age === 0.
 */
export class CrtAging {
  public age = 0;
  public readonly burnInTexture: THREE.DataTexture;
  public readonly glassWearTexture: THREE.CanvasTexture;

  private burnInAccum = new Float32Array(BURN_W * BURN_H);
  private burnInBytes = new Uint8Array(BURN_W * BURN_H * 4);
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D;
  private burnTimer = 0;

  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;
  private scratchImg: ImageData | null = null;

  private degaussRemaining = 0;
  private purityCleared = 0;
  private crackleTimer = 4.5;
  private crackleActive = 0;
  private crackleY = 0.2;

  public readonly state: CrtAgingUniformState = {
    age: 0,
    cathodeGain: 1.0,
    contrastMul: 1.0,
    gammaShift: 1.0,
    gunFade: new THREE.Vector3(1, 1, 1),
    convergenceDrift: 0,
    focusSoften: 0,
    extraHalation: 0,
    yellowing: 0,
    hvSag: 0,
    humBarStrength: 0,
    capWobble: 0,
    purityBlotch: 0,
    degaussEnvelope: 0,
    degaussPhase: 0,
    cracklePulse: 0,
    crackleY: 0.2,
  };

  constructor(initialAge = 0) {
    this.age = THREE.MathUtils.clamp(initialAge, 0, 1);

    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = BURN_W;
    this.sampleCanvas.height = BURN_H;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true })!;

    this.burnInTexture = new THREE.DataTexture(
      this.burnInBytes,
      BURN_W,
      BURN_H,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.burnInTexture.minFilter = THREE.LinearFilter;
    this.burnInTexture.magFilter = THREE.LinearFilter;
    this.burnInTexture.generateMipmaps = false;
    this.burnInTexture.needsUpdate = true;

    this.glassWearTexture = createGlassWearTexture();
  }

  public setAge(age: number): void {
    this.age = THREE.MathUtils.clamp(age, 0, 1);
  }

  public triggerDegauss(): void {
    this.degaussRemaining = DEGAUSS_DURATION;
    this.purityCleared = 1.0;
  }

  public update(source: CrtInputSource, dt: number, avgBrightness: number, elapsed: number): CrtAgingUniformState {
    const a = this.age;
    const st = this.state;
    st.age = a;

    // Degauss envelope works at any age (including age === 0)
    if (this.degaussRemaining > 0) {
      this.degaussRemaining = Math.max(0, this.degaussRemaining - dt);
      const t = 1 - this.degaussRemaining / DEGAUSS_DURATION; // 0 -> 1
      st.degaussEnvelope = Math.exp(-t * 3.1) * (1 - t * 0.15);
      st.degaussPhase = t * Math.PI * 22.0;
    } else {
      st.degaussEnvelope = 0;
      st.degaussPhase = 0;
    }

    if (this.purityCleared > 0) {
      this.purityCleared = Math.max(0, this.purityCleared - dt * 0.045);
    }

    if (a <= 0.0001) {
      st.cathodeGain = 1.0;
      st.contrastMul = 1.0;
      st.gammaShift = 1.0;
      st.gunFade.set(1, 1, 1);
      st.convergenceDrift = 0;
      st.focusSoften = 0;
      st.extraHalation = 0;
      st.yellowing = 0;
      st.hvSag = 0;
      st.humBarStrength = 0;
      st.capWobble = 0;
      st.purityBlotch = 0;
      st.cracklePulse = 0;
      return st;
    }

    // Smooth age curves across 0..35 years (a = 0..1)
    st.cathodeGain = 1.0 - a * 0.40; // 1.0 -> 0.60
    st.contrastMul = 1.0 - a * 0.18;
    st.gammaShift = 1.0 + a * 0.22;
    // Weakest-gun fade: blue & green fade slightly faster, warming aged phosphors
    st.gunFade.set(1.0 - a * 0.04, 1.0 - a * 0.10, 1.0 - a * 0.18);
    st.convergenceDrift = a * 1.55; // up to 1.55px corner convergence drift
    st.focusSoften = a * 0.85;
    st.extraHalation = a * 0.24;
    st.yellowing = a;
    st.hvSag = a * Math.max(0, avgBrightness - 0.18) * 0.022;
    st.humBarStrength = a * 0.045;
    st.capWobble = a * 0.0022;
    st.purityBlotch = a * (1 - this.purityCleared) * 0.22;

    // Rare static edge crackle sparks at high age
    if (this.crackleActive > 0) {
      this.crackleActive = Math.max(0, this.crackleActive - dt);
      st.cracklePulse = Math.min(1, this.crackleActive / 0.09);
      st.crackleY = this.crackleY;
    } else {
      st.cracklePulse = 0;
      this.crackleTimer -= dt * (0.4 + a * 1.2);
      if (this.crackleTimer <= 0) {
        this.crackleTimer = 4.5 + Math.abs(Math.sin(elapsed * 7.13)) * 8.0;
        if (a > 0.25) {
          this.crackleActive = 0.09;
          this.crackleY = 0.1 + 0.8 * Math.abs(Math.sin(elapsed * 19.7));
        }
      }
    }

    // Offscreen 256x192 EMA phosphor burn-in accumulation (~8 Hz update)
    this.burnTimer += dt;
    if (this.burnTimer >= 0.125) {
      this.burnTimer = 0;
      this.updateBurnInBuffer(source);
    }

    return st;
  }

  private updateBurnInBuffer(source: CrtInputSource): void {
    const sctx = this.sampleCtx;
    if (source.kind === 'canvas') {
      if (source.canvas.width > 0 && source.canvas.height > 0) {
        sctx.drawImage(source.canvas, 0, 0, BURN_W, BURN_H);
      }
    } else if (source.width > 0 && source.height > 0) {
      if (!this.scratchCanvas) {
        this.scratchCanvas = document.createElement('canvas');
        this.scratchCtx = this.scratchCanvas.getContext('2d');
      }
      if (this.scratchCanvas.width !== source.width || this.scratchCanvas.height !== source.height) {
        this.scratchCanvas.width = source.width;
        this.scratchCanvas.height = source.height;
        this.scratchImg = this.scratchCtx!.createImageData(source.width, source.height);
      }
      if (this.scratchImg && this.scratchCtx) {
        this.scratchImg.data.set(source.data.subarray(0, source.width * source.height * 4));
        this.scratchCtx.putImageData(this.scratchImg, 0, 0);
        sctx.drawImage(this.scratchCanvas, 0, 0, BURN_W, BURN_H);
      }
    }

    const px = sctx.getImageData(0, 0, BURN_W, BURN_H).data;
    const acc = this.burnInAccum;
    const out = this.burnInBytes;
    const emaAlpha = 0.025;
    for (let y = 0; y < BURN_H; y++) {
      const dstY = BURN_H - 1 - y;
      for (let x = 0; x < BURN_W; x++) {
        const si = (y * BURN_W + x) * 4;
        const di = dstY * BURN_W + x;
        const lum = (px[si] * 0.299 + px[si + 1] * 0.587 + px[si + 2] * 0.114) / 255;
        const v = (acc[di] += (lum - acc[di]) * emaAlpha);
        const b = Math.min(255, Math.max(0, Math.round(v * 255)));
        const bi = di * 4;
        out[bi] = b;
        out[bi + 1] = b;
        out[bi + 2] = b;
        out[bi + 3] = 255;
      }
    }
    this.burnInTexture.needsUpdate = true;
  }

  public dispose(): void {
    this.burnInTexture.dispose();
    this.glassWearTexture.dispose();
  }
}
