import * as THREE from 'three';
import { CrtAging } from './CrtAging';
import { CrtAudio } from './CrtAudio';
import { CrtBezel } from './CrtBezel';
import { CrtOsd } from './CrtOsd';
import { CrtScreen } from './CrtScreen';
import { ScreenLightSampler } from './ScreenLightSampler';
import {
  ClientScreenHit,
  CrtInputSource,
  CrtShellOptions,
} from './types';

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _lookTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Standalone, reusable Three.js / WebGL2 CRT monitor wrapper.
 * Renders only the glowing 4:3 CRT screen + screen-lit plastic bezel in a pure #000000 void.
 */
export class CrtShell {
  public readonly container: HTMLElement;
  public readonly isSoftwareGl: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  public readonly bezel: CrtBezel;
  public readonly screen: CrtScreen;
  public readonly lightSampler: ScreenLightSampler;
  public readonly aging: CrtAging;
  public readonly audio: CrtAudio;
  public readonly osd: CrtOsd;

  private source: CrtInputSource;
  private onFrame?: (dt: number, elapsed: number) => void;

  private baseCameraZ = 8.4;
  private width = 800;
  private height = 600;
  private frameId = 0;
  private timeoutId = 0;
  private disposed = false;
  private lastTs = 0;
  private elapsed = 0;

  private readonly onResizeBound: () => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onPointerUnlockBound: () => void;

  constructor(options: CrtShellOptions) {
    this.container = options.container;
    this.source = options.source;
    this.onFrame = options.onFrame;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.outline = 'none';
    this.renderer.domElement.tabIndex = 0;

    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    this.bezel = new CrtBezel(options.bezelConfig);
    this.screen = new CrtScreen(options.opticsConfig, options.initialPowerOn ?? true);
    this.lightSampler = new ScreenLightSampler();
    this.aging = new CrtAging(options.age ?? 0);
    this.audio = new CrtAudio();
    this.audio.muted = Boolean(options.audioMuted);

    this.osd = new CrtOsd(
      this.audio,
      () => this.triggerDegauss(),
      () => this.aging.age,
      (age) => this.aging.setAge(age),
      options.systemHooks
    );

    const chinExtra = this.bezel.config.bezelChinExtra;
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 40);
    _lookTarget.set(0, -chinExtra * 0.14, 0);

    this.scene.add(this.screen.mesh);
    this.scene.add(this.screen.hitPlaneMesh);
    this.scene.add(this.bezel.mesh);

    this.resize();

    if (!this.isSoftwareGl) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // Ignore pre-compile errors if context isn't ready
      }
    }

    this.onResizeBound = () => this.resize();
    this.onKeyDownBound = (e: KeyboardEvent) => {
      this.audio.unlock();
      if (this.osd.handleKeyDown(e)) {
        e.stopImmediatePropagation();
      }
    };
    this.onPointerUnlockBound = () => {
      this.audio.unlock();
    };

    window.addEventListener('resize', this.onResizeBound);
    // Capture phase so F10 / OSD arrows intercept before underlying game handler
    window.addEventListener('keydown', this.onKeyDownBound, { capture: true });
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerUnlockBound);

    this.startLoop();
  }

  public get domElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public setSource(source: CrtInputSource): void {
    this.source = source;
  }

  public setAge(age: number): void {
    this.aging.setAge(age);
  }

  public getAge(): number {
    return this.aging.age;
  }

  public triggerDegauss(): void {
    this.aging.triggerDegauss();
    this.audio.playDegauss();
  }

  public togglePower(): boolean {
    const next = !this.screen.isPowerOn();
    this.screen.setPower(next);
    this.audio.playPowerToggle(next);
    return next;
  }

  public setPower(on: boolean): void {
    if (this.screen.isPowerOn() === on) return;
    this.screen.setPower(on);
    this.audio.playPowerToggle(on);
  }

  public toggleOsd(): void {
    this.osd.toggle();
  }

  public resize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.width = w;
    this.height = h;

    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(w, h, false);

    // Auto-fit baseCameraZ so entire bezel fits cleanly inside viewport (94% fill)
    const cfg = this.bezel.config;
    const totalW = cfg.screenWidth + cfg.bezelThickness * 2;
    const totalH = cfg.screenHeight + cfg.bezelThickness * 2 + cfg.bezelChinExtra;
    const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
    const tanHalfV = Math.tan(halfFovRad);
    const tanHalfH = tanHalfV * aspect;

    const distV = (totalH * 0.5) / (0.94 * tanHalfV);
    const distH = (totalW * 0.5) / (0.94 * tanHalfH);
    this.baseCameraZ = 0.162 + Math.max(distV, distH);
  }

  /**
   * Raycasts client pointer coordinates onto the screen hit plane (z = -0.08)
   * and returns normalized screen UV + content-bounds UV (inverse barrel corrected).
   */
  public clientToScreenUV(clientX: number, clientY: number): ClientScreenHit {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const rw = Math.max(1, rect.width || this.width);
    const rh = Math.max(1, rect.height || this.height);

    _ndc.x = ((clientX - rect.left) / rw) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rh) * 2 + 1;

    this.camera.updateMatrixWorld();
    _raycaster.setFromCamera(_ndc, this.camera);
    const hits = _raycaster.intersectObject(this.screen.hitPlaneMesh, false);
    if (hits.length === 0 || !hits[0].uv) {
      return {
        inside: false,
        u: 0,
        v: 0,
        contentU: 0,
        contentV: 0,
        insideContent: false,
      };
    }

    const uv = hits[0].uv;
    const u = uv.x;
    const v = 1 - uv.y;
    const mapped = this.screen.screenUVToContentUV(u, v);
    return {
      inside: u >= 0 && u <= 1 && v >= 0 && v <= 1,
      u,
      v,
      contentU: mapped.contentU,
      contentV: mapped.contentV,
      insideContent: mapped.insideContent,
    };
  }

  private updateCameraSway(elapsed: number): void {
    const amount = 0.014;
    const speed = 0.35;
    const targetY = -this.bezel.config.bezelChinExtra * 0.14;

    this.camera.position.x = Math.sin(elapsed * speed) * amount;
    this.camera.position.y = targetY + Math.cos(elapsed * speed * 0.83) * (amount * 0.72);
    this.camera.position.z = this.baseCameraZ + Math.sin(elapsed * speed * 1.5) * amount;
    _lookTarget.set(0, targetY, 0);
    this.camera.lookAt(_lookTarget);
  }

  private renderStep(ts: number): void {
    if (this.disposed) return;

    if (!this.lastTs) this.lastTs = ts;
    const rawDt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    const dt = Math.max(0.001, Math.min(rawDt, 0.05));
    this.elapsed += dt;

    // 1. Advance wrapped application frame (e.g. roguelike game loop)
    if (this.onFrame) {
      this.onFrame(dt, this.elapsed);
    }

    // 2. Update OSD & power glow
    this.osd.update(dt);
    const powerGlow = this.screen.getPowerGlowFactor();

    // 3. Downsample & smooth 48x30 screen irradiance map
    const light = this.lightSampler.update(this.source, dt, powerGlow);

    // 4. Update aging + degauss state
    const agingState = this.aging.update(this.source, dt, light.avgBrightness, this.elapsed);

    // 5. Render phosphor persistence ping-pong & update CRT optical glass shader
    this.screen.updateAndRenderPersistence(
      this.renderer,
      this.source,
      this.osd.texture,
      this.osd.open,
      this.osd.settings,
      light.texture,
      this.aging.burnInTexture,
      this.aging.glassWearTexture,
      agingState,
      dt,
      this.elapsed
    );

    // 6. Update screen-driven bezel lighting & subtle breathing camera sway
    this.bezel.update(
      light.texture,
      light.avgBrightness,
      light.dominantColor,
      powerGlow,
      agingState.yellowing
    );
    this.updateCameraSway(this.elapsed);

    // 7. Render final 3D CRT monitor inside #000000 void
    this.renderer.render(this.scene, this.camera);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.timeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 80);
      }
    };
    this.timeoutId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = (ts: number) => {
      if (this.disposed) return;
      this.renderStep(ts);
      if (this.isSoftwareGl) {
        this.afterDraw(() => {
          if (!this.disposed) {
            this.frameId = requestAnimationFrame(tick);
          }
        });
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    if (this.timeoutId) clearTimeout(this.timeoutId);

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound, { capture: true });
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerUnlockBound);

    this.bezel.dispose();
    this.screen.dispose();
    this.lightSampler.dispose();
    this.aging.dispose();
    this.osd.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
