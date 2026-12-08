import assert from "node:assert/strict";
import test from "node:test";
import { ContractError, validateEnvelope } from "./envelope.js";
import { validatePacket } from "./packets.js";

function command() {
  return {
    type: "command",
    clientId: "client-1",
    turn: 0,
    payload: {
      action: "add",
      object: "DESK-140",
      params: { near: { x: 0, y: 0 } },
      source: "client"
    }
  };
}

test("верный конверт и команда проходят проверку", () => {
  const packet = command();
  assert.doesNotThrow(() => validateEnvelope(packet));
  assert.doesNotThrow(() => validatePacket(packet));
});

test("лишнее поле конверта from — ContractError", () => {
  const packet = { ...command(), from: "staging" };
  assert.throws(() => validateEnvelope(packet), (error) => {
    assert.ok(error instanceof ContractError);
    assert.match(error.message, /from/);
    return true;
  });
});

test("конверт без turn — ContractError", () => {
  const packet = command();
  delete packet.turn;
  assert.throws(() => validatePacket(packet), (error) => {
    assert.ok(error instanceof ContractError);
    assert.match(error.message, /turn/);
    return true;
  });
});

test("неверный payload команды — ContractError", () => {
  const packet = command();
  packet.payload.action = "fly";
  assert.throws(() => validatePacket(packet), (error) => {
    assert.ok(error instanceof ContractError);
    assert.match(error.message, /action/);
    return true;
  });
});

test("неизвестный тип пакета — ContractError", () => {
  const packet = command();
  packet.type = "gesture";
  assert.throws(() => validatePacket(packet), (error) => {
    assert.ok(error instanceof ContractError);
    assert.match(error.message, /gesture/);
    return true;
  });
});
