import * as THREE from 'three';
import { CrtAudio } from './CrtAudio';
import {
  ColorTempPreset,
  CrtOsdSettings,
  CrtSystemHooks,
  DEFAULT_OSD_SETTINGS,
} from './types';

const OSD_W = 320;
const OSD_H = 200;
const INACTIVITY_TIMEOUT = 15.0;

// Colors matching vintage microcontroller OSD specification
const C_BLUE_FRAME: [number, number, number, number] = [0, 72, 208, 255];
const C_BLUE_CELL: [number, number, number, number] = [0, 84, 224, 255];
const C_BORDER_LIGHT: [number, number, number, number] = [168, 218, 255, 255];
const C_WHITE_PANEL: [number, number, number, number] = [244, 246, 252, 255];
const C_RED_ACTIVE: [number, number, number, number] = [232, 24, 24, 255];
const C_RED_TEXT: [number, number, number, number] = [232, 22, 22, 255];
const C_ICON_WHITE: [number, number, number, number] = [255, 255, 255, 255];

/**
 * Crisp 1px-stroke 8x12 bitmap font (7x10 glyph matrix inside 8x12 cell).
 * Each string row is 7 chars wide; 10 rows tall (rows 1..10 of 12).
 */
const BITMAP_FONT: Record<string, string[]> = {
  ' ': ['.......', '.......', '.......', '.......', '.......', '.......', '.......', '.......', '.......', '.......'],
  '0': ['.#####.', '##...##', '##..###', '##.#.##', '###..##', '##...##', '##...##', '##...##', '.#####.', '.......'],
  '1': ['...##..', '..###..', '.####..', '...##..', '...##..', '...##..', '...##..', '...##..', '.######', '.......'],
  '2': ['.#####.', '##...##', '.....##', '....##.', '...##..', '..##...', '.##....', '##.....', '#######', '.......'],
  '3': ['.#####.', '##...##', '.....##', '.....##', '..####.', '.....##', '.....##', '##...##', '.#####.', '.......'],
  '4': ['....##.', '...###.', '..####.', '.##.##.', '##..##.', '#######', '....##.', '....##.', '....##.', '.......'],
  '5': ['#######', '##.....', '##.....', '######.', '.....##', '.....##', '.....##', '##...##', '.#####.', '.......'],
  '6': ['.#####.', '##...##', '##.....', '######.', '##...##', '##...##', '##...##', '##...##', '.#####.', '.......'],
  '7': ['#######', '##...##', '....##.', '...##..', '..##...', '..##...', '..##...', '..##...', '..##...', '.......'],
  '8': ['.#####.', '##...##', '##...##', '##...##', '.#####.', '##...##', '##...##', '##...##', '.#####.', '.......'],
  '9': ['.#####.', '##...##', '##...##', '##...##', '.######', '.....##', '.....##', '##...##', '.#####.', '.......'],
  'A': ['..###..', '.##.##.', '##...##', '##...##', '#######', '##...##', '##...##', '##...##', '##...##', '.......'],
  'B': ['######.', '##...##', '##...##', '######.', '##...##', '##...##', '##...##', '##...##', '######.', '.......'],
  'C': ['.#####.', '##...##', '##.....', '##.....', '##.....', '##.....', '##.....', '##...##', '.#####.', '.......'],
  'D': ['#####..', '##..##.', '##...##', '##...##', '##...##', '##...##', '##...##', '##..##.', '#####..', '.......'],
  'E': ['#######', '##.....', '##.....', '######.', '##.....', '##.....', '##.....', '##.....', '#######', '.......'],
  'F': ['#######', '##.....', '##.....', '######.', '##.....', '##.....', '##.....', '##.....', '##.....', '.......'],
  'G': ['.#####.', '##...##', '##.....', '##.....', '##..###', '##...##', '##...##', '##...##', '.#####.', '.......'],
  'H': ['##...##', '##...##', '##...##', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '.......'],
  'I': ['.#####.', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '.#####.', '.......'],
  'J': ['..#####', '.....##', '.....##', '.....##', '.....##', '.....##', '##...##', '##...##', '.#####.', '.......'],
  'K': ['##...##', '##..##.', '##.##..', '####...', '###....', '####...', '##.##..', '##..##.', '##...##', '.......'],
  'L': ['##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '#######', '.......'],
  'M': ['##...##', '###.###', '#######', '##.#.##', '##...##', '##...##', '##...##', '##...##', '##...##', '.......'],
  'N': ['##...##', '###..##', '####.##', '##.####', '##..###', '##...##', '##...##', '##...##', '##...##', '.......'],
  'O': ['.#####.', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '.#####.', '.......'],
  'P': ['######.', '##...##', '##...##', '######.', '##.....', '##.....', '##.....', '##.....', '##.....', '.......'],
  'Q': ['.#####.', '##...##', '##...##', '##...##', '##...##', '##.#.##', '##..##.', '.####.#', '.....##', '.......'],
  'R': ['######.', '##...##', '##...##', '######.', '####...', '##.##..', '##..##.', '##...##', '##...##', '.......'],
  'S': ['.#####.', '##...##', '##.....', '.####..', '....##.', '.....##', '.....##', '##...##', '.#####.', '.......'],
  'T': ['#######', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '.......'],
  'U': ['##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '.#####.', '.......'],
  'V': ['##...##', '##...##', '##...##', '##...##', '##...##', '.##.##.', '.##.##.', '..###..', '...#...', '.......'],
  'W': ['##...##', '##...##', '##...##', '##...##', '##.#.##', '#######', '###.###', '##...##', '##...##', '.......'],
  'X': ['##...##', '##...##', '.##.##.', '..###..', '..###..', '.##.##.', '##...##', '##...##', '##...##', '.......'],
  'Y': ['##...##', '##...##', '.##.##.', '..###..', '...##..', '...##..', '...##..', '...##..', '...##..', '.......'],
  'Z': ['#######', '.....##', '....##.', '...##..', '..##...', '.##....', '##.....', '##.....', '#######', '.......'],
  'a': ['.......', '.......', '.#####.', '.....##', '.######', '##...##', '##...##', '##..###', '.###.##', '.......'],
  'b': ['##.....', '##.....', '######.', '##...##', '##...##', '##...##', '##...##', '##...##', '######.', '.......'],
  'c': ['.......', '.......', '.#####.', '##...##', '##.....', '##.....', '##.....', '##...##', '.#####.', '.......'],
  'd': ['.....##', '.....##', '.######', '##...##', '##...##', '##...##', '##...##', '##...##', '.######', '.......'],
  'e': ['.......', '.......', '.#####.', '##...##', '#######', '##.....', '##.....', '##...##', '.#####.', '.......'],
  'f': ['..####.', '.##..##', '.##....', '#####..', '.##....', '.##....', '.##....', '.##....', '.##....', '.......'],
  'g': ['.......', '.......', '.######', '##...##', '##...##', '##...##', '.######', '.....##', '.#####.', '.......'],
  'h': ['##.....', '##.....', '######.', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '.......'],
  'i': ['...##..', '.......', '..###..', '...##..', '...##..', '...##..', '...##..', '...##..', '..####.', '.......'],
  'k': ['##.....', '##.....', '##..##.', '##.##..', '####...', '####...', '##.##..', '##..##.', '##...##', '.......'],
  'l': ['..###..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '..####.', '.......'],
  'm': ['.......', '.......', '######.', '##.#.##', '##.#.##', '##.#.##', '##...##', '##...##', '##...##', '.......'],
  'n': ['.......', '.......', '######.', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '.......'],
  'o': ['.......', '.......', '.#####.', '##...##', '##...##', '##...##', '##...##', '##...##', '.#####.', '.......'],
  'p': ['.......', '.......', '######.', '##...##', '##...##', '##...##', '######.', '##.....', '##.....', '.......'],
  'r': ['.......', '.......', '##.###.', '###..##', '##.....', '##.....', '##.....', '##.....', '##.....', '.......'],
  's': ['.......', '.......', '.######', '##.....', '.#####.', '.....##', '.....##', '##...##', '.#####.', '.......'],
  't': ['..##...', '..##...', '######.', '..##...', '..##...', '..##...', '..##...', '..##.##', '...###.', '.......'],
  'u': ['.......', '.......', '##...##', '##...##', '##...##', '##...##', '##...##', '##..###', '.###.##', '.......'],
  'v': ['.......', '.......', '##...##', '##...##', '##...##', '.##.##.', '.##.##.', '..###..', '...#...', '.......'],
  'w': ['.......', '.......', '##...##', '##...##', '##...##', '##.#.##', '#######', '###.###', '##...##', '.......'],
  'x': ['.......', '.......', '##...##', '.##.##.', '..###..', '..###..', '.##.##.', '##...##', '##...##', '.......'],
  'y': ['.......', '.......', '##...##', '##...##', '##...##', '.######', '.....##', '##...##', '.#####.', '.......'],
  'z': ['.......', '.......', '#######', '....##.', '...##..', '..##...', '.##....', '##.....', '#######', '.......'],
  '.': ['.......', '.......', '.......', '.......', '.......', '.......', '.......', '..##...', '..##...', '.......'],
  ':': ['.......', '.......', '..##...', '..##...', '.......', '..##...', '..##...', '.......', '.......', '.......'],
  '-': ['.......', '.......', '.......', '.......', '.#####.', '.......', '.......', '.......', '.......', '.......'],
  '+': ['.......', '.......', '...#...', '...#...', '.#####.', '...#...', '...#...', '.......', '.......', '.......'],
  '/': ['......#', '.....##', '....##.', '...##..', '..##...', '.##....', '##.....', '#......', '.......', '.......'],
  '%': ['##...#.', '##..##.', '...##..', '..##...', '.##....', '##..##.', '#...##.', '.......', '.......', '.......'],
  '<': ['....##.', '...##..', '..##...', '.##....', '..##...', '...##..', '....##.', '.......', '.......', '.......'],
  '>': ['.##....', '..##...', '...##..', '....##.', '...##..', '..##...', '.##....', '.......', '.......', '.......'],
  '[': ['.####..', '.##....', '.##....', '.##....', '.##....', '.##....', '.##....', '.##....', '.####..', '.......'],
  ']': ['.####..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '.####..', '.......'],
};

/**
 * 17 monochrome 16x16 white pixel icons for the 9x2 OSD icon matrix.
 */
const OSD_ICONS: string[][] = [
  // 0: Brightness (sunburst)
  [
    '.......##.......',
    '..#....##....#..',
    '...#........#...',
    '.....######.....',
    '....########....',
    '.##.###..###.##.',
    '....##....##....',
    '###.##....##.###',
    '###.##....##.###',
    '....##....##....',
    '.##.###..###.##.',
    '....########....',
    '.....######.....',
    '...#........#...',
    '..#....##....#..',
    '.......##.......',
  ],
  // 1: Contrast (half-filled circle)
  [
    '................',
    '.....######.....',
    '...##########...',
    '..#####..#####..',
    '..####....####..',
    '.#####....#####.',
    '.#####....#####.',
    '.#####....#####.',
    '.#####....#####.',
    '.#####....#####.',
    '.#####....#####.',
    '..####....####..',
    '..#####..#####..',
    '...##########...',
    '.....######.....',
    '................',
  ],
  // 2: H. Position
  [
    '................',
    '.##############.',
    '.#............#.',
    '.#............#.',
    '.#...#....#...#.',
    '.#..##....##..#.',
    '.#.##########.#.',
    '.#............#.',
    '.#.##########.#.',
    '.#..##....##..#.',
    '.#...#....#...#.',
    '.#............#.',
    '.#............#.',
    '.##############.',
    '................',
    '................',
  ],
  // 3: V. Position
  [
    '................',
    '.##############.',
    '.#.....##.....#.',
    '.#....####....#.',
    '.#...######...#.',
    '.#.....##.....#.',
    '.#.....##.....#.',
    '.#.....##.....#.',
    '.#.....##.....#.',
    '.#.....##.....#.',
    '.#...######...#.',
    '.#....####....#.',
    '.#.....##.....#.',
    '.##############.',
    '................',
    '................',
  ],
  // 4: H. Size
  [
    '................',
    '..#..........#..',
    '..#..........#..',
    '..#..........#..',
    '..#..#....#..#..',
    '..#.##....##.#..',
    '..############..',
    '..############..',
    '..#.##....##.#..',
    '..#..#....#..#..',
    '..#..........#..',
    '..#..........#..',
    '..#..........#..',
    '................',
    '................',
    '................',
  ],
  // 5: V. Size
  [
    '................',
    '..############..',
    '................',
    '......####......',
    '.....######.....',
    '....###..###....',
    '.......##.......',
    '.......##.......',
    '.......##.......',
    '....###..###....',
    '.....######.....',
    '......####......',
    '................',
    '..############..',
    '................',
    '................',
  ],
  // 6: Pincushion
  [
    '................',
    '.##############.',
    '..#..........#..',
    '...#........#...',
    '...#........#...',
    '....#......#....',
    '....#......#....',
    '....#......#....',
    '....#......#....',
    '....#......#....',
    '...#........#...',
    '...#........#...',
    '..#..........#..',
    '.##############.',
    '................',
    '................',
  ],
  // 7: Pin Balance
  [
    '................',
    '.##############.',
    '..#.........#...',
    '...#........#...',
    '....#........#..',
    '....#........#..',
    '....#........#..',
    '....#........#..',
    '....#........#..',
    '....#........#..',
    '...#........#...',
    '..#.........#...',
    '.#..........#...',
    '.##############.',
    '................',
    '................',
  ],
  // 8: Trapezoid
  [
    '................',
    '...##########...',
    '...#........#...',
    '...#........#...',
    '..#..........#..',
    '..#..........#..',
    '..#..........#..',
    '.#............#.',
    '.#............#.',
    '.#............#.',
    '.#............#.',
    '#..............#',
    '#..............#',
    '################',
    '................',
    '................',
  ],
  // 9: Parallelogram
  [
    '................',
    '....###########.',
    '....#.........#.',
    '...#.........#..',
    '...#.........#..',
    '...#.........#..',
    '..#.........#...',
    '..#.........#...',
    '..#.........#...',
    '.#.........#....',
    '.#.........#....',
    '.#.........#....',
    '#.........#.....',
    '###########.....',
    '................',
    '................',
  ],
  // 10: Rotation
  [
    '................',
    '.....#####......',
    '...##.....##....',
    '..#..#####..#...',
    '..#.#.....#.#...',
    '..#.#..#..#..#..',
    '....#..#..#.....',
    '...#..###..#....',
    '...#.......#....',
    '....#######.....',
    '..#.........#...',
    '...##.....##....',
    '.....#####......',
    '................',
    '................',
    '................',
  ],
  // 11: Color Temp
  [
    '................',
    '..###..###..###.',
    '..###..###..###.',
    '..#.#..#.#..#.#.',
    '..###..###..###.',
    '..#.#..#.#..#.#.',
    '..###..###..###.',
    '................',
    '.##############.',
    '.#..R...G...B.#.',
    '.#..########..#.',
    '.#..########..#.',
    '.##############.',
    '................',
    '................',
    '................',
  ],
  // 12: Degauss (coil)
  [
    '................',
    '....########....',
    '..##........##..',
    '.#............#.',
    '.#...######...#.',
    '#...#......#...#',
    '#..#..####..#..#',
    '#..#.#....#.#..#',
    '#..#.#....#.#..#',
    '#..#..####..#..#',
    '#...#......#...#',
    '.#...######...#.',
    '.#............#.',
    '..##........##..',
    '....########....',
    '................',
  ],
  // 13: Moire
  [
    '................',
    '.##.##.##.##.##.',
    '##.##.##.##.##.#',
    '.##.##.##.##.##.',
    '##.##.##.##.##.#',
    '.##.##.##.##.##.',
    '##.##.##.##.##.#',
    '.##.##.##.##.##.',
    '##.##.##.##.##.#',
    '.##.##.##.##.##.',
    '##.##.##.##.##.#',
    '.##.##.##.##.##.',
    '##.##.##.##.##.#',
    '.##.##.##.##.##.',
    '................',
    '................',
  ],
  // 14: OSD Position
  [
    '................',
    '.##############.',
    '.#............#.',
    '.#..#######...#.',
    '.#..#.....#...#.',
    '.#..#.....#...#.',
    '.#..#######...#.',
    '.#............#.',
    '.#............#.',
    '.#............#.',
    '.#............#.',
    '.#............#.',
    '.#............#.',
    '.##############.',
    '................',
    '................',
  ],
  // 15: Recall
  [
    '................',
    '.....######.....',
    '...###....###...',
    '..##........##..',
    '.###..........#.',
    '#####.........#.',
    '.###..........#.',
    '..#...........#.',
    '..#...........#.',
    '..#..........##.',
    '...##......###..',
    '....########....',
    '................',
    '................',
    '................',
    '................',
  ],
  // 16: Monitor / System Options
  [
    '................',
    '......####......',
    '....##....##....',
    '...#..####..#...',
    '..#..#....#..#..',
    '..#.#..##..#.#..',
    '.#..#.#..#.#..#.',
    '.#..#.#..#.#..#.',
    '..#.#..##..#.#..',
    '..#..#....#..#..',
    '...#..####..#...',
    '....##....##....',
    '......####......',
    '................',
    '................',
    '................',
  ],
];

interface OsdMenuItemDef {
  id: string;
  title: string;
  kind: 'slider' | 'colorTemp' | 'degauss' | 'recall' | 'system';
  settingKey?: keyof CrtOsdSettings;
}

const OSD_ITEMS: OsdMenuItemDef[] = [
  { id: 'brightness', title: 'Brightness', kind: 'slider', settingKey: 'brightness' },
  { id: 'contrast', title: 'Contrast', kind: 'slider', settingKey: 'contrast' },
  { id: 'hPosition', title: 'H. Position', kind: 'slider', settingKey: 'hPosition' },
  { id: 'vPosition', title: 'V. Position', kind: 'slider', settingKey: 'vPosition' },
  { id: 'hSize', title: 'H. Size', kind: 'slider', settingKey: 'hSize' },
  { id: 'vSize', title: 'V. Size', kind: 'slider', settingKey: 'vSize' },
  { id: 'pincushion', title: 'Pincushion', kind: 'slider', settingKey: 'pincushion' },
  { id: 'pinBalance', title: 'Pin Balance', kind: 'slider', settingKey: 'pinBalance' },
  { id: 'trapezoid', title: 'Trapezoid', kind: 'slider', settingKey: 'trapezoid' },
  { id: 'parallelogram', title: 'Parallelogram', kind: 'slider', settingKey: 'parallelogram' },
  { id: 'rotation', title: 'Rotation', kind: 'slider', settingKey: 'rotation' },
  { id: 'colorTemp', title: 'Color Temp', kind: 'colorTemp' },
  { id: 'degauss', title: 'Degauss', kind: 'degauss' },
  { id: 'moire', title: 'Moire', kind: 'slider', settingKey: 'moire' },
  { id: 'osdPosition', title: 'OSD Position', kind: 'slider', settingKey: 'osdPosition' },
  { id: 'recall', title: 'Recall', kind: 'recall' },
  { id: 'system', title: 'System Opts', kind: 'system' },
];

const COLOR_TEMP_PRESETS: ColorTempPreset[] = ['6500K', '9300K', 'User'];

export class CrtOsd {
  public settings: CrtOsdSettings = { ...DEFAULT_OSD_SETTINGS };
  public open = false;
  public selectedIndex = 0;

  // Sub-menu state for Color Temp (0=Preset, 1=Red, 2=Green, 3=Blue) & System Opts (0=CRT Age, 1=Audio, 2=Game Menu)
  private subMenuMode: 'none' | 'colorTemp' | 'system' = 'none';
  private subIndex = 0;

  private inactivityTimer = 0;
  private flashText = '';
  private flashTimer = 0;

  private readonly bytes = new Uint8Array(OSD_W * OSD_H * 4);
  public readonly texture: THREE.DataTexture;
  private dirty = true;

  private readonly audio: CrtAudio;
  private readonly onDegauss: () => void;
  private readonly getAge: () => number;
  private readonly setAge: (age: number) => void;
  private readonly hooks: CrtSystemHooks;

  constructor(
    audio: CrtAudio,
    onDegauss: () => void,
    getAge: () => number,
    setAge: (age: number) => void,
    hooks?: CrtSystemHooks
  ) {
    this.audio = audio;
    this.onDegauss = onDegauss;
    this.getAge = getAge;
    this.setAge = setAge;
    this.hooks = hooks || {};

    this.texture = new THREE.DataTexture(
      this.bytes,
      OSD_W,
      OSD_H,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.texture.flipY = true;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.needsUpdate = true;
  }

  public toggle(): void {
    this.open = !this.open;
    this.subMenuMode = 'none';
    this.subIndex = 0;
    this.inactivityTimer = 0;
    this.dirty = true;
    this.audio.playOsdBlip();
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    this.subMenuMode = 'none';
    this.dirty = true;
  }

  public handleKeyDown(e: KeyboardEvent): boolean {
    if (e.key === 'F10' || e.code === 'F10') {
      e.preventDefault();
      this.toggle();
      return true;
    }

    if (!this.open) return false;

    const code = e.code;
    const key = e.key;
    const handled =
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      key === 'Enter' ||
      key === 'Escape';

    if (!handled) return false;
    e.preventDefault();
    this.inactivityTimer = 0;

    if (key === 'Escape') {
      this.audio.playOsdBlip();
      if (this.subMenuMode !== 'none') {
        this.subMenuMode = 'none';
        this.dirty = true;
      } else {
        this.close();
      }
      return true;
    }

    const item = OSD_ITEMS[this.selectedIndex];

    if (this.subMenuMode === 'colorTemp') {
      if (code === 'ArrowUp') {
        this.subIndex = (this.subIndex + 3) % 4;
      } else if (code === 'ArrowDown') {
        this.subIndex = (this.subIndex + 1) % 4;
      } else if (code === 'ArrowLeft' || code === 'ArrowRight') {
        const delta = code === 'ArrowRight' ? 2 : -2;
        if (this.subIndex === 0) {
          const curIdx = COLOR_TEMP_PRESETS.indexOf(this.settings.colorTempPreset);
          const nextIdx = (curIdx + (code === 'ArrowRight' ? 1 : -1) + COLOR_TEMP_PRESETS.length) % COLOR_TEMP_PRESETS.length;
          this.settings.colorTempPreset = COLOR_TEMP_PRESETS[nextIdx];
        } else {
          this.settings.colorTempPreset = 'User';
          if (this.subIndex === 1) this.settings.redGain = clampInt(this.settings.redGain + delta, 0, 100);
          if (this.subIndex === 2) this.settings.greenGain = clampInt(this.settings.greenGain + delta, 0, 100);
          if (this.subIndex === 3) this.settings.blueGain = clampInt(this.settings.blueGain + delta, 0, 100);
        }
      } else if (key === 'Enter') {
        this.subMenuMode = 'none';
      }
      this.audio.playOsdBlip();
      this.dirty = true;
      return true;
    }

    if (this.subMenuMode === 'system') {
      if (code === 'ArrowUp') {
        this.subIndex = (this.subIndex + 2) % 3;
      } else if (code === 'ArrowDown') {
        this.subIndex = (this.subIndex + 1) % 3;
      } else if (code === 'ArrowLeft' || code === 'ArrowRight') {
        const delta = code === 'ArrowRight' ? 2 : -2;
        if (this.subIndex === 0) {
          const agePct = Math.round(this.getAge() * 100);
          this.setAge(clampInt(agePct + delta, 0, 100) / 100);
        } else if (this.subIndex === 1) {
          this.audio.muted = !this.audio.muted;
        } else if (this.subIndex === 2 && this.hooks.onOpenGameMenu) {
          this.close();
          this.hooks.onOpenGameMenu();
        }
      } else if (key === 'Enter') {
        if (this.subIndex === 1) {
          this.audio.muted = !this.audio.muted;
        } else if (this.subIndex === 2 && this.hooks.onOpenGameMenu) {
          this.close();
          this.hooks.onOpenGameMenu();
          return true;
        } else {
          this.subMenuMode = 'none';
        }
      }
      this.audio.playOsdBlip();
      this.dirty = true;
      return true;
    }

    // Top-level 17-item navigation
    if (code === 'ArrowUp') {
      this.selectedIndex = (this.selectedIndex - 1 + OSD_ITEMS.length) % OSD_ITEMS.length;
      this.audio.playOsdBlip();
      this.dirty = true;
    } else if (code === 'ArrowDown') {
      this.selectedIndex = (this.selectedIndex + 1) % OSD_ITEMS.length;
      this.audio.playOsdBlip();
      this.dirty = true;
    } else if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const delta = code === 'ArrowRight' ? 2 : -2;
      if (item.kind === 'slider' && item.settingKey) {
        const cur = this.settings[item.settingKey] as number;
        (this.settings[item.settingKey] as number) = clampInt(cur + delta, 0, 100);
      } else if (item.kind === 'colorTemp') {
        const curIdx = COLOR_TEMP_PRESETS.indexOf(this.settings.colorTempPreset);
        const nextIdx = (curIdx + (code === 'ArrowRight' ? 1 : -1) + COLOR_TEMP_PRESETS.length) % COLOR_TEMP_PRESETS.length;
        this.settings.colorTempPreset = COLOR_TEMP_PRESETS[nextIdx];
      } else if (item.kind === 'system') {
        const agePct = Math.round(this.getAge() * 100);
        this.setAge(clampInt(agePct + delta, 0, 100) / 100);
      }
      this.audio.playOsdBlip();
      this.dirty = true;
    } else if (key === 'Enter') {
      if (item.kind === 'colorTemp') {
        this.subMenuMode = 'colorTemp';
        this.subIndex = 0;
        this.audio.playOsdBlip();
      } else if (item.kind === 'degauss') {
        this.audio.playOsdBlip();
        this.flashText = 'DEGAUSSING...';
        this.flashTimer = 1.55;
        this.onDegauss();
      } else if (item.kind === 'recall') {
        this.audio.playOsdBlip();
        this.settings = { ...DEFAULT_OSD_SETTINGS };
        this.flashText = 'FACTORY RECALL';
        this.flashTimer = 1.4;
      } else if (item.kind === 'system') {
        this.subMenuMode = 'system';
        this.subIndex = 0;
        this.audio.playOsdBlip();
      } else {
        this.audio.playOsdBlip();
      }
      this.dirty = true;
    }

    return true;
  }

  public update(dt: number): void {
    if (!this.open) return;

    this.inactivityTimer += dt;
    if (this.inactivityTimer >= INACTIVITY_TIMEOUT) {
      this.close();
      return;
    }

    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      if (this.flashTimer === 0) {
        this.flashText = '';
        this.dirty = true;
      }
    }

    if (this.dirty) {
      this.renderBuffer();
      this.dirty = false;
    }
  }

  private setPixel(x: number, y: number, rgba: [number, number, number, number]): void {
    if (x < 0 || x >= OSD_W || y < 0 || y >= OSD_H) return;
    const idx = (y * OSD_W + x) * 4;
    this.bytes[idx] = rgba[0];
    this.bytes[idx + 1] = rgba[1];
    this.bytes[idx + 2] = rgba[2];
    this.bytes[idx + 3] = rgba[3];
  }

  private fillRect(x: number, y: number, w: number, h: number, rgba: [number, number, number, number]): void {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(OSD_W, (x + w) | 0);
    const y1 = Math.min(OSD_H, (y + h) | 0);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * OSD_W + px) * 4;
        this.bytes[idx] = rgba[0];
        this.bytes[idx + 1] = rgba[1];
        this.bytes[idx + 2] = rgba[2];
        this.bytes[idx + 3] = rgba[3];
      }
    }
  }

  private strokeRect(x: number, y: number, w: number, h: number, rgba: [number, number, number, number]): void {
    this.fillRect(x, y, w, 1, rgba);
    this.fillRect(x, y + h - 1, w, 1, rgba);
    this.fillRect(x, y, 1, h, rgba);
    this.fillRect(x + w - 1, y, 1, h, rgba);
  }

  private drawText(text: string, x: number, y: number, rgba: [number, number, number, number], centerWidth = 0): void {
    const startX = centerWidth > 0 ? Math.round(x + (centerWidth - text.length * 8) * 0.5) : Math.round(x);
    const startY = Math.round(y);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const glyph = BITMAP_FONT[ch] || BITMAP_FONT[ch.toUpperCase()] || BITMAP_FONT[' '];
      const gx = startX + i * 8;
      for (let row = 0; row < glyph.length; row++) {
        const line = glyph[row];
        for (let col = 0; col < line.length; col++) {
          if (line[col] !== '.') {
            this.setPixel(gx + col, startY + 1 + row, rgba);
          }
        }
      }
    }
  }

  private drawIcon(iconIdx: number, x: number, y: number): void {
    const rows = OSD_ICONS[iconIdx];
    if (!rows) return;
    for (let r = 0; r < 16; r++) {
      const line = rows[r];
      for (let c = 0; c < 16; c++) {
        if (line[c] !== '.') {
          this.setPixel(x + c, y + r, C_ICON_WHITE);
        }
      }
    }
  }

  private renderBuffer(): void {
    this.bytes.fill(0);

    const boxW = 178;
    const boxH = 97;

    // OSD Position 0..100 moves OSD box smoothly inside 320x200 frame
    const posT = this.settings.osdPosition / 100;
    const marginX = 16;
    const marginY = 14;
    const boxX = Math.round(marginX + posT * (OSD_W - boxW - marginX * 2));
    const boxY = Math.round(marginY + (1 - Math.abs(posT - 0.5) * 0.4) * (OSD_H - boxH - marginY * 2 - 16) * 0.48);

    // Outer saturated OSD blue frame + crisp 1px light-blue border
    this.fillRect(boxX, boxY, boxW, boxH, C_BLUE_FRAME);
    this.strokeRect(boxX, boxY, boxW, boxH, C_BORDER_LIGHT);

    // Top 9x2 grid of 20x20 cells (19px step)
    const gridX = boxX + 3;
    const gridY = boxY + 3;
    for (let idx = 0; idx < 18; idx++) {
      const col = idx % 9;
      const row = Math.floor(idx / 9);
      const cx = gridX + col * 19;
      const cy = gridY + row * 19;
      const isSelected = idx === this.selectedIndex;

      this.fillRect(cx, cy, 20, 20, isSelected ? C_RED_ACTIVE : C_BLUE_CELL);
      this.strokeRect(cx, cy, 20, 20, C_BORDER_LIGHT);

      if (idx < OSD_ITEMS.length) {
        this.drawIcon(idx, cx + 2, cy + 2);
      }
    }

    // Lower white readout panel (inside 178x97 box)
    const panelX = boxX + 3;
    const panelY = gridY + 38 + 2; // 40px below grid start
    const panelW = boxW - 6; // 172
    const panelH = boxY + boxH - 3 - panelY; // 51px
    this.fillRect(panelX, panelY, panelW, panelH, C_WHITE_PANEL);
    this.strokeRect(panelX, panelY, panelW, panelH, C_BORDER_LIGHT);

    const item = OSD_ITEMS[this.selectedIndex];

    if (this.flashText) {
      this.drawText(item.title, panelX, panelY + 6, C_RED_TEXT, panelW);
      this.drawText(this.flashText, panelX, panelY + 26, C_RED_TEXT, panelW);
    } else if (this.subMenuMode === 'colorTemp') {
      const labels = [
        `Preset:${this.settings.colorTempPreset}`,
        `Red Gain:${this.settings.redGain}`,
        `Green Gain:${this.settings.greenGain}`,
        `Blue Gain:${this.settings.blueGain}`,
      ];
      this.drawText('Color Temp', panelX, panelY + 4, C_RED_TEXT, panelW);
      const subText = `> ${labels[this.subIndex]} <`;
      this.drawText(subText, panelX, panelY + 19, C_RED_TEXT, panelW);
      if (this.subIndex > 0) {
        const val =
          this.subIndex === 1
            ? this.settings.redGain
            : this.subIndex === 2
              ? this.settings.greenGain
              : this.settings.blueGain;
        this.drawSliderBar(panelX + 10, panelY + 34, val);
      } else {
        this.drawText('Up/Dn:Sel L/R:Val', panelX, panelY + 35, C_RED_TEXT, panelW);
      }
    } else if (this.subMenuMode === 'system') {
      const agePct = Math.round(this.getAge() * 100);
      const labels = [
        `CRT Age:${agePct}%`,
        `Audio:${this.audio.muted ? 'Off' : 'On'}`,
        'Open Game Menu',
      ];
      this.drawText('System Opts', panelX, panelY + 4, C_RED_TEXT, panelW);
      this.drawText(`> ${labels[this.subIndex]} <`, panelX, panelY + 19, C_RED_TEXT, panelW);
      if (this.subIndex === 0) {
        this.drawSliderBar(panelX + 10, panelY + 34, agePct);
      } else {
        this.drawText('Enter:Apply Esc:Bk', panelX, panelY + 35, C_RED_TEXT, panelW);
      }
    } else {
      // Standard single-item white readout
      this.drawText(item.title, panelX, panelY + 7, C_RED_TEXT, panelW);

      if (item.kind === 'slider' && item.settingKey) {
        const val = this.settings[item.settingKey] as number;
        this.drawSliderBar(panelX + 8, panelY + 26, val);
        const numStr = String(val);
        this.drawText(numStr, panelX + 134, panelY + 25, C_RED_TEXT);
      } else if (item.kind === 'colorTemp') {
        this.drawText(`< ${this.settings.colorTempPreset} >  [Enter]`, panelX, panelY + 26, C_RED_TEXT, panelW);
      } else if (item.kind === 'degauss') {
        this.drawText('[Enter] Degauss', panelX, panelY + 26, C_RED_TEXT, panelW);
      } else if (item.kind === 'recall') {
        this.drawText('[Enter] Reset All', panelX, panelY + 26, C_RED_TEXT, panelW);
      } else if (item.kind === 'system') {
        const agePct = Math.round(this.getAge() * 100);
        this.drawText(`Age:${agePct}%  [Enter]`, panelX, panelY + 26, C_RED_TEXT, panelW);
      }
    }

    // Flat red status text directly over video signal below blue OSD box
    const sync = this.hooks.getSyncInfo
      ? this.hooks.getSyncInfo()
      : { hKhz: '31.5kHz', vHz: '59.9Hz' };
    const statusY = Math.min(OSD_H - 13, boxY + boxH + 4);
    this.drawText(`User Mode  H:${sync.hKhz} V:${sync.vHz}`, boxX - 8, statusY, C_RED_TEXT, boxW + 16);

    this.texture.needsUpdate = true;
  }

  private drawSliderBar(x: number, y: number, value0to100: number): void {
    const barW = 120;
    const barH = 10;
    this.strokeRect(x, y, barW, barH, C_RED_TEXT);
    const fillW = Math.round((clampInt(value0to100, 0, 100) / 100) * (barW - 4));
    if (fillW > 0) {
      this.fillRect(x + 2, y + 2, fillW, barH - 4, C_RED_TEXT);
    }
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}
