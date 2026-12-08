import assert from "node:assert/strict";
import test from "node:test";
import { ContractError } from "../../contracts/envelope.js";
import { validatePacket } from "../../contracts/packets.js";
import { boxCorners, collides, distance, worldBoxes } from "./geometry.js";
import { catalog, DESK_TOP_Z, room, settings } from "./fixtures.js";
import { CHECK_ORDER, handle } from "./index.js";

function command(payload, turn = 1) {
  return { type: "command", clientId: "test", turn, payload };
}

function ctx(extra = {}) {
  return {
    room: extra.room ?? room,
    scene: extra.scene ?? [],
    catalog: extra.catalog ?? catalog,
    settings: extra.settings ?? settings
  };
}

function run(payload, extra) {
  const packets = handle(command(payload), ctx(extra));
  for (const packet of packets) validatePacket(packet);
  return packets;
}

function one(payload, extra) {
  const packets = run(payload, extra);
  assert.equal(packets.length, 1);
  return packets[0];
}

function add(object, params = {}, source = "client") {
  return { action: "add", object, params, source };
}

function desk(position = { x: 0, y: 0, z: 0 }, rotation = 0) {
  return { sku: "DESK-140", position, rotation };
}

function placed(sku, position, rotation = 0) {
  return {
    position,
    rotation,
    colliders: catalog.skus[sku].colliders
  };
}

test("пустая комната: стол встаёт у центра без предупреждений", () => {
  const packet = one(add("DESK-140"));
  assert.equal(packet.type, "checked");
  assert.equal(packet.payload.position.x, 0);
  assert.equal(packet.payload.position.y, 0);
  assert.equal(packet.payload.position.z, 0);
  assert.equal(packet.payload.rotation, 0);
  assert.deepEqual(packet.payload.warnings, []);
});

test("второй стол при лимите 1 получает reject limit", () => {
  const packet = one(add("DESK-140"), { scene: [desk()] });
  assert.equal(packet.type, "reject");
  assert.equal(packet.payload.reason, "limit");
  assert.equal(packet.payload.key, "desk.count");
  assert.equal(packet.payload.need, 1);
  assert.equal(packet.payload.have, 1);
  assert.equal(packet.payload.sku, "DESK-140");
});

test("предмет больше комнаты получает reject no_fit с осью и числами", () => {
  const packet = one(add("BIG-1"));
  assert.equal(packet.type, "reject");
  assert.equal(packet.payload.reason, "no_fit");
  assert.equal(packet.payload.key, "room.width");
  assert.equal(packet.payload.need, 5000);
  assert.equal(packet.payload.have, 4000);
});

test("монитор на столе встаёт на столешницу, без стола и шире стола — support", () => {
  const onDesk = one(add("MON-27", { position: { x: 0, y: 0, z: 0 }, on: "DESK-140" }), {
    scene: [desk()]
  });
  assert.equal(onDesk.type, "checked");
  assert.equal(onDesk.payload.position.z, DESK_TOP_Z);
  assert.equal(onDesk.payload.position.x, 0);
  assert.equal(onDesk.payload.position.y, 0);

  const missing = one(add("MON-27", { position: { x: 0, y: 0, z: 0 }, on: "DESK-140" }));
  assert.equal(missing.type, "reject");
  assert.equal(missing.payload.reason, "support");

  const wideCatalog = structuredClone(catalog);
  wideCatalog.skus["MON-27"] = {
    type: "monitor",
    colliders: [{ center: [0, 0, 200], size: [1800, 180, 400] }]
  };
  const wide = one(add("MON-27", { position: { x: 0, y: 0, z: 0 }, on: "DESK-140" }), {
    scene: [desk()],
    catalog: wideCatalog
  });
  assert.equal(wide.type, "reject");
  assert.equal(wide.payload.reason, "support");
});

test("пересечение со стоящим столом — collision, подтверждение его не снимает", () => {
  const direct = one(add("CHAIR-1", { position: { x: 0, y: 0, z: 0 } }), { scene: [desk()] });
  assert.equal(direct.type, "reject");
  assert.equal(direct.payload.reason, "collision");
  assert.equal(direct.payload.sku, "CHAIR-1");
  assert.equal(direct.payload.key, null);

  const confirmed = one(
    add(
      "CHAIR-1",
      { position: { x: 0, y: 0, z: 0 } },
      "confirm"
    ),
    { scene: [desk()] }
  );
  const withList = one(
    {
      action: "add",
      object: "CHAIR-1",
      params: { position: { x: 0, y: 0, z: 0 } },
      source: "confirm",
      confirmed: [{ sku: "CHAIR-1", zone: "use", owner: "DESK-140" }]
    },
    { scene: [desk()] }
  );
  assert.equal(confirmed.payload.reason, "collision");
  assert.equal(withList.payload.reason, "collision");
});

test("тумба между ножками под столешницей проходит, тумба на ножке — collision", () => {
  const between = one(add("PED-1", { position: { x: 0, y: 0, z: 0 } }), { scene: [desk()] });
  assert.equal(between.type, "checked");
  assert.equal(between.payload.position.z, 0);

  const onLeg = one(add("PED-1", { position: { x: -660, y: 0, z: 0 } }), { scene: [desk()] });
  assert.equal(onLeg.type, "reject");
  assert.equal(onLeg.payload.reason, "collision");
});

test("касание без вхождения не коллизия, вхождение на 1 мм — коллизия", () => {
  const boxCatalog = structuredClone(catalog);
  boxCatalog.skus.BOX = {
    type: "lamp",
    colliders: [{ center: [0, 0, 50], size: [100, 100, 100] }]
  };
  const scene = [{ sku: "BOX", position: { x: 0, y: 0, z: 0 }, rotation: 0 }];
  const touch = one(add("BOX", { position: { x: 100, y: 0, z: 0 } }), {
    catalog: boxCatalog,
    scene
  });
  assert.equal(touch.type, "checked");
  const penetrate = one(add("BOX", { position: { x: 99, y: 0, z: 0 } }), {
    catalog: boxCatalog,
    scene
  });
  assert.equal(penetrate.type, "reject");
  assert.equal(penetrate.payload.reason, "collision");
});

test("поворот 45° и 90° считается по повёрнутому прямоугольнику", () => {
  const bar = [{ center: [0, 0, 10], size: [100, 20, 20] }];
  const still = { position: { x: 0, y: 0, z: 0 }, rotation: 0, colliders: bar };
  const turned = { position: { x: 60, y: 0, z: 0 }, rotation: 90, colliders: bar };
  const into = { position: { x: 59, y: 0, z: 0 }, rotation: 90, colliders: bar };
  const corners = boxCorners(worldBoxes(turned)[0]);
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  // После 90° локальные 100×20 становятся 20×100. Центр x=60 → x 50…70, y −50…50.
  // Объект в нуле занимает x −50…50: это касание, сдвиг на 1 мм — вхождение.
  assert.ok(Math.abs(Math.min(...xs) - 50) < 1e-9);
  assert.ok(Math.abs(Math.max(...xs) - 70) < 1e-9);
  assert.ok(Math.abs(Math.min(...ys) + 50) < 1e-9);
  assert.ok(Math.abs(Math.max(...ys) - 50) < 1e-9);
  assert.equal(collides(still, turned), false);
  assert.equal(collides(still, into), true);

  const square = [{ center: [0, 0, 10], size: [100, 100, 20] }];
  const reach = 50 * Math.SQRT2;
  const diamond = {
    position: { x: 0, y: 50 + reach, z: 0 },
    rotation: 45,
    colliders: square
  };
  const sunk = {
    position: { x: 0, y: 50 + reach - 1, z: 0 },
    rotation: 45,
    colliders: square
  };
  const bottom = boxCorners(worldBoxes(diamond)[0]).reduce((low, corner) =>
    corner.y < low.y ? corner : low
  );
  // Вершина (−50, −50) после 45° лежит на −y на расстоянии 50√2.
  // При центре y = 50 + 50√2 она касается границы y = 50.
  assert.ok(Math.abs(bottom.x) < 1e-6);
  assert.ok(Math.abs(bottom.y - 50) < 1e-6);
  assert.equal(collides({ position: { x: 0, y: 0, z: 0 }, rotation: 0, colliders: square }, diamond), false);
  assert.equal(collides({ position: { x: 0, y: 0, z: 0 }, rotation: 0, colliders: square }, sunk), true);
});

test("шкаф в зоне пользования стола спрашивает, кресло из allow ставится молча", () => {
  const cabinet = one(add("CAB-1", { position: { x: 0, y: 551, z: 0 } }), { scene: [desk()] });
  assert.equal(cabinet.type, "ask");
  assert.equal(cabinet.payload.reason, "confirm");
  assert.equal(cabinet.payload.questionId, "CONFIRM");
  assert.equal(cabinet.payload.changed, undefined);
  assert.deepEqual(cabinet.payload.items, [{ sku: "CAB-1", zone: "use", owner: "DESK-140" }]);
  assert.deepEqual(cabinet.payload.command, {
    action: "add",
    object: "CAB-1",
    params: { position: { x: 0, y: 551, z: 0 } }
  });

  const chair = one(add("CHAIR-1", { position: { x: 0, y: 601, z: 0 } }), { scene: [desk()] });
  assert.equal(chair.type, "checked");
  assert.deepEqual(chair.payload.warnings, []);
});

test("подтверждённый заступ ставится, zone_use не входит в лимит предупреждений", () => {
  const ask = one(add("CAB-1", { position: { x: 0, y: 551, z: 0 } }), { scene: [desk()] });
  const placedPacket = one(
    {
      action: "add",
      object: "CAB-1",
      params: { position: { x: 0, y: 551, z: 0 } },
      source: "confirm",
      confirmed: ask.payload.items
    },
    { scene: [desk()], settings: { ...settings, maxWarnings: 0 } }
  );
  assert.equal(placedPacket.type, "checked");
  assert.ok(placedPacket.payload.warnings.some((warning) => warning.code === "zone_use" && warning.key === "DESK-140"));
});

test("после изменения сцены подтверждение снова спрашивает или ловит коллизию", () => {
  const params = { position: { x: 0, y: 551, z: 0 } };
  const ask = one(add("CAB-1", params), { scene: [desk()] });
  const lampCatalog = structuredClone(catalog);
  lampCatalog.types.lamp = {
    ...lampCatalog.types.lamp,
    useZone: { depth: 2000, width: 3000, allow: [] }
  };
  const changed = one(
    {
      action: "add",
      object: "CAB-1",
      params,
      source: "confirm",
      confirmed: ask.payload.items
    },
    {
      catalog: lampCatalog,
      scene: [desk(), { sku: "LAMP-1", position: { x: 0, y: 900, z: 0 }, rotation: 180 }]
    }
  );
  assert.equal(changed.type, "ask");
  assert.equal(changed.payload.changed, true);
  assert.ok(changed.payload.items.some((item) => item.owner === "LAMP-1" && item.zone === "use"));

  const blocked = one(
    {
      action: "add",
      object: "CAB-1",
      params,
      source: "confirm",
      confirmed: ask.payload.items
    },
    { scene: [desk(), { sku: "PED-1", position: { x: 0, y: 551, z: 0 }, rotation: 0 }] }
  );
  assert.equal(blocked.type, "reject");
  assert.equal(blocked.payload.reason, "collision");
});

test("предмет в зоне двери спрашивает, при меньшей глубине зоны проходит", () => {
  const inside = one(add("LAMP-1", { position: { x: 0, y: -1000, z: 0 } }));
  assert.equal(inside.type, "ask");
  assert.deepEqual(inside.payload.items, [{ sku: "LAMP-1", zone: "door", owner: "door-1" }]);

  const clear = one(add("LAMP-1", { position: { x: 0, y: -1000, z: 0 } }), {
    settings: { ...settings, doorZoneDepth: 300 }
  });
  assert.equal(clear.type, "checked");
  assert.deepEqual(clear.payload.warnings, []);
});

test("высокий предмет под окном предупреждает любым включённым способом", () => {
  const under = { position: { x: 0, y: 1300, z: 0 } };
  const windowRoom = (tallRule) => {
    const next = structuredClone(room);
    next.windows = [
      {
        id: "win-1",
        wall: "back",
        offset: 0,
        width: 1200,
        sill: 900,
        top: 2100,
        tallRule
      }
    ];
    return next;
  };
  const quiet = one(add("CAB-1", under), {
    room: windowRoom({ byHeight: null, bySill: false, byTypeFlag: false })
  });
  assert.equal(quiet.type, "checked");
  assert.deepEqual(quiet.payload.warnings, []);

  const byHeight = one(add("CAB-1", under), {
    room: windowRoom({ byHeight: 1500, bySill: false, byTypeFlag: false })
  });
  assert.ok(byHeight.payload.warnings.some((warning) => warning.code === "tall_under_window"));

  const short = one(add("LAMP-1", { position: { x: 0, y: 1400, z: 0 } }), {
    room: windowRoom({ byHeight: 1500, bySill: false, byTypeFlag: false })
  });
  assert.deepEqual(short.payload.warnings, []);

  const bySill = one(add("CAB-1", under), {
    room: windowRoom({ byHeight: null, bySill: true, byTypeFlag: false })
  });
  assert.ok(bySill.payload.warnings.some((warning) => warning.code === "tall_under_window"));

  const tallCatalog = structuredClone(catalog);
  tallCatalog.types.cabinet = { ...tallCatalog.types.cabinet, tall: true };
  const byFlag = one(add("CAB-1", under), {
    catalog: tallCatalog,
    room: windowRoom({ byHeight: null, bySill: false, byTypeFlag: true })
  });
  assert.ok(byFlag.payload.warnings.some((warning) => warning.code === "tall_under_window"));

  const anyOf = one(add("CAB-1", under), {
    room: windowRoom({ byHeight: 5000, bySill: true, byTypeFlag: false })
  });
  assert.ok(anyOf.payload.warnings.some((warning) => warning.code === "tall_under_window"));
  const noneHit = one(add("CAB-1", under), {
    room: windowRoom({ byHeight: 5000, bySill: false, byTypeFlag: false })
  });
  assert.deepEqual(noneHit.payload.warnings, []);
  assert.equal(byHeight.type, "checked");
  assert.equal(byHeight.payload.warnings.some((warning) => warning.code === "zone_use"), false);
});

test("прямая коллизия важнее заступа: reject collision, не ask", () => {
  assert.deepEqual(CHECK_ORDER, ["support", "limit", "fit", "collision", "ergonomics"]);
  const packet = one(add("CAB-1", { position: { x: 0, y: 200, z: 0 } }), { scene: [desk()] });
  assert.equal(packet.type, "reject");
  assert.equal(packet.payload.reason, "collision");
});

test("лишнее предупреждение отбрасывается, заступ в лимит не входит", () => {
  const back = {
    wall: "back",
    offset: 0,
    width: 2400,
    sill: 900,
    top: 2100,
    tallRule: { byHeight: null, bySill: true, byTypeFlag: false }
  };
  const twoWindows = structuredClone(room);
  twoWindows.windows = [
    { ...back, id: "win-a" },
    { ...back, id: "win-b" }
  ];
  const dropped = one(add("CAB-1", { position: { x: 0, y: 1300, z: 0 } }), {
    room: twoWindows,
    settings: { ...settings, maxWarnings: 1 }
  });
  assert.equal(dropped.type, "checked");
  assert.equal(dropped.payload.warnings.length, 1);
  assert.equal(dropped.payload.warnings[0].code, "tall_under_window");
  assert.equal(dropped.payload.warnings[0].key, "win-a");

  const thin = structuredClone(catalog);
  thin.skus["CAB-1"] = {
    type: "cabinet",
    colliders: [{ center: [0, 0, 800], size: [600, 100, 1600] }]
  };
  const pose = { position: { x: 0, y: 1450, z: 0 } };
  const ask = one(add("CAB-1", pose), {
    catalog: thin,
    room: twoWindows,
    scene: [desk({ x: 0, y: 900, z: 0 })]
  });
  assert.equal(ask.type, "ask");
  const kept = one(
    {
      action: "add",
      object: "CAB-1",
      params: pose,
      source: "confirm",
      confirmed: ask.payload.items.filter((item) => item.zone === "use")
    },
    {
      catalog: thin,
      room: twoWindows,
      scene: [desk({ x: 0, y: 900, z: 0 })],
      settings: { ...settings, maxWarnings: 1 }
    }
  );
  assert.equal(kept.type, "checked");
  const tall = kept.payload.warnings.filter((warning) => warning.code === "tall_under_window");
  const zones = kept.payload.warnings.filter((warning) => warning.code === "zone_use");
  assert.equal(tall.length, 1);
  assert.equal(zones.length, 1);
});

test("автопоиск ставит шкаф рядом с зазором и берёт шаг и зазор из settings", () => {
  const baseSettings = { ...settings, step: 100, gap: 20, rotations: [0] };
  const scene = [desk()];
  const first = one(add("CAB-1"), { scene, settings: baseSettings });
  assert.equal(first.type, "checked");
  assert.deepEqual(first.payload.position, { x: 800, y: -600, z: 0 });
  assert.equal(first.payload.rotation, 0);
  const deskObject = placed("DESK-140", { x: 0, y: 0, z: 0 });
  const cabinetObject = placed("CAB-1", first.payload.position, first.payload.rotation);
  assert.equal(collides(deskObject, cabinetObject), false);
  assert.ok(distance(deskObject, cabinetObject) >= baseSettings.gap);

  const widerGap = one(add("CAB-1"), {
    scene,
    settings: { ...baseSettings, gap: 60 }
  });
  assert.deepEqual(widerGap.payload.position, { x: 800, y: -700, z: 0 });

  const finer = one(add("CAB-1"), {
    scene,
    settings: { ...baseSettings, step: 50 }
  });
  assert.deepEqual(finer.payload.position, { x: 750, y: -600, z: 0 });

  const fromNear = one(add("CAB-1", { near: { x: 1500, y: 0 } }), { scene, settings: baseSettings });
  assert.deepEqual(fromNear.payload.position, { x: 1500, y: 0, z: 0 });

  const turned = one(add("CAB-1", { rotation: 90 }), {
    scene,
    settings: { ...settings, rotations: [90] }
  });
  assert.equal(turned.payload.rotation, 90);
  assert.notDeepEqual(turned.payload.position, first.payload.position);
});

test("если места нет совсем — reject no_fit", () => {
  const packed = structuredClone(catalog);
  packed.skus.FILL = {
    type: "cabinet",
    colliders: [{ center: [0, 0, 1350], size: [6000, 5000, 2700] }]
  };
  const packet = one(add("LAMP-1"), {
    catalog: packed,
    scene: [{ sku: "FILL", position: { x: 0, y: 0, z: 0 }, rotation: 0 }]
  });
  assert.equal(packet.type, "reject");
  assert.equal(packet.payload.reason, "no_fit");
});

test("предмет без коллайдеров получает reject no_model", () => {
  const packet = one(add("NOMODEL-1"));
  assert.equal(packet.type, "reject");
  assert.equal(packet.payload.reason, "no_model");
  assert.equal(packet.payload.sku, "NOMODEL-1");
  assert.equal(packet.payload.key, null);
  assert.equal(packet.payload.need, null);
  assert.equal(packet.payload.have, null);
});

test("одинаковый вход даёт одинаковый выход и не мутирует замороженные данные", () => {
  const payload = add("CAB-1", { near: { x: 100, y: -40 } });
  const packet = command(payload);
  const input = ctx({ scene: [desk()] });
  const before = JSON.stringify({ packet, input });
  deepFreeze(packet);
  deepFreeze(input);
  const first = handle(packet, input);
  const second = handle(packet, input);
  assert.deepEqual(second, first);
  assert.equal(JSON.stringify({ packet, input }), before);
  for (const item of first) validatePacket(item);
});

test("зона нового предмета, накрывшая соседа, тоже заступ, кресло из allow — нет", () => {
  const lampInFront = one(add("DESK-140", { position: { x: 0, y: 0, z: 0 } }), {
    scene: [{ sku: "LAMP-1", position: { x: 0, y: 600, z: 0 }, rotation: 0 }]
  });
  assert.equal(lampInFront.type, "ask");
  assert.deepEqual(lampInFront.payload.items, [{ sku: "DESK-140", zone: "use", owner: "LAMP-1" }]);

  const chairInFront = one(add("DESK-140", { position: { x: 0, y: 0, z: 0 } }), {
    scene: [{ sku: "CHAIR-1", position: { x: 0, y: 600, z: 0 }, rotation: 0 }]
  });
  assert.equal(chairInFront.type, "checked");
  assert.deepEqual(chairInFront.payload.warnings, []);
});

test("delete, change и move без положения на этом этапе не поддерживаются", () => {
  const input = ctx();
  assert.throws(
    () => handle(command({ action: "delete", object: "DESK-140", params: {}, source: "client" }), input),
    (error) => error instanceof ContractError && /не поддерживается/.test(error.message)
  );
  assert.throws(
    () => handle(command({ action: "change", object: "DESK-140", params: {}, source: "client" }), input),
    (error) => error instanceof ContractError && /не поддерживается/.test(error.message)
  );
  assert.throws(
    () => handle(command({ action: "move", object: "DESK-140", params: {}, source: "client" }), input),
    (error) => error instanceof ContractError && /position/.test(error.message)
  );
});

test("move не сталкивает предмет с самим собой", () => {
  const packet = one(
    { action: "move", object: "DESK-140", params: { position: { x: 100, y: 0, z: 0 } }, source: "client" },
    { scene: [desk()] }
  );
  assert.equal(packet.type, "checked");
  assert.deepEqual(packet.payload.position, { x: 100, y: 0, z: 0 });
});

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
  return value;
}
