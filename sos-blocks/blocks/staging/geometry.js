import { defaultSettings } from "./defaults.js";

// Лицо модели при rotation = 0 смотрит вдоль +y.
// Поворот против часовой стрелки вокруг оси z (правило правой руки).
// Четверти оборота считаются точно, без синуса и косинуса.
export const FRONT_AXIS = "+y";

function normDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

function trig(deg) {
  const d = normDeg(deg);
  if (d === 0) return { c: 1, s: 0 };
  if (d === 90) return { c: 0, s: 1 };
  if (d === 180) return { c: -1, s: 0 };
  if (d === 270) return { c: 0, s: -1 };
  const r = (deg * Math.PI) / 180;
  return { c: Math.cos(r), s: Math.sin(r) };
}

export function rotate(x, y, deg) {
  const { c, s } = trig(deg);
  return { x: x * c - y * s, y: x * s + y * c };
}

export function frontVector(rotation) {
  return rotate(0, 1, rotation);
}

export function rightVector(rotation) {
  return rotate(1, 0, rotation);
}

// front — стена y = −depth/2, back — +depth/2, left — x = −width/2, right — +width/2.
// offset идёт вдоль стены в сторону +x (front/back) или +y (left/right).
const WALLS = {
  front: { fixed: "y", sign: -1 },
  back: { fixed: "y", sign: 1 },
  left: { fixed: "x", sign: -1 },
  right: { fixed: "x", sign: 1 }
};

export function worldBoxes(object) {
  const rotation = object.rotation ?? 0;
  return object.colliders.map((collider) => {
    const shifted = rotate(collider.center[0], collider.center[1], rotation);
    return {
      cx: object.position.x + shifted.x,
      cy: object.position.y + shifted.y,
      cz: object.position.z + collider.center[2],
      sx: collider.size[0],
      sy: collider.size[1],
      sz: collider.size[2],
      rotation
    };
  });
}

export function boxCorners(box) {
  const hx = box.sx / 2;
  const hy = box.sy / 2;
  return [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy]
  ].map(([x, y]) => {
    const point = rotate(x, y, box.rotation);
    return { x: box.cx + point.x, y: box.cy + point.y };
  });
}

function zInterval(box) {
  return { min: box.cz - box.sz / 2, max: box.cz + box.sz / 2 };
}

function intervalGap(a, b) {
  if (a.max < b.min) return b.min - a.max;
  if (b.max < a.min) return a.min - b.max;
  return -(Math.min(a.max, b.max) - Math.max(a.min, b.min));
}

function projectRadius(box, ax, ay) {
  const { c, s } = trig(box.rotation);
  return (box.sx / 2) * Math.abs(c * ax + s * ay) + (box.sy / 2) * Math.abs(-s * ax + c * ay);
}

function axisGap(a, b, ax, ay) {
  const ca = a.cx * ax + a.cy * ay;
  const cb = b.cx * ax + b.cy * ay;
  const ra = projectRadius(a, ax, ay);
  const rb = projectRadius(b, ax, ay);
  return intervalGap({ min: ca - ra, max: ca + ra }, { min: cb - rb, max: cb + rb });
}

function axesOf(box) {
  const { c, s } = trig(box.rotation);
  return [
    { x: c, y: s },
    { x: -s, y: c }
  ];
}

function maxAxisGap(a, b) {
  let best = -Infinity;
  for (const axis of [...axesOf(a), ...axesOf(b)]) {
    best = Math.max(best, axisGap(a, b, axis.x, axis.y));
  }
  return best;
}

function pointSegment(p, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

function edgeDistance(a, b) {
  const ca = boxCorners(a);
  const cb = boxCorners(b);
  let best = Infinity;
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      const p = ca[i];
      const q = ca[(i + 1) % 4];
      const r = cb[j];
      const s = cb[(j + 1) % 4];
      best = Math.min(
        best,
        pointSegment(p, r, s),
        pointSegment(q, r, s),
        pointSegment(r, p, q),
        pointSegment(s, p, q)
      );
    }
  }
  return best;
}

function separation2D(a, b, eps) {
  const gap = maxAxisGap(a, b);
  if (gap <= eps) return 0;
  return edgeDistance(a, b);
}

function boxesCollide(a, b, eps) {
  if (intervalGap(zInterval(a), zInterval(b)) > -eps) return false;
  for (const axis of [...axesOf(a), ...axesOf(b)]) {
    if (axisGap(a, b, axis.x, axis.y) > -eps) return false;
  }
  return true;
}

function boxDistance(a, b, eps) {
  const zGap = Math.max(0, intervalGap(zInterval(a), zInterval(b)));
  return Math.hypot(separation2D(a, b, eps), zGap);
}

export function collides(a, b, eps = defaultSettings.epsilon) {
  const left = worldBoxes(a);
  const right = worldBoxes(b);
  for (const boxA of left) {
    for (const boxB of right) {
      if (boxesCollide(boxA, boxB, eps)) return true;
    }
  }
  return false;
}

export function distance(a, b, eps = defaultSettings.epsilon) {
  const left = worldBoxes(a);
  const right = worldBoxes(b);
  let best = Infinity;
  for (const boxA of left) {
    for (const boxB of right) {
      best = Math.min(best, boxDistance(boxA, boxB, eps));
    }
  }
  return best;
}

export function objectHitsBox(object, box, eps = defaultSettings.epsilon) {
  for (const part of worldBoxes(object)) {
    if (boxesCollide(part, box, eps)) return true;
  }
  return false;
}

export function aabbOf(object) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const box of worldBoxes(object)) {
    for (const corner of boxCorners(box)) {
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y);
      maxY = Math.max(maxY, corner.y);
    }
    const z = zInterval(box);
    minZ = Math.min(minZ, z.min);
    maxZ = Math.max(maxZ, z.max);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

export function pointInBox(x, y, box, eps) {
  const local = rotate(x - box.cx, y - box.cy, -box.rotation);
  return Math.abs(local.x) <= box.sx / 2 + eps && Math.abs(local.y) <= box.sy / 2 + eps;
}

export function useZoneBox(item, catalog) {
  const product = catalog.skus?.[item.sku];
  const typeInfo = product ? catalog.types?.[product.type] : null;
  const zone = typeInfo?.useZone;
  if (!zone || !product.colliders?.length) return null;

  const object = {
    position: item.position,
    rotation: item.rotation ?? 0,
    colliders: product.colliders
  };
  const front = frontVector(object.rotation);
  const right = rightVector(object.rotation);
  let minF = Infinity;
  let maxF = -Infinity;
  let minR = Infinity;
  let maxR = -Infinity;
  let maxZ = -Infinity;
  for (const box of worldBoxes(object)) {
    for (const corner of boxCorners(box)) {
      const f = corner.x * front.x + corner.y * front.y;
      const r = corner.x * right.x + corner.y * right.y;
      minF = Math.min(minF, f);
      maxF = Math.max(maxF, f);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
    }
    maxZ = Math.max(maxZ, zInterval(box).max);
  }

  const width = zone.width ?? maxR - minR;
  const depth = zone.depth;
  const midR = (minR + maxR) / 2;
  const midF = maxF + depth / 2;
  return {
    cx: right.x * midR + front.x * midF,
    cy: right.y * midR + front.y * midF,
    cz: maxZ / 2,
    sx: width,
    sy: depth,
    sz: maxZ > 0 ? maxZ : 0,
    rotation: object.rotation,
    allow: Array.isArray(zone.allow) ? zone.allow : []
  };
}

export function doorZoneBox(door, room, settings) {
  const wall = WALLS[door.wall];
  const depth = door.zoneDepth ?? settings.doorZoneDepth;
  const inward = -wall.sign;
  if (wall.fixed === "y") {
    const wallY = wall.sign * (room.depth / 2);
    return {
      cx: door.offset,
      cy: wallY + inward * (depth / 2),
      cz: room.ceiling / 2,
      sx: door.width,
      sy: depth,
      sz: room.ceiling,
      rotation: 0
    };
  }
  const wallX = wall.sign * (room.width / 2);
  return {
    cx: wallX + inward * (depth / 2),
    cy: door.offset,
    cz: room.ceiling / 2,
    sx: depth,
    sy: door.width,
    sz: room.ceiling,
    rotation: 0
  };
}

export function windowStrip(win, room, objectDepth) {
  const wall = WALLS[win.wall];
  const inward = -wall.sign;
  if (wall.fixed === "y") {
    const wallY = wall.sign * (room.depth / 2);
    const far = wallY + inward * objectDepth;
    return {
      minX: win.offset - win.width / 2,
      maxX: win.offset + win.width / 2,
      minY: Math.min(wallY, far),
      maxY: Math.max(wallY, far)
    };
  }
  const wallX = wall.sign * (room.width / 2);
  const far = wallX + inward * objectDepth;
  return {
    minX: Math.min(wallX, far),
    maxX: Math.max(wallX, far),
    minY: win.offset - win.width / 2,
    maxY: win.offset + win.width / 2
  };
}

export function windowSegment(win, room) {
  const wall = WALLS[win.wall];
  if (wall.fixed === "y") {
    const y = wall.sign * (room.depth / 2);
    return {
      x1: win.offset - win.width / 2,
      y1: y,
      x2: win.offset + win.width / 2,
      y2: y
    };
  }
  const x = wall.sign * (room.width / 2);
  return {
    x1: x,
    y1: win.offset - win.width / 2,
    x2: x,
    y2: win.offset + win.width / 2
  };
}

export function footprintOverlapsRect(object, rect, eps = defaultSettings.epsilon) {
  const box = {
    cx: (rect.minX + rect.maxX) / 2,
    cy: (rect.minY + rect.maxY) / 2,
    cz: 0,
    sx: Math.max(0, rect.maxX - rect.minX),
    sy: Math.max(0, rect.maxY - rect.minY),
    sz: 1,
    rotation: 0
  };
  for (const part of worldBoxes(object)) {
    const flat = { ...part, cz: 0, sz: 1 };
    if (boxesCollide(flat, box, eps)) return true;
  }
  return false;
}

export function objectDepthAgainstWall(object, wallName) {
  const bounds = aabbOf(object);
  if (WALLS[wallName].fixed === "y") return bounds.maxY - bounds.minY;
  return bounds.maxX - bounds.minX;
}
