import { createServer } from "http";
import { WebSocketServer } from "ws";
import { PersistenceStore } from "./persistenceStore.mjs";
import { RoomManager } from "./roomManager.mjs";

const port = Number(process.env.PORT || 11760);
const tickRate = 20;

const persistence = new PersistenceStore();
const manager = new RoomManager({ persistence });

const responseHeaders = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "content-type": "application/json",
};

const server = createServer(async (request, response) => {
    if (request.method === "OPTIONS") {
        response.writeHead(204, responseHeaders);
        response.end();
        return;
    }

    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "127.0.0.1"}`);
    if (request.method !== "GET") {
        response.writeHead(405, responseHeaders);
        response.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
        return;
    }

    if (requestUrl.pathname === "/leaderboard") {
        response.writeHead(200, responseHeaders);
        response.end(JSON.stringify({
            ok: true,
            leaderboard: await persistence.getLeaderboard(10),
        }));
        return;
    }

    if (requestUrl.pathname === "/history") {
        response.writeHead(200, responseHeaders);
        response.end(JSON.stringify({
            ok: true,
            matches: await persistence.getRecentMatches(10),
        }));
        return;
    }

    if (requestUrl.pathname === "/rooms") {
        response.writeHead(200, responseHeaders);
        response.end(JSON.stringify({
            ok: true,
            ...manager.buildRoomListPayload(),
        }));
        return;
    }

    response.writeHead(200, responseHeaders);
    response.end(JSON.stringify({
        ok: true,
        service: "android-arena-server",
        port,
        ...manager.buildHealthSummary(),
    }));
});

const wss = new WebSocketServer({ server });

wss.on("connection", (socket) => {
    manager.attachConnection(socket);
});

setInterval(() => {
    manager.tick(1 / tickRate);
}, 1000 / tickRate);

server.listen(port, "0.0.0.0", () => {
    console.log(`android-arena server listening on ws://0.0.0.0:${port}`);
});
