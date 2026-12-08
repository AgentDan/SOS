import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { doorZoneBox, useZoneBox, worldBoxes } from "../blocks/staging/geometry.js";
import { catalog, room, settings } from "../blocks/staging/fixtures.js";
import { buildScene3D } from "./scene3d-data.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const blocksDir = path.join(root, "blocks");
const standDir = path.join(root, "stand");

function ctx(scene = []) {
  return { room, catalog, scene, settings };
}

function roles(list) {
  return list.map((prim) => prim.role);
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
  return value;
}

function walkJs(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, acc);
    else if (entry.name.endsWith(".js")) acc.push(full);
  }
  return acc;
}

function importSpecifiers(source) {
  const specs = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specs.push(match[1]);
  }
  return specs;
}

test("пустая сцена без pose: пол, четыре стены, окно и дверь, без предметов и зон пользования", () => {
  const list = buildScene3D(ctx(), null, null);
  const found = roles(list);
  assert.equal(found.filter((role) => role === "floor").length, 1);
  assert.equal(found.filter((role) => role === "wall").length, 4);
  assert.equal(found.filter((role) => role === "window").length, room.windows.length);
  assert.equal(found.filter((role) => role === "door").length, room.doors.length);
  assert.equal(found.includes("item"), false);
  assert.equal(found.includes("use-zone"), false);
  assert.equal(found.includes("ghost-ok"), false);
  assert.equal(found.includes("ghost-ask"), false);
  assert.equal(found.includes("ghost-reject"), false);
});

test("стол DESK-140 даёт три item с центрами и размерами коллайдеров", () => {
  const item = { sku: "DESK-140", position: { x: 100, y: -50, z: 0 }, rotation: 0 };
  const items = buildScene3D(ctx([item]), null, null).filter((prim) => prim.role === "item");
  const expected = worldBoxes({
    position: item.position,
    rotation: 0,
    colliders: catalog.skus["DESK-140"].colliders
  });
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((prim) => prim.center), expected.map((box) => [box.cx, box.cy, box.cz]));
  assert.deepEqual(items.map((prim) => prim.size), expected.map((box) => [box.sx, box.sy, box.sz]));
});

test("зона пользования стола совпадает с useZoneBox", () => {
  const item = { sku: "DESK-140", position: { x: 120, y: 40, z: 0 }, rotation: 0 };
  const zone = useZoneBox(item, catalog);
  const prim = buildScene3D(ctx([item]), null, null).find((entry) => entry.role === "use-zone");
  assert.deepEqual(prim.center, [zone.cx, zone.cy, zone.cz]);
  assert.deepEqual(prim.size, [zone.sx, zone.sy, zone.sz]);
  assert.equal(prim.rotation, zone.rotation);
});

test("зона двери на всю высоту комнаты и совпадает с doorZoneBox", () => {
  const expected = doorZoneBox(room.doors[0], room, settings);
  const prim = buildScene3D(ctx(), null, null).find((entry) => entry.role === "door-zone");
  assert.equal(prim.size[2], room.ceiling);
  assert.deepEqual(prim.center, [expected.cx, expected.cy, expected.cz]);
  assert.deepEqual(prim.size, [expected.sx, expected.sy, expected.sz]);
  assert.equal(prim.rotation, expected.rotation);
});

test("окно: низ на sill, верх на top, стена back", () => {
  const win = room.windows[0];
  const prim = buildScene3D(ctx(), null, null).find((entry) => entry.role === "window");
  assert.equal(prim.wall, "back");
  assert.equal(prim.center[2] - prim.size[2] / 2, win.sill);
  assert.equal(prim.center[2] + prim.size[2] / 2, win.top);
});

test("pose checked, ask и reject даёт ghost-ok, ghost-ask и ghost-reject", () => {
  const pose = { x: 10, y: 20, z: 30, rotation: 0, sku: "LAMP-1" };
  const expected = { checked: "ghost-ok", ask: "ghost-ask", reject: "ghost-reject" };
  for (const [kind, role] of Object.entries(expected)) {
    const boxes = buildScene3D(ctx(), pose, kind).filter((prim) => prim.role === role);
    const fromCatalog = worldBoxes({
      position: { x: pose.x, y: pose.y, z: pose.z },
      rotation: 0,
      colliders: catalog.skus["LAMP-1"].colliders
    });
    assert.equal(boxes.length, fromCatalog.length);
    assert.deepEqual(boxes.map((prim) => prim.center), fromCatalog.map((box) => [box.cx, box.cy, box.cz]));
  }
});

test("поворот предмета 90 передаётся в примитив без изменений", () => {
  const item = { sku: "DESK-140", position: { x: 0, y: 0, z: 0 }, rotation: 90 };
  const items = buildScene3D(ctx([item]), null, null).filter((prim) => prim.role === "item");
  assert.equal(items.length, 3);
  for (const prim of items) assert.equal(prim.rotation, 90);
});

test("buildScene3D не мутирует замороженный вход", () => {
  const frozen = deepFreeze({
    room,
    catalog,
    scene: [{ sku: "DESK-140", position: { x: 0, y: 0, z: 0 }, rotation: 90 }],
    settings
  });
  const pose = deepFreeze({ x: 1, y: 2, z: 3, rotation: 90, sku: "CAB-1" });
  assert.doesNotThrow(() => buildScene3D(frozen, pose, "ask"));
});

test("блоки не импортируют стенд", () => {
  const problems = [];
  for (const file of walkJs(blocksDir)) {
    for (const spec of importSpecifiers(readFileSync(file, "utf8"))) {
      if (!spec.startsWith(".")) {
        if (spec.includes("stand")) problems.push(`${file} импортирует ${spec}`);
        continue;
      }
      const resolved = path.normalize(path.join(path.dirname(file), spec));
      const rel = path.relative(standDir, resolved);
      const inside = rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
      if (inside) problems.push(`${file} импортирует ${spec}`);
    }
  }
  assert.deepEqual(problems, []);
});
