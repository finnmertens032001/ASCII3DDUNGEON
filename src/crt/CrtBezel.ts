import * as THREE from 'three';
import { CrtBezelConfig, DEFAULT_BEZEL_CONFIG } from './types';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PerimeterSample {
  x: number;
  y: number;
  nx: number;
  ny: number;
  cornerFactor: number;
  arcU: number;
}

/**
 * Generates an ordered loop of `segments` points around a rounded rectangle
 * centered at (cx, cy) with exact segment allocation per side/corner so inner
 * and outer loops pair without corner twist.
 */
function sampleRoundedRectPerimeter(
  halfW: number,
  halfH: number,
  radius: number,
  cx: number,
  cy: number
): PerimeterSample[] {
  const r = Math.min(radius, halfW * 0.45, halfH * 0.45);
  const ix = halfW - r;
  const iy = halfH - r;

  // 30*2 + 22*2 + 18*4 = 176 segments exactly
  const segH = 30;
  const segV = 22;
  const segC = 18;
  const samples: PerimeterSample[] = [];

  const pushPt = (px: number, py: number, nx: number, ny: number, cornerFactor: number, arcU: number) => {
    samples.push({ x: cx + px, y: cy + py, nx, ny, cornerFactor, arcU });
  };

  let idx = 0;
  const total = segH * 2 + segV * 2 + segC * 4;

  // Top edge: (-ix, +halfH) -> (+ix, +halfH)
  for (let i = 0; i < segH; i++) {
    const t = i / segH;
    pushPt(-ix + t * (2 * ix), halfH, 0, 1, 0, idx++ / total);
  }
  // Top-right corner: pi/2 -> 0
  for (let i = 0; i < segC; i++) {
    const t = i / segC;
    const a = Math.PI * 0.5 * (1 - t);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushPt(ix + ca * r, iy + sa * r, ca, sa, Math.sin(t * Math.PI), idx++ / total);
  }
  // Right edge: (+halfW, +iy) -> (+halfW, -iy)
  for (let i = 0; i < segV; i++) {
    const t = i / segV;
    pushPt(halfW, iy - t * (2 * iy), 1, 0, 0, idx++ / total);
  }
  // Bottom-right corner: 0 -> -pi/2
  for (let i = 0; i < segC; i++) {
    const t = i / segC;
    const a = -Math.PI * 0.5 * t;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushPt(ix + ca * r, -iy + sa * r, ca, sa, Math.sin(t * Math.PI), idx++ / total);
  }
  // Bottom edge: (+ix, -halfH) -> (-ix, -halfH)
  for (let i = 0; i < segH; i++) {
    const t = i / segH;
    pushPt(ix - t * (2 * ix), -halfH, 0, -1, 0, idx++ / total);
  }
  // Bottom-left corner: -pi/2 -> -pi
  for (let i = 0; i < segC; i++) {
    const t = i / segC;
    const a = -Math.PI * 0.5 - Math.PI * 0.5 * t;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushPt(-ix + ca * r, -iy + sa * r, ca, sa, Math.sin(t * Math.PI), idx++ / total);
  }
  // Left edge: (-halfW, -iy) -> (-halfW, +iy)
  for (let i = 0; i < segV; i++) {
    const t = i / segV;
    pushPt(-halfW, -iy + t * (2 * iy), -1, 0, 0, idx++ / total);
  }
  // Top-left corner: pi -> pi/2
  for (let i = 0; i < segC; i++) {
    const t = i / segC;
    const a = Math.PI - Math.PI * 0.5 * t;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushPt(-ix + ca * r, iy + sa * r, ca, sa, Math.sin(t * Math.PI), idx++ / total);
  }

  return samples;
}

function createBezelPlasticMaps(bezelGlossiness: number) {
  const size = 512;
  const rng = createSeededRng(19890421);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const aImg = actx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  const bImg = bctx.createImageData(size, size);

  const baseRough = Math.round((1 - bezelGlossiness) * 255); // ~112 for 0.56 glossiness

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const grain = (rng() - 0.5) * 10;
      const micro = Math.sin(x * 0.27 + y * 0.19) * 1.5 + (rng() - 0.5) * 6;

      // Dark warm grey-beige retro plastic: rgb(54, 51, 45)
      aImg.data[i] = Math.min(255, Math.max(0, Math.round(54 + grain * 0.75)));
      aImg.data[i + 1] = Math.min(255, Math.max(0, Math.round(51 + grain * 0.72)));
      aImg.data[i + 2] = Math.min(255, Math.max(0, Math.round(45 + grain * 0.68)));
      aImg.data[i + 3] = 255;

      const rVal = Math.min(255, Math.max(20, Math.round(baseRough + micro * 2.2)));
      rImg.data[i] = rVal;
      rImg.data[i + 1] = rVal;
      rImg.data[i + 2] = rVal;
      rImg.data[i + 3] = 255;

      const bVal = Math.min(255, Math.max(0, Math.round(128 + grain * 3.8 + micro * 2.5)));
      bImg.data[i] = bVal;
      bImg.data[i + 1] = bVal;
      bImg.data[i + 2] = bVal;
      bImg.data[i + 3] = 255;
    }
  }

  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  // Subtle molded wear scuffs and polished streaks
  for (let s = 0; s < 48; s++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const len = 18 + rng() * 64;
    const ang = (rng() - 0.5) * 0.65;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    const lighter = rng() > 0.5;

    actx.strokeStyle = lighter ? 'rgba(84, 79, 71, 0.09)' : 'rgba(32, 30, 26, 0.11)';
    actx.lineWidth = 1 + rng() * 2.5;
    actx.beginPath();
    actx.moveTo(sx, sy);
    actx.lineTo(ex, ey);
    actx.stroke();

    // Polished streak -> slightly lower roughness
    rctx.strokeStyle = lighter ? 'rgba(68, 68, 68, 0.18)' : 'rgba(148, 148, 148, 0.14)';
    rctx.lineWidth = 1 + rng() * 2.2;
    rctx.beginPath();
    rctx.moveTo(sx, sy);
    rctx.lineTo(ex, ey);
    rctx.stroke();

    // Fine scratch line in bump map
    bctx.strokeStyle = lighter ? 'rgba(155, 155, 155, 0.20)' : 'rgba(95, 95, 95, 0.22)';
    bctx.lineWidth = 0.8 + rng() * 0.8;
    bctx.beginPath();
    bctx.moveTo(sx, sy);
    bctx.lineTo(ex, ey);
    bctx.stroke();
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  return { albedoMap, roughnessMap, bumpMap };
}

/**
 * Procedural screen-lit chunky beveled 4:3 CRT bezel.
 * Sweeps a 176-segment rounded-rectangle perimeter using an 11-point cross-section
 * profile and lights the plastic solely from the CRT screen light map.
 */
export class CrtBezel {
  public readonly config: CrtBezelConfig;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.ShaderMaterial;
  public readonly mesh: THREE.Mesh;
  private readonly maps: {
    albedoMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
  };

  constructor(partialConfig?: Partial<CrtBezelConfig>) {
    this.config = { ...DEFAULT_BEZEL_CONFIG, ...partialConfig };
    this.maps = createBezelPlasticMaps(this.config.bezelGlossiness);
    this.geometry = this.buildGeometry();
    this.material = this.buildMaterial();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'CrtBezel';
  }

  private buildGeometry(): THREE.BufferGeometry {
    const cfg = this.config;
    const halfInW = cfg.screenWidth * 0.5;
    const halfInH = cfg.screenHeight * 0.5;
    const halfOutW = halfInW + cfg.bezelThickness;
    const halfOutH = halfInH + cfg.bezelThickness + cfg.bezelChinExtra * 0.5;
    const outerCenterY = -0.35 * cfg.bezelChinExtra;

    const innerLoop = sampleRoundedRectPerimeter(halfInW, halfInH, cfg.bezelInnerRadius, 0, 0);
    const outerLoop = sampleRoundedRectPerimeter(halfOutW, halfOutH, cfg.bezelOuterRadius, 0, outerCenterY);
    const segCount = innerLoop.length; // 176

    // 11-point cross-section profile: [s (0..1), z, lipFactor]
    const profile: ReadonlyArray<[number, number, number]> = [
      [0.00, -0.145, 0.35],
      [0.024, -0.052, 0.86],
      [0.056, 0.068, 1.00],
      [0.105, 0.132, 0.72],
      [0.195, 0.156, 0.24],
      [0.365, 0.162, 0.08],
      [0.560, 0.150, 0.04],
      [0.745, 0.112, 0.02],
      [0.875, 0.030, 0.00],
      [0.955, -0.075, 0.00],
      [1.000, -cfg.bezelDepth * 0.65, 0.00],
    ];
    const profCount = profile.length; // 11

    // Duplicate column at segCount so UV wraps cleanly at seam
    const cols = segCount + 1;
    const vertCount = cols * profCount;

    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const lipFactors = new Float32Array(vertCount);
    const edgeDists = new Float32Array(vertCount);
    const screenUVs = new Float32Array(vertCount * 2);

    for (let i = 0; i < cols; i++) {
      const si = i % segCount;
      const pIn = innerLoop[si];
      const pOut = outerLoop[si];
      const uWrap = i / segCount;

      const screenEdgeU = Math.min(1, Math.max(0, pIn.x / cfg.screenWidth + 0.5));
      const screenEdgeV = Math.min(1, Math.max(0, pIn.y / cfg.screenHeight + 0.5));

      for (let j = 0; j < profCount; j++) {
        const [s, baseZ, lip] = profile[j];
        const vIdx = i * profCount + j;

        const x = pIn.x + (pOut.x - pIn.x) * s;
        const y = pIn.y + (pOut.y - pIn.y) * s;
        const cornerZ = cfg.cornerZDrop * pIn.cornerFactor * Math.min(1, s * 2.6);
        const z = baseZ - cornerZ;

        positions[vIdx * 3] = x;
        positions[vIdx * 3 + 1] = y;
        positions[vIdx * 3 + 2] = z;

        // Tile plastic texture smoothly around perimeter & cross-section
        uvs[vIdx * 2] = uWrap * 6.0;
        uvs[vIdx * 2 + 1] = s * 1.4;

        lipFactors[vIdx] = lip;
        edgeDists[vIdx] = s;
        screenUVs[vIdx * 2] = screenEdgeU;
        screenUVs[vIdx * 2 + 1] = screenEdgeV;
      }
    }

    const indices: number[] = [];
    for (let i = 0; i < segCount; i++) {
      for (let j = 0; j < profCount - 1; j++) {
        const a = i * profCount + j;
        const b = (i + 1) * profCount + j;
        const c = (i + 1) * profCount + (j + 1);
        const d = i * profCount + (j + 1);
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setAttribute('aLipFactor', new THREE.BufferAttribute(lipFactors, 1));
    geom.setAttribute('aEdgeDist', new THREE.BufferAttribute(edgeDists, 1));
    geom.setAttribute('aScreenUV', new THREE.BufferAttribute(screenUVs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    // Weld normals across the UV wrap seam (col 0 === col segCount)
    const normAttr = geom.attributes.normal as THREE.BufferAttribute;
    for (let j = 0; j < profCount; j++) {
      const idx0 = j;
      const idxLast = segCount * profCount + j;
      const nx = normAttr.getX(idx0) + normAttr.getX(idxLast);
      const ny = normAttr.getY(idx0) + normAttr.getY(idxLast);
      const nz = normAttr.getZ(idx0) + normAttr.getZ(idxLast);
      const len = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(idx0, nx / len, ny / len, nz / len);
      normAttr.setXYZ(idxLast, nx / len, ny / len, nz / len);
    }
    normAttr.needsUpdate = true;

    return geom;
  }

  private buildMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uAlbedoMap: { value: this.maps.albedoMap },
        uRoughnessMap: { value: this.maps.roughnessMap },
        uBumpMap: { value: this.maps.bumpMap },
        uLightMap: { value: null },
        uAvgBrightness: { value: 0.0 },
        uDominantColor: { value: new THREE.Color(0.2, 0.2, 0.2) },
        uBezelLightReach: { value: this.config.bezelLightReach },
        uPowerGlow: { value: 1.0 },
        uAgingYellowing: { value: 0.0 },
        uScreenHalfSize: {
          value: new THREE.Vector2(this.config.screenWidth * 0.5, this.config.screenHeight * 0.5),
        },
      },
      vertexShader: /* glsl */ `
        attribute float aLipFactor;
        attribute float aEdgeDist;
        attribute vec2 aScreenUV;

        varying vec2 vUv;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        varying float vLipFactor;
        varying float vEdgeDist;
        varying vec2 vScreenUV;

        void main() {
          vUv = uv;
          vLipFactor = aLipFactor;
          vEdgeDist = aEdgeDist;
          vScreenUV = aScreenUV;

          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vNormalWorld = normalize(mat3(modelMatrix) * normal);

          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAlbedoMap;
        uniform sampler2D uRoughnessMap;
        uniform sampler2D uBumpMap;
        uniform sampler2D uLightMap;
        uniform float uAvgBrightness;
        uniform vec3 uDominantColor;
        uniform float uBezelLightReach;
        uniform float uPowerGlow;
        uniform float uAgingYellowing;
        uniform vec2 uScreenHalfSize;

        varying vec2 vUv;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        varying float vLipFactor;
        varying float vEdgeDist;
        varying vec2 vScreenUV;

        void main() {
          vec3 baseAlbedo = texture2D(uAlbedoMap, vUv).rgb;
          float rough = clamp(texture2D(uRoughnessMap, vUv).r, 0.14, 0.92);

          // Optional vintage plastic yellowing from CRT aging
          vec3 yellowTint = vec3(1.16, 1.04, 0.72);
          baseAlbedo = mix(baseAlbedo, baseAlbedo * yellowTint, uAgingYellowing * 0.65);

          // Micro-bump normal perturbation from procedural bump map
          float bC = texture2D(uBumpMap, vUv).r;
          float bX = texture2D(uBumpMap, vUv + vec2(1.0 / 512.0, 0.0)).r;
          float bY = texture2D(uBumpMap, vUv + vec2(0.0, 1.0 / 512.0)).r;
          vec3 N = normalize(vNormalWorld);
          vec3 upRef = abs(N.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(upRef, N));
          vec3 B = cross(N, T);
          N = normalize(N + (T * (bC - bX) + B * (bC - bY)) * 1.15);

          vec3 V = normalize(cameraPosition - vWorldPos);

          // Sample multi-tier screen irradiance from smoothed 48x30 light map
          vec2 uvEdge = vScreenUV;
          vec2 uvMid = mix(vScreenUV, vec2(0.5), 0.32);
          vec2 uvFar = mix(vScreenUV, vec2(0.5), 0.72);

          vec3 edgeLight = texture2D(uLightMap, uvEdge).rgb;
          vec3 midLight = texture2D(uLightMap, uvMid).rgb;
          vec3 farLight = texture2D(uLightMap, uvFar).rgb;
          vec3 screenGlow = uDominantColor * (0.14 + uAvgBrightness * 0.85);

          // Direction from nearest screen emission point toward this bezel fragment
          vec3 screenPoint = vec3(
            clamp(vWorldPos.x, -uScreenHalfSize.x * 0.92, uScreenHalfSize.x * 0.92),
            clamp(vWorldPos.y, -uScreenHalfSize.y * 0.92, uScreenHalfSize.y * 0.92),
            -0.08
          );
          vec3 L = normalize(screenPoint - vWorldPos);
          vec3 Lcenter = normalize(vec3(0.0, 0.0, -0.05) - vWorldPos);

          float wrapEdge = clamp(dot(N, L) * 0.58 + 0.42, 0.0, 1.0);
          float wrapMid = clamp(dot(N, Lcenter) * 0.52 + 0.48, 0.0, 1.0);
          float outerFalloff = 1.0 - smoothstep(0.08, 0.98, vEdgeDist);

          vec3 diffuseIrradiance =
            edgeLight * wrapEdge * 0.78 +
            midLight * wrapMid * 0.46 +
            farLight * 0.24 +
            screenGlow * 0.16;

          vec3 diffuse = baseAlbedo * diffuseIrradiance * uBezelLightReach * (0.28 + 0.72 * outerFalloff);

          // Sharp glossy inner-lip specular streaks + broader front-face specular
          vec3 H = normalize(L + V);
          float ndh = max(0.0, dot(N, H));
          float lipSpec = pow(ndh, mix(72.0, 26.0, rough)) * vLipFactor * 0.95;
          float frontSpec = pow(ndh, mix(24.0, 8.0, rough)) * (1.0 - vEdgeDist * 0.75) * 0.14;
          vec3 specColor = (edgeLight * 0.75 + midLight * 0.25) * (lipSpec + frontSpec) * uBezelLightReach;

          // Grazing Fresnel rim bounce + tight inner-rim edge glow
          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
          vec3 fresnelBounce = (midLight * 0.55 + screenGlow * 0.45) * fresnel * 0.26 * (1.0 - vEdgeDist * 0.65);

          float innerRimGlow = exp(-vEdgeDist * 13.0);
          vec3 rimLight = edgeLight * innerRimGlow * 0.46 * uBezelLightReach;

          // Very faint baseline dark plastic readability so silhouette stays grounded when screen is dark
          vec3 darkAmbient = baseAlbedo * (0.045 + uAvgBrightness * 0.08) * (0.35 + 0.65 * clamp(N.z * 0.5 + 0.5, 0.0, 1.0));

          vec3 color = (diffuse + specColor + fresnelBounce + rimLight) * uPowerGlow + darkAmbient;

          // Smooth fade of outer silhouette into pure #000000 void
          float edgeMask = 1.0 - smoothstep(0.84, 1.0, vEdgeDist);
          color *= edgeMask;

          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
  }

  public update(
    lightMap: THREE.Texture,
    avgBrightness: number,
    dominantColor: THREE.Color,
    powerGlow: number,
    agingYellowing: number
  ): void {
    const u = this.material.uniforms;
    u.uLightMap.value = lightMap;
    u.uAvgBrightness.value = avgBrightness;
    u.uDominantColor.value.copy(dominantColor);
    u.uPowerGlow.value = powerGlow;
    u.uAgingYellowing.value = agingYellowing;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.maps.albedoMap.dispose();
    this.maps.roughnessMap.dispose();
    this.maps.bumpMap.dispose();
  }
}
