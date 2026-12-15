import { CrtShell } from './crt';

interface GameBridge {
  domElement: HTMLCanvasElement;
  mapClientToVirtual: (
    clientX: number,
    clientY: number,
    vw: number,
    vh: number
  ) => { vx: number; vy: number; inside: boolean };
  getAge: () => number;
  setAge: (age: number) => void;
  triggerDegauss: () => void;
  toggleOsd: () => void;
  isOsdOpen: () => boolean;
}

interface CryptGameInstance {
  state: string;
  settings: {
    aspectRatio: '4:3' | '16:9';
    integerScaling: boolean;
  };
  renderer: {
    virtualCanvas: HTMLCanvasElement;
    viewW: number;
    viewH: number;
  };
  attachCrtBridge: (bridge: GameBridge) => void;
  stepFrame: (dt: number) => void;
  setState: (state: string) => void;
}

declare global {
  interface Window {
    __GAME__?: CryptGameInstance;
    __CRT__?: CrtShell;
  }
}

function mountCrtMonitor() {
  const container = document.getElementById('crt-root');
  const game = window.__GAME__;
  if (!container || !game) return;

  const crt = new CrtShell({
    container,
    source: {
      kind: 'canvas',
      canvas: game.renderer.virtualCanvas,
      crispPixels: Boolean(game.settings.integerScaling),
    },
    age: 0,
    initialPowerOn: true,
    systemHooks: {
      onOpenGameMenu: () => {
        if (game.state !== 'dead') {
          game.setState('paused');
        }
      },
      getSyncInfo: () => ({
        hKhz: game.settings.aspectRatio === '16:9' ? '37.9kHz' : '31.5kHz',
        vHz: game.settings.aspectRatio === '16:9' ? '60.0Hz' : '70.0Hz',
      }),
    },
    onFrame: (dt) => {
      crt.setSource({
        kind: 'canvas',
        canvas: game.renderer.virtualCanvas,
        crispPixels: Boolean(game.settings.integerScaling),
      });
      game.stepFrame(dt);
    },
  });

  window.__CRT__ = crt;

  game.attachCrtBridge({
    domElement: crt.domElement,
    mapClientToVirtual: (clientX, clientY, vw, vh) => {
      const hit = crt.clientToScreenUV(clientX, clientY);
      return {
        vx: hit.contentU * vw,
        vy: hit.contentV * vh,
        inside: hit.insideContent,
      };
    },
    getAge: () => crt.getAge(),
    setAge: (age) => crt.setAge(age),
    triggerDegauss: () => crt.triggerDegauss(),
    toggleOsd: () => crt.toggleOsd(),
    isOsdOpen: () => crt.osd.open,
  });

  // Focus the WebGL CRT canvas immediately so Enter/Space/WASD/Esc/F10 work right away
  try {
    crt.domElement.focus({ preventScroll: true });
  } catch {
    crt.domElement.focus();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountCrtMonitor, { once: true });
} else {
  mountCrtMonitor();
}
