import { ContractError } from "../contracts/envelope.js";
import { validatePacket } from "../contracts/packets.js";

// Шина не знает, что делает блок. Она проверяет пакеты и пишет журнал.
// Отправителя выходного пакета в журнал пишет шина (поле block), не блок.

export function createBus({ blocks, routes, journal, now = Date.now }) {
  if (!journal || typeof journal.record !== "function") {
    throw new Error("Шине нужен журнал с методом record.");
  }

  return {
    send(packet, ctx) {
      validatePacket(packet);
      const blockName = routes?.[packet.type];
      const handle = blockName ? blocks?.[blockName] : undefined;
      if (typeof blockName !== "string" || typeof handle !== "function") {
        throw new ContractError(`Нет блока для пакета типа «${packet.type}».`);
      }

      journal.record({
        t: now(),
        dir: "in",
        block: blockName,
        packet: structuredClone(packet)
      });

      const outputs = handle(packet, ctx);
      if (!Array.isArray(outputs)) {
        throw new ContractError("Блок должен вернуть массив пакетов.");
      }

      const accepted = [];
      for (const output of outputs) {
        validatePacket(output);
        journal.record({
          t: now(),
          dir: "out",
          block: blockName,
          packet: structuredClone(output)
        });
        accepted.push(output);
      }
      return accepted;
    }
  };
}
