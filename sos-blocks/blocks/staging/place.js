import { checkFit, findEncroachments, makeObject, tooCloseToScene } from "./checks.js";

function rotationOrder(params, settings) {
  const first = params.rotation ?? 0;
  const order = [first];
  for (const rotation of settings.rotations ?? []) {
    if (!order.includes(rotation)) order.push(rotation);
  }
  return order;
}

function maxExtent(colliders) {
  let reach = 0;
  for (const collider of colliders) {
    const hx = Math.abs(collider.center[0]) + collider.size[0] / 2;
    const hy = Math.abs(collider.center[1]) + collider.size[1] / 2;
    reach = Math.max(reach, Math.hypot(hx, hy));
  }
  return reach;
}

function ringLimit(near, room, colliders, step) {
  const margin = maxExtent(colliders);
  const reachX = room.width / 2 + margin + Math.abs(near.x);
  const reachY = room.depth / 2 + margin + Math.abs(near.y);
  return Math.ceil(Math.max(reachX, reachY) / step);
}

// Квадратные кольца вокруг начала. Внутри кольца — по часовой от +x к −y.
function* candidates(near, step, rings) {
  yield { x: near.x, y: near.y };
  for (let ring = 1; ring <= rings; ring += 1) {
    for (let y = 0; y >= -ring; y -= 1) {
      yield { x: near.x + ring * step, y: near.y + y * step };
    }
    for (let x = ring - 1; x >= -ring; x -= 1) {
      yield { x: near.x + x * step, y: near.y - ring * step };
    }
    for (let y = -ring + 1; y <= ring; y += 1) {
      yield { x: near.x - ring * step, y: near.y + y * step };
    }
    for (let x = -ring + 1; x <= ring - 1; x += 1) {
      yield { x: near.x + x * step, y: near.y + ring * step };
    }
    for (let y = ring; y >= 1; y -= 1) {
      yield { x: near.x + ring * step, y: near.y + y * step };
    }
  }
}

function spatialFail(object, step, ctx) {
  if (step === "fit") return checkFit(object, ctx.room, ctx.settings.epsilon);
  if (step === "collision") {
    return tooCloseToScene(object, ctx.scene, ctx.catalog, ctx.settings.gap, ctx.settings.epsilon);
  }
  return null;
}

export function searchPlace(ctx) {
  const { params, colliders, settings, order } = ctx;
  if (!(settings.step > 0)) {
    throw new Error("settings.step должен быть больше нуля.");
  }
  const near = params.near ?? { x: 0, y: 0 };
  const rotations = rotationOrder(params, settings);
  const spatial = order.filter((step) => step === "fit" || step === "collision");
  const rings = ringLimit(near, ctx.room, colliders, settings.step);
  let fallback = null;

  for (const point of candidates(near, settings.step, rings)) {
    for (const rotation of rotations) {
      const pose = { x: point.x, y: point.y, z: 0, rotation };
      const object = makeObject(colliders, pose);
      let blocked = false;
      for (const step of spatial) {
        if (spatialFail(object, step, ctx)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const encroachments = findEncroachments({ ...ctx, pose });
      if (encroachments.length === 0) return { pose, encroachments };
      if (!fallback) fallback = { pose, encroachments };
    }
  }
  return fallback;
}
