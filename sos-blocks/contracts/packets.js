import { ContractError, validateEnvelope } from "./envelope.js";

// Единственное место, где описаны пакеты этого этапа.
// questionId «CONFIRM» — временная константа, пока нет Dialogue Manager.

export const QUESTION_ID = "CONFIRM";

export const REJECT = {
  noFit: "no_fit",
  support: "support",
  limit: "limit",
  collision: "collision",
  noModel: "no_model"
};

export const WARNING_CODES = {
  zoneUse: "zone_use",
  zoneDoor: "zone_door",
  tallUnderWindow: "tall_under_window"
};

const SOURCES = ["client", "ai", "needs_picture", "confirm"];
const ACTIONS = ["add", "move"];
const ZONES = ["use", "door"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(message) {
  throw new ContractError(message);
}

function exactKeys(obj, allowed, where) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) fail(`${where}: лишнее поле «${key}».`);
  }
}

function requireKeys(obj, keys, where) {
  for (const key of keys) {
    if (!(key in obj)) fail(`${where}: нет поля «${key}».`);
  }
}

function finiteNumber(value, where) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(`${where} должно быть конечным числом.`);
  }
}

function xyz(value, where) {
  if (!isPlainObject(value)) fail(`${where} должно быть объектом {x, y, z}.`);
  exactKeys(value, ["x", "y", "z"], where);
  requireKeys(value, ["x", "y", "z"], where);
  finiteNumber(value.x, `${where}.x`);
  finiteNumber(value.y, `${where}.y`);
  finiteNumber(value.z, `${where}.z`);
}

function xy(value, where) {
  if (!isPlainObject(value)) fail(`${where} должно быть объектом {x, y}.`);
  exactKeys(value, ["x", "y"], where);
  requireKeys(value, ["x", "y"], where);
  finiteNumber(value.x, `${where}.x`);
  finiteNumber(value.y, `${where}.y`);
}

function rotationValue(value, where) {
  if (!Number.isInteger(value) || value < 0 || value > 359) {
    fail(`${where} должно быть целым числом градусов от 0 до 359.`);
  }
}

function skuString(value, where) {
  if (typeof value !== "string" || value.length === 0) {
    fail(`${where} должно быть непустой строкой (sku).`);
  }
}

function validateParams(params, where) {
  if (!isPlainObject(params)) fail(`${where} должно быть объектом.`);
  exactKeys(params, ["position", "rotation", "on", "near"], where);
  if ("position" in params) xyz(params.position, `${where}.position`);
  if ("rotation" in params) rotationValue(params.rotation, `${where}.rotation`);
  if ("on" in params) skuString(params.on, `${where}.on`);
  if ("near" in params) xy(params.near, `${where}.near`);
}

function validateConfirmItem(item, where) {
  if (!isPlainObject(item)) fail(`${where} должен быть объектом {sku, zone, owner}.`);
  exactKeys(item, ["sku", "zone", "owner"], where);
  requireKeys(item, ["sku", "zone", "owner"], where);
  skuString(item.sku, `${where}.sku`);
  if (!ZONES.includes(item.zone)) {
    fail(`${where}.zone должно быть «use» или «door».`);
  }
  skuString(item.owner, `${where}.owner`);
}

function validateCommandPayload(payload) {
  exactKeys(payload, ["action", "object", "params", "source", "confirmed"], "payload команды");
  requireKeys(payload, ["action", "object", "params", "source"], "payload команды");
  if (!ACTIONS.includes(payload.action)) {
    fail(`Поле «action» должно быть «add» или «move», получено «${payload.action}».`);
  }
  skuString(payload.object, "Поле «object»");
  validateParams(payload.params, "Поле «params»");
  if (!SOURCES.includes(payload.source)) {
    fail("Поле «source» должно быть «client», «ai», «needs_picture» или «confirm».");
  }
  if ("confirmed" in payload) {
    if (!Array.isArray(payload.confirmed)) fail("Поле «confirmed» должно быть массивом.");
    payload.confirmed.forEach((item, index) => validateConfirmItem(item, `confirmed[${index}]`));
  }
}

function validateCheckedPayload(payload) {
  exactKeys(payload, ["sku", "rotation", "position", "warnings"], "payload checked");
  requireKeys(payload, ["sku", "rotation", "position", "warnings"], "payload checked");
  skuString(payload.sku, "Поле «sku»");
  rotationValue(payload.rotation, "Поле «rotation»");
  xyz(payload.position, "Поле «position»");
  if (!Array.isArray(payload.warnings)) fail("Поле «warnings» должно быть массивом.");
  payload.warnings.forEach((warning, index) => {
    const where = `warnings[${index}]`;
    if (!isPlainObject(warning)) fail(`${where} должен быть объектом.`);
    exactKeys(warning, ["code", "key", "need", "have"], where);
    requireKeys(warning, ["code"], where);
    if (typeof warning.code !== "string" || warning.code.length === 0) {
      fail(`${where}.code должно быть непустой строкой.`);
    }
    if ("key" in warning && warning.key !== null && typeof warning.key !== "string") {
      fail(`${where}.key должно быть строкой или null.`);
    }
    if ("need" in warning && warning.need !== null) finiteNumber(warning.need, `${where}.need`);
    if ("have" in warning && warning.have !== null) finiteNumber(warning.have, `${where}.have`);
  });
}

function validateRejectPayload(payload) {
  exactKeys(payload, ["reason", "sku", "key", "need", "have"], "payload reject");
  requireKeys(payload, ["reason", "sku", "key", "need", "have"], "payload reject");
  if (!Object.values(REJECT).includes(payload.reason)) {
    fail(`Поле «reason» должно быть одним из: ${Object.values(REJECT).join(", ")}.`);
  }
  skuString(payload.sku, "Поле «sku»");
  if (payload.key !== null && typeof payload.key !== "string") {
    fail("Поле «key» должно быть строкой или null.");
  }
  if (payload.need !== null) finiteNumber(payload.need, "Поле «need»");
  if (payload.have !== null) finiteNumber(payload.have, "Поле «have»");
}

function validateAskCommand(command) {
  if (!isPlainObject(command)) fail("Поле «command» должно быть объектом.");
  exactKeys(command, ["action", "object", "params"], "command");
  requireKeys(command, ["action", "object", "params"], "command");
  if (!ACTIONS.includes(command.action)) {
    fail("command.action должно быть «add» или «move».");
  }
  skuString(command.object, "command.object");
  validateParams(command.params, "command.params");
}

function validateAskPayload(payload) {
  const allowed = ["questionId", "reason", "items", "command", "changed"];
  exactKeys(payload, allowed, "payload ask");
  requireKeys(payload, ["questionId", "reason", "items", "command"], "payload ask");
  if (payload.questionId !== QUESTION_ID) {
    fail(`Поле «questionId» на этом этапе должно быть «${QUESTION_ID}».`);
  }
  if (payload.reason !== "confirm") fail("Поле «reason» у ask должно быть «confirm».");
  if (!Array.isArray(payload.items)) fail("Поле «items» должно быть массивом.");
  payload.items.forEach((item, index) => validateConfirmItem(item, `items[${index}]`));
  validateAskCommand(payload.command);
  if ("changed" in payload && payload.changed !== true) {
    fail("Поле «changed», если есть, должно быть true.");
  }
}

const PAYLOADS = {
  command: validateCommandPayload,
  checked: validateCheckedPayload,
  reject: validateRejectPayload,
  ask: validateAskPayload
};

export function validatePacket(obj) {
  validateEnvelope(obj);
  const check = PAYLOADS[obj.type];
  if (!check) fail(`Неизвестный тип пакета «${obj.type}».`);
  check(obj.payload);
}
