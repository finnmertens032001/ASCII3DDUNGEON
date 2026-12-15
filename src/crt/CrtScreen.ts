import * as THREE from 'three';
import {
  CrtInputSource,
  CrtOpticsConfig,
  CrtOsdSettings,
  DEFAULT_OPTICS_CONFIG,
} from './types';
import { CrtAgingUniformState } from './CrtAging';

/**
 * Curved 4:3 CRT glass mesh, ping-pong phosphor persistence pipeline,
 * and single-pass WebGL2 GLSL3 optical CRT shader.
 */
export class CrtScreen {
  public readonly config: CrtOpticsConfig;
  public readonly geometry: THREE.PlaneGeometry;
  public readonly material: THREE.ShaderMaterial;
  public readonly mesh: THREE.Mesh;

  /** Invisible flat proxy plane at z = -0.08 used by clientToScreenUV raycasting */
  public readonly hitPlaneMesh: THREE.Mesh;

  public readonly contentBounds = new THREE.Vector4(0, 0, 1, 1);

  private sourceTexture: THREE.Texture | null = null;
  private sourceCanvasRef: HTMLCanvasElement | null = null;
  private sourceRgbaRef: Uint8Array | null = null;
  private sourceWidth = 0;
  private sourceHeight = 0;
  private sourceCrisp: boolean | undefined = undefined;

  // Ping-pong WebGLRenderTarget for phosphor persistence
  private persistTargetA: THREE.WebGLRenderTarget;
  private persistTargetB: THREE.WebGLRenderTarget;
  private persistPingIndex = 0;
  private persistScene: THREE.Scene;
  private persistCamera: THREE.OrthographicCamera;
  private persistMaterial: THREE.ShaderMaterial;
  private persistQuad: THREE.Mesh;
  private persistW = 800;
  private persistH = 600;

  // Power animation state
  private powerTargetOn = true;
  private powerAnimMode = 2; // 0=off, 1=turningOn, 2=on, 3=turningOff
  private powerTimer = 0;

  constructor(partialConfig?: Partial<CrtOpticsConfig>, initialPowerOn = true) {
    this.config = { ...DEFAULT_OPTICS_CONFIG, ...partialConfig };
    this.powerTargetOn = initialPowerOn;
    this.powerAnimMode = initialPowerOn ? 1 : 0;
    this.powerTimer = 0;

    // Curved glass mesh: 4.0 * 1.012 x 3.0 * 1.012, 36x28 segments
    this.geometry = new THREE.PlaneGeometry(4.0 * 1.012, 3.0 * 1.012, 36, 28);
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const nx = x / 2.0;
      const ny = y / 1.5;
      const r2 = nx * nx + ny * ny;
      const z = -0.145 + 0.065 * (1.0 - r2 * 0.5);
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();

    // Hit proxy plane at z = -0.08 covering exact 4.0 x 3.0 opening
    const hitGeo = new THREE.PlaneGeometry(4.0, 3.0, 1, 1);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitPlaneMesh = new THREE.Mesh(hitGeo, hitMat);
    this.hitPlaneMesh.position.set(0, 0, -0.08);
    this.hitPlaneMesh.name = 'CrtScreenHitPlane';

    // Persistence targets
    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.persistTargetA = new THREE.WebGLRenderTarget(this.persistW, this.persistH, rtOpts);
    this.persistTargetB = new THREE.WebGLRenderTarget(this.persistW, this.persistH, rtOpts);

    this.persistScene = new THREE.Scene();
    this.persistCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.persistMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uCurrTex: { value: null },
        uPrevTex: { value: null },
        uContentBounds: { value: this.contentBounds },
        uDecay: { value: this.config.persistenceDecay },
        uFloor: { value: this.config.persistenceFloor },
        uHasMonochrome: { value: 0.0 },
        uMonochrome: { value: new THREE.Vector3(1, 1, 1) },
        uPowerActive: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        out vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uCurrTex;
        uniform sampler2D uPrevTex;
        uniform vec4 uContentBounds;
        uniform float uDecay;
        uniform float uFloor;
        uniform float uHasMonochrome;
        uniform vec3 uMonochrome;
        uniform float uPowerActive;

        in vec2 vUv;
        out vec4 fragColor;

        void main() {
          vec3 curr = vec3(0.0);
          vec2 localUv = (vUv - uContentBounds.xy) / max(uContentBounds.zw, vec2(0.0001));
          if (localUv.x >= 0.0 && localUv.x <= 1.0 && localUv.y >= 0.0 && localUv.y <= 1.0) {
            curr = texture(uCurrTex, localUv).rgb;
            if (uHasMonochrome > 0.5) {
              float lum = dot(curr, vec3(0.299, 0.587, 0.114));
              curr = uMonochrome * lum;
            }
          }
          curr *= uPowerActive;
          vec3 prev = texture(uPrevTex, vUv).rgb;
          vec3 decayed = max(vec3(0.0), prev * uDecay - uFloor);
          fragColor = vec4(max(curr, decayed), 1.0);
        }
      `,
    });
    this.persistQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.persistMaterial);
    this.persistScene.add(this.persistQuad);

    this.material = this.buildGlassMaterial();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'CrtScreen';
  }

  private buildGlassMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        uSignalMap: { value: this.persistTargetA.texture },
        uOsdMap: { value: null },
        uOsdVisible: { value: 0.0 },
        uLightMap: { value: null },
        uBurnInMap: { value: null },
        uGlassWearMap: { value: null },
        uTime: { value: 0.0 },
        uTexelSize: { value: new THREE.Vector2(1 / 800, 1 / 600) },
        uScanlineCount: { value: 270.0 },

        // Optical parameters
        uCurvature: { value: this.config.curvature },
        uBloomStrength: { value: this.config.bloomStrength },
        uBeamBleedStrength: { value: this.config.beamBleedStrength },
        uScanlineStrength: { value: this.config.scanlineStrength },
        uTriadStrength: { value: this.config.triadStrength },
        uChromaticStrength: { value: this.config.chromaticStrength },
        uVignetteStrength: { value: this.config.vignetteStrength },
        uGlassHazeStrength: { value: this.config.glassHazeStrength },
        uInnerHaloStrength: { value: this.config.innerHaloStrength },
        uGlassReflectionStrength: { value: this.config.glassReflectionStrength },

        // Power animation
        uPowerMode: { value: this.powerAnimMode },
        uPowerProgress: { value: 0.0 },

        // OSD Deflection & Color uniforms
        uBrightness: { value: 0.5 },
        uContrast: { value: 0.5 },
        uHPos: { value: 0.0 },
        uVPos: { value: 0.0 },
        uHSize: { value: 1.0 },
        uVSize: { value: 1.0 },
        uPincushion: { value: 0.0 },
        uPinBalance: { value: 0.0 },
        uTrapezoid: { value: 0.0 },
        uParallelogram: { value: 0.0 },
        uRotation: { value: 0.0 },
        uRgbGain: { value: new THREE.Vector3(1, 1, 1) },
        uMoire: { value: 0.0 },

        // Aging & Degauss uniforms
        uAge: { value: 0.0 },
        uCathodeGain: { value: 1.0 },
        uContrastMul: { value: 1.0 },
        uGammaShift: { value: 1.0 },
        uGunFade: { value: new THREE.Vector3(1, 1, 1) },
        uConvergenceDrift: { value: 0.0 },
        uFocusSoften: { value: 0.0 },
        uExtraHalation: { value: 0.0 },
        uHvSag: { value: 0.0 },
        uHumBarStrength: { value: 0.0 },
        uCapWobble: { value: 0.0 },
        uPurityBlotch: { value: 0.0 },
        uDegaussEnvelope: { value: 0.0 },
        uDegaussPhase: { value: 0.0 },
        uCracklePulse: { value: 0.0 },
        uCrackleY: { value: 0.2 },
      },
      vertexShader: /* glsl */ `
        out vec2 vUv;
        out vec3 vNormalWorld;
        out vec3 vWorldPos;

        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform sampler2D uSignalMap;
        uniform sampler2D uOsdMap;
        uniform float uOsdVisible;
        uniform sampler2D uLightMap;
        uniform sampler2D uBurnInMap;
        uniform sampler2D uGlassWearMap;
        uniform float uTime;
        uniform vec2 uTexelSize;
        uniform float uScanlineCount;

        uniform float uCurvature;
        uniform float uBloomStrength;
        uniform float uBeamBleedStrength;
        uniform float uScanlineStrength;
        uniform float uTriadStrength;
        uniform float uChromaticStrength;
        uniform float uVignetteStrength;
        uniform float uGlassHazeStrength;
        uniform float uInnerHaloStrength;
        uniform float uGlassReflectionStrength;

        uniform int uPowerMode;
        uniform float uPowerProgress;

        uniform float uBrightness;
        uniform float uContrast;
        uniform float uHPos;
        uniform float uVPos;
        uniform float uHSize;
        uniform float uVSize;
        uniform float uPincushion;
        uniform float uPinBalance;
        uniform float uTrapezoid;
        uniform float uParallelogram;
        uniform float uRotation;
        uniform vec3 uRgbGain;
        uniform float uMoire;

        uniform float uAge;
        uniform float uCathodeGain;
        uniform float uContrastMul;
        uniform float uGammaShift;
        uniform vec3 uGunFade;
        uniform float uConvergenceDrift;
        uniform float uFocusSoften;
        uniform float uExtraHalation;
        uniform float uHvSag;
        uniform float uHumBarStrength;
        uniform float uCapWobble;
        uniform float uPurityBlotch;
        uniform float uDegaussEnvelope;
        uniform float uDegaussPhase;
        uniform float uCracklePulse;
        uniform float uCrackleY;

        in vec2 vUv;
        in vec3 vNormalWorld;
        in vec3 vWorldPos;
        out vec4 fragColor;

        float sdRoundedBox(vec2 p, vec2 b, float r) {
          vec2 q = abs(p) - b + vec2(r);
          return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
        }

        vec2 applyRasterDeflection(vec2 uv) {
          vec2 p = uv - 0.5;

          // Rotation
          float ca = cos(uRotation);
          float sa = sin(uRotation);
          p = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);

          // Position & Size
          p -= vec2(uHPos, uVPos);
          p /= max(vec2(uHSize, uVSize), vec2(0.25));

          // Parallelogram & Trapezoid
          p.x -= p.y * uParallelogram;
          p.x /= max(0.35, 1.0 + p.y * uTrapezoid);

          // Pincushion & Pin Balance
          float y2 = p.y * p.y;
          p.x -= p.x * y2 * uPincushion;
          p.x -= y2 * uPinBalance * 0.35;

          // HV bright-scene sag/bloom expansion
          p *= (1.0 - uHvSag);

          return p + 0.5;
        }

        vec3 sampleSignal(vec2 uv, float blurAmt) {
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
            return vec3(0.0);
          }
          vec3 col = texture(uSignalMap, uv).rgb;
          if (blurAmt > 0.001) {
            vec2 off = uTexelSize * (0.85 * blurAmt);
            vec3 b = (
              texture(uSignalMap, clamp(uv + vec2(off.x, 0.0), 0.0, 1.0)).rgb +
              texture(uSignalMap, clamp(uv - vec2(off.x, 0.0), 0.0, 1.0)).rgb +
              texture(uSignalMap, clamp(uv + vec2(0.0, off.y), 0.0, 1.0)).rgb +
              texture(uSignalMap, clamp(uv - vec2(0.0, off.y), 0.0, 1.0)).rgb
            ) * 0.25;
            col = mix(col, b, clamp(blurAmt * 0.65, 0.0, 0.78));
          }
          return col;
        }

        void main() {
          // 1. Barrel Distortion & Rounded-Rect Glass Mask
          vec2 c = vUv - 0.5;
          float r2 = dot(c, c);

          // Subtle horizontal capacitor wobble & degauss wobble
          float wobbleX = uCapWobble * sin(vUv.y * 44.0 + uTime * 37.7);
          float degaussX = sin(vUv.y * 9.5 + uDegaussPhase) * uDegaussEnvelope * 0.028;
          float degaussY = cos(vUv.x * 7.5 + uDegaussPhase * 0.85) * uDegaussEnvelope * 0.014;

          vec2 curvedUV = c * (1.0 + uCurvature * r2 * 2.0) + 0.5 + vec2(wobbleX + degaussX, degaussY);

          float maskDist = sdRoundedBox(curvedUV - 0.5, vec2(0.502, 0.502), 0.022);
          float glassMask = 1.0 - smoothstep(-0.004, 0.004, maskDist);
          if (glassMask <= 0.001) {
            fragColor = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }

          // 2. Power-On / Power-Off Tube Animation
          float beamScaleX = 1.0;
          float beamScaleY = 1.0;
          float beamFlash = 0.0;
          float tubeGlowMask = 1.0;
          if (uPowerMode == 0) {
            tubeGlowMask = 0.0;
          } else if (uPowerMode == 1) {
            float p = clamp(uPowerProgress, 0.0, 1.0);
            beamScaleX = mix(0.14, 1.0, smoothstep(0.0, 0.30, p));
            beamScaleY = mix(0.005, 1.0, smoothstep(0.10, 0.94, p));
            beamFlash = (1.0 - smoothstep(0.05, 0.58, p)) * 1.4;
          } else if (uPowerMode == 3) {
            float p = clamp(uPowerProgress, 0.0, 1.0);
            if (p < 0.55) {
              float k = smoothstep(0.0, 0.55, p);
              beamScaleY = mix(1.0, 0.006, k);
              beamFlash = k * 0.85;
            } else {
              float k = smoothstep(0.55, 0.96, p);
              beamScaleY = 0.006;
              beamScaleX = mix(1.0, 0.006, k);
              beamFlash = (1.0 - smoothstep(0.75, 1.0, p)) * 1.3;
              tubeGlowMask = 1.0 - smoothstep(0.90, 1.0, p);
            }
          }

          vec2 beamUV = (curvedUV - 0.5) / max(vec2(beamScaleX, beamScaleY), vec2(0.003)) + 0.5;
          float beamBounds = step(0.0, beamUV.x) * step(beamUV.x, 1.0) * step(0.0, beamUV.y) * step(beamUV.y, 1.0);

          // 3. OSD Raster Deflection Geometry (applied to underlying signal only)
          vec2 signalUV = applyRasterDeflection(beamUV);

          // 4. Chromatic Aberration, Corner Convergence Drift & Focus/Moire Softness
          vec2 radialDir = signalUV - 0.5;
          float radLen = length(radialDir);
          float cornerPow = pow(radLen * 1.414, 1.4);
          float caAmount = uChromaticStrength * (0.4 + cornerPow * 1.4) + uConvergenceDrift * uTexelSize.x * cornerPow;
          vec2 caOffset = (radLen > 1e-4 ? radialDir / radLen : vec2(1.0, 0.0)) * caAmount;

          // Degauss RGB swirl
          vec2 swirlOff = vec2(
            cos(uDegaussPhase + curvedUV.y * 8.0),
            sin(uDegaussPhase + curvedUV.x * 8.0)
          ) * (uDegaussEnvelope * 0.015);

          float blurAmt = uMoire * 1.25 + uFocusSoften;
          float rCh = sampleSignal(signalUV + caOffset + swirlOff, blurAmt).r;
          float gCh = sampleSignal(signalUV, blurAmt).g;
          float bCh = sampleSignal(signalUV - caOffset - swirlOff, blurAmt).b;
          vec3 rawSignal = vec3(rCh, gCh, bCh) * beamBounds * tubeGlowMask;

          // 5. Electron-Beam Bleed, 8-Tap Bloom & Tight Halo (never lifts black backgrounds)
          vec2 bloomStep = uTexelSize * (2.6 + uAge * 1.4);
          vec3 bSum = vec3(0.0);
          bSum += sampleSignal(signalUV + vec2(bloomStep.x, 0.0), 0.5);
          bSum += sampleSignal(signalUV - vec2(bloomStep.x, 0.0), 0.5);
          bSum += sampleSignal(signalUV + vec2(0.0, bloomStep.y), 0.5);
          bSum += sampleSignal(signalUV - vec2(0.0, bloomStep.y), 0.5);
          bSum += sampleSignal(signalUV + vec2(bloomStep.x, bloomStep.y) * 0.75, 0.5);
          bSum += sampleSignal(signalUV + vec2(-bloomStep.x, bloomStep.y) * 0.75, 0.5);
          bSum += sampleSignal(signalUV + vec2(bloomStep.x, -bloomStep.y) * 0.75, 0.5);
          bSum += sampleSignal(signalUV + vec2(-bloomStep.x, -bloomStep.y) * 0.75, 0.5);
          vec3 bloom = (bSum * 0.125) * beamBounds * tubeGlowMask;

          // Horizontal & vertical inter-scanline bleed from high-luminance pixels
          vec2 bleedX = vec2(uTexelSize.x * 1.8, 0.0);
          vec2 bleedY = vec2(0.0, uTexelSize.y * 1.35);
          vec3 hBleed = (sampleSignal(signalUV + bleedX, 0.0) + sampleSignal(signalUV - bleedX, 0.0)) * 0.5;
          vec3 vBleed = (sampleSignal(signalUV + bleedY, 0.0) + sampleSignal(signalUV - bleedY, 0.0)) * 0.5;
          vec3 hiH = max(vec3(0.0), hBleed - 0.35);
          vec3 hiV = max(vec3(0.0), vBleed - 0.42);
          rawSignal += (hiH * 0.72 + hiV * 0.45) * uBeamBleedStrength * beamBounds * tubeGlowMask;

          // OSD Composite AFTER raster geometry transforms (anchored in beamUV, still curved & scanlined)
          if (uOsdVisible > 0.5 && beamBounds > 0.5 && tubeGlowMask > 0.01) {
            vec4 osdPx = texture(uOsdMap, beamUV);
            rawSignal = mix(rawSignal, osdPx.rgb, osdPx.a);
          }

          // Contrast, Brightness, Color Temp & Aging Cathode/Gun Curves
          float cGain = mix(0.55, 1.55, uContrast) * uContrastMul;
          float bBias = (uBrightness - 0.5) * 0.24;
          vec3 color = (rawSignal - 0.5) * cGain + 0.5 + bBias;
          color = max(vec3(0.0), color);
          color *= uRgbGain * uGunFade * uCathodeGain;
          color = pow(max(color, vec3(0.0)), vec3(uGammaShift));

          // Tight high-contrast bloom + halo (only bright areas bloom; blacks stay 0)
          vec3 tightHalo = pow(max(bloom, vec3(0.0)), vec3(1.55)) * (0.36 + uExtraHalation);
          color += bloom * (uBloomStrength * 0.55) + tightHalo;

          // Power beam flash line during tube warm-up / collapse
          if (beamFlash > 0.001) {
            float centerLine = exp(-abs(curvedUV.y - 0.5) * 95.0);
            float centerDot = exp(-length(curvedUV - 0.5) * 28.0);
            color += vec3(0.75, 0.90, 1.0) * beamFlash * mix(centerLine, centerDot, step(0.55, uPowerProgress) * float(uPowerMode == 3));
          }

          // 6. Luminance-Adaptive Organic Scanlines (fwidth Nyquist-safe)
          float pixelLum = clamp(dot(color, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
          float scanPhase = curvedUV.y * uScanlineCount * 6.2831853;
          float scanFw = fwidth(scanPhase);
          float scanAA = 1.0 - smoothstep(2.2, 4.2, scanFw);
          float scanWave = 0.5 + 0.5 * cos(scanPhase);
          float beamShape = pow(max(0.001, scanWave), mix(1.38, 0.72, pixelLum));
          float scanMul = mix(1.0, mix(1.0 - uScanlineStrength, 1.0 + uScanlineStrength * 0.35, beamShape), scanAA);
          color *= scanMul;

          // 7. Staggered RGB Slot-Mask / Phosphor Triad (380 x 285, Nyquist-safe)
          float colPhase = curvedUV.x * 380.0 * 6.2831853;
          float colFw = fwidth(colPhase);
          float triadAA = 1.0 - smoothstep(2.4, 4.5, colFw);
          float stagger = mod(floor(curvedUV.x * 380.0), 2.0) * 1.5707963;
          vec3 triadWave = vec3(
            0.5 + 0.5 * cos(colPhase),
            0.5 + 0.5 * cos(colPhase - 2.0943951),
            0.5 + 0.5 * cos(colPhase - 4.1887902)
          );
          float slotDark = 0.88 + 0.12 * cos(curvedUV.y * 285.0 * 6.2831853 + stagger);
          vec3 triadMask = mix(vec3(1.0), (0.82 + 0.34 * triadWave) * slotDark, uTriadStrength * triadAA * (0.65 + 0.55 * pixelLum));
          color *= triadMask;

          // Magnetized corner purity blotches when aged (cleared temporarily by degauss)
          if (uPurityBlotch > 0.001) {
            float cornerDist = smoothstep(0.22, 0.68, length(curvedUV - 0.5));
            vec3 purityTint = vec3(
              1.0 + sin(curvedUV.x * 5.0 + 1.0) * uPurityBlotch,
              1.0 - cos(curvedUV.y * 4.5) * uPurityBlotch * 0.7,
              1.0 + sin((curvedUV.x - curvedUV.y) * 5.0) * uPurityBlotch
            );
            color *= mix(vec3(1.0), purityTint, cornerDist);
          }

          // Subtle phosphor burn-in ghost when aged
          if (uAge > 0.01) {
            float burn = texture(uBurnInMap, clamp(curvedUV, 0.0, 1.0)).r;
            color += vec3(0.18, 0.21, 0.16) * (burn * uAge * 0.055 * (1.0 - pixelLum * 0.5));
          }

          // 8. Flicker, Rolling Band, Aging Hum Bar, Edge Crackle & Vignette
          float flicker = 1.0 + (sin(uTime * 37.7) * 0.55 + sin(uTime * 61.3) * 0.45) * 0.014;
          float rollBand = 1.0 + smoothstep(0.75, 1.0, sin(curvedUV.y * 6.2831853 - uTime * 0.65)) * 0.022;
          float humBar = 1.0 - smoothstep(0.65, 1.0, sin(curvedUV.y * 6.2831853 + uTime * 3.8)) * uHumBarStrength;
          color *= flicker * rollBand * humBar;

          if (uCracklePulse > 0.01) {
            float edgeSpark = exp(-abs(curvedUV.x - 0.985) * 90.0) * exp(-abs(curvedUV.y - uCrackleY) * 35.0);
            color += vec3(0.65, 0.85, 1.0) * edgeSpark * uCracklePulse * 0.85;
          }

          float vig = 1.0 - smoothstep(0.30, 0.76, length(curvedUV - 0.5)) * uVignetteStrength;
          color *= vig;

          // 9. Volumetric Glass Haze & Curved-Edge Inner Halo
          vec3 hazeDirect = texture(uLightMap, vUv).rgb;
          vec3 hazeInward = texture(uLightMap, mix(vUv, vec2(0.5), 0.07)).rgb;
          float edgeProximity = smoothstep(0.28, 0.50, max(abs(curvedUV.x - 0.5), abs(curvedUV.y - 0.5)));
          color += (hazeDirect * 0.55 + hazeInward * 0.45) * uGlassHazeStrength * tubeGlowMask;
          color += hazeInward * edgeProximity * uInnerHaloStrength * tubeGlowMask;

          // 10. Subtle Glass Reflections (2-4%) & Aging Glass Wear
          vec3 N = normalize(vNormalWorld);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.8);

          // Curved diagonal sweep highlight + faint room ceiling + soft blurred window-pane/mullion
          float sweep = exp(-pow((curvedUV.x * 0.72 + curvedUV.y * 0.52) - 0.56, 2.0) * 18.0) * 0.38;
          float ceilingBand = smoothstep(0.62, 0.98, curvedUV.y) * 0.24;
          vec2 winUV = (curvedUV - vec2(0.22, 0.72)) * vec2(3.8, 3.2);
          float inWin = (1.0 - smoothstep(0.45, 0.58, abs(winUV.x))) * (1.0 - smoothstep(0.45, 0.58, abs(winUV.y)));
          float mullion = smoothstep(0.04, 0.11, abs(winUV.x)) * smoothstep(0.04, 0.11, abs(winUV.y));
          float windowRefl = inWin * mullion * 0.45;

          float reflBase = (fresnel * 0.55 + sweep + ceilingBand + windowRefl) * uGlassReflectionStrength;
          // Fade reflection slightly over bright screen areas so legibility is never harmed
          float screenFade = 1.0 - pixelLum * 0.55;
          vec3 reflColor = vec3(0.76, 0.84, 0.94) * clamp(reflBase * screenFade, 0.0, 0.04);

          if (uAge > 0.01) {
            vec4 wear = texture(uGlassWearMap, curvedUV);
            reflColor += wear.rgb * wear.a * uAge * 0.045 * (0.4 + 0.6 * fresnel);
          }

          color = (color + reflColor) * glassMask;

          fragColor = vec4(color, 1.0);
        }
      `,
    });
  }

  public setPower(on: boolean): void {
    if (this.powerTargetOn === on) return;
    this.powerTargetOn = on;
    this.powerAnimMode = on ? 1 : 3;
    this.powerTimer = 0;
  }

  public isPowerOn(): boolean {
    return this.powerTargetOn;
  }

  public getPowerGlowFactor(): number {
    if (this.powerAnimMode === 0) return 0;
    if (this.powerAnimMode === 2) return 1;
    if (this.powerAnimMode === 1) {
      return THREE.MathUtils.smoothstep(
        this.powerTimer / Math.max(0.01, this.config.powerOnDuration),
        0.05,
        0.95
      );
    }
    return (
      1.0 -
      THREE.MathUtils.smoothstep(
        this.powerTimer / Math.max(0.01, this.config.powerOffDuration),
        0.1,
        0.95
      )
    );
  }

  private syncSourceTexture(source: CrtInputSource): void {
    const crisp = Boolean(source.crispPixels);
    if (source.kind === 'canvas') {
      const c = source.canvas;
      const cw = c.width || 1;
      const ch = c.height || 1;
      if (
        !this.sourceTexture ||
        this.sourceCanvasRef !== c ||
        this.sourceWidth !== cw ||
        this.sourceHeight !== ch ||
        this.sourceCrisp !== crisp
      ) {
        this.sourceTexture?.dispose();
        const tex = new THREE.CanvasTexture(c);
        tex.minFilter = crisp ? THREE.NearestFilter : THREE.LinearFilter;
        tex.magFilter = crisp ? THREE.NearestFilter : THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        this.sourceTexture = tex;
        this.sourceCanvasRef = c;
        this.sourceRgbaRef = null;
        this.sourceCrisp = crisp;
      }
      this.sourceWidth = c.width || 1;
      this.sourceHeight = c.height || 1;
      this.sourceTexture.needsUpdate = true;
    } else {
      const { data, width, height } = source;
      if (
        !this.sourceTexture ||
        this.sourceRgbaRef !== data ||
        this.sourceWidth !== width ||
        this.sourceHeight !== height ||
        this.sourceCrisp !== crisp
      ) {
        this.sourceTexture?.dispose();
        const tex = new THREE.DataTexture(
          data,
          Math.max(1, width),
          Math.max(1, height),
          THREE.RGBAFormat,
          THREE.UnsignedByteType
        );
        tex.flipY = true;
        tex.minFilter = crisp ? THREE.NearestFilter : THREE.LinearFilter;
        tex.magFilter = crisp ? THREE.NearestFilter : THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        this.sourceTexture = tex;
        this.sourceRgbaRef = data;
        this.sourceCanvasRef = null;
        this.sourceWidth = width;
        this.sourceHeight = height;
        this.sourceCrisp = crisp;
      }
      this.sourceTexture.needsUpdate = true;
    }

    // Compute 4:3 letterbox / fit contentBounds
    const screenAspect = 4.0 / 3.0;
    const srcAspect = this.sourceWidth / Math.max(1, this.sourceHeight);
    if (Math.abs(srcAspect - screenAspect) < 0.005) {
      this.contentBounds.set(0, 0, 1, 1);
    } else if (srcAspect > screenAspect) {
      const spanV = screenAspect / srcAspect;
      this.contentBounds.set(0, (1 - spanV) * 0.5, 1, spanV);
    } else {
      const spanU = srcAspect / screenAspect;
      this.contentBounds.set((1 - spanU) * 0.5, 0, spanU, 1);
    }
  }

  /**
   * Maps a screen-plane UV (u: 0..1 left->right, v: 0..1 top->bottom) through
   * approximate inverse barrel + content bounds so pointer events map accurately onto
   * the wrapped source canvas/framebuffer.
   */
  public screenUVToContentUV(u: number, v: number): {
    contentU: number;
    contentV: number;
    insideContent: boolean;
  } {
    // Barrel forward in shader is: curved = c * (1 + k * 2 * r2) + 0.5
    // Inverse approximation via 2 Newton steps
    const cx = u - 0.5;
    const cy = v - 0.5;
    let ux = cx;
    let uy = cy;
    const k2 = this.config.curvature * 2.0;
    for (let i = 0; i < 2; i++) {
      const r2 = ux * ux + uy * uy;
      const s = 1.0 + k2 * r2;
      ux = cx / s;
      uy = cy / s;
    }
    const barrelU = ux + 0.5;
    // v here is top->bottom (0 at top, 1 at bottom), while GL UV has 0 at bottom
    const barrelGlV = 1.0 - (uy + 0.5);

    const b = this.contentBounds;
    const contentU = (barrelU - b.x) / Math.max(1e-4, b.z);
    const contentGlV = (barrelGlV - b.y) / Math.max(1e-4, b.w);
    const contentV = 1.0 - contentGlV;
    const insideContent =
      contentU >= 0 && contentU <= 1 && contentV >= 0 && contentV <= 1;
    return { contentU, contentV, insideContent };
  }

  public updateAndRenderPersistence(
    renderer: THREE.WebGLRenderer,
    source: CrtInputSource,
    osdTexture: THREE.Texture,
    osdVisible: boolean,
    osdSettings: CrtOsdSettings,
    lightMap: THREE.Texture,
    burnInMap: THREE.Texture,
    glassWearMap: THREE.Texture,
    aging: CrtAgingUniformState,
    dt: number,
    elapsed: number
  ): void {
    this.syncSourceTexture(source);

    // Advance power animation
    let powerProgress = 1.0;
    if (this.powerAnimMode === 1) {
      this.powerTimer += dt;
      powerProgress = Math.min(1, this.powerTimer / Math.max(0.01, this.config.powerOnDuration));
      if (powerProgress >= 1) this.powerAnimMode = 2;
    } else if (this.powerAnimMode === 3) {
      this.powerTimer += dt;
      powerProgress = Math.min(1, this.powerTimer / Math.max(0.01, this.config.powerOffDuration));
      if (powerProgress >= 1) this.powerAnimMode = 0;
    } else if (this.powerAnimMode === 0) {
      powerProgress = 0;
    }

    // Resize persistence targets if source resolution changed meaningfully
    const targetW = Math.min(1024, Math.max(320, this.sourceWidth));
    const targetH = Math.min(768, Math.max(240, this.sourceHeight));
    if (this.persistW !== targetW || this.persistH !== targetH) {
      this.persistW = targetW;
      this.persistH = targetH;
      this.persistTargetA.setSize(targetW, targetH);
      this.persistTargetB.setSize(targetW, targetH);
    }

    // Ping-pong phosphor persistence pass
    const readTarget = this.persistPingIndex === 0 ? this.persistTargetA : this.persistTargetB;
    const writeTarget = this.persistPingIndex === 0 ? this.persistTargetB : this.persistTargetA;

    const pu = this.persistMaterial.uniforms;
    pu.uCurrTex.value = this.sourceTexture;
    pu.uPrevTex.value = readTarget.texture;
    pu.uHasMonochrome.value = source.monochrome ? 1.0 : 0.0;
    if (source.monochrome) {
      pu.uMonochrome.value.set(source.monochrome[0], source.monochrome[1], source.monochrome[2]);
    }
    pu.uPowerActive.value = this.powerAnimMode === 0 ? 0.0 : 1.0;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(writeTarget);
    renderer.render(this.persistScene, this.persistCamera);
    renderer.setRenderTarget(prevTarget);
    this.persistPingIndex = 1 - this.persistPingIndex;

    // Update main CRT glass uniforms
    const u = this.material.uniforms;
    u.uSignalMap.value = writeTarget.texture;
    u.uOsdMap.value = osdTexture;
    u.uOsdVisible.value = osdVisible ? 1.0 : 0.0;
    u.uLightMap.value = lightMap;
    u.uBurnInMap.value = burnInMap;
    u.uGlassWearMap.value = glassWearMap;
    u.uTime.value = elapsed;
    u.uTexelSize.value.set(1 / this.persistW, 1 / this.persistH);
    u.uScanlineCount.value = Math.min(320, Math.max(200, Math.round(this.persistH * 0.45)));

    u.uPowerMode.value = this.powerAnimMode;
    u.uPowerProgress.value = powerProgress;

    // OSD Settings -> Shader Geometry & Color
    u.uBrightness.value = osdSettings.brightness / 100;
    u.uContrast.value = osdSettings.contrast / 100;
    u.uHPos.value = ((osdSettings.hPosition - 50) / 50) * 0.14;
    u.uVPos.value = ((osdSettings.vPosition - 50) / 50) * 0.14;
    u.uHSize.value = 0.72 + (osdSettings.hSize / 100) * 0.56;
    u.uVSize.value = 0.72 + (osdSettings.vSize / 100) * 0.56;
    u.uPincushion.value = ((osdSettings.pincushion - 50) / 50) * 0.24;
    u.uPinBalance.value = ((osdSettings.pinBalance - 50) / 50) * 0.22;
    u.uTrapezoid.value = ((osdSettings.trapezoid - 50) / 50) * 0.24;
    u.uParallelogram.value = ((osdSettings.parallelogram - 50) / 50) * 0.20;
    u.uRotation.value = ((osdSettings.rotation - 50) / 50) * 0.14;
    u.uMoire.value = osdSettings.moire / 100;

    // Color temp presets + RGB gains
    let presetR = 1.0;
    let presetG = 1.0;
    let presetB = 1.0;
    if (osdSettings.colorTempPreset === '6500K') {
      presetR = 1.03;
      presetG = 1.00;
      presetB = 0.94;
    } else if (osdSettings.colorTempPreset === '9300K') {
      presetR = 0.92;
      presetG = 0.98;
      presetB = 1.08;
    }
    const rGain = presetR * (0.6 + (osdSettings.redGain / 100) * 0.8);
    const gGain = presetG * (0.6 + (osdSettings.greenGain / 100) * 0.8);
    const bGain = presetB * (0.6 + (osdSettings.blueGain / 100) * 0.8);
    u.uRgbGain.value.set(rGain, gGain, bGain);

    // Aging & Degauss
    u.uAge.value = aging.age;
    u.uCathodeGain.value = aging.cathodeGain;
    u.uContrastMul.value = aging.contrastMul;
    u.uGammaShift.value = aging.gammaShift;
    u.uGunFade.value.copy(aging.gunFade);
    u.uConvergenceDrift.value = aging.convergenceDrift;
    u.uFocusSoften.value = aging.focusSoften;
    u.uExtraHalation.value = aging.extraHalation;
    u.uHvSag.value = aging.hvSag;
    u.uHumBarStrength.value = aging.humBarStrength;
    u.uCapWobble.value = aging.capWobble;
    u.uPurityBlotch.value = aging.purityBlotch;
    u.uDegaussEnvelope.value = aging.degaussEnvelope;
    u.uDegaussPhase.value = aging.degaussPhase;
    u.uCracklePulse.value = aging.cracklePulse;
    u.uCrackleY.value = aging.crackleY;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.hitPlaneMesh.geometry.dispose();
    (this.hitPlaneMesh.material as THREE.Material).dispose();
    this.persistTargetA.dispose();
    this.persistTargetB.dispose();
    this.persistMaterial.dispose();
    this.persistQuad.geometry.dispose();
    this.sourceTexture?.dispose();
  }
}
