import { defaultServerUrl, messageTypes } from "./config.js";
import { createExtendedInputPayload, createPacket } from "./protocol.js";

export class NetworkSession {
    constructor() {
        this.url = defaultServerUrl;
        this.socket = null;
        this.seq = 0;
        this.status = "offline";
        this.playerId = null;
        this.resumeToken = "";
        this.currentRoomId = null;
        this.roomState = null;
        this.roomList = [];
        this.listeners = new Map();
        this.heartbeatTimer = null;
    }

    on(eventName, handler) {
        const bucket = this.listeners.get(eventName) || [];
        bucket.push(handler);
        this.listeners.set(eventName, bucket);
    }

    emit(eventName, payload) {
        for (const handler of this.listeners.get(eventName) || []) {
            handler(payload);
        }
    }

    async connect(url = this.url) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            return true;
        }

        this.url = url;
        this.status = "connecting";
        this.emit("status", this.status);

        return new Promise((resolve) => {
            const socket = new WebSocket(url);
            let settled = false;

            const finish = (value) => {
                if (settled) {
                    return;
                }
                settled = true;
                resolve(value);
            };

            socket.addEventListener("open", () => {
                this.socket = socket;
                this.status = "online";
                this.emit("status", this.status);
                this.send(messageTypes.handshake, {
                    client: "android-arena",
                    platform: "web",
                    resumeToken: this.resumeToken,
                });
                this.startHeartbeat();
                finish(true);
            });

            socket.addEventListener("message", (event) => {
                this.handleMessage(event.data);
            });

            socket.addEventListener("close", () => {
                this.stopHeartbeat();
                this.socket = null;
                this.status = "offline";
                this.emit("status", this.status);
                finish(false);
            });

            socket.addEventListener("error", () => {
                this.status = "offline";
                this.emit("status", this.status);
                finish(false);
            });

            window.setTimeout(() => finish(false), 2500);
        });
    }

    disconnect() {
        this.stopHeartbeat();
        this.socket?.close();
        this.socket = null;
        this.status = "offline";
        this.emit("status", this.status);
    }

    send(type, data) {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
            return;
        }

        this.socket.send(JSON.stringify(createPacket(type, data, ++this.seq)));
    }

    sendInput(inputState, playerState, extra = {}) {
        this.send(messageTypes.playerInput, createExtendedInputPayload(inputState, playerState, extra));
    }

    startMatchRequest(selectedMap, weapon) {
        this.send(messageTypes.startMatch, {
            mode: "battle-royale",
            selectedMap,
            weapon,
        });
    }

    requestRoomList() {
        this.send(messageTypes.roomList, {});
    }

    createRoom(name, selectedMap, weapon) {
        this.send(messageTypes.createRoom, {
            name,
            selectedMap,
            weapon,
        });
    }

    joinRoom(roomId, weapon) {
        this.send(messageTypes.joinRoom, {
            roomId,
            weapon,
        });
    }

    leaveRoom() {
        this.send(messageTypes.leaveRoom, {
            roomId: this.currentRoomId,
        });
        this.currentRoomId = null;
    }

    startHeartbeat() {
        this.stopHeartbeat();
        this.heartbeatTimer = window.setInterval(() => {
            this.send(messageTypes.heartbeat, { status: this.status });
        }, 5000);
    }

    stopHeartbeat() {
        if (this.heartbeatTimer) {
            window.clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
    }

    handleMessage(rawMessage) {
        try {
            const packet = JSON.parse(rawMessage);
            if (packet.type === messageTypes.auth) {
                this.playerId = packet.data?.playerId || null;
                this.resumeToken = packet.data?.resumeToken || this.resumeToken;
                this.currentRoomId = packet.data?.currentRoomId || null;
                this.emit("auth", packet.data);
            } else if (packet.type === messageTypes.roomList) {
                this.roomList = packet.data?.rooms || [];
                this.emit("room_list", packet.data);
            } else if (packet.type === messageTypes.matchFound) {
                this.currentRoomId = packet.data?.roomId || this.currentRoomId;
                this.emit("match_found", packet.data);
            } else if (packet.type === messageTypes.gameState || packet.type === messageTypes.gameDelta) {
                this.roomState = packet.data;
                this.currentRoomId = packet.data?.roomId || this.currentRoomId;
                this.emit("snapshot", packet.data);
            } else if (packet.type === messageTypes.gameEnd) {
                this.emit("game_end", packet.data);
            } else {
                this.emit(packet.type, packet.data);
            }
        } catch {
            this.emit("error", "Invalid JSON message received from server.");
        }
    }
}
