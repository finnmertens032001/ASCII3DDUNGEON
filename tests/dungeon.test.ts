import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadGameClasses() {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'Expected inline <script> block in index.html');

  const exportsObj: Record<string, any> = {};
  const sandbox: Record<string, any> = {
    Math,
    Uint8Array,
    Int16Array,
    Uint16Array,
    Int32Array,
    Float32Array,
    Number,
    String,
    Set,
    Map,
    Array,
    Infinity,
    NaN,
    performance,
    window: { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 },
    document: {
      createElement(tag: string) {
        if (tag !== 'canvas') return {};
        let width = 0;
        let height = 0;
        return {
          get width() { return width; },
          set width(v: number) { width = v; },
          get height() { return height; },
          set height(v: number) { height = v; },
          _lastImageData: null as any,
          getContext() {
            const self = this;
            return {
              imageSmoothingEnabled: false,
              fillStyle: '#000000',
              font: '',
              textBaseline: 'top',
              textAlign: 'left',
              createImageData(w: number, h: number) {
                return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
              },
              putImageData(img: any) {
                self._lastImageData = img;
              },
              clearRect() {},
              fillRect() {},
              fillText() {},
              drawImage() {},
              save() {},
              restore() {},
              beginPath() {},
              rect() {},
              clip() {},
            };
          },
        };
      },
    },
    globalThis: { __TEST_EXPORTS__: exportsObj },
  };
  vm.runInNewContext(match[1], sandbox);
  return exportsObj;
}

const {
  DungeonMap,
  Player,
  EntityManager,
  ENEMY_TYPES,
  TILE,
  WALL_HEIGHTS,
  WALL_STYLE,
  ROOM_SHAPES,
  MAP_W,
  MAP_H,
  PLAYER_SPEED,
  PLAYER_RADIUS,
  PLAYER_START_HP,
  PLAYER_START_MANA,
  PLAYER_HP_PER_LEVEL,
  PLAYER_MANA_PER_LEVEL,
  PLAYER_DEATH_EXP_PENALTY,
  SPARK_MANA_COST,
  ENEMY_SLEEP_DIST,
  SPAWN_RAT_MIN,
  SPAWN_RAT_MAX,
  SPAWN_GHOST_MIN,
  SPAWN_GHOST_MAX,
  SPAWN_MIN_PLAYER_DIST,
  DEFAULT_SETTINGS,
  RESOLUTION_PRESETS,
  ASPECT_RATIOS,
  CELL_W,
  CELL_H,
  computeVirtualViewport,
  computeAdaptiveLightRadius,
  clientToWorldCoords,
  COLOR_STRINGS,
  sanitizeSettings,
  KNIFE_SWING_DURATION,
  KNIFE_SWING_RADIUS,
  KNIFE_LUNGE_DIST,
  KNIFE_SWING_GLYPHS,
  SPELL_TYPES,
  SPELL_TYPE_LIST,
  SPELL_RAY_COUNT,
  MAX_CAST_LIGHTS,
  PLAYER_WALL_PEEK_RADIUS_PX,
  ENEMY_WALL_PEEK_RADIUS_PX,
  AsciiRenderer,
  InputManager,
  DOS_COLORS,
  VGA,
  DOS_THEME,
  computeDosGrid,
  DosScreen,
  DosDialog,
  DosMenu,
  DOS_ESC_MENU_ITEMS,
  CHRONICLE_KIND_COLORS,
  STAT_BASE,
  STAT_POINTS_PER_LEVEL,
  EQUIPMENT_SLOTS,
  BACKPACK_SIZE,
  wrapDosText,
  computeHudLayout,
  buildHudStatBarCells,
  HudLayer,
  SaveManager,
} = loadGameClasses();

test('seeded 140x100 architectural dungeon is deterministic with varied wall styles, heights, torches, and centerpiece', () => {
  const mapA = new DungeonMap(MAP_W, MAP_H, 48291);
  const mapB = new DungeonMap(MAP_W, MAP_H, 48291);
  const mapC = new DungeonMap(MAP_W, MAP_H, 99123);

  assert.equal(mapA.width, 140);
  assert.equal(mapA.height, 100);
  assert.ok(PLAYER_RADIUS <= 0.23, `Expected snug player hitbox <= 0.23, got ${PLAYER_RADIUS}`);
  assert.deepEqual(Array.from(mapA.tiles), Array.from(mapB.tiles));
  assert.deepEqual(Array.from(mapA.heights), Array.from(mapB.heights));
  assert.deepEqual(Array.from(mapA.wallStyles), Array.from(mapB.wallStyles));
  assert.notDeepEqual(Array.from(mapA.tiles), Array.from(mapC.tiles));

  const seenHeights = new Set<number>();
  const seenStyles = new Set<number>();
  for (const seed of [48291, 55102, 12345, 77321, 99123]) {
    const m = new DungeonMap(MAP_W, MAP_H, seed);
    for (let i = 0; i < m.heights.length; i++) {
      if (m.tiles[i] === TILE.WALL) {
        seenHeights.add(m.heights[i]);
        seenStyles.add(m.wallStyles[i]);
      }
    }
  }
  assert.ok(seenHeights.has(WALL_HEIGHTS.ROOM), 'Expected height-2 room walls');
  assert.ok(seenHeights.has(WALL_HEIGHTS.OUTER), 'Expected height-3 outer/ornate/pillar walls');

  assert.ok(seenStyles.has(WALL_STYLE.PLAIN), 'Expected plain brick');
  assert.ok(seenStyles.has(WALL_STYLE.CRACKED), 'Expected cracked stone');
  assert.ok(seenStyles.has(WALL_STYLE.MOSSY), 'Expected mossy stone');
  assert.ok(seenStyles.has(WALL_STYLE.ORNATE), 'Expected ornate doorway/hub stone');
  assert.ok(seenStyles.has(WALL_STYLE.PILLAR), 'Expected round stone pillars');

  assert.ok(mapA.torches.length > 0, 'Expected symmetric wall torches placed in rooms');
  for (const torch of mapA.torches) {
    assert.equal(mapA.getTile(torch.x, torch.y), TILE.WALL);
    assert.ok(mapA.getHeight(torch.x, torch.y) >= 2);
    assert.equal(mapA.getTile(torch.x, torch.y + 1), TILE.FLOOR);
  }

  assert.ok(mapA.centerpiece, 'Expected stairs or altar centerpiece in largest room');
  assert.ok(mapA.centerpiece.type === 'stairs' || mapA.centerpiece.type === 'altar');
  assert.equal(mapA.getTile(mapA.centerpiece.x, mapA.centerpiece.y), TILE.FLOOR);
});

test('all rooms are odd-sized and mirror-symmetric, corridors are straight odd width (3 or 5), and floor density is balanced', () => {
  const seenShapes = new Set<string>();
  const seenAttachModes = new Set<string>();

  for (const seed of [48291, 55102, 12345, 77321, 99123, 31415, 27182, 60221]) {
    const map = new DungeonMap(MAP_W, MAP_H, seed);
    assert.equal(map.rooms[0].shape, 'plus_hub', 'Starting room must be plus_hub');

    const ratio = map.walkableCount / (MAP_W * MAP_H);
    assert.ok(ratio >= 0.20 && ratio <= 0.26, `Expected architectural floor density 20-26% for seed ${seed}, got ${(ratio * 100).toFixed(1)}%`);

    for (const r of map.rooms) {
      seenShapes.add(r.shape);
      seenAttachModes.add(r.attachMode);
      assert.equal(r.w % 2, 1, `Room width must be odd for true center tile, got ${r.w}`);
      assert.equal(r.h % 2, 1, `Room height must be odd for true center tile, got ${r.h}`);
      assert.ok(
        r.attachMode === 'center' || r.attachMode === 'left_flush' || r.attachMode === 'right_flush',
        `Invalid attachment mode ${r.attachMode}`
      );
      if (r.attachMode === 'left_flush') assert.equal(r.oppAttach, 'right_flush');
      if (r.attachMode === 'right_flush') assert.equal(r.oppAttach, 'left_flush');

      // Verify room floor mask is 4-way mirror symmetric around center
      for (let ly = 0; ly < r.h; ly++) {
        for (let lx = 0; lx < r.w; lx++) {
          const v = r.mask[ly * r.w + lx];
          assert.equal(v, r.mask[ly * r.w + (r.w - 1 - lx)], `Room ${r.shape} failed X mirror symmetry`);
          assert.equal(v, r.mask[(r.h - 1 - ly) * r.w + lx], `Room ${r.shape} failed Y mirror symmetry`);
        }
      }
    }

    for (const c of map.corridors) {
      assert.ok(c.width === 3 || c.width === 5, `Corridor width must be 3 or 5, got ${c.width}`);
      assert.ok(c.x1 === c.x2 || c.y1 === c.y2, 'Corridors must be strictly axis-aligned and straight');
    }
  }

  assert.ok(seenShapes.size >= 7, `Expected rich variety of symmetric room shapes across seeds, saw ${seenShapes.size}: ${Array.from(seenShapes).join(',')}`);
  assert.ok(seenAttachModes.has('center'));
  assert.ok(ROOM_SHAPES.length >= 10);
});

test('all walkable tiles are reachable from spawn and spawn has open clearance', () => {
  const map = new DungeonMap(MAP_W, MAP_H, 55102);
  const sx = Math.floor(map.spawn.x);
  const sy = Math.floor(map.spawn.y);

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      assert.equal(map.getTile(sx + dx, sy + dy), TILE.FLOOR);
    }
  }

  const visited = new Uint8Array(map.width * map.height);
  const queue = [sy * map.width + sx];
  visited[queue[0]] = 1;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cx = cur % map.width;
    const cy = (cur / map.width) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!map.inBounds(nx, ny)) continue;
      const ni = ny * map.width + nx;
      if (!visited[ni] && map.tiles[ni] === TILE.FLOOR) {
        visited[ni] = 1;
        queue.push(ni);
      }
    }
  }
  assert.equal(queue.length, map.walkableCount);
  assert.ok(map.walkableCount > 150, `Expected substantial walkable area, got ${map.walkableCount}`);
});

test('player movement normalizes diagonal speed and slides cleanly along walls', () => {
  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  const player = new Player(map.spawn.x, map.spawn.y);

  const startX = player.x;
  const startY = player.y;
  const dt = 0.016;
  player.update(dt, { x: 1, y: 1 }, map);
  const moved = Math.hypot(player.x - startX, player.y - startY);
  assert.ok(Math.abs(moved - PLAYER_SPEED * dt) < 1e-4, `Expected normalized diagonal distance ${PLAYER_SPEED * dt}, got ${moved}`);

  // Place player just north of a solid horizontal wall and push diagonally SE -> should slide East without penetrating South
  let wallX = -1;
  let wallY = -1;
  for (let y = 2; y < map.height - 2 && wallX === -1; y++) {
    for (let x = 2; x < map.width - 2; x++) {
      if (
        map.getTile(x, y) === TILE.FLOOR &&
        map.getTile(x + 1, y) === TILE.FLOOR &&
        map.getTile(x, y + 1) === TILE.WALL &&
        map.getTile(x + 1, y + 1) === TILE.WALL
      ) {
        wallX = x;
        wallY = y;
        break;
      }
    }
  }
  assert.ok(wallX !== -1, 'Expected to find a floor tile north of a wall');

  const p2 = new Player(wallX + 0.3, wallY + 0.72);
  const beforeX = p2.x;
  for (let i = 0; i < 6; i++) {
    p2.update(0.016, { x: 1, y: 1 }, map);
  }
  assert.ok(p2.x > beforeX + 0.1, 'Expected player to slide east along the wall');
  assert.ok(p2.y <= wallY + 1 - p2.radius + 1e-4, 'Expected player not to tunnel into south wall');
});

test('fog of war tracks explored walkable percentage and dirties only changed chunks', () => {
  const map = new DungeonMap(MAP_W, MAP_H, 12345);
  map.dirtyChunks.fill(0);
  map.updateFogOfWar(map.spawn.x, map.spawn.y, true);
  const initialPct = map.getExploredPercent();
  assert.ok(initialPct > 0 && initialPct < 100, `Initial explored % should be between 1 and 99, got ${initialPct}`);
  const dirtyAfterSpawn = (Array.from(map.dirtyChunks) as number[]).reduce((acc, v) => acc + v, 0);
  assert.ok(dirtyAfterSpawn > 0 && dirtyAfterSpawn < map.dirtyChunks.length, `Expected only nearby chunks dirty, got ${dirtyAfterSpawn}/${map.dirtyChunks.length}`);

  // Simulate standing still: no extra chunks dirtied
  map.dirtyChunks.fill(0);
  map.updateFogOfWar(map.spawn.x, map.spawn.y, false);
  assert.equal((Array.from(map.dirtyChunks) as number[]).reduce((acc, v) => acc + v, 0), 0);

  // Reveal the room farthest from spawn
  let farthest = map.rooms[0];
  let bestDist = -1;
  for (const r of map.rooms) {
    const d = Math.hypot(r.cx - map.spawn.x, r.cy - map.spawn.y);
    if (d > bestDist) {
      bestDist = d;
      farthest = r;
    }
  }
  const targetX = map.getTile(farthest.cx, farthest.cy) === TILE.FLOOR ? farthest.cx : farthest.x + 1;
  const targetY = map.getTile(farthest.cx, farthest.cy) === TILE.FLOOR ? farthest.cy : farthest.y + 1;
  map.updateFogOfWar(targetX + 0.5, targetY + 0.5);
  const nextPct = map.getExploredPercent();
  assert.ok(nextPct > initialPct, `Expected explored % to increase from ${initialPct} to > ${initialPct}, got ${nextPct}`);
});

test('virtual resolution presets, aspect ratio, integer scaling, color LUT, and settings sanitization', () => {
  assert.equal(DEFAULT_SETTINGS.resolutionPreset, '800x600');
  assert.equal(DEFAULT_SETTINGS.aspectRatio, '4:3');
  assert.deepEqual(Array.from(RESOLUTION_PRESETS), ['640x480', '800x600', '1024x768', 'Native']);

  const v640_43 = computeVirtualViewport('640x480', '4:3', 1440, 900, 1, false);
  assert.equal(v640_43.virtualW, 640);
  assert.equal(v640_43.virtualH, 480);

  const v640_169 = computeVirtualViewport('640x480', '16:9', 1440, 900, 1, false);
  assert.equal(v640_169.virtualW, 640);
  assert.equal(v640_169.virtualH, 360);

  const v800_169 = computeVirtualViewport('800x600', '16:9', 1440, 900, 1, false);
  assert.equal(v800_169.virtualW, 800);
  assert.equal(v800_169.virtualH, 450);

  const v1024_169 = computeVirtualViewport('1024x768', '16:9', 1440, 900, 1, false);
  assert.equal(v1024_169.virtualW, 1024);
  assert.equal(v1024_169.virtualH, 576);

  // Integer scaling at 1920x1080 with 640x480 fits exact 2x = 1280x960 centered
  const vInt = computeVirtualViewport('640x480', '4:3', 1920, 1080, 1, true);
  assert.equal(vInt.dstW, 1280);
  assert.equal(vInt.dstH, 960);
  assert.equal(vInt.dstX, 320);
  assert.equal(vInt.dstY, 60);

  // Native 4:3 on 16:9 screen pillarboxes cleanly at DPR=2
  const vNative = computeVirtualViewport('Native', '4:3', 1600, 900, 2, false);
  assert.equal(vNative.canvasW, 3200);
  assert.equal(vNative.canvasH, 1800);
  assert.equal(vNative.virtualW, 2400);
  assert.equal(vNative.virtualH, 1800);
  assert.equal(vNative.dstX, 400);

  // Adaptive fog radius shrinks cleanly for 640x360 and grows for 1024x768
  assert.ok(computeAdaptiveLightRadius(640, 360) < computeAdaptiveLightRadius(1024, 768));

  // Precomputed color strings populated with valid rgb() entries
  assert.equal(COLOR_STRINGS.length, 32 * 4 * 32);
  assert.match(COLOR_STRINGS[0], /^rgb\(\d+,\d+,\d+\)$/);

  // Settings sanitizer rejects invalid values safely and preserves combat options
  const sanitized = sanitizeSettings({
    resolutionPreset: '999x999',
    glowMode: 'ultra',
    crtEnabled: false,
    showDamageNumbers: false,
    screenShake: false,
  });
  assert.equal(sanitized.resolutionPreset, '800x600');
  assert.equal(sanitized.glowMode, 'high');
  assert.equal(sanitized.crtEnabled, true);
  assert.equal(sanitized.showDamageNumbers, false);
  assert.equal(sanitized.screenShake, false);
  assert.equal(DEFAULT_SETTINGS.showDamageNumbers, true);
  assert.equal(DEFAULT_SETTINGS.screenShake, true);
});

test('player stats, out-of-combat regen, level-up scaling, and respawn EXP penalty behave as tuned', () => {
  const player = new Player(10, 10);
  assert.equal(player.level, 1);
  assert.equal(player.hp, PLAYER_START_HP);
  assert.equal(player.maxHp, PLAYER_START_HP);
  assert.equal(player.mana, PLAYER_START_MANA);
  assert.equal(player.maxMana, PLAYER_START_MANA);
  assert.equal(player.exp, 0);
  assert.equal(player.expToNext, 30);

  player.takeDamage(25);
  assert.equal(player.hp, PLAYER_START_HP - 25);

  // During first 4s after damage, HP should not regen; Mana should regen
  player.mana = 10;
  for (let i = 0; i < 40; i++) player.updateStats(0.1);
  assert.equal(player.hp, PLAYER_START_HP - 25);
  assert.ok(player.mana > 20, `Expected mana regeneration, got ${player.mana}`);

  // After delay + interval (total ~8s more), HP regenerates slowly
  for (let i = 0; i < 80; i++) player.updateStats(0.1);
  assert.ok(player.hp > PLAYER_START_HP - 25, `Expected slow out-of-combat HP regen, got ${player.hp}`);

  // Level up grants +maxHp, +maxMana, full heal, and scales next EXP target
  player.mana = 5;
  const leveled = player.addExp(40);
  assert.equal(leveled, true);
  assert.equal(player.level, 2);
  assert.equal(player.maxHp, PLAYER_START_HP + PLAYER_HP_PER_LEVEL);
  assert.equal(player.maxMana, PLAYER_START_MANA + PLAYER_MANA_PER_LEVEL);
  assert.equal(player.hp, player.maxHp);
  assert.equal(player.mana, player.maxMana);
  assert.equal(player.exp, 10);
  assert.ok(player.expToNext > 30);

  // Respawn keeps level, restores HP/Mana, and deducts 25% of current EXP
  player.hp = 0;
  player.exp = 40;
  player.respawnAt(12, 12);
  assert.equal(player.level, 2);
  assert.equal(player.hp, player.maxHp);
  assert.equal(player.mana, player.maxMana);
  assert.equal(player.exp, Math.floor(40 * (1 - PLAYER_DEATH_EXP_PENALTY)));
});

test('enemies spawn outside start room and >= 15 tiles away, knife obeys wall raycasts, spark consumes mana, and distant enemies sleep', () => {
  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  const player = new Player(map.spawn.x, map.spawn.y);
  map.updateFogOfWar(player.x, player.y, true, 11.5);

  const entities = new EntityManager();
  entities.spawnAll(map, player, 11.5, map.seed);

  let ratCount = 0;
  let ghostCount = 0;
  const start = map.rooms[0];
  for (const e of entities.enemies) {
    if (!e.active) continue;
    if (e.typeId === 0) ratCount++;
    else if (e.typeId === 1) ghostCount++;

    const dist = Math.hypot(e.x - player.x, e.y - player.y);
    assert.ok(dist >= SPAWN_MIN_PLAYER_DIST, `Enemy spawned too close: ${dist}`);
    const insideStart =
      e.x >= start.x && e.x < start.x + start.w &&
      e.y >= start.y && e.y < start.y + start.h;
    assert.equal(insideStart, false, 'Enemy must never spawn in start room');
  }
  assert.ok(ratCount >= SPAWN_RAT_MIN && ratCount <= SPAWN_RAT_MAX, `Expected ${SPAWN_RAT_MIN}-${SPAWN_RAT_MAX} rats, got ${ratCount}`);
  assert.ok(ghostCount >= SPAWN_GHOST_MIN && ghostCount <= SPAWN_GHOST_MAX, `Expected ${SPAWN_GHOST_MIN}-${SPAWN_GHOST_MAX} ghosts, got ${ghostCount}`);
  assert.equal(ENEMY_TYPES[0].passWalls, false);
  assert.equal(ENEMY_TYPES[1].passWalls, true);

  // Sleep & active counts update properly
  entities.update(1 / 60, player, map, DEFAULT_SETTINGS);
  assert.ok(entities.asleepCount > 0, 'Expected distant dungeon enemies beyond 30 tiles to sleep');

  // Verify knife attack hits nearby enemy in front arc and ignores enemy behind solid wall
  const cleanEntities = new EntityManager();
  player.setFacing(1, 0);
  const hitRat = cleanEntities.spawnEnemyAt(0, player.x + 1.0, player.y);
  assert.ok(hitRat);
  const startHp = hitRat.hp;

  // Find a wall tile adjacent to a floor tile to test wall raycast blocking
  let wallTestX = -1;
  let wallTestY = -1;
  for (let y = 2; y < map.height - 2 && wallTestX === -1; y++) {
    for (let x = 2; x < map.width - 3; x++) {
      if (map.getTile(x, y) === TILE.FLOOR && map.getTile(x + 1, y) === TILE.WALL) {
        wallTestX = x;
        wallTestY = y;
        break;
      }
    }
  }
  assert.ok(wallTestX !== -1);
  const pWall = new Player(wallTestX + 0.5, wallTestY + 0.5);
  pWall.setFacing(1, 0);
  const blockedRat = cleanEntities.spawnEnemyAt(0, wallTestX + 1.45, wallTestY + 0.5);
  assert.ok(blockedRat);
  const blockedHpBefore = blockedRat.hp;
  cleanEntities.performKnifeAttack(pWall, map, true);
  assert.equal(blockedRat.hp, blockedHpBefore, 'Knife attack must not pass through solid walls');

  // Direct open-floor knife attack damages rat in front
  cleanEntities.performKnifeAttack(player, map, true);
  assert.ok(hitRat.hp < startHp, 'Knife attack should damage unblocked rat in front arc');

  // Spark projectile spends mana and fails gracefully when mana is empty
  player.mana = SPARK_MANA_COST;
  const castOk = cleanEntities.castSpark(player);
  assert.equal(castOk, true);
  assert.equal(player.mana, 0);
  player.sparkCooldown = 0;
  const castEmpty = cleanEntities.castSpark(player);
  assert.equal(castEmpty, false);
  assert.ok(ENEMY_SLEEP_DIST >= 30);
});

test('clientToWorldCoords maps all 4 edges accurately across presets, aspect ratios, integer scaling, and DPR', () => {
  assert.equal(DEFAULT_SETTINGS.aimLine, true);
  assert.equal(sanitizeSettings({ aimLine: false }).aimLine, false);
  assert.equal(sanitizeSettings({ aimLine: 'yes' }).aimLine, true);

  const windowCases = [
    { winW: 1280, winH: 720, dpr: 1 },
    { winW: 1920, winH: 1080, dpr: 1 },
    { winW: 1600, winH: 900, dpr: 2 },
    { winW: 900, winH: 1200, dpr: 1 },
  ];

  const camX = 42.3;
  const camY = 31.7;

  for (const win of windowCases) {
    for (const preset of RESOLUTION_PRESETS) {
      for (const aspect of ASPECT_RATIOS) {
        for (const intScale of [false, true]) {
          const vp = computeVirtualViewport(preset, aspect, win.winW, win.winH, win.dpr, intScale);
          const rect = { left: 0, top: 0, width: win.winW, height: win.winH };
          const offsetX = Math.round(vp.virtualW * 0.5 - camX * CELL_W);
          const offsetY = Math.round(vp.virtualH * 0.5 - camY * CELL_H);

          // Test all 4 virtual screen edges mapped back through CSS window coordinates
          const edgeCssX0 = ((vp.dstX / vp.canvasW) * win.winW);
          const edgeCssX1 = (((vp.dstX + vp.dstW) / vp.canvasW) * win.winW);
          const edgeCssY0 = ((vp.dstY / vp.canvasH) * win.winH);
          const edgeCssY1 = (((vp.dstY + vp.dstH) / vp.canvasH) * win.winH);

          const corners = [
            { cx: edgeCssX0, cy: edgeCssY0, expVx: 0, expVy: 0 },
            { cx: edgeCssX1, cy: edgeCssY0, expVx: vp.virtualW, expVy: 0 },
            { cx: edgeCssX0, cy: edgeCssY1, expVx: 0, expVy: vp.virtualH },
            { cx: edgeCssX1, cy: edgeCssY1, expVx: vp.virtualW, expVy: vp.virtualH },
          ];

          for (const c of corners) {
            const res = clientToWorldCoords(c.cx, c.cy, rect, vp, camX, camY);
            assert.ok(Math.abs(res.vx - c.expVx) < 1e-4, `${preset} ${aspect} vx mismatch: ${res.vx} vs ${c.expVx}`);
            assert.ok(Math.abs(res.vy - c.expVy) < 1e-4, `${preset} ${aspect} vy mismatch: ${res.vy} vs ${c.expVy}`);

            // Reproject world coords back to virtual pixel -> exact match, so Spark aimed along world vector hits cursor pixel
            const reprojVx = offsetX + res.worldX * CELL_W;
            const reprojVy = offsetY + res.worldY * CELL_H;
            assert.ok(Math.abs(reprojVx - res.vx) < 1e-4);
            assert.ok(Math.abs(reprojVy - res.vy) < 1e-4);
          }
        }
      }
    }
  }
});

test('Spark always fires toward cursor and stops on walls/first enemy; Knife swing alternates arc, lunges safely, and emits hit sparks', () => {
  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  const player = new Player(map.spawn.x, map.spawn.y);
  const entities = new EntityManager();

  // Player facing East, cast Spark North-West toward cursor -> fires NW and turns player NW
  player.setFacing(1, 0);
  const aimDx = -3.0;
  const aimDy = -4.0;
  const ok = entities.castSpark(player, aimDx, aimDy);
  assert.equal(ok, true);
  const pr = entities.projectiles[0];
  assert.equal(pr.active, true);
  assert.equal(pr.x, player.x);
  assert.equal(pr.y, player.y);
  const spd = Math.hypot(pr.vx, pr.vy);
  assert.ok(Math.abs(pr.vx / spd - (-0.6)) < 1e-5);
  assert.ok(Math.abs(pr.vy / spd - (-0.8)) < 1e-5);
  assert.ok(Math.abs(player.facingX - (-0.6)) < 1e-5);
  assert.ok(Math.abs(player.facingY - (-0.8)) < 1e-5);

  // Spark stops at first enemy hit without piercing to a second enemy behind it
  player.sparkCooldown = 0;
  player.mana = 50;
  const e1 = entities.spawnEnemyAt(0, player.x + 2.0, player.y);
  const e2 = entities.spawnEnemyAt(0, player.x + 3.8, player.y);
  assert.ok(e1 && e2);
  const e2Hp = e2.hp;
  entities.castSpark(player, 1, 0);
  for (let step = 0; step < 30; step++) {
    entities.update(1 / 60, player, map, DEFAULT_SETTINGS);
  }
  assert.ok(e1.hp < e1.maxHp || !e1.active, 'Spark should hit first enemy');
  assert.equal(e2.hp, e2Hp, 'Spark must stop at first enemy hit');

  // Knife swing alternates dir (+1 / -1), creates 7 glyphs, lunges 0.15 tiles without clipping walls, and emits hit sparks
  const eMelee = entities.spawnEnemyAt(0, player.x, player.y - 1.1);
  assert.ok(eMelee);
  player.attackCooldown = 0;
  const swung1 = entities.performKnifeAttack(player, map, true, 0, -1);
  assert.equal(swung1, true);
  assert.equal(entities.knifeSwing.active, true);
  assert.equal(entities.knifeSwing.slots.length, KNIFE_SWING_GLYPHS);
  assert.equal(KNIFE_SWING_GLYPHS, 7);
  assert.ok(KNIFE_SWING_DURATION >= 0.12 && KNIFE_SWING_DURATION <= 0.15);
  assert.equal(KNIFE_SWING_RADIUS, 1.2);
  const dir1 = entities.knifeSwing.dir;
  const startY = player.y;

  // Hit spark particles should have spawned on melee hit
  let hasHitSpark = false;
  for (const pt of entities.particles) {
    if (pt.active) {
      hasHitSpark = true;
      break;
    }
  }
  assert.equal(hasHitSpark, true);

  for (let s = 0; s < 12; s++) {
    entities.update(1 / 60, player, map, DEFAULT_SETTINGS);
  }
  assert.equal(entities.knifeSwing.active, false);
  assert.ok(Math.abs((startY - player.y) - KNIFE_LUNGE_DIST) < 0.02, 'Expected ~0.15 tile micro lunge along swing direction');

  // Next knife swing flips arc direction
  player.attackCooldown = 0;
  entities.performKnifeAttack(player, map, true, 0, -1);
  assert.equal(entities.knifeSwing.dir, -dir1);

  // Lunge pressed directly into a solid wall must never enter solid tiles
  let wallTestX = -1;
  let wallTestY = -1;
  for (let y = 2; y < map.height - 2 && wallTestX === -1; y++) {
    for (let x = 2; x < map.width - 3; x++) {
      if (map.getTile(x, y) === TILE.FLOOR && map.getTile(x + 1, y) === TILE.WALL) {
        wallTestX = x;
        wallTestY = y;
        break;
      }
    }
  }
  const pWall = new Player(wallTestX + 1 - PLAYER_RADIUS - 0.01, wallTestY + 0.5);
  entities.performKnifeAttack(pWall, map, true, 1, 0);
  for (let s = 0; s < 12; s++) {
    entities.update(1 / 60, pWall, map, DEFAULT_SETTINGS);
  }
  assert.ok(pWall.x <= wallTestX + 1 - PLAYER_RADIUS + 1e-4, 'Knife lunge must stay blocked by solid walls');
});

test('spell types have distinct colors, light radii, and strengths; casting and flying spells illuminate open LoS tiles while walls cast shadows', () => {
  assert.equal(SPELL_TYPE_LIST.length, 4);
  assert.equal(SPELL_RAY_COUNT, 128);
  assert.equal(MAX_CAST_LIGHTS, 16);

  const { spark, fire, frost, poison } = SPELL_TYPES;
  assert.ok(fire && frost && poison && spark);

  // Distinct light radius & strength per spell type
  assert.ok(poison.lightRadius < spark.lightRadius);
  assert.ok(spark.lightRadius < frost.lightRadius);
  assert.ok(frost.lightRadius < fire.lightRadius);
  assert.ok(poison.lightStrength < spark.lightStrength);
  assert.ok(spark.lightStrength < frost.lightStrength);
  assert.ok(frost.lightStrength < fire.lightStrength);

  // Distinct color palettes per spell type
  const bloomCores = new Set(SPELL_TYPE_LIST.map((s: any) => s.bloomCore));
  const projColors = new Set(SPELL_TYPE_LIST.map((s: any) => s.projColorId));
  assert.equal(bloomCores.size, 4);
  assert.equal(projColors.size, 4);

  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  // Find a height>=2 wall separating two floor tiles so we can test wall shadow blocking
  let wallX = -1;
  let wallY = -1;
  for (let y = 3; y < map.height - 3 && wallX === -1; y++) {
    for (let x = 3; x < map.width - 3; x++) {
      if (
        map.getTile(x, y) === TILE.WALL &&
        map.getHeight(x, y) >= 2 &&
        map.getTile(x - 1, y) === TILE.FLOOR &&
        map.getTile(x - 2, y) === TILE.FLOOR &&
        map.getTile(x - 3, y) === TILE.FLOOR &&
        map.getTile(x + 1, y) === TILE.FLOOR &&
        map.getTile(x + 1, y - 1) === TILE.WALL &&
        map.getTile(x + 1, y + 1) === TILE.WALL
      ) {
        wallX = x;
        wallY = y;
        break;
      }
    }
  }
  // Fallback: place a floor tile with a 3-tile vertical height>=2 wall if none found naturally
  if (wallX === -1) {
    for (let y = 4; y < map.height - 4 && wallX === -1; y++) {
      for (let x = 5; x < map.width - 4; x++) {
        if (
          map.getTile(x, y) === TILE.FLOOR &&
          map.getTile(x - 1, y) === TILE.FLOOR &&
          map.getTile(x - 2, y) === TILE.FLOOR &&
          map.getTile(x - 3, y) === TILE.FLOOR &&
          map.getTile(x + 1, y) === TILE.FLOOR &&
          map.getTile(x + 2, y) === TILE.FLOOR
        ) {
          wallX = x;
          wallY = y;
          for (let dy = -1; dy <= 1; dy++) {
            const idx = (y + dy) * map.width + x;
            map.tiles[idx] = TILE.WALL;
            map.heights[idx] = WALL_HEIGHTS.ROOM;
          }
          break;
        }
      }
    }
  }
  assert.ok(wallX !== -1, 'Expected a test wall separating two floor regions');

  const p = new Player(wallX - 1.5, wallY + 0.5);
  p.mana = 100;
  map.updateFogOfWar(p.x, p.y, true, 10.0);

  // Cast Fire toward the wall
  const entities = new EntityManager();
  const castOk = entities.castSpark(p, 1, 0, 'fire');
  assert.equal(castOk, true);

  // Casting creates both an immediate cast light (isCast=true) and a flying projectile light (isCast=false)
  let castLights = 0;
  let projLights = 0;
  for (let i = 0; i < entities.activeLightCount; i++) {
    const l = entities.activeLights[i];
    if (l.isCast) {
      castLights++;
      assert.equal(l.spellId, fire.id);
      assert.equal(l.radius, fire.castLightRadius);
    } else {
      projLights++;
      assert.equal(l.spellId, fire.id);
      assert.equal(l.radius, fire.lightRadius);
    }
  }
  assert.equal(castLights, 1);
  assert.equal(projLights, 1);

  // Test light ray stops cleanly at height>=2 wall rather than passing full radius through wall
  const rayToWall = AsciiRenderer.prototype.castLightRay(map, wallX - 1.5, wallY + 0.5, 1, 0, fire.lightRadius);
  assert.ok(rayToWall < 2.2, `Expected light ray to stop at wall (~1.95), got ${rayToWall}`);
  const raySpawn = AsciiRenderer.prototype.castLightRay(map, map.spawn.x, map.spawn.y, 1, 0, fire.lightRadius);
  assert.ok(raySpawn > rayToWall, `Expected open spawn ray (${raySpawn}) > wall-blocked ray (${rayToWall})`);

  // Stationary player with active spell lights updates Fog-of-War, brightening LoS tiles and leaving behind-wall tile shadowed
  const behindIdx = wallY * map.width + (wallX + 1);
  const visBefore = map.visibility[wallY * map.width + (wallX - 1)];
  map.updateFogOfWar(p.x, p.y, false, 10.0, entities.activeLights, entities.activeLightCount);
  const visAfter = map.visibility[wallY * map.width + (wallX - 1)];
  assert.ok(visAfter >= visBefore, 'Tile adjacent to spell light should be at least as bright');
  assert.equal(map.visibility[behindIdx], 0, 'Tile strictly behind solid wall must remain shadowed (0 visibility)');

  // Cast light decays over castLightDuration; switching to Frost/Poison uses respective spellId & radius
  for (let i = 0; i < Math.ceil(fire.castLightDuration * 60) + 5; i++) {
    entities.update(1 / 60, p, map, DEFAULT_SETTINGS);
  }
  p.sparkCooldown = 0;
  p.mana = 100;
  entities.castSpark(p, -1, 0, 'poison');
  let sawPoison = false;
  for (let i = 0; i < entities.activeLightCount; i++) {
    const l = entities.activeLights[i];
    if (l.spellId === poison.id) {
      sawPoison = true;
      assert.ok(l.radius <= poison.castLightRadius);
    }
  }
  assert.equal(sawPoison, true);

  // Smoke test drawSpellLights with lightweight mocked renderer & Canvas2D context (verifies shadow-clipped lighter glow & zero shadowBlur)
  const ops: string[] = [];
  let lineToCount = 0;
  let shadowBlurSet = false;
  const mockVctx = {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    set shadowBlur(_v: number) { shadowBlurSet = true; },
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    moveTo() { ops.push('moveTo'); },
    lineTo() { lineToCount++; },
    closePath() { ops.push('closePath'); },
    clip() { ops.push('clip'); },
    drawImage() { ops.push('drawImage'); },
  };
  const rayCos = new Float32Array(SPELL_RAY_COUNT);
  const raySin = new Float32Array(SPELL_RAY_COUNT);
  for (let r = 0; r < SPELL_RAY_COUNT; r++) {
    const a = (r / SPELL_RAY_COUNT) * Math.PI * 2;
    rayCos[r] = Math.cos(a);
    raySin[r] = Math.sin(a);
  }
  const fakeRenderer = {
    viewW: 800,
    viewH: 600,
    reducedMotion: false,
    spellRayCos: rayCos,
    spellRaySin: raySin,
    spellPolyX: new Float32Array(SPELL_RAY_COUNT),
    spellPolyY: new Float32Array(SPELL_RAY_COUNT),
    spellGlowSprites: [{}, {}, {}, {}],
    castLightRay: AsciiRenderer.prototype.castLightRay,
  };
  const offsetX = Math.round(400 - p.x * CELL_W);
  const offsetY = Math.round(300 - p.y * CELL_H);
  AsciiRenderer.prototype.drawSpellLights.call(fakeRenderer, mockVctx, map, entities, offsetX, offsetY, 1.0);
  const clipCount = ops.filter((o) => o === 'clip').length;
  const drawCount = ops.filter((o) => o === 'drawImage').length;
  assert.ok(clipCount >= 2, `Expected shadow polygon clip per active cast+proj light, got ${clipCount}`);
  assert.equal(drawCount, clipCount);
  assert.equal(lineToCount, clipCount * (SPELL_RAY_COUNT - 1));
  assert.equal(shadowBlurSet, false, 'Must never set per-frame shadowBlur');
});

test('occluded player and spell-distance-close enemies behind walls are visible through walls with Bayer-dithered cutaway radius', () => {
  // 1. Verify Bayer 4x4 circular dither cutaway masks have solid center, transparent corners, and dithered edge ring
  const maskHolder: Record<string, any> = {};
  AsciiRenderer.prototype.bakeDitherPeekSprites.call(maskHolder);
  const pMask = maskHolder.playerPeekMask;
  const eMask = maskHolder.enemyPeekMask;
  assert.equal(pMask.width, PLAYER_WALL_PEEK_RADIUS_PX * 2);
  assert.equal(pMask.height, PLAYER_WALL_PEEK_RADIUS_PX * 2);
  assert.equal(eMask.width, ENEMY_WALL_PEEK_RADIUS_PX * 2);
  assert.equal(eMask.height, ENEMY_WALL_PEEK_RADIUS_PX * 2);

  const pData: Uint8ClampedArray = pMask._lastImageData.data;
  const pSize = pMask.width;
  // Corner outside radius must be completely transparent
  assert.equal(pData[3], 0);
  // Center pixel softly dims occluding wall (~80%, leaving faint wall glyphs readable) with pure black RGB (no colored rim)
  const centerIdx = ((PLAYER_WALL_PEEK_RADIUS_PX * pSize) + PLAYER_WALL_PEEK_RADIUS_PX) * 4;
  assert.equal(pData[centerIdx], 0);
  assert.equal(pData[centerIdx + 1], 0);
  assert.equal(pData[centerIdx + 2], 0);
  assert.ok(pData[centerIdx + 3] >= 190 && pData[centerIdx + 3] <= 215, `Expected smooth partial dimming at center, got ${pData[centerIdx + 3]}`);
  // Mid-radius & outer-radius fade smoothly downward with pure black RGB (never bright rim dots)
  const midR = Math.round(PLAYER_WALL_PEEK_RADIUS_PX * 0.62);
  const outerR = Math.round(PLAYER_WALL_PEEK_RADIUS_PX * 0.85);
  const midIdx = ((PLAYER_WALL_PEEK_RADIUS_PX - midR) * pSize + PLAYER_WALL_PEEK_RADIUS_PX) * 4;
  const outerIdx = ((PLAYER_WALL_PEEK_RADIUS_PX - outerR) * pSize + PLAYER_WALL_PEEK_RADIUS_PX) * 4;
  assert.equal(pData[midIdx] + pData[midIdx + 1] + pData[midIdx + 2], 0);
  assert.ok(pData[midIdx + 3] > pData[outerIdx + 3], `Expected smooth radial fade (${pData[midIdx + 3]} > ${pData[outerIdx + 3]})`);
  assert.ok(pData[midIdx + 3] < pData[centerIdx + 3], `Expected mid-radius dimmer than center (${pData[midIdx + 3]} < ${pData[centerIdx + 3]})`);

  // 2. Verify markOccludeWalls returns true when entity is north behind a tall wall, and false in open floor / south of wall
  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  // Carve a clean test corridor & horizontal h=2 wall at y=20, x=18..24
  for (let y = 16; y <= 24; y++) {
    for (let x = 15; x <= 32; x++) {
      const idx = y * map.width + x;
      map.tiles[idx] = TILE.FLOOR;
      map.heights[idx] = 0;
      map.visLevel[idx] = 4;
    }
  }
  for (let x = 18; x <= 24; x++) {
    const idx = 20 * map.width + x;
    map.tiles[idx] = TILE.WALL;
    map.heights[idx] = WALL_HEIGHTS.ROOM; // height 2 -> covers rows 18..20 visually
    map.visLevel[idx] = 4;
  }
  // Behind-wall region at x=25..31 has visLevel=0 (unlit/out-of-LoS behind wall)
  for (let y = 16; y <= 24; y++) {
    for (let x = 25; x <= 31; x++) {
      map.visLevel[y * map.width + x] = 0;
    }
  }

  const fakeRenderer: Record<string, any> = {
    occludeMarks: new Uint8Array(MAP_W * MAP_H),
    occludeActiveList: new Int32Array(512),
    occludeActiveCount: 0,
    rowBucketHead: new Int16Array(MAP_H + WALL_HEIGHTS.MAX + 4).fill(-1),
    ghostWallHead: new Int16Array(MAP_H + WALL_HEIGHTS.MAX + 4).fill(-1),
    renderItemKind: new Uint8Array(256),
    renderItemRef: new Int16Array(256),
    renderItemNext: new Int16Array(256),
    seeThroughEnemyIdx: new Int16Array(128),
    seeThroughEnemyMode: new Uint8Array(128),
    seeThroughEnemyCount: 0,
    playerOccluded: false,
    playerPeekMask: pMask,
    enemyPeekMask: eMask,
    viewW: 800,
    viewH: 600,
    lastWinW: 800,
    lastWinH: 600,
    lastDpr: 1,
    reducedMotion: true,
    settings: { ...DEFAULT_SETTINGS, crtEnabled: false, chromaticEnabled: false },
    chunkHasContent: new Uint8Array(map.chunksX * map.chunksY),
    chunkCanvases: [],
    voidPattern: null,
    torchGlowSprite: null,
    spellGlowSprites: [],
    glyphCache: { pad: 8 },
    ensureChunkBuffers() {},
    rebuildChunk() {},
    getGlowTier: AsciiRenderer.prototype.getGlowTier,
    markOccludeWalls: AsciiRenderer.prototype.markOccludeWalls,
    drawSeeThroughEntities: AsciiRenderer.prototype.drawSeeThroughEntities,
    drawWallTile() {},
    drawPlayerCalled: 0,
    drawEnemyCalls: [] as Array<{ id: number; alphaScale: number }>,
    drawPlayer() { this.drawPlayerCalled++; },
    drawEnemy(_ctx: any, _map: any, e: any, _ox: number, _oy: number, _t: number, _g: number, _inW: boolean, alphaScale = 1.0) {
      this.drawEnemyCalls.push({ id: e.id, alphaScale });
    },
    drawEnemyHpBars() {},
    drawFloatTexts() {},
    drawSpellLights() {},
    drawBottomHud() {},
    ctx: { fillStyle: '#000', fillRect() {}, drawImage() {}, save() {}, restore() {}, imageSmoothingEnabled: false },
    viewport: { canvasW: 800, canvasH: 600, dstX: 0, dstY: 0, dstW: 800, dstH: 600 },
    virtualCanvas: {},
    vctx: {
      fillStyle: '#000',
      globalAlpha: 1,
      fillRect() {},
      beginPath() {},
      rect() {},
      fill() {},
      save() {},
      restore() {},
      drawImageCalls: [] as Array<{ img: any; x: number; y: number }>,
      drawImage(img: any, x: number, y: number) { this.drawImageCalls.push({ img, x, y }); },
    },
  };

  // Player standing north behind the tall wall (y=19.2, wall at y=20 h=2) is occluded -> playerPeekMask & redraw triggered
  const player = new Player(20.5, 19.2);
  player.activeSpellId = 0; // Spark: maxRange = 8.0
  const entities = new EntityManager();
  // Enemy A: behind tall wall in LoS at 4.0 tiles away (inside Spark range) -> mode 2 see-through
  const eCloseTallWall = entities.spawnEnemyAt(0, 23.5, 19.2);
  // Enemy B: behind wall with visLevel=0 at 5.5 tiles away (inside Spark range) -> mode 1 see-through
  const eCloseFogWall = entities.spawnEnemyAt(0, 26.0, 19.2);
  // Enemy C: behind wall with visLevel=0 at 8.4 tiles away (outside Spark 8.0, inside Fire 9.0)
  const eMidFogWall = entities.spawnEnemyAt(1, 28.9, 19.2);
  // Enemy D: behind wall with visLevel=0 at 12.0 tiles away (outside all spell ranges)
  const eFarFogWall = entities.spawnEnemyAt(0, 32.5, 19.2);
  assert.ok(eCloseTallWall && eCloseFogWall && eMidFogWall && eFarFogWall);

  AsciiRenderer.prototype.render.call(fakeRenderer, map, player, entities, player.x, player.y, 1.0, false, false, false, null);

  assert.equal(fakeRenderer.playerOccluded, true, 'Player behind tall wall must be marked occluded');
  assert.equal(fakeRenderer.seeThroughEnemyCount, 2, 'Only the 2 enemies within Spark 8.0 distance should be see-through');
  assert.equal(fakeRenderer.seeThroughEnemyMode[0], 2);
  assert.equal(fakeRenderer.seeThroughEnemyMode[1], 1);

  const playerMaskBlits = fakeRenderer.vctx.drawImageCalls.filter((c: any) => c.img === pMask).length;
  const enemyMaskBlits = fakeRenderer.vctx.drawImageCalls.filter((c: any) => c.img === eMask).length;
  assert.equal(playerMaskBlits, 1, 'Player dithered peek mask should be stamped once');
  assert.equal(enemyMaskBlits, 2, 'Enemy dithered peek mask should be stamped for each close wall-hidden enemy');
  assert.equal(fakeRenderer.drawPlayerCalled, 2, 'Occluded player drawn in bucket pass and redrawn in dithered peek pass');

  // Switch active spell to Fire (maxRange = 9.0) -> Enemy C at 8.4 tiles becomes see-through, Enemy D at 12.0 stays hidden
  player.activeSpellId = SPELL_TYPES.fire.id;
  fakeRenderer.vctx.drawImageCalls.length = 0;
  fakeRenderer.drawPlayerCalled = 0;
  fakeRenderer.drawEnemyCalls.length = 0;
  AsciiRenderer.prototype.render.call(fakeRenderer, map, player, entities, player.x, player.y, 1.0, false, false, false, null);
  assert.equal(fakeRenderer.seeThroughEnemyCount, 3, 'Switching to Fire (9.0 range) reveals 8.4-tile enemy behind wall, still hides 12-tile enemy');

  // Move player south of the wall into open floor -> playerOccluded becomes false
  player.y = 21.5;
  fakeRenderer.vctx.drawImageCalls.length = 0;
  AsciiRenderer.prototype.render.call(fakeRenderer, map, player, entities, player.x, player.y, 1.0, false, false, false, null);
  assert.equal(fakeRenderer.playerOccluded, false, 'Player south of wall in open floor must not trigger wall cutaway');
  assert.equal(fakeRenderer.vctx.drawImageCalls.filter((c: any) => c.img === pMask).length, 0);
});

test('fog RLE encode/decode round-trips arbitrary and real dungeon explored arrays and rejects corrupt data', () => {
  const len = MAP_W * MAP_H;
  const allZero = new Uint8Array(len);
  const decZero = SaveManager.decodeFogRle(SaveManager.encodeFogRle(allZero), len);
  assert.deepEqual(Array.from(decZero), Array.from(allZero));

  const allOne = new Uint8Array(len).fill(1);
  const decOne = SaveManager.decodeFogRle(SaveManager.encodeFogRle(allOne), len);
  assert.deepEqual(Array.from(decOne), Array.from(allOne));

  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  map.updateFogOfWar(map.spawn.x, map.spawn.y, true, 11.5);
  map.updateFogOfWar(map.spawn.x + 5, map.spawn.y, false, 11.5);
  const encoded = SaveManager.encodeFogRle(map.explored);
  assert.ok(encoded.length < 1200, `Expected compact RLE+base64 output, got ${encoded.length} chars`);
  const decoded = SaveManager.decodeFogRle(encoded, len);
  assert.deepEqual(Array.from(decoded), Array.from(map.explored));

  // Alternating runs test
  const alt = new Uint8Array(len);
  for (let i = 0; i < len; i++) alt[i] = i % 3 === 0 ? 1 : 0;
  assert.deepEqual(Array.from(SaveManager.decodeFogRle(SaveManager.encodeFogRle(alt), len)), Array.from(alt));

  // Corrupt RLE inputs throw cleanly
  assert.throws(() => SaveManager.decodeFogRle('', len));
  assert.throws(() => SaveManager.decodeFogRle('!!!not-base64!!!', len));
  assert.throws(() => SaveManager.decodeFogRle(encoded, len + 5));
});

test('SaveManager serialize/deserialize, 3-slot storage, delete, and corrupt save handling', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem(k: string) { return mem.has(k) ? mem.get(k)! : null; },
    setItem(k: string, v: string) { mem.set(k, v); },
  };

  assert.equal(SaveManager.hasAnySave(MAP_W * MAP_H, mockStorage), false);

  const map = new DungeonMap(MAP_W, MAP_H, 77321);
  map.updateFogOfWar(map.spawn.x, map.spawn.y, true, 12);
  const player = new Player(map.spawn.x + 1.5, map.spawn.y - 0.5);
  player.level = 7;
  player.maxHp = 190;
  player.hp = 142;
  player.maxMana = 98;
  player.mana = 64;
  player.exp = 210;
  player.kills = 42;
  player.activeSpellId = 2;

  const savedOk = SaveManager.saveSlot(1, map, player, 1, mockStorage);
  assert.equal(savedOk, true);
  assert.equal(SaveManager.hasAnySave(MAP_W * MAP_H, mockStorage), true);

  const slots = SaveManager.listSlots(MAP_W * MAP_H, mockStorage);
  assert.equal(slots.length, 3);
  assert.equal(slots[0].status, 'empty');
  assert.equal(slots[1].status, 'valid');
  assert.equal(slots[2].status, 'empty');

  const loaded = SaveManager.loadSlot(1, MAP_W * MAP_H, mockStorage);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data.seed, map.seed);
  assert.equal(loaded.data.floor, 1);
  assert.equal(loaded.data.player.level, 7);
  assert.equal(loaded.data.player.hp, 142);
  assert.equal(loaded.data.player.kills, 42);
  assert.equal(loaded.data.player.activeSpellId, 2);
  assert.deepEqual(Array.from(loaded.data.explored), Array.from(map.explored));

  // Corrupt slot payload does not crash and reports corrupt
  const raw = JSON.parse(mockStorage.getItem('crypt25d_saves_v1')!);
  raw.slots[2] = { version: 1, seed: 123, timestamp: 1000, player: { x: 1 }, explored: 'bad' };
  mockStorage.setItem('crypt25d_saves_v1', JSON.stringify(raw));
  const corruptRes = SaveManager.loadSlot(2, MAP_W * MAP_H, mockStorage);
  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.error, 'corrupt');

  // Corrupt JSON root does not crash
  mockStorage.setItem('crypt25d_saves_v1', '{broken-json');
  assert.equal(SaveManager.hasAnySave(MAP_W * MAP_H, mockStorage), false);
  const rootCorrupt = SaveManager.loadSlot(0, MAP_W * MAP_H, mockStorage);
  assert.equal(rootCorrupt.ok, false);
  assert.equal(rootCorrupt.error, 'corrupt');

  // Delete slot works
  SaveManager.saveSlot(0, map, player, 1, mockStorage);
  assert.equal(SaveManager.hasAnySave(MAP_W * MAP_H, mockStorage), true);
  SaveManager.deleteSlot(0, mockStorage);
  assert.equal(SaveManager.hasAnySave(MAP_W * MAP_H, mockStorage), false);
});

test('DOS_COLORS, DOS_THEME, and DosScreen dynamic full-canvas grid work across all presets without letterboxing', () => {
  assert.equal(DOS_COLORS.length, 16);
  assert.equal(DOS_COLORS[0], '#000000');
  assert.equal(DOS_COLORS[4], '#AA0000');
  assert.equal(DOS_COLORS[8], '#555555');
  assert.equal(DOS_COLORS[14], '#FFFF55');
  assert.equal(DOS_COLORS[15], '#FFFFFF');

  // Verify DOS_THEME uses only 16 VGA color indices and dark-fantasy palette
  assert.equal(DOS_THEME.bgBg, 0);
  assert.equal(DOS_THEME.bgFg, 8);
  assert.equal(DOS_THEME.titleBarBg, 4);
  assert.equal(DOS_THEME.statusBarBg, 8);
  assert.equal(DOS_THEME.statusBarKeyFg, 14);
  assert.equal(DOS_THEME.panelBg, 0);
  assert.equal(DOS_THEME.borderFg, 4);

  const screen = new DosScreen();
  // Dark gray (8) background must be preserved, not masked to black
  screen.setCell(0, 0, ' ', 7, 8);
  assert.equal(screen.bg[0], 8);

  const b640 = screen.computeBlitRect(640, 480);
  assert.equal(screen.cols, 80);
  assert.equal(screen.rows, 30);
  assert.equal(b640.scale, 1);
  assert.equal(b640.dstX, 0);
  assert.equal(b640.dstY, 0);
  assert.equal(b640.dstW, 640);
  assert.equal(b640.dstH, 480);

  const b800 = screen.computeBlitRect(800, 600);
  assert.equal(screen.cols, 100);
  assert.equal(screen.rows, 37);
  assert.equal(b800.scale, 1);
  assert.equal(b800.dstX, 0);
  assert.equal(b800.dstY, 0);
  assert.equal(b800.dstW, 800);
  assert.equal(b800.dstH, 592);

  const b800Wide = screen.computeBlitRect(800, 450);
  assert.equal(screen.cols, 100);
  assert.equal(screen.rows, 28);
  assert.equal(b800Wide.scale, 1);

  const b1024 = screen.computeBlitRect(1024, 768);
  assert.equal(screen.cols, 128);
  assert.equal(screen.rows, 48);
  assert.equal(b1024.scale, 1);

  const b1280 = screen.computeBlitRect(1280, 960);
  assert.equal(screen.cols, 80);
  assert.equal(screen.rows, 30);
  assert.equal(b1280.scale, 2);
  assert.equal(b1280.dstW, 1280);
  assert.equal(b1280.dstH, 960);

  const b1920 = screen.computeBlitRect(1920, 1080);
  assert.equal(screen.cols, 80);
  assert.equal(screen.rows, 22);
  assert.equal(b1920.scale, 3);
  assert.equal(b1920.dstW, 1920);
  assert.equal(b1920.dstH, 1056);

  // Small 16:9 preset (640x360) maintains >= 80x20 grid with exact 8x16 cells (no vertical stretch)
  const b640Wide = screen.computeBlitRect(640, 360);
  assert.equal(screen.cols, 80);
  assert.equal(screen.rows, 22);
  assert.equal(b640Wide.scale, 1);
  assert.equal(b640Wide.dstW, 640);
  assert.equal(b640Wide.dstH, 352);

  const g800 = computeDosGrid(800, 600);
  assert.equal(g800.cols, 100);
  assert.equal(g800.rows, 37);
  assert.equal(g800.scale, 1);

  // Options dialog omits crtEnabled toggle
  const optsDlg = new DosDialog({ kind: 'options' });
  const hits: any[] = [];
  optsDlg.drawOptionsDialog(screen, hits, null, { settings: { ...DEFAULT_SETTINGS }, crtBridge: null });
  const ids = optsDlg.data.items.filter((it: any) => it.id).map((it: any) => it.id);
  assert.equal(ids.includes('crtEnabled'), false);
  assert.equal(ids.length, 12);
});

test('computeHudLayout enforces 1-cell CRT safe inset, hides chronicle below 24 rows, and prevents overlaps across all presets', () => {
  const presets = [
    { name: '640x480', cols: 80, rows: 30, expectChron: true },
    { name: '640x360', cols: 80, rows: 22, expectChron: false },
    { name: '800x600', cols: 100, rows: 37, expectChron: true },
    { name: '800x450', cols: 100, rows: 28, expectChron: true },
    { name: '1024x768', cols: 128, rows: 48, expectChron: true },
    { name: '1280x960@2x', cols: 80, rows: 30, expectChron: true },
    { name: 'min-80x20', cols: 80, rows: 20, expectChron: false },
  ];

  const rectsOverlap = (a: any, b: any) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  for (const p of presets) {
    const layout = computeHudLayout(p.cols, p.rows);
    assert.equal(layout.chronicle.visible, p.expectChron, `${p.name} chronicle visibility`);

    const activeRects = [layout.titleBar, layout.bottomBar, layout.quickSlots, layout.minimap];
    if (layout.chronicle.visible) activeRects.push(layout.chronicle);

    for (const r of activeRects) {
      assert.ok(r.x >= 1, `${p.name} rect x=${r.x} must respect 1-cell left safe inset`);
      assert.ok(r.y >= 1, `${p.name} rect y=${r.y} must respect 1-cell top safe inset`);
      assert.ok(r.x + r.w <= p.cols - 1, `${p.name} rect right=${r.x + r.w} must respect 1-cell right safe inset`);
      assert.ok(r.y + r.h <= p.rows - 1, `${p.name} rect bottom=${r.y + r.h} must respect 1-cell bottom safe inset`);
    }

    for (let i = 0; i < activeRects.length; i++) {
      for (let j = i + 1; j < activeRects.length; j++) {
        assert.equal(rectsOverlap(activeRects[i], activeRects[j]), false, `${p.name} HUD elements ${i} and ${j} must not overlap`);
      }
    }

    assert.equal(layout.quickSlots.y, layout.bottomBar.y + 1);
    assert.equal(layout.minimap.y, layout.titleBar.y + 2);
    assert.equal(layout.minimap.x + layout.minimap.w, p.cols - 2);
    if (layout.chronicle.visible) {
      assert.equal(layout.chronicle.y + layout.chronicle.h, layout.bottomBar.y);
      assert.equal(layout.chronicle.lines, 4);
    }
  }
});

test('HudLayer uses transparent non-stretched DosScreen, partial bar glyphs, chronicle ring buffer, and status/journal dialogs', () => {
  assert.equal(buildHudStatBarCells(52, 52, 10), '██████████');
  assert.equal(buildHudStatBarCells(0, 30, 10), '░░░░░░░░░░');
  assert.equal(buildHudStatBarCells(29, 52, 10), '█████▓░░░░');
  assert.equal(buildHudStatBarCells(27, 52, 10), '█████▒░░░░');

  const hud = new HudLayer();
  assert.equal(hud.screen.transparentBg, true);
  assert.equal(hud.screen.allowStretch, false);
  assert.equal(hud.screen.minRows, 20);

  // At 640x360 (16:9), HUD keeps exact 8x16 cells (80x22) without vertical stretching
  const bWide = hud.screen.computeBlitRect(640, 360);
  assert.equal(hud.screen.cols, 80);
  assert.equal(hud.screen.rows, 22);
  assert.equal(bWide.dstW, 640);
  assert.equal(bWide.dstH, 352);

  // Chronicle ring buffer keeps latest 4 lines
  for (let i = 1; i <= 6; i++) {
    hud.chronicle.push(`Line ${i}`);
  }
  assert.deepEqual(Array.from(hud.chronicle.items), ['Line 3', 'Line 4', 'Line 5', 'Line 6']);

  const player = new Player(10, 10);
  player.hp = 29;
  player.maxHp = 52;
  player.mana = 15;
  player.maxMana = 30;
  player.exp = 15;
  player.expToNext = 30;

  const blits: any[] = [];
  const mockVctx = {
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    drawImage(img: any, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
      blits.push({ img, sx, sy, sw, sh, dx, dy, dw, dh });
    },
  };
  const fakeApp = {
    player,
    map: { seed: 48291 },
    dosScreen: new DosScreen(),
    settings: { ...DEFAULT_SETTINGS, showFps: true },
    displayFps: 60,
    displayFrameMs: 2.5,
    hoveredUiId: null,
    uiHitBoxes: [] as any[],
  };

  hud.draw(mockVctx, 640, 480, fakeApp);
  assert.equal(blits.length, 1);
  assert.equal(hud.screen.cols, 80);
  assert.equal(hud.screen.rows, 30);

  // Empty world cell must remain transparent
  assert.equal(hud.screen.bg[15 * 80 + 40], VGA.TRANSPARENT);

  // Title bar shows CRYPT and FPS
  const rowText = (r: number) => hud.screen.chars.slice(r * 80, (r + 1) * 80).join('');
  const titleRow = rowText(1);
  assert.ok(titleRow.includes('CRYPT'));
  assert.ok(titleRow.includes('FPS:60'));

  // Bottom stat bar and quick slots
  const statRow = rowText(27);
  assert.ok(statRow.includes('HP:[█████▓░░░░] 29/52'));
  assert.ok(statRow.includes('MP:[█████░░░░░] 15/30'));
  assert.ok(statRow.includes('EXP:[█████░░░░░] 50%'));
  const slotRow = rowText(28);
  assert.ok(slotRow.includes('[1]-- [2]-- [3]-- [4]-- [5]-- [6]-- [7]-- [8]-- [9]--'));

  // Minimap & Chronicle titles rendered when overlaysVisible=true
  assert.ok(rowText(3).includes('MINIMAP'));
  assert.ok(rowText(21).includes('CHRONICLE'));

  // Tab toggle hides overlays without touching bars
  hud.toggleOverlays();
  hud.draw(mockVctx, 640, 480, fakeApp);
  assert.equal(rowText(3).includes('MINIMAP'), false);
  assert.equal(rowText(21).includes('CHRONICLE'), false);
  assert.ok(rowText(1).includes('CRYPT'));
  assert.ok(rowText(27).includes('HP:['));

  // Status & Journal dialogs render centered, register [ Close ] hit box, and close cleanly
  hud.pushDialog(new DosDialog({ kind: 'status', title: 'Character Status' }));
  fakeApp.uiHitBoxes.length = 0;
  hud.draw(mockVctx, 640, 480, fakeApp);
  const fullGridText = hud.screen.chars.join('');
  assert.ok(fullGridText.includes('Character Status'));
  assert.ok(fullGridText.includes('Spark'));
  assert.equal(fullGridText.includes('undefined'), false, 'Status dialog must never display undefined');
  assert.ok(fullGridText.includes('48291'));
  // Ensure right border of centered 66x18 Status dialog is completely intact (zero overflow)
  const stBounds = hud.topDialog().centerBounds(hud.screen, 66, 18);
  for (let r = stBounds.y + 1; r < stBounds.y + stBounds.h - 1; r++) {
    const ch = hud.screen.chars[r * 80 + stBounds.x + stBounds.w - 1];
    assert.ok(ch === '║' || ch === '╣', `Status right border overwritten at row ${r}: got '${ch}'`);
  }
  assert.equal(fakeApp.uiHitBoxes.some((b: any) => b.id === 'dos-dlg-btn'), true);
  hud.topDialog().handleKey({ key: 'Escape', code: 'Escape' }, hud, fakeApp);
  assert.equal(hud.hasDialog(), false);

  hud.pushDialog(new DosDialog({ kind: 'journal', title: 'Journal' }));
  fakeApp.uiHitBoxes.length = 0;
  hud.draw(mockVctx, 640, 480, fakeApp);
  assert.ok(hud.screen.chars.join('').includes('No active quests.'));
  hud.topDialog().handleClick({ id: 'dos-dlg-btn', meta: 0 }, hud);
  assert.equal(hud.hasDialog(), false);
  assert.equal(typeof DosMenu.formatClock(), 'string');
});

test('Player attributes, 5 points per level, SaveManager stats/inventory persistence, and legacy save fallback', () => {
  const player = new Player(10, 10);
  assert.deepEqual({ ...player.stats }, { str: STAT_BASE, agi: STAT_BASE, vit: STAT_BASE, eng: STAT_BASE });
  assert.equal(player.unspentPoints, 0);
  assert.equal(player.equipment.Weapon.name, 'Rusty Knife');
  assert.equal(player.backpack.length, BACKPACK_SIZE);

  // Leveling up awards 5 unspent stat points per level
  const leveled = player.addExp(player.expToNext);
  assert.equal(leveled, true);
  assert.equal(player.level, 2);
  assert.equal(player.unspentPoints, STAT_POINTS_PER_LEVEL);

  // Spend 1 point on each stat and verify derived scaling
  const prevHp = player.maxHp;
  const prevMp = player.maxMana;
  const prevSpd = player.speed;
  const prevCd = player.cooldownScale;
  assert.equal(player.spendStatPoint('str'), true);
  assert.equal(player.knifeBonusDmg, 1);
  assert.equal(player.spendStatPoint('agi'), true);
  assert.ok(player.speed > prevSpd);
  assert.ok(player.cooldownScale < prevCd);
  assert.equal(player.spendStatPoint('vit'), true);
  assert.equal(player.maxHp, prevHp + 8);
  assert.equal(player.spendStatPoint('eng'), true);
  assert.equal(player.maxMana, prevMp + 5);
  assert.equal(player.unspentPoints, 1);

  // Backpack stack / add / remove
  assert.equal(player.addItem({ id: 'hp_pot', name: 'Minor Potion', glyph: '!', color: VGA.BRIGHT_RED, type: 'Potion', desc: 'Restores 20 HP.', count: 2 }), true);
  assert.equal(player.addItem({ id: 'hp_pot', name: 'Minor Potion', glyph: '!', color: VGA.BRIGHT_RED, type: 'Potion', desc: 'Restores 20 HP.', count: 1 }), true);
  assert.equal(player.backpack[0].count, 3);
  assert.equal(player.removeItem('hp_pot', 2), true);
  assert.equal(player.backpack[0].count, 1);
  assert.equal(player.removeItem('hp_pot', 1), true);
  assert.equal(player.backpack[0], null);

  // Save & load round-trip preserves stats, unspentPoints, gold, equipment, backpack
  player.gold = 125;
  player.addItem({ id: 'bone_key', name: 'Crypt Key', glyph: 'k', color: VGA.YELLOW, type: 'Key', desc: 'Opens locked grates.', count: 1 });
  const map = new DungeonMap(MAP_W, MAP_H, 55123);
  map.updateFogOfWar(map.spawn.x, map.spawn.y, true, 10);
  const raw = SaveManager.serializeRun(map, player, 1);
  const dec = SaveManager.deserializeRun(raw, MAP_W * MAP_H);
  assert.deepEqual({ ...dec.player.stats }, { ...player.stats });
  assert.equal(dec.player.unspentPoints, 1);
  assert.equal(dec.inventory.gold, 125);
  assert.equal(dec.inventory.equipment.Weapon.name, 'Rusty Knife');
  assert.equal(dec.inventory.backpack[0].name, 'Crypt Key');

  // Legacy save without stats/inventory falls back cleanly
  const legacyRaw = JSON.parse(JSON.stringify(raw));
  delete legacyRaw.player.stats;
  delete legacyRaw.player.unspentPoints;
  delete legacyRaw.inventory;
  const legacyDec = SaveManager.deserializeRun(legacyRaw, MAP_W * MAP_H);
  assert.deepEqual({ ...legacyDec.player.stats }, { str: 10, agi: 10, vit: 10, eng: 10 });
  assert.equal(legacyDec.player.unspentPoints, 0);
  assert.equal(legacyDec.inventory.equipment.Weapon.name, 'Rusty Knife');
  assert.equal(legacyDec.inventory.backpack.length, BACKPACK_SIZE);
});

test('Functional Minimap (1x2 tiles, enemies, blinking @), wrapped Chronicle, C:Pts, Esc Menu, Death Screen, Inventory, and Help', () => {
  assert.deepEqual(Array.from(wrapDosText('Slain Giant Rat (+12 EXP) in the dark crypt', 18)), [
    'Slain Giant Rat',
    '(+12 EXP) in the',
    'dark crypt',
  ]);

  const map = new DungeonMap(MAP_W, MAP_H, 48291);
  const player = new Player(map.spawn.x, map.spawn.y);
  player.unspentPoints = 5;
  map.updateFogOfWar(player.x, player.y, true, 12);

  // Place an active enemy in current player FOV
  const entities = new EntityManager();
  entities.enemies[0].active = true;
  entities.enemies[0].typeId = 0;
  entities.enemies[0].x = player.x + 2;
  entities.enemies[0].y = player.y;

  const hud = new HudLayer();
  hud.log('Entered the crypt (Seed 48291).', 'info');
  hud.log('Slain Giant Rat (+12 EXP) deep inside the crypt!', 'kill');

  const blits: any[] = [];
  const mockVctx = {
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    drawImage(img: any, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
      blits.push({ img, sx, sy, sw, sh, dx, dy, dw, dh });
    },
  };
  const fakeApp = {
    time: 0, // blinkOn = true
    player,
    map,
    entities,
    lastExploredPct: map.getExploredPercent(),
    deathFocusIdx: 0,
    dosScreen: new DosScreen(),
    settings: { ...DEFAULT_SETTINGS, showFps: false },
    displayFps: 60,
    displayFrameMs: 1.5,
    hoveredUiId: null,
    uiHitBoxes: [] as any[],
  };

  hud.draw(mockVctx, 800, 600, fakeApp);
  const cols = hud.screen.cols; // 100
  const rows = hud.screen.rows; // 37
  assert.equal(cols, 100);
  assert.equal(rows, 37);

  // Title bar shows blinking C:Pts 5
  const titleRow = hud.screen.chars.slice(cols, cols * 2).join('');
  assert.ok(titleRow.includes('C:Pts 5'));

  // Minimap contains explored '.', '#', bright-red enemy '·', and yellow '@'
  const layout = computeHudLayout(cols, rows);
  const mm = layout.minimap;
  let foundPlayer = false;
  let foundEnemy = false;
  let foundWallOrFloor = false;
  for (let r = mm.y + 1; r < mm.y + mm.h - 1; r++) {
    for (let c = mm.x + 1; c < mm.x + mm.w - 1; c++) {
      const idx = r * cols + c;
      const ch = hud.screen.chars[idx];
      const fg = hud.screen.fg[idx];
      if (ch === '@' && fg === VGA.YELLOW) foundPlayer = true;
      if (ch === '·' && fg === VGA.BRIGHT_RED) foundEnemy = true;
      if ((ch === '#' && fg === VGA.DARK_GRAY) || (ch === '.' && fg === VGA.BROWN)) foundWallOrFloor = true;
    }
  }
  assert.equal(foundPlayer, true, 'Minimap should render yellow @ at player position');
  assert.equal(foundEnemy, true, 'Minimap should render bright red · for visible enemy');
  assert.equal(foundWallOrFloor, true, 'Minimap should render explored # walls and . floors');

  // Chronicle wraps and colors newest entry by kind (kill -> BRIGHT_GREEN), older in DARK_GRAY
  const chRect = layout.chronicle;
  let foundBrightGreen = false;
  let foundDarkGray = false;
  for (let r = chRect.y + 1; r < chRect.y + chRect.h - 1; r++) {
    for (let c = chRect.x + 1; c < chRect.x + chRect.w - 1; c++) {
      const idx = r * cols + c;
      if (hud.screen.chars[idx] !== ' ') {
        if (hud.screen.fg[idx] === CHRONICLE_KIND_COLORS.kill) foundBrightGreen = true;
        if (hud.screen.fg[idx] === VGA.DARK_GRAY) foundDarkGray = true;
      }
    }
  }
  assert.equal(foundBrightGreen, true, 'Latest chronicle entry should use kind color');
  assert.equal(foundDarkGray, true, 'Older chronicle entry should be muted dark gray');

  // Inventory dialog renders 66x18 with Equipment, 8x4 Backpack, and Details
  hud.pushDialog(new DosDialog({ kind: 'inventory', title: 'Inventory' }));
  fakeApp.uiHitBoxes.length = 0;
  hud.draw(mockVctx, 800, 600, fakeApp);
  const invText = hud.screen.chars.join('');
  assert.ok(invText.includes('Equipment'));
  assert.ok(invText.includes('Weapon Rusty Knife'));
  assert.ok(invText.includes('Backpack (8x4)'));
  assert.ok(invText.includes('Slots: 0/32'));
  assert.equal(fakeApp.uiHitBoxes.filter((b: any) => b.id === 'dos-inv-equip').length, EQUIPMENT_SLOTS.length);
  assert.equal(fakeApp.uiHitBoxes.filter((b: any) => b.id === 'dos-inv-pack').length, BACKPACK_SIZE);
  hud.closeAllDialogs();

  // Esc Menu (43x16) and Death Screen (46x11) render onto transparent DosScreen
  const overlayScreen = new DosScreen({ transparentBg: true, minCols: 80, minRows: 20, allowStretch: false });
  overlayScreen.configureForViewport(800, 600);
  const menuHits: any[] = [];
  let stateLog = 'paused';
  const menuApp = {
    ...fakeApp,
    setState(s: string) { stateLog = s; },
    toggleHudDialog() {},
    openSaveSlotDialog() {},
    openOptionsDialog() {},
    openHelpDialog() {},
    openCustomSeedDialog() {},
    respawn() { stateLog = 'respawned'; },
  };
  const dosMenu = new DosMenu(menuApp);
  overlayScreen.clear(' ', VGA.LIGHT_GRAY, VGA.TRANSPARENT);
  dosMenu.drawEscMenu(overlayScreen, menuHits, null);
  const escText = overlayScreen.chars.join('');
  assert.ok(escText.includes('╡ System Menu ╞'));
  assert.ok(escText.includes('Quit to Title'));
  assert.ok(escText.includes('↑↓ Choose │ Enter Select │ Esc Resume'));
  assert.equal(menuHits.filter((b: any) => b.id === 'dos-esc-menu').length, DOS_ESC_MENU_ITEMS.length);
  // Transparent outer margin preserved
  assert.equal(overlayScreen.bg[0], VGA.TRANSPARENT);
  // Letter hotkey 'R' resumes
  dosMenu.handleEscMenuKey({ key: 'r', code: 'KeyR' });
  assert.equal(stateLog, 'playing');

  // Death screen renders 2 buttons and handles R/Q
  const deathHits: any[] = [];
  overlayScreen.clear(' ', VGA.LIGHT_GRAY, VGA.TRANSPARENT);
  dosMenu.drawDeathScreen(overlayScreen, deathHits, null, menuApp);
  const deathText = overlayScreen.chars.join('');
  assert.ok(deathText.includes('╡ YOU DIED ╞'));
  assert.ok(deathText.includes('[ Respawn ]'));
  assert.ok(deathText.includes('[ Quit to Title ]'));
  assert.equal(deathHits.filter((b: any) => b.id === 'dos-death-btn').length, 2);
  dosMenu.handleDeathKey({ key: 'r', code: 'KeyR' });
  assert.equal(stateLog, 'respawned');
  dosMenu.handleDeathKey({ key: 'q', code: 'KeyQ' });
  assert.equal(stateLog, 'title');

  // Help dialog uses 58x16 and omits removed F4/F5 bindings
  const helpHits: any[] = [];
  overlayScreen.clear(' ', VGA.LIGHT_GRAY, VGA.TRANSPARENT);
  new DosDialog({ kind: 'help', title: 'Help' }).draw(overlayScreen, helpHits, null, menuApp);
  const helpText = overlayScreen.chars.join('');
  assert.ok(helpText.includes('Help - Controls'));
  assert.ok(helpText.includes('Arrow Keys'));
  assert.ok(helpText.includes('C / I / S / J'));
  assert.equal(helpText.includes('F4'), false);
  assert.equal(helpText.includes('F5'), false);
});

test('Spells menu dialog (S) displays spell specs inside frame, equips spells, and InputManager uses arrow keys only', () => {
  const player = new Player(10, 10);
  const hud = new HudLayer();
  let selectedIdx = player.activeSpellId;
  const fakeApp = {
    time: 0,
    player,
    map: { seed: 12345 },
    entities: new EntityManager(),
    dosScreen: new DosScreen(),
    settings: { ...DEFAULT_SETTINGS, showFps: false },
    displayFps: 60,
    displayFrameMs: 1.0,
    hoveredUiId: null,
    uiHitBoxes: [] as any[],
    selectSpell(idx: number) {
      selectedIdx = idx;
      player.activeSpellId = idx;
      hud.dirty = true;
    },
  };
  const mockVctx = {
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    drawImage() {},
  };

  hud.pushDialog(new DosDialog({ kind: 'spells', title: 'Spells', spellIdx: 0, focusIdx: 0 }));
  hud.draw(mockVctx, 800, 600, fakeApp);
  const text = hud.screen.chars.join('');
  assert.ok(text.includes('╡ Spells ╞'));
  assert.ok(text.includes('Known Spells'));
  assert.ok(text.includes('Spell Specs'));
  assert.ok(text.includes('Damage:   15-20'));
  assert.ok(text.includes('Mana:     10 MP'));
  assert.equal(text.includes('undefined'), false);
  assert.equal(fakeApp.uiHitBoxes.filter((b: any) => b.id === 'dos-spell-row').length, SPELL_TYPE_LIST.length);

  // Border integrity check on 64x16 Spells dialog
  const sb = hud.topDialog().centerBounds(hud.screen, 64, 16);
  for (let r = sb.y + 1; r < sb.y + sb.h - 1; r++) {
    const ch = hud.screen.chars[r * 100 + sb.x + sb.w - 1];
    assert.ok(ch === '║' || ch === '╣', `Spells right border overwritten at row ${r}: got '${ch}'`);
  }

  // ArrowDown + Enter equips Fire (index 1)
  hud.topDialog().handleKey({ key: 'ArrowDown', code: 'ArrowDown' }, hud, fakeApp);
  hud.topDialog().handleKey({ key: 'Enter', code: 'Enter' }, hud, fakeApp);
  assert.equal(selectedIdx, 1);
  assert.equal(player.activeSpellId, 1);

  // Number hotkey '3' equips Frost (index 2)
  hud.topDialog().handleKey({ key: '3', code: 'Digit3' }, hud, fakeApp);
  assert.equal(player.activeSpellId, 2);

  // Clicking spell row 3 equips Poison (index 3)
  hud.topDialog().handleClick({ id: 'dos-spell-row', meta: 3 }, hud, fakeApp);
  assert.equal(player.activeSpellId, 3);

  // Pressing S closes Spells dialog
  hud.topDialog().handleKey({ key: 's', code: 'KeyS' }, hud, fakeApp);
  assert.equal(hud.hasDialog(), false);

  // InputManager movement uses Arrow keys only (WASD does not move character)
  const wasdHeld = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
  assert.deepEqual({ ...InputManager.prototype.getMoveVector.call({ held: wasdHeld }) }, { x: 0, y: 0 }, 'WASD keys must not produce movement vector');
  const arrowHeld = new Set(['ArrowRight', 'ArrowUp']);
  assert.deepEqual({ ...InputManager.prototype.getMoveVector.call({ held: arrowHeld }) }, { x: 1, y: -1 }, 'Arrow keys must produce movement vector');
});



