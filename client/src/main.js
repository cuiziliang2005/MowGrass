import { defaultServerUrl, screenStates } from "./config.js";
import { GameEngine } from "./game.js";
import { InputController } from "./inputController.js";
import { NetworkSession } from "./networkSession.js";
import { Renderer } from "./render.js";
import { fetchHistory, fetchLeaderboard } from "./serviceApi.js";
import { translations } from "./translations.js";
import { GameUI } from "./ui.js";

const elements = {
    canvas: document.getElementById("gameCanvas"),
    languageSelect: document.getElementById("languageSelect"),
    pauseButton: document.getElementById("pauseButton"),
    screenTitle: document.getElementById("screenTitle"),
    statusLabel: document.getElementById("statusLabel"),
    protocolBadge: document.getElementById("protocolBadge"),
    hudPanel: document.getElementById("hudPanel"),
    hudHealth: document.getElementById("hudHealth"),
    hudLevel: document.getElementById("hudLevel"),
    hudKills: document.getElementById("hudKills"),
    hudRank: document.getElementById("hudRank"),
    hudPlayers: document.getElementById("hudPlayers"),
    hudTimer: document.getElementById("hudTimer"),
    hudMap: document.getElementById("hudMap"),
    hudState: document.getElementById("hudState"),
    resultKills: document.getElementById("resultKills"),
    resultLevel: document.getElementById("resultLevel"),
    resultTime: document.getElementById("resultTime"),
    resultRank: document.getElementById("resultRank"),
    menuScreen: document.getElementById("menuScreen"),
    upgradeScreen: document.getElementById("upgradeScreen"),
    pauseScreen: document.getElementById("pauseScreen"),
    gameOverScreen: document.getElementById("gameOverScreen"),
    weaponGrid: document.getElementById("weaponGrid"),
    upgradeGrid: document.getElementById("upgradeGrid"),
    serverUrlInput: document.getElementById("serverUrlInput"),
    roomNameInput: document.getElementById("roomNameInput"),
    roomList: document.getElementById("roomList"),
    leaderboardList: document.getElementById("leaderboardList"),
    historyList: document.getElementById("historyList"),
    currentRoomPanel: document.getElementById("currentRoomPanel"),
    currentRoomBadges: document.getElementById("currentRoomBadges"),
    currentRoomSummary: document.getElementById("currentRoomSummary"),
    connectButton: document.getElementById("connectButton"),
    refreshRoomsButton: document.getElementById("refreshRoomsButton"),
    createRoomButton: document.getElementById("createRoomButton"),
    startRoomButton: document.getElementById("startRoomButton"),
    leaveRoomButton: document.getElementById("leaveRoomButton"),
    startOfflineButton: document.getElementById("startOfflineButton"),
    startOnlineButton: document.getElementById("startOnlineButton"),
    resumeButton: document.getElementById("resumeButton"),
    backButton: document.getElementById("backButton"),
    playAgainButton: document.getElementById("playAgainButton"),
    gameOverBackButton: document.getElementById("gameOverBackButton"),
    joystickZone: document.getElementById("joystickZone"),
    joystickStick: document.getElementById("joystickStick"),
    aimZone: document.getElementById("aimZone"),
    aimReticle: document.getElementById("aimReticle"),
    skillButton: document.getElementById("skillButton"),
    onlineButton: document.getElementById("onlineButton"),
};

elements.serverUrlInput.value = defaultServerUrl;

const session = new NetworkSession();
const engine = new GameEngine(session);
const ui = new GameUI(elements);
const renderer = new Renderer(elements.canvas);
const input = new InputController(elements);

const browserLanguage = (navigator.language || "zh").slice(0, 2);
const initialLanguage = Object.prototype.hasOwnProperty.call(translations, browserLanguage) ? browserLanguage : "zh";
ui.setLanguage(initialLanguage);
engine.setLanguage(initialLanguage);
elements.languageSelect.value = initialLanguage;

function rerenderWeaponCards() {
    ui.renderWeaponCards(engine.selectedWeapon, (weaponId) => {
        engine.selectWeapon(weaponId);
        rerenderWeaponCards();
    });
}

rerenderWeaponCards();
ui.showScreen(engine.screenState);
ui.updateHeader(engine.connectionStatus);
ui.updateHud(engine.getHudViewModel());

let leaderboardEntries = [];
let historyEntries = [];

function currentServerUrl() {
    return elements.serverUrlInput.value.trim() || defaultServerUrl;
}

async function refreshLeaderboard() {
    try {
        leaderboardEntries = await fetchLeaderboard(currentServerUrl());
    } catch {
        leaderboardEntries = [];
    }
}

async function refreshHistory() {
    try {
        historyEntries = await fetchHistory(currentServerUrl());
    } catch {
        historyEntries = [];
    }
}

function getCurrentRoom() {
    return session.roomList.find((room) => room.id === session.currentRoomId) || null;
}

function isRoomOwner(room) {
    return Boolean(room && room.ownerId && session.playerId && room.ownerId === session.playerId);
}

function rerenderLobbyPanels() {
    const currentRoom = getCurrentRoom();
    ui.renderRoomListWithState(session.roomList, {
        currentPlayerId: session.playerId,
        currentRoomId: session.currentRoomId,
    }, async (room) => {
        const success = await ensureOnlineLobby();
        if (!success) {
            return;
        }
        session.joinRoom(room.id, engine.selectedWeapon);
    });
    ui.renderCurrentRoom(currentRoom, {
        isOwner: isRoomOwner(currentRoom),
        isCurrentPlayerInRoom: Boolean(currentRoom),
        canStart: Boolean(currentRoom && isRoomOwner(currentRoom) && currentRoom.status !== "running"),
    }, {
        onStart: () => {
            if (!currentRoom) {
                return;
            }
            session.startMatchRequest(currentRoom.mapId, engine.selectedWeapon);
        },
        onLeave: () => {
            session.leaveRoom();
            rerenderLobbyPanels();
        },
    });
    ui.renderLeaderboard(leaderboardEntries);
    ui.renderHistory(historyEntries);
}

async function ensureOnlineLobby() {
    const success = await engine.enterOnlineLobby(currentServerUrl());
    if (!success) {
        return false;
    }
    session.requestRoomList();
    await Promise.all([refreshLeaderboard(), refreshHistory()]);
    rerenderLobbyPanels();
    return true;
}

session.on("room_list", () => {
    rerenderLobbyPanels();
});

session.on("player_stats", async () => {
    await Promise.all([refreshLeaderboard(), refreshHistory()]);
    rerenderLobbyPanels();
});

rerenderLobbyPanels();

let lastFrame = performance.now();

function frame(now) {
    const dt = Math.min((now - lastFrame) / 1000, 0.033);
    lastFrame = now;
    const inputState = input.consumeFrameState();
    engine.update(dt, inputState);

    if (engine.screenState === screenStates.upgrade && engine.upgradeChoices.length > 0) {
        ui.renderUpgradeChoices(engine.upgradeChoices, (choiceId) => {
            engine.applyUpgrade(choiceId);
            ui.showScreen(engine.screenState);
        });
    }

    ui.showScreen(engine.screenState);
    ui.updateHeader(engine.connectionStatus, engine.screenState === screenStates.gameOver ? "gameOverTitle" : "title");
    ui.updateHud(engine.getHudViewModel());
    renderer.render(engine.getRenderState());
    window.requestAnimationFrame(frame);
}

window.requestAnimationFrame(frame);

elements.languageSelect.addEventListener("change", (event) => {
    ui.setLanguage(event.target.value);
    engine.setLanguage(event.target.value);
    rerenderWeaponCards();
    ui.updateHud(engine.getHudViewModel());
});

elements.pauseButton.addEventListener("click", () => {
    engine.togglePause();
    ui.showScreen(engine.screenState);
});

elements.resumeButton.addEventListener("click", () => {
    engine.togglePause();
    ui.showScreen(engine.screenState);
});

elements.backButton.addEventListener("click", () => {
    engine.returnToMenu();
    ui.showScreen(engine.screenState);
});

elements.gameOverBackButton.addEventListener("click", () => {
    engine.returnToMenu();
    ui.showScreen(engine.screenState);
});

elements.playAgainButton.addEventListener("click", () => {
    if (engine.mode === "online") {
        engine.startOnline(elements.serverUrlInput.value.trim() || defaultServerUrl).then(() => {
            ui.showScreen(engine.screenState);
        });
        return;
    }
    engine.startOffline();
    ui.showScreen(engine.screenState);
});

elements.connectButton.addEventListener("click", async () => {
    const success = await ensureOnlineLobby();
    ui.updateHeader(success ? "statusOnline" : "statusOffline");
});

elements.refreshRoomsButton.addEventListener("click", async () => {
    if (session.status === "online") {
        session.requestRoomList();
    }
    await Promise.all([refreshLeaderboard(), refreshHistory()]);
    rerenderLobbyPanels();
});

elements.createRoomButton.addEventListener("click", async () => {
    const success = await ensureOnlineLobby();
    if (!success) {
        return;
    }
    session.createRoom(elements.roomNameInput.value.trim(), engine.selectedMap, engine.selectedWeapon);
});

elements.startOfflineButton.addEventListener("click", () => {
    engine.startOffline();
    ui.showScreen(engine.screenState);
});

elements.startOnlineButton.addEventListener("click", async () => {
    await ensureOnlineLobby();
    ui.showScreen(engine.screenState);
});

elements.onlineButton.addEventListener("click", async () => {
    await ensureOnlineLobby();
    ui.showScreen(engine.screenState);
});

elements.skillButton.addEventListener("click", () => {
    engine.activateSkill();
});
