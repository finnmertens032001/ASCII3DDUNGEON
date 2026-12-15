import * as THREE from 'three';

export type CrtInputSource =
  | {
      kind: 'canvas';
      canvas: HTMLCanvasElement;
      crispPixels?: boolean;
      monochrome?: [number, number, number] | null;
    }
  | {
      kind: 'rgba';
      data: Uint8Array;
      width: number;
      height: number;
      crispPixels?: boolean;
      monochrome?: [number, number, number] | null;
    };

export type ColorTempPreset = '6500K' | '9300K' | 'User';

export interface CrtOsdSettings {
  brightness: number;
  contrast: number;
  hPosition: number;
  vPosition: number;
  hSize: number;
  vSize: number;
  pincushion: number;
  pinBalance: number;
  trapezoid: number;
  parallelogram: number;
  rotation: number;
  colorTempPreset: ColorTempPreset;
  redGain: number;
  greenGain: number;
  blueGain: number;
  moire: number;
  osdPosition: number;
}

export const DEFAULT_OSD_SETTINGS: CrtOsdSettings = {
  brightness: 50,
  contrast: 50,
  hPosition: 50,
  vPosition: 50,
  hSize: 50,
  vSize: 50,
  pincushion: 50,
  pinBalance: 50,
  trapezoid: 50,
  parallelogram: 50,
  rotation: 50,
  colorTempPreset: '6500K',
  redGain: 50,
  greenGain: 50,
  blueGain: 50,
  moire: 0,
  osdPosition: 50,
};

export interface CrtBezelConfig {
  screenWidth: number;
  screenHeight: number;
  bezelThickness: number;
  bezelChinExtra: number;
  bezelDepth: number;
  bezelInnerRadius: number;
  bezelOuterRadius: number;
  cornerZDrop: number;
  bezelGlossiness: number;
  bezelLightReach: number;
  perimeterSegments: number;
}

export const DEFAULT_BEZEL_CONFIG: CrtBezelConfig = {
  screenWidth: 4.0,
  screenHeight: 3.0,
  bezelThickness: 0.44,
  bezelChinExtra: 0.08,
  bezelDepth: 0.28,
  bezelInnerRadius: 0.12,
  bezelOuterRadius: 0.20,
  cornerZDrop: 0.035,
  bezelGlossiness: 0.56,
  bezelLightReach: 1.45,
  perimeterSegments: 176,
};

export interface CrtOpticsConfig {
  curvature: number;
  powerOnDuration: number;
  powerOffDuration: number;
  bloomStrength: number;
  beamBleedStrength: number;
  scanlineStrength: number;
  triadStrength: number;
  chromaticStrength: number;
  vignetteStrength: number;
  glassHazeStrength: number;
  innerHaloStrength: number;
  glassReflectionStrength: number;
  persistenceDecay: number;
  persistenceFloor: number;
}

export const DEFAULT_OPTICS_CONFIG: CrtOpticsConfig = {
  curvature: 0.042,
  powerOnDuration: 0.65,
  powerOffDuration: 0.44,
  bloomStrength: 0.34,
  beamBleedStrength: 0.22,
  scanlineStrength: 0.21,
  triadStrength: 0.09,
  chromaticStrength: 0.0018,
  vignetteStrength: 0.22,
  glassHazeStrength: 0.048,
  innerHaloStrength: 0.095,
  glassReflectionStrength: 0.034,
  persistenceDecay: 0.38,
  persistenceFloor: 0.004,
};

export interface ClientScreenHit {
  inside: boolean;
  /** Screen UV in [0..1] x [0..1] where (0,0) is top-left and (1,1) is bottom-right */
  u: number;
  /** Screen UV top-to-bottom (0 = top, 1 = bottom) */
  v: number;
  /** Content-bounds normalized UV in [0..1] x [0..1] accounting for letterbox & barrel warp */
  contentU: number;
  contentV: number;
  insideContent: boolean;
}

export interface CrtSystemHooks {
  onOpenGameMenu?: () => void;
  getSyncInfo?: () => { hKhz: string; vHz: string };
}

export interface CrtShellOptions {
  container: HTMLElement;
  source: CrtInputSource;
  age?: number;
  bezelConfig?: Partial<CrtBezelConfig>;
  opticsConfig?: Partial<CrtOpticsConfig>;
  initialPowerOn?: boolean;
  audioMuted?: boolean;
  systemHooks?: CrtSystemHooks;
  onFrame?: (dt: number, elapsed: number) => void;
}

export interface ScreenLightStats {
  texture: THREE.DataTexture;
  avgBrightness: number;
  dominantColor: THREE.Color;
}
