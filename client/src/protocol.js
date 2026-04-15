import { messageTypes } from "./config.js";

export { messageTypes };

export function createPacket(type, data, seq = 0) {
    return {
        type,
        seq,
        timestamp: Date.now(),
        data,
    };
}

export function createInputPayload(inputState, playerState) {
    return {
        moveX: inputState.moveX,
        moveY: inputState.moveY,
        aimX: inputState.aimX,
        aimY: inputState.aimY,
        firing: inputState.firing,
        skill: inputState.skillPressed,
        playerX: playerState.x,
        playerY: playerState.y,
        weapon: playerState.primaryWeapon,
    };
}

export function createExtendedInputPayload(inputState, playerState, extra = {}) {
    return {
        ...createInputPayload(inputState, playerState),
        skill: extra.skill ?? inputState.skillPressed,
        seq: extra.seq ?? 0,
    };
}
