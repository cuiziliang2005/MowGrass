export const designWidth = 1600;
export const designHeight = 900;
export const defaultServerUrl = "ws://124.223.53.33:11760";

export const matchRules = {
    maxPlayers: 12,
    minPlayers: 8,
    maxDurationSeconds: 8 * 60,
    killHeal: 20,
    killBuffSeconds: 5,
    reconnectWindowSeconds: 10,
    botTakeoverSeconds: 30,
    baseMoveSpeed: 320,
    baseHealth: 100,
};

export const mapCatalog = [
    {
        id: "arena",
        nameKey: "mapArena",
        worldWidth: 1500,
        worldHeight: 1500,
        fog: false,
        obstacles: [],
    },
    {
        id: "mazeGarden",
        nameKey: "mapMazeGarden",
        worldWidth: 2000,
        worldHeight: 2000,
        fog: false,
        obstacles: [
            { x: 360, y: 240, width: 220, height: 80 },
            { x: 760, y: 420, width: 120, height: 420 },
            { x: 1180, y: 800, width: 300, height: 100 },
            { x: 520, y: 1160, width: 420, height: 90 },
        ],
    },
    {
        id: "jungleRuins",
        nameKey: "mapJungleRuins",
        worldWidth: 1800,
        worldHeight: 1800,
        fog: true,
        obstacles: [
            { x: 260, y: 380, width: 140, height: 360 },
            { x: 900, y: 280, width: 260, height: 140 },
            { x: 1140, y: 920, width: 160, height: 340 },
            { x: 420, y: 1280, width: 520, height: 120 },
        ],
    },
];

export const weaponDefinitions = {
    gun: {
        id: "gun",
        labelKey: "gunName",
        descriptionKey: "gunDesc",
        color: "#ffd166",
        maxLevel: 5,
    },
    poison: {
        id: "poison",
        labelKey: "poisonName",
        descriptionKey: "poisonDesc",
        color: "#80ed99",
        maxLevel: 5,
    },
    sword: {
        id: "sword",
        labelKey: "swordName",
        descriptionKey: "swordDesc",
        color: "#72ddf7",
        maxLevel: 5,
    },
};

export const screenStates = {
    menu: "menu",
    lobby: "lobby",
    matchmaking: "matchmaking",
    playing: "playing",
    paused: "paused",
    upgrade: "upgrade",
    spectator: "spectator",
    gameOver: "gameOver",
};

export const messageTypes = {
    handshake: "handshake",
    auth: "auth",
    heartbeat: "heartbeat",
    createRoom: "create_room",
    roomList: "room_list",
    joinRoom: "join_room",
    leaveRoom: "leave_room",
    startMatch: "start_match",
    matchFound: "match_found",
    cancelMatch: "cancel_match",
    playerInput: "player_input",
    gameState: "game_state",
    gameDelta: "game_delta",
    playerAction: "player_action",
    damageEvent: "damage_event",
    playerDeath: "player_death",
    playerRespawn: "player_respawn",
    gameEnd: "game_end",
    playerStats: "player_stats",
};
