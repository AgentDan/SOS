import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { DRAW } from "./scene3d-data.js";

const STYLE = {
  floor: { color: DRAW.floor, opacity: 1, side: "double" },
  wall: { color: DRAW.wall, opacity: DRAW.wallOpacity, side: "double", depthWrite: false },
  window: { color: DRAW.window, opacity: DRAW.windowOpacity, side: "double", depthWrite: false, offset: true },
  door: { color: DRAW.door, opacity: 1, side: "double", offset: true },
  item: { color: DRAW.item, opacity: 1 },
  "use-zone": { color: DRAW.useZone, opacity: DRAW.useZoneOpacity, side: "double", depthWrite: false },
  "door-zone": { color: DRAW.doorZone, opacity: DRAW.doorZoneOpacity, side: "double", depthWrite: false },
  "ghost-ok": { color: DRAW.ghostOk, opacity: 1 },
  "ghost-ask": { color: DRAW.ghostAsk, opacity: 1 },
  "ghost-reject": { color: DRAW.ghostReject, opacity: 1 }
};

const ORDER = {
  floor: 0,
  item: 1,
  "ghost-ok": 1,
  "ghost-ask": 1,
  "ghost-reject": 1,
  door: 2,
  wall: 3,
  window: 4,
  "door-zone": 5,
  "use-zone": 6
};

function frameDistance(room, aspect) {
  const radius = Math.hypot(room.width / 2, room.depth / 2, room.ceiling / 2);
  const vertical = (DRAW.fov * Math.PI) / 180;
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * aspect);
  const half = Math.min(vertical, horizontal) / 2;
  return (radius / Math.sin(half)) * DRAW.fitMargin;
}

function materialFor(role, cache) {
  const cached = cache.get(role);
  if (cached) return cached;
  const style = STYLE[role] ?? STYLE.item;
  const material = new THREE.MeshBasicMaterial({
    color: style.color,
    transparent: style.opacity < 1,
    opacity: style.opacity,
    side: style.side === "double" ? THREE.DoubleSide : THREE.FrontSide,
    depthWrite: style.depthWrite !== false
  });
  if (style.offset) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
  }
  cache.set(role, material);
  return material;
}

function place(object, prim) {
  object.position.set(prim.center[0], prim.center[1], prim.center[2]);
  object.rotation.z = ((prim.rotation ?? 0) * Math.PI) / 180;
  object.renderOrder = ORDER[prim.role] ?? 0;
}

function addPrimitive(group, prim, materials, dashed, wallEdge) {
  if (prim.kind === "rect") {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(prim.size[0], prim.size[1]), materialFor(prim.role, materials));
    place(mesh, prim);
    group.add(mesh);
    return;
  }
  const [sx, sy, sz] = prim.size;
  if (!(sx > 0) || !(sy > 0) || !(sz > 0)) return;
  const geometry = new THREE.BoxGeometry(sx, sy, sz);
  const mesh = new THREE.Mesh(geometry, materialFor(prim.role, materials));
  place(mesh, prim);
  group.add(mesh);
  if (prim.role === "wall") {
    const line = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), wallEdge);
    place(line, prim);
    line.renderOrder = ORDER.wall + 1;
    group.add(line);
    return;
  }
  if (prim.role !== "use-zone") return;
  const line = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), dashed);
  place(line, prim);
  line.renderOrder = ORDER["use-zone"] + 1;
  line.computeLineDistances();
  group.add(line);
}

function clearGroup(group) {
  for (const child of [...group.children]) {
    child.geometry?.dispose();
    group.remove(child);
  }
}

export function createView3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(DRAW.background, 1);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(DRAW.background);

  const camera = new THREE.PerspectiveCamera(DRAW.fov, 1, DRAW.near, DRAW.far);
  camera.up.set(0, 0, 1);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
  controls.mouseButtons.MIDDLE = THREE.MOUSE.DOLLY;
  controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;

  const content = new THREE.Group();
  scene.add(content);
  const materials = new Map();
  const dashed = new THREE.LineDashedMaterial({
    color: DRAW.useZoneEdge,
    dashSize: DRAW.dash,
    gapSize: DRAW.gap
  });
  const wallEdge = new THREE.LineBasicMaterial({ color: DRAW.wallEdge });

  let room = null;
  let framed = false;
  let running = true;

  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 1 || height < 1) return;
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function frameRoom() {
    if (!room) return;
    const target = new THREE.Vector3(0, 0, room.ceiling / 2);
    const direction = new THREE.Vector3(DRAW.viewX, DRAW.viewY, DRAW.viewZ).normalize();
    const distance = frameDistance(room, camera.aspect || 1);
    camera.up.set(0, 0, 1);
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);
    controls.target.copy(target);
    controls.update();
  }

  function setScene(primitives, nextRoom) {
    room = nextRoom;
    clearGroup(content);
    for (const prim of primitives) addPrimitive(content, prim, materials, dashed, wallEdge);
    resize();
    if (!framed && canvas.clientWidth > 0) {
      frameRoom();
      framed = true;
    }
  }

  function resetView() {
    resize();
    frameRoom();
  }

  function tick() {
    if (!running) return;
    requestAnimationFrame(tick);
    renderer.render(scene, camera);
  }

  resize();
  tick();

  return { setScene, resetView, resize };
}
