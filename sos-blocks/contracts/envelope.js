export class ContractError extends Error {
  constructor(message) {
    super(message);
    this.name = "ContractError";
  }
}

const ENVELOPE_KEYS = ["type", "clientId", "turn", "payload"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateEnvelope(obj) {
  if (!isPlainObject(obj)) {
    throw new ContractError("Конверт пакета должен быть объектом с полями type, clientId, turn и payload.");
  }

  for (const key of Object.keys(obj)) {
    if (!ENVELOPE_KEYS.includes(key)) {
      throw new ContractError(
        `Лишнее поле конверта «${key}». Допустимы только: type, clientId, turn, payload.`
      );
    }
  }

  for (const key of ENVELOPE_KEYS) {
    if (!(key in obj)) {
      throw new ContractError(`Нет поля конверта «${key}».`);
    }
  }

  if (typeof obj.type !== "string" || obj.type.length === 0) {
    throw new ContractError("Поле «type» должно быть непустой строкой.");
  }

  if (typeof obj.clientId !== "string" || obj.clientId.length === 0) {
    throw new ContractError("Поле «clientId» должно быть непустой строкой.");
  }

  if (!Number.isInteger(obj.turn) || obj.turn < 0) {
    throw new ContractError("Поле «turn» должно быть целым числом ≥ 0.");
  }

  if (!isPlainObject(obj.payload)) {
    throw new ContractError("Поле «payload» должно быть объектом.");
  }
}
