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
    languageGate: document.getElementById("languageGate"),
    languageSelect: document.getElementById("languageSelect"),
    modeBadge: document.getElementById("modeBadge"),
    connectionNotice: document.getElementById("connectionNotice"),
    pauseButton: document.getElementById("pauseButton"),
    screenTitle: document.getElementById("screenTitle"),
    statusLabel: document.getElementById("statusLabel"),
    protocolBadge: document.getElementById("protocolBadge"),
    hudPanel: document.getElementById("hudPanel"),
    hudHealth: document.getElementById("hudHealth"),
    hudHealthMeter: document.getElementById("hudHealthMeter"),
    hudLevel: document.getElementById("hudLevel"),
    hudLevelMeter: document.getElementById("hudLevelMeter"),
    hudKills: document.getElementById("hudKills"),
    hudKillsMeter: document.getElementById("hudKillsMeter"),
    hudRank: document.getElementById("hudRank"),
    hudPlayers: document.getElementById("hudPlayers"),
    hudTimer: document.getElementById("hudTimer"),
    hudMap: document.getElementById("hudMap"),
    hudState: document.getElementById("hudState"),
    resultKills: document.getElementById("resultKills"),
    resultLevel: document.getElementById("resultLevel"),
    resultTime: document.getElementById("resultTime"),
    resultRank: document.getElementById("resultRank"),
    pauseKills: document.getElementById("pauseKills"),
    pauseLevel: document.getElementById("pauseLevel"),
    pauseTime: document.getElementById("pauseTime"),
    pauseMap: document.getElementById("pauseMap"),
    menuScreen: document.getElementById("menuScreen"),
    menuNavHome: document.getElementById("menuNavHome"),
    menuNavLobby: document.getElementById("menuNavLobby"),
    menuHomePane: document.getElementById("menuHomePane"),
    menuLobbyPane: document.getElementById("menuLobbyPane"),
    upgradeScreen: document.getElementById("upgradeScreen"),
    pauseScreen: document.getElementById("pauseScreen"),
    gameOverScreen: document.getElementById("gameOverScreen"),
    bottomOverlay: document.getElementById("bottomOverlay"),
    touchHelp: document.getElementById("touchHelp"),
    touchControls: document.getElementById("touchControls"),
    weaponGrid: document.getElementById("weaponGrid"),
    upgradeGrid: document.getElementById("upgradeGrid"),
    serverUrlInput: document.getElementById("serverUrlInput"),
    roomNameInput: document.getElementById("roomNameInput"),
    lobbyDetails: document.getElementById("lobbyDetails"),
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
    openLobbyButton: document.getElementById("openLobbyButton"),
    backToHomePaneButton: document.getElementById("backToHomePaneButton"),
    resumeButton: document.getElementById("resumeButton"),
    pauseRestartButton: document.getElementById("pauseRestartButton"),
    backButton: document.getElementById("backButton"),
    playAgainButton: document.getElementById("playAgainButton"),
    gameOverBackButton: document.getElementById("gameOverBackButton"),
    joystickZone: document.getElementById("joystickZone"),
    joystickStick: document.getElementById("joystickStick"),
    aimZone: document.getElementById("aimZone"),
    aimReticle: document.getElementById("aimReticle"),
};

elements.serverUrlInput.value = defaultServerUrl;

const coarsePointerQuery = window.matchMedia("(pointer: coarse)");
const isMobileDevice = coarsePointerQuery.matches;
const deviceMemory = Number(navigator.deviceMemory || 4);
const hardwareConcurrency = Number(navigator.hardwareConcurrency || 4);
const lowPerformanceMobile = isMobileDevice && (deviceMemory <= 4 || hardwareConcurrency <= 6);
const languageStorageKey = "android-arena-language";

const session = new NetworkSession();
const engine = new GameEngine(session, { isMobile: isMobileDevice, isLowPerformance: lowPerformanceMobile });
const ui = new GameUI(elements);
const renderer = new Renderer(elements.canvas, { isMobile: isMobileDevice, isLowPerformance: lowPerformanceMobile });
const input = new InputController(elements, { isMobile: isMobileDevice });

const languageChoiceButtons = [...document.querySelectorAll("[data-language-choice]")];

const browserLanguage = (navigator.language || "zh").slice(0, 2);
const savedLanguage = window.localStorage.getItem(languageStorageKey) || "";
const initialLanguage = Object.prototype.hasOwnProperty.call(translations, savedLanguage)
    ? savedLanguage
    : Object.prototype.hasOwnProperty.call(translations, browserLanguage)
        ? browserLanguage
        : "zh";

function applyLanguage(lang, persist = false) {
    ui.setLanguage(lang);
    engine.setLanguage(lang);
    elements.languageSelect.value = lang;
    if (persist) {
        window.localStorage.setItem(languageStorageKey, lang);
    }
}

function syncModeBadge() {
    ui.setModeBadge(engine.mode === "online" ? "modeOnlineGame" : "modeOfflineGame");
}

function setConnectionNotice(messageKey) {
    ui.setConnectionNotice(messageKey);
}

applyLanguage(initialLanguage, Boolean(savedLanguage));
ui.setLanguageGateVisible(!savedLanguage);
syncModeBadge();
setConnectionNotice("connectionIdle");

for (const button of languageChoiceButtons) {
    button.addEventListener("click", () => {
        const nextLanguage = button.dataset.languageChoice || "zh";
        applyLanguage(nextLanguage, true);
        ui.setLanguageGateVisible(false);
        rerenderWeaponCards();
        ui.updateHud(engine.getHudViewModel());
    });
}

document.body.classList.toggle("is-mobile-device", coarsePointerQuery.matches);
if (typeof coarsePointerQuery.addEventListener === "function") {
    coarsePointerQuery.addEventListener("change", (event) => {
        document.body.classList.toggle("is-mobile-device", event.matches);
    });
}

function syncLobbyDetailsMode() {
    if (!elements.lobbyDetails) {
        return;
    }
    elements.lobbyDetails.open = true;
}

syncLobbyDetailsMode();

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

const combatChromeRevealTargets = [
    elements.canvas,
    elements.joystickZone,
    elements.aimZone,
    elements.pauseButton,
];

function revealCombatChrome() {
    ui.revealCombatChrome();
}

for (const target of combatChromeRevealTargets) {
    target?.addEventListener("pointerdown", revealCombatChrome);
}

elements.joystickZone?.addEventListener("pointermove", revealCombatChrome);
elements.aimZone?.addEventListener("pointermove", revealCombatChrome);
window.addEventListener("keydown", revealCombatChrome);

let leaderboardEntries = [];
let historyEntries = [];
let currentMenuPane = "home";
let pendingRoomAction = "";

function setMenuPane(pane) {
    currentMenuPane = pane;
    elements.menuHomePane.classList.toggle("hidden", pane !== "home");
    elements.menuLobbyPane.classList.toggle("hidden", pane !== "lobby");
    elements.menuNavHome.classList.toggle("active", pane === "home");
    elements.menuNavLobby.classList.toggle("active", pane === "lobby");
}

setMenuPane("home");

function currentServerUrl() {
    return defaultServerUrl;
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
        pendingRoomAction = "join";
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
            pendingRoomAction = "start";
            session.startMatchRequest(currentRoom.mapId, engine.selectedWeapon);
        },
        onLeave: () => {
            session.leaveRoom();
            pendingRoomAction = "";
            setConnectionNotice("serverConnected");
            rerenderLobbyPanels();
        },
    });
    ui.renderLeaderboard(leaderboardEntries);
    ui.renderHistory(historyEntries);
}

async function ensureOnlineLobby() {
    setConnectionNotice("serverConnecting");
    const success = await engine.enterOnlineLobby(currentServerUrl());
    if (!success) {
        syncModeBadge();
        setConnectionNotice("serverDisconnected");
        return false;
    }
    setMenuPane("lobby");
    syncLobbyDetailsMode();
    session.requestRoomList();
    await Promise.all([refreshLeaderboard(), refreshHistory()]);
    rerenderLobbyPanels();
    syncModeBadge();
    setConnectionNotice("serverConnected");
    return true;
}

session.on("status", (status) => {
    if (status === "connecting") {
        setConnectionNotice("serverConnecting");
    } else if (status === "online") {
        setConnectionNotice("serverConnected");
    } else if (engine.mode === "online") {
        setConnectionNotice("serverDisconnected");
    } else {
        setConnectionNotice("connectionIdle");
    }
});

session.on("match_found", () => {
    if (pendingRoomAction === "create") {
        setConnectionNotice("roomCreated");
    } else if (pendingRoomAction === "join") {
        setConnectionNotice("roomEntered");
    }
    pendingRoomAction = "";
});

session.on("snapshot", () => {
    if (pendingRoomAction === "start") {
        setConnectionNotice("roomStarting");
        pendingRoomAction = "";
    }
});

session.on("error", () => {
    setConnectionNotice("serverDisconnected");
});

session.on("room_list", () => {
    rerenderLobbyPanels();
});

session.on("player_stats", async () => {
    await Promise.all([refreshLeaderboard(), refreshHistory()]);
    rerenderLobbyPanels();
});

rerenderLobbyPanels();

let lastFrame = performance.now();
let lastProcessedFrameAt = lastFrame;

function frame(now) {
    const minFrameInterval = lowPerformanceMobile ? 1000 / 45 : 0;
    if (minFrameInterval && now - lastProcessedFrameAt < minFrameInterval) {
        window.requestAnimationFrame(frame);
        return;
    }

    const dt = Math.min((now - lastFrame) / 1000, lowPerformanceMobile ? 0.045 : 0.033);
    lastFrame = now;
    lastProcessedFrameAt = now;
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
    syncModeBadge();
    renderer.render(engine.getRenderState());
    window.requestAnimationFrame(frame);
}

window.requestAnimationFrame(frame);

elements.languageSelect.addEventListener("change", (event) => {
    applyLanguage(event.target.value, true);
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
    setMenuPane("home");
    syncModeBadge();
    setConnectionNotice("connectionIdle");
    ui.showScreen(engine.screenState);
});

elements.pauseRestartButton.addEventListener("click", () => {
    if (engine.mode === "online") {
        engine.startOnline(currentServerUrl()).then(() => {
            ui.showScreen(engine.screenState);
        });
        return;
    }
    engine.startOffline();
    ui.showScreen(engine.screenState);
});

elements.gameOverBackButton.addEventListener("click", () => {
    engine.returnToMenu();
    setMenuPane("home");
    syncModeBadge();
    setConnectionNotice("connectionIdle");
    ui.showScreen(engine.screenState);
});

elements.playAgainButton.addEventListener("click", () => {
    if (engine.mode === "online") {
        engine.startOnline(defaultServerUrl).then(() => {
            ui.showScreen(engine.screenState);
        });
        return;
    }
    engine.startOffline();
    ui.showScreen(engine.screenState);
});

elements.connectButton.addEventListener("click", async () => {
    const success = await ensureOnlineLobby();
    syncModeBadge();
    ui.updateHeader(success ? "statusOnline" : "statusOffline");
});

elements.openLobbyButton.addEventListener("click", () => {
    setMenuPane("lobby");
});

elements.backToHomePaneButton.addEventListener("click", () => {
    setMenuPane("home");
});

elements.menuNavHome.addEventListener("click", () => {
    setMenuPane("home");
});

elements.menuNavLobby.addEventListener("click", () => {
    setMenuPane("lobby");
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
    pendingRoomAction = "create";
    session.createRoom(elements.roomNameInput.value.trim(), engine.selectedMap, engine.selectedWeapon);
});

elements.startOfflineButton.addEventListener("click", () => {
    engine.startOffline();
    syncModeBadge();
    setConnectionNotice("connectionIdle");
    ui.showScreen(engine.screenState);
});

elements.startOnlineButton.addEventListener("click", async () => {
    await ensureOnlineLobby();
    syncModeBadge();
    ui.showScreen(engine.screenState);
});

