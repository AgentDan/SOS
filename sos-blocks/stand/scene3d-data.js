import { doorZoneBox, useZoneBox, windowSegment, worldBoxes } from "../blocks/staging/geometry.js";

// Только для рисунка. На правила расстановки не влияет.
export const DRAW = {
  wallThickness: 80,
  openingThickness: 30,
  doorHeight: 2100,
  background: "#f7f4ee",
  floor: "#f4ead8",
  wall: "#e4d9c8",
  wallEdge: "#6f675c",
  wallOpacity: 0.34,
  window: "#3d7ea6",
  windowOpacity: 0.72,
  door: "#8a6244",
  item: "#d5ddd8",
  useZone: "#e6b15c",
  useZoneOpacity: 0.28,
  useZoneEdge: "#b08968",
  dash: 28,
  gap: 18,
  doorZone: "#f3d7c3",
  doorZoneOpacity: 0.38,
  ghostOk: "#c8e6d4",
  ghostAsk: "#f6e2b8",
  ghostReject: "#f3d0d4",
  fov: 42,
  near: 10,
  far: 250000,
  viewX: 0.45,
  viewY: -1,
  viewZ: 0.72,
  fitMargin: 1.05
};

function boxOf(box, role, sku) {
  return {
    role,
    kind: "box",
    center: [box.cx, box.cy, box.cz],
    size: [box.sx, box.sy, box.sz],
    rotation: box.rotation,
    ...(sku ? { sku } : {})
  };
}

function itemPrimitives(item, catalog, role) {
  const product = catalog.skus?.[item.sku];
  if (!product?.colliders) return [];
  const object = {
    position: item.position,
    rotation: item.rotation ?? 0,
    colliders: product.colliders
  };
  const list = worldBoxes(object).map((box) => boxOf(box, role, item.sku));
  const zone = useZoneBox(item, catalog);
  if (zone) list.push(boxOf(zone, "use-zone", item.sku));
  return list;
}

function openingOnWall(source, room, height, z) {
  const segment = windowSegment(source, room);
  const alongX = segment.y1 === segment.y2;
  const span = alongX ? Math.abs(segment.x2 - segment.x1) : Math.abs(segment.y2 - segment.y1);
  const thin = DRAW.openingThickness;
  return {
    kind: "box",
    center: [(segment.x1 + segment.x2) / 2, (segment.y1 + segment.y2) / 2, z],
    size: alongX ? [span, thin, height] : [thin, span, height],
    rotation: 0,
    wall: source.wall
  };
}

function doorHeight(room) {
  if (typeof room.ceiling === "number" && room.ceiling > 0 && room.ceiling < DRAW.doorHeight) {
    return room.ceiling;
  }
  return DRAW.doorHeight;
}

function ghostRole(kind) {
  if (kind === "ask") return "ghost-ask";
  if (kind === "reject") return "ghost-reject";
  return "ghost-ok";
}

export function buildScene3D(ctx, pose, kind) {
  const room = ctx.room;
  const catalog = ctx.catalog ?? {};
  const halfW = room.width / 2;
  const halfD = room.depth / 2;
  const midZ = room.ceiling / 2;
  const thick = DRAW.wallThickness;
  const list = [
    {
      role: "floor",
      kind: "rect",
      center: [0, 0, 0],
      size: [room.width, room.depth, 0],
      rotation: 0
    },
    {
      role: "wall",
      kind: "box",
      wall: "front",
      center: [0, -halfD, midZ],
      size: [room.width, thick, room.ceiling],
      rotation: 0
    },
    {
      role: "wall",
      kind: "box",
      wall: "back",
      center: [0, halfD, midZ],
      size: [room.width, thick, room.ceiling],
      rotation: 0
    },
    {
      role: "wall",
      kind: "box",
      wall: "left",
      center: [-halfW, 0, midZ],
      size: [thick, room.depth, room.ceiling],
      rotation: 0
    },
    {
      role: "wall",
      kind: "box",
      wall: "right",
      center: [halfW, 0, midZ],
      size: [thick, room.depth, room.ceiling],
      rotation: 0
    }
  ];

  for (const win of room.windows ?? []) {
    const height = win.top - win.sill;
    list.push({
      role: "window",
      ...openingOnWall(win, room, height, (win.sill + win.top) / 2)
    });
  }

  const slab = doorHeight(room);
  for (const door of room.doors ?? []) {
    list.push({
      role: "door",
      ...openingOnWall(door, room, slab, slab / 2)
    });
    list.push(boxOf(doorZoneBox(door, room, ctx.settings), "door-zone"));
  }

  for (const item of ctx.scene ?? []) list.push(...itemPrimitives(item, catalog, "item"));

  if (pose?.sku) {
    list.push(...itemPrimitives({
      sku: pose.sku,
      position: { x: pose.x, y: pose.y, z: pose.z },
      rotation: pose.rotation
    }, catalog, ghostRole(kind)));
  }

  return list;
}
