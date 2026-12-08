import { defaultSettings } from "./defaults.js";

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
  return value;
}

// Комната 4000 × 3000 × 2700, начало координат в центре, z вверх, пол z = 0.
// Стол: столешница z 730–750 и две ножки. Между ножками по x пусто −620…620.
export const room = deepFreeze({
  width: 4000,
  depth: 3000,
  ceiling: 2700,
  doors: [{ id: "door-1", wall: "front", offset: 0, width: 900 }],
  windows: [
    {
      id: "win-1",
      wall: "back",
      offset: 0,
      width: 1200,
      sill: 900,
      top: 2100,
      tallRule: { byHeight: null, bySill: false, byTypeFlag: false }
    }
  ]
});

export const catalog = deepFreeze({
  types: {
    desk: {
      limit: 1,
      standsOn: ["floor"],
      tall: false,
      useZone: { depth: 700, allow: ["chair"] }
    },
    monitor: { limit: 2, standsOn: ["desk"], tall: false },
    chair: { limit: 4, standsOn: ["floor"], tall: false },
    pedestal: { limit: 4, standsOn: ["floor"], tall: false },
    lamp: { limit: 4, standsOn: ["floor"], tall: false },
    cabinet: { limit: 4, standsOn: ["floor"], tall: false }
  },
  skus: {
    "DESK-140": {
      type: "desk",
      colliders: [
        { center: [0, 0, 740], size: [1400, 700, 20] },
        { center: [-660, 0, 365], size: [80, 700, 730] },
        { center: [660, 0, 365], size: [80, 700, 730] }
      ]
    },
    "MON-27": {
      type: "monitor",
      colliders: [{ center: [0, 0, 200], size: [610, 180, 400] }]
    },
    "CHAIR-1": {
      type: "chair",
      colliders: [{ center: [0, 0, 450], size: [500, 500, 900] }]
    },
    "PED-1": {
      type: "pedestal",
      colliders: [{ center: [0, 0, 300], size: [400, 450, 600] }]
    },
    "CAB-1": {
      type: "cabinet",
      colliders: [{ center: [0, 0, 800], size: [600, 400, 1600] }]
    },
    "LAMP-1": {
      type: "lamp",
      colliders: [{ center: [0, 0, 200], size: [200, 200, 400] }]
    },
    "BIG-1": {
      type: "cabinet",
      colliders: [{ center: [0, 0, 250], size: [5000, 400, 500] }]
    },
    "NOMODEL-1": { type: "lamp" }
  }
});

export const scene = deepFreeze([]);

export const settings = defaultSettings;

export const DESK_TOP_Z = 750;
