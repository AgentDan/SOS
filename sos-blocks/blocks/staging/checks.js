import {
  aabbOf,
  boxCorners,
  collides,
  distance,
  doorZoneBox,
  footprintOverlapsRect,
  objectDepthAgainstWall,
  objectHitsBox,
  pointInBox,
  useZoneBox,
  windowStrip,
  worldBoxes
} from "./geometry.js";

export function makeObject(colliders, pose) {
  return {
    position: { x: pose.x, y: pose.y, z: pose.z },
    rotation: pose.rotation,
    colliders
  };
}

export function sceneObject(item, catalog) {
  const colliders = catalog.skus?.[item.sku]?.colliders;
  if (!colliders?.length) return null;
  return {
    position: item.position,
    rotation: item.rotation ?? 0,
    colliders
  };
}

function isFloor(on) {
  return on === undefined || on === "floor";
}

export function checkSupport({ typeInfo, on, pose, scene, catalog, colliders, settings }) {
  if (isFloor(on)) {
    if (!typeInfo.standsOn?.includes("floor")) return { ok: false };
    return { ok: true, z: 0 };
  }

  const supportItem = scene.find((item) => item.sku === on);
  if (!supportItem) return { ok: false };
  const supportType = catalog.skus?.[supportItem.sku]?.type;
  if (!typeInfo.standsOn?.includes(supportType)) return { ok: false };

  const support = sceneObject(supportItem, catalog);
  if (!support) return { ok: false };
  const boxes = worldBoxes(support);
  const eps = settings.epsilon;
  let topZ = -Infinity;
  for (const box of boxes) {
    if (!pointInBox(pose.x, pose.y, box, eps)) continue;
    topZ = Math.max(topZ, box.cz + box.sz / 2);
  }
  if (!Number.isFinite(topZ)) return { ok: false };

  const surface = boxes.filter((box) => Math.abs(box.cz + box.sz / 2 - topZ) <= eps);
  const placed = makeObject(colliders, { ...pose, z: topZ });
  for (const box of worldBoxes(placed)) {
    for (const corner of boxCorners(box)) {
      const onSurface = surface.some((face) => pointInBox(corner.x, corner.y, face, eps));
      if (!onSurface) return { ok: false };
    }
  }
  return { ok: true, z: topZ };
}

export function checkLimit({ typeName, typeInfo, scene, catalog }) {
  if (!typeInfo || !Number.isFinite(typeInfo.limit)) return null;
  const have = scene.filter((item) => catalog.skus?.[item.sku]?.type === typeName).length;
  if (have + 1 > typeInfo.limit) {
    return { key: `${typeName}.count`, need: typeInfo.limit, have };
  }
  return null;
}

export function checkFit(object, room, eps) {
  const bounds = aabbOf(object);
  const halfW = room.width / 2;
  const halfD = room.depth / 2;
  if (bounds.minX < -halfW - eps || bounds.maxX > halfW + eps) {
    return {
      key: "room.width",
      need: 2 * Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX)),
      have: room.width
    };
  }
  if (bounds.minY < -halfD - eps || bounds.maxY > halfD + eps) {
    return {
      key: "room.depth",
      need: 2 * Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY)),
      have: room.depth
    };
  }
  if (bounds.maxZ > room.ceiling + eps) {
    return { key: "room.ceiling", need: bounds.maxZ, have: room.ceiling };
  }
  return null;
}

export function weakestAxis(colliders, rotation, room) {
  const bounds = aabbOf(makeObject(colliders, { x: 0, y: 0, z: 0, rotation }));
  const axes = [
    { key: "room.width", need: bounds.maxX - bounds.minX, have: room.width },
    { key: "room.depth", need: bounds.maxY - bounds.minY, have: room.depth },
    { key: "room.ceiling", need: bounds.maxZ - bounds.minZ, have: room.ceiling }
  ];
  let best = axes[0];
  for (const axis of axes) {
    if (axis.need - axis.have > best.need - best.have) best = axis;
  }
  return best;
}

export function hitsCollision(object, scene, catalog, eps) {
  for (const item of scene) {
    const other = sceneObject(item, catalog);
    if (other && collides(object, other, eps)) return true;
  }
  return false;
}

export function tooCloseToScene(object, scene, catalog, gap, eps) {
  for (const item of scene) {
    const other = sceneObject(item, catalog);
    if (!other) continue;
    if (collides(object, other, eps)) return true;
    if (distance(object, other, eps) < gap - eps) return true;
  }
  return false;
}

export function findEncroachments({ sku, typeName, pose, colliders, scene, catalog, room, settings }) {
  const placed = makeObject(colliders, pose);
  const items = [];
  const seen = new Set();

  function add(zone, owner) {
    const key = `${zone}|${owner}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ sku, zone, owner });
  }

  for (const other of scene) {
    const zone = useZoneBox(other, catalog);
    if (!zone || zone.allow.includes(typeName)) continue;
    if (objectHitsBox(placed, zone, settings.epsilon)) add("use", other.sku);
  }

  for (const door of room.doors ?? []) {
    const zone = doorZoneBox(door, room, settings);
    if (objectHitsBox(placed, zone, settings.epsilon)) add("door", door.id);
  }

  const own = useZoneBox(
    { sku, position: { x: pose.x, y: pose.y, z: pose.z }, rotation: pose.rotation },
    catalog
  );
  if (own) {
    for (const other of scene) {
      const otherType = catalog.skus?.[other.sku]?.type;
      if (own.allow.includes(otherType)) continue;
      const otherObject = sceneObject(other, catalog);
      if (otherObject && objectHitsBox(otherObject, own, settings.epsilon)) add("use", other.sku);
    }
  }

  return items;
}

function enabledTall(typeInfo, topZ, win) {
  const rule = win.tallRule ?? {};
  if (rule.byHeight != null && topZ > rule.byHeight) return true;
  if (rule.bySill === true && topZ > win.sill) return true;
  if (rule.byTypeFlag === true && typeInfo?.tall === true) return true;
  return false;
}

export function findWindowWarnings({ pose, colliders, typeInfo, room, settings }) {
  const placed = makeObject(colliders, pose);
  const topZ = aabbOf(placed).maxZ;
  const ids = [];
  for (const win of room.windows ?? []) {
    const depth = objectDepthAgainstWall(placed, win.wall);
    const strip = windowStrip(win, room, depth);
    if (!footprintOverlapsRect(placed, strip, settings.epsilon)) continue;
    if (!enabledTall(typeInfo, topZ, win)) continue;
    ids.push(win.id);
  }
  return ids;
}
