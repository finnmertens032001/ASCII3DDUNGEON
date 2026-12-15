import * as THREE from 'three';
import { CrtInputSource, ScreenLightStats } from './types';

const LIGHT_W = 48;
const LIGHT_H = 30;
const BLUR_RADIUS = 4;
const SMOOTHING_RATE = 9.0;

/**
 * Downsamples the active CRT frame to 48x30, runs a 2-pass separable box blur (radius = 4),
 * and exponentially smooths both the uLightMap DataTexture and scalar avgBrightness / dominantColor
 * (smoothing = 9.0) so bezel & internal glass lighting never strobe on fast flashes.
 */
export class ScreenLightSampler {
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D;
  private rawBuf = new Float32Array(LIGHT_W * LIGHT_H * 3);
  private tempBuf = new Float32Array(LIGHT_W * LIGHT_H * 3);
  private blurBuf = new Float32Array(LIGHT_W * LIGHT_H * 3);
  private smoothBuf = new Float32Array(LIGHT_W * LIGHT_H * 3);
  private texBytes = new Uint8Array(LIGHT_W * LIGHT_H * 4);

  public readonly texture: THREE.DataTexture;
  public avgBrightness = 0;
  public readonly dominantColor = new THREE.Color(0.25, 0.25, 0.25);

  private scratchRgbaCanvas: HTMLCanvasElement | null = null;
  private scratchRgbaCtx: CanvasRenderingContext2D | null = null;
  private scratchImgData: ImageData | null = null;

  constructor() {
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = LIGHT_W;
    this.sampleCanvas.height = LIGHT_H;
    const ctx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Failed to create 2D context for ScreenLightSampler');
    this.sampleCtx = ctx;

    this.texture = new THREE.DataTexture(
      this.texBytes,
      LIGHT_W,
      LIGHT_H,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  public update(source: CrtInputSource, dt: number, powerScale = 1.0): ScreenLightStats {
    const sctx = this.sampleCtx;
    if (source.kind === 'canvas') {
      const src = source.canvas;
      if (src.width > 0 && src.height > 0) {
        sctx.clearRect(0, 0, LIGHT_W, LIGHT_H);
        sctx.drawImage(src, 0, 0, LIGHT_W, LIGHT_H);
      }
    } else {
      const { data, width, height } = source;
      if (width > 0 && height > 0) {
        if (!this.scratchRgbaCanvas) {
          this.scratchRgbaCanvas = document.createElement('canvas');
          this.scratchRgbaCtx = this.scratchRgbaCanvas.getContext('2d');
        }
        if (this.scratchRgbaCanvas.width !== width || this.scratchRgbaCanvas.height !== height) {
          this.scratchRgbaCanvas.width = width;
          this.scratchRgbaCanvas.height = height;
          this.scratchImgData = this.scratchRgbaCtx!.createImageData(width, height);
        }
        if (this.scratchImgData && this.scratchRgbaCtx) {
          this.scratchImgData.data.set(data.subarray(0, width * height * 4));
          this.scratchRgbaCtx.putImageData(this.scratchImgData, 0, 0);
          sctx.clearRect(0, 0, LIGHT_W, LIGHT_H);
          sctx.drawImage(this.scratchRgbaCanvas, 0, 0, LIGHT_W, LIGHT_H);
        }
      }
    }

    const pixels = sctx.getImageData(0, 0, LIGHT_W, LIGHT_H).data;
    const raw = this.rawBuf;
    const mono = source.monochrome;
    for (let y = 0; y < LIGHT_H; y++) {
      // Flip Y when populating Three.js DataTexture (bottom-to-top UV space)
      const dstY = LIGHT_H - 1 - y;
      for (let x = 0; x < LIGHT_W; x++) {
        const si = (y * LIGHT_W + x) * 4;
        const di = (dstY * LIGHT_W + x) * 3;
        let r = (pixels[si] / 255) * powerScale;
        let g = (pixels[si + 1] / 255) * powerScale;
        let b = (pixels[si + 2] / 255) * powerScale;
        if (mono) {
          const lum = r * 0.299 + g * 0.587 + b * 0.114;
          r = lum * mono[0];
          g = lum * mono[1];
          b = lum * mono[2];
        }
        raw[di] = r;
        raw[di + 1] = g;
        raw[di + 2] = b;
      }
    }

    // Pass 1: Horizontal box blur (radius = 4)
    const temp = this.tempBuf;
    for (let y = 0; y < LIGHT_H; y++) {
      const rowOffset = y * LIGHT_W;
      for (let x = 0; x < LIGHT_W; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        const x0 = Math.max(0, x - BLUR_RADIUS);
        const x1 = Math.min(LIGHT_W - 1, x + BLUR_RADIUS);
        for (let kx = x0; kx <= x1; kx++) {
          const idx = (rowOffset + kx) * 3;
          sr += raw[idx];
          sg += raw[idx + 1];
          sb += raw[idx + 2];
          count++;
        }
        const inv = 1 / count;
        const outIdx = (rowOffset + x) * 3;
        temp[outIdx] = sr * inv;
        temp[outIdx + 1] = sg * inv;
        temp[outIdx + 2] = sb * inv;
      }
    }

    // Pass 2: Vertical box blur (radius = 4)
    const blur = this.blurBuf;
    for (let y = 0; y < LIGHT_H; y++) {
      const y0 = Math.max(0, y - BLUR_RADIUS);
      const y1 = Math.min(LIGHT_H - 1, y + BLUR_RADIUS);
      for (let x = 0; x < LIGHT_W; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        for (let ky = y0; ky <= y1; ky++) {
          const idx = (ky * LIGHT_W + x) * 3;
          sr += temp[idx];
          sg += temp[idx + 1];
          sb += temp[idx + 2];
          count++;
        }
        const inv = 1 / count;
        const outIdx = (y * LIGHT_W + x) * 3;
        blur[outIdx] = sr * inv;
        blur[outIdx + 1] = sg * inv;
        blur[outIdx + 2] = sb * inv;
      }
    }

    // Exponential smoothing (smoothing = 9.0) + scalar avgBrightness & dominantColor
    const alpha = 1 - Math.exp(-SMOOTHING_RATE * Math.max(0.001, Math.min(dt, 0.1)));
    const smooth = this.smoothBuf;
    const bytes = this.texBytes;
    const totalPixels = LIGHT_W * LIGHT_H;
    let sumLum = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let weightSum = 0;

    for (let i = 0; i < totalPixels; i++) {
      const c = i * 3;
      const r = (smooth[c] += (blur[c] - smooth[c]) * alpha);
      const g = (smooth[c + 1] += (blur[c + 1] - smooth[c + 1]) * alpha);
      const b = (smooth[c + 2] += (blur[c + 2] - smooth[c + 2]) * alpha);

      const bi = i * 4;
      bytes[bi] = Math.min(255, Math.max(0, Math.round(r * 255)));
      bytes[bi + 1] = Math.min(255, Math.max(0, Math.round(g * 255)));
      bytes[bi + 2] = Math.min(255, Math.max(0, Math.round(b * 255)));
      bytes[bi + 3] = 255;

      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      sumLum += lum;
      const w = 0.05 + lum * lum;
      sumR += r * w;
      sumG += g * w;
      sumB += b * w;
      weightSum += w;
    }

    this.texture.needsUpdate = true;

    const targetAvg = sumLum / totalPixels;
    this.avgBrightness += (targetAvg - this.avgBrightness) * alpha;

    if (weightSum > 1e-5) {
      const dr = sumR / weightSum;
      const dg = sumG / weightSum;
      const db = sumB / weightSum;
      const maxC = Math.max(0.001, dr, dg, db);
      this.dominantColor.setRGB(
        this.dominantColor.r + (dr / maxC - this.dominantColor.r) * alpha,
        this.dominantColor.g + (dg / maxC - this.dominantColor.g) * alpha,
        this.dominantColor.b + (db / maxC - this.dominantColor.b) * alpha
      );
    }

    return {
      texture: this.texture,
      avgBrightness: this.avgBrightness,
      dominantColor: this.dominantColor,
    };
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
