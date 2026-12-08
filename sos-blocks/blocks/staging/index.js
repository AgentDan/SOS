import { ContractError } from "../../contracts/envelope.js";
import { QUESTION_ID, REJECT, WARNING_CODES } from "../../contracts/packets.js";
import {
  checkFit,
  checkLimit,
  checkSupport,
  findEncroachments,
  findWindowWarnings,
  hitsCollision,
  makeObject,
  weakestAxis
} from "./checks.js";
import { defaultSettings } from "./defaults.js";
import { searchPlace } from "./place.js";

// Первый отказ прекращает работу. Ergonomics отказ не даёт: она завершает ответ.
export const CHECK_ORDER = ["support", "limit", "fit", "collision", "ergonomics"];

function envelope(packet, type, payload) {
  return {
    type,
    clientId: packet.clientId,
    turn: packet.turn,
    payload
  };
}

function reject(packet, fields) {
  return envelope(packet, "reject", {
    reason: fields.reason,
    sku: fields.sku,
    key: fields.key ?? null,
    need: fields.need ?? null,
    have: fields.have ?? null
  });
}

function sceneWithoutMoved(scene, action, sku) {
  if (action !== "move") return scene;
  const index = scene.findIndex((item) => item.sku === sku);
  if (index < 0) return scene;
  return scene.filter((_, itemIndex) => itemIndex !== index);
}

function collisionTargets(scene, on) {
  if (!on || on === "floor") return scene;
  return scene.filter((item) => item.sku !== on);
}

function isFloor(on) {
  return on === undefined || on === "floor";
}

export function plan(packet, ctx) {
  const settings = { ...defaultSettings, ...(ctx.settings ?? {}) };
  const room = ctx.room;
  const catalog = ctx.catalog;
  const scene = ctx.scene ?? [];
  const payload = packet.payload;
  const params = payload.params ?? {};
  const action = payload.action;
  const sku = payload.object;

  if (action !== "add" && action !== "move") {
    throw new ContractError(`Действие «${action}» не поддерживается на этом этапе.`);
  }
  if (action === "move" && !params.position) {
    throw new ContractError("Действие «move» на этом этапе требует params.position.");
  }

  const product = catalog?.skus?.[sku];
  if (!product?.colliders?.length) {
    return { packets: [reject(packet, { reason: REJECT.noModel, sku })], pose: null };
  }
  const typeInfo = catalog.types?.[product.type];
  if (!typeInfo) {
    return { packets: [reject(packet, { reason: REJECT.support, sku })], pose: null };
  }

  const explicit = Boolean(params.position);
  const workingScene = sceneWithoutMoved(scene, action, sku);
  let pose = explicit
    ? {
        x: params.position.x,
        y: params.position.y,
        z: 0,
        rotation: params.rotation ?? 0
      }
    : null;

  function stop(fields) {
    return { packets: [reject(packet, { sku, ...fields })], pose };
  }

  function finish(current, encroachments) {
    const tall = findWindowWarnings({
      pose: current,
      colliders: product.colliders,
      typeInfo,
      room,
      settings
    }).map((id) => ({ code: WARNING_CODES.tallUnderWindow, key: id }));
    const cap = settings.maxWarnings > 0 ? settings.maxWarnings : 0;
    const confirmed = Array.isArray(payload.confirmed) ? payload.confirmed : [];
    const confirming = payload.source === "confirm";
    const covered =
      confirming &&
      encroachments.every((item) =>
        confirmed.some(
          (entry) => entry.sku === item.sku && entry.zone === item.zone && entry.owner === item.owner
        )
      );

    if (encroachments.length > 0 && !covered) {
      const askPayload = {
        questionId: QUESTION_ID,
        reason: "confirm",
        items: encroachments,
        command: {
          action,
          object: sku,
          params: structuredClone(params)
        }
      };
      if (confirming) askPayload.changed = true;
      return { packets: [envelope(packet, "ask", askPayload)], pose: current };
    }

    const zoneWarnings = encroachments.map((item) => ({
      code: item.zone === "door" ? WARNING_CODES.zoneDoor : WARNING_CODES.zoneUse,
      key: item.owner
    }));
    return {
      packets: [
        envelope(packet, "checked", {
          sku,
          rotation: current.rotation,
          position: { x: current.x, y: current.y, z: current.z },
          warnings: [...tall.slice(0, cap), ...zoneWarnings]
        })
      ],
      pose: current
    };
  }

  if (!explicit) {
    for (const step of CHECK_ORDER) {
      if (step === "support") {
        if (!isFloor(params.on)) return stop({ reason: REJECT.support });
        const support = checkSupport({
          typeInfo,
          on: params.on,
          pose: { x: 0, y: 0, z: 0, rotation: params.rotation ?? 0 },
          scene: workingScene,
          catalog,
          colliders: product.colliders,
          settings
        });
        if (!support.ok) return stop({ reason: REJECT.support });
      } else if (step === "limit") {
        const limit = checkLimit({ typeName: product.type, typeInfo, scene: workingScene, catalog });
        if (limit) return stop({ reason: REJECT.limit, ...limit });
      }
    }

    const found = searchPlace({
      sku,
      typeName: product.type,
      params,
      colliders: product.colliders,
      room,
      scene: workingScene,
      catalog,
      settings,
      order: CHECK_ORDER
    });
    if (!found) {
      const weak = weakestAxis(product.colliders, params.rotation ?? 0, room);
      return stop({ reason: REJECT.noFit, ...weak });
    }
    return finish(found.pose, found.encroachments);
  }

  let encroachments = [];
  for (const step of CHECK_ORDER) {
    if (step === "support") {
      const support = checkSupport({
        typeInfo,
        on: params.on,
        pose,
        scene: workingScene,
        catalog,
        colliders: product.colliders,
        settings
      });
      if (!support.ok) return stop({ reason: REJECT.support });
      pose = { ...pose, z: support.z };
    } else if (step === "limit") {
      const limit = checkLimit({ typeName: product.type, typeInfo, scene: workingScene, catalog });
      if (limit) return stop({ reason: REJECT.limit, ...limit });
    } else if (step === "fit") {
      const fit = checkFit(makeObject(product.colliders, pose), room, settings.epsilon);
      if (fit) return stop({ reason: REJECT.noFit, ...fit });
    } else if (step === "collision") {
      const targets = collisionTargets(workingScene, params.on);
      if (hitsCollision(makeObject(product.colliders, pose), targets, catalog, settings.epsilon)) {
        return stop({ reason: REJECT.collision });
      }
    } else if (step === "ergonomics") {
      encroachments = findEncroachments({
        sku,
        typeName: product.type,
        pose,
        colliders: product.colliders,
        scene: workingScene,
        catalog,
        room,
        settings
      });
      return finish(pose, encroachments);
    }
  }
  return finish(pose, encroachments);
}

export function handle(packet, ctx) {
  return plan(packet, ctx).packets;
}
