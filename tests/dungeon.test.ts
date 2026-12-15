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
    Float32Array,
    Number,
    String,
    Set,
    Map,
    Array,
    Infinity,
    NaN,
    globalThis: { __TEST_EXPORTS__: exportsObj },
  };
  vm.runInNewContext(match[1], sandbox);
  return exportsObj;
}

const {
  DungeonMap,
  Player,
  TILE,
  WALL_HEIGHTS,
  WALL_STYLE,
  MAP_W,
  MAP_H,
  PLAYER_SPEED,
  PLAYER_RADIUS,
} = loadGameClasses();

test('seeded dungeon generation is deterministic with 72x48 dimensions, varied stone styles, heights, and torches', () => {
  const mapA = new DungeonMap(MAP_W, MAP_H, 48291);
  const mapB = new DungeonMap(MAP_W, MAP_H, 48291);
  const mapC = new DungeonMap(MAP_W, MAP_H, 99123);

  assert.equal(mapA.width, 72);
  assert.equal(mapA.height, 48);
  assert.ok(PLAYER_RADIUS <= 0.23, `Expected snug player hitbox <= 0.23, got ${PLAYER_RADIUS}`);
  assert.deepEqual(Array.from(mapA.tiles), Array.from(mapB.tiles));
  assert.deepEqual(Array.from(mapA.heights), Array.from(mapB.heights));
  assert.deepEqual(Array.from(mapA.wallStyles), Array.from(mapB.wallStyles));
  assert.notDeepEqual(Array.from(mapA.tiles), Array.from(mapC.tiles));

  const seenHeights = new Set<number>();
  const seenStyles = new Set<number>();
  for (let i = 0; i < mapA.heights.length; i++) {
    if (mapA.tiles[i] === TILE.WALL) {
      seenHeights.add(mapA.heights[i]);
      seenStyles.add(mapA.wallStyles[i]);
    }
  }
  assert.ok(seenHeights.has(1), 'Expected height-1 walls (rough cave rock / low walls)');
  assert.ok(seenHeights.has(WALL_HEIGHTS.ROOM), 'Expected height-2 room walls');
  assert.ok(seenHeights.has(WALL_HEIGHTS.OUTER), 'Expected height-3 outer/ornate/pillar walls');

  assert.ok(seenStyles.has(WALL_STYLE.PLAIN), 'Expected plain stone');
  assert.ok(seenStyles.has(WALL_STYLE.CRACKED), 'Expected cracked stone');
  assert.ok(seenStyles.has(WALL_STYLE.MOSSY), 'Expected mossy stone');
  assert.ok(seenStyles.has(WALL_STYLE.ROUGH), 'Expected rough corridor rock');
  assert.ok(seenStyles.has(WALL_STYLE.ORNATE), 'Expected ornate entrance stone');
  assert.ok(seenStyles.has(WALL_STYLE.PILLAR), 'Expected round stone pillars');

  assert.ok(mapA.torches.length > 0, 'Expected wall torches placed in rooms');
  for (const torch of mapA.torches) {
    assert.equal(mapA.getTile(torch.x, torch.y), TILE.WALL);
    assert.ok(mapA.getHeight(torch.x, torch.y) >= 2);
    assert.equal(mapA.getTile(torch.x, torch.y + 1), TILE.FLOOR);
  }
});

test('layout is spacious: 6-8 large rooms with >= 4 tile gap, >= 3 wide corridors, and >= 3 tile pillar clearance', () => {
  for (const seed of [48291, 55102, 12345, 77321]) {
    const map = new DungeonMap(MAP_W, MAP_H, seed);
    assert.ok(map.rooms.length >= 6 && map.rooms.length <= 8, `Expected 6-8 rooms for seed ${seed}, got ${map.rooms.length}`);

    for (const r of map.rooms) {
      assert.ok(r.w >= 8 && r.w <= 18, `Expected room width 8..18, got ${r.w}`);
      assert.ok(r.h >= 6 && r.h <= 12, `Expected room height 6..12, got ${r.h}`);
    }

    for (let i = 0; i < map.rooms.length; i++) {
      for (let j = i + 1; j < map.rooms.length; j++) {
        const a = map.rooms[i];
        const b = map.rooms[j];
        const sepX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const sepY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        assert.ok(Math.max(sepX, sepY) >= 4, `Expected >= 4 tile gap between rooms ${i} and ${j}`);
      }
    }

    for (const c of map.corridors) {
      assert.ok(c.width >= 3, `Expected corridor width >= 3, got ${c.width}`);
    }

    // Pillars & low walls maintain >= 3 floor tiles clearance from room/corridor walls
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const idx = map.idx(x, y);
        if (map.tiles[idx] === TILE.WALL && (map.wallStyles[idx] === WALL_STYLE.PILLAR || map.wallStyles[idx] === WALL_STYLE.LOW)) {
          for (let dy = -3; dy <= 3; dy++) {
            for (let dx = -3; dx <= 3; dx++) {
              const ni = map.idx(x + dx, y + dy);
              if (map.tiles[ni] === TILE.WALL) {
                const nStyle = map.wallStyles[ni];
                assert.ok(
                  nStyle === WALL_STYLE.PILLAR || nStyle === WALL_STYLE.LOW,
                  `Decoration at (${x},${y}) too close to wall at (${x + dx},${y + dy})`
                );
              }
            }
          }
        }
      }
    }
  }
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

test('fog of war tracks explored walkable percentage accurately', () => {
  const map = new DungeonMap(MAP_W, MAP_H, 12345);
  map.updateFogOfWar(map.spawn.x, map.spawn.y);
  const initialPct = map.getExploredPercent();
  assert.ok(initialPct > 0 && initialPct < 100, `Initial explored % should be between 1 and 99, got ${initialPct}`);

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
