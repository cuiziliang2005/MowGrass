import {
    designHeight,
    designWidth,
    mapCatalog,
    matchRules,
    screenStates,
    weaponDefinitions,
} from "./config.js";
import { clampInsideWorld, getMapById, pickRandomMap, resolveObstacleCollision } from "./maps.js";
import { translate } from "./translations.js";

function randomBetween(min, max) {
    return min + Math.random() * (max - min);
}

function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function normalize(x, y) {
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length };
}

function formatTimer(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remaining = Math.floor(seconds % 60);
    return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

function createWeaponState(selectedWeapon) {
    return {
        gun: { level: selectedWeapon === "gun" ? 1 : 0, ultimate: false, cooldown: 0.14 },
        poison: { level: selectedWeapon === "poison" ? 1 : 0, ultimate: false, cooldown: 0, activeTimer: 0 },
        sword: { level: selectedWeapon === "sword" ? 1 : 0, ultimate: false },
    };
}

function createPlayer(selectedWeapon) {
    return {
        id: "local-player",
        x: designWidth / 2,
        y: designHeight / 2,
        radius: 28,
        moveSpeed: matchRules.baseMoveSpeed,
        health: matchRules.baseHealth,
        maxHealth: matchRules.baseHealth,
        level: 1,
        exp: 0,
        expToNext: 12,
        kills: 0,
        rank: 1,
        streak: 0,
        streakTimer: 0,
        buffTimer: 0,
        alive: true,
        primaryWeapon: selectedWeapon,
        weapons: createWeaponState(selectedWeapon),
        fireTimer: 0,
    };
}

export class GameEngine {
    constructor(session, options = {}) {
        this.session = session;
        const isLowPerformance = Boolean(options.isLowPerformance);
        this.deviceProfile = {
            isMobile: Boolean(options.isMobile),
            lowPerformance: isLowPerformance,
            maxOfflineMobs: options.isMobile ? (isLowPerformance ? 12 : 18) : 28,
            maxProjectiles: options.isMobile ? (isLowPerformance ? 16 : 22) : 40,
            initialOfflineMobs: options.isMobile ? (isLowPerformance ? 8 : 12) : 12,
            offlineSpawnChance: isLowPerformance ? 0.03 : 0.05,
            fogRadius: isLowPerformance ? 180 : 240,
        };
        this.language = "zh";
        this.serverUrl = "";
        this.screenState = screenStates.menu;
        this.connectionStatus = "statusOffline";
        this.selectedWeapon = "gun";
        this.selectedMap = mapCatalog[0].id;
        this.currentMap = getMapById(this.selectedMap);
        this.mode = "offline";
        this.networkPlayerId = null;
        this.pendingSkillTrigger = false;
        this.player = createPlayer(this.selectedWeapon);
        this.remotePlayers = [];
        this.mobs = [];
        this.projectiles = [];
        this.pickups = [];
        this.banner = "";
        this.playersAlive = 1;
        this.maxPlayers = matchRules.maxPlayers;
        this.elapsedSeconds = 0;
        this.upgradeChoices = [];
        this.roomInfo = null;
        this.sequenceAccumulator = 0;
        this.lastSnapshotAt = 0;
        this.attachSession();
    }

    attachSession() {
        this.session.on("status", (status) => {
            if (status === "connecting") {
                this.connectionStatus = "statusConnecting";
                return;
            }
            if (status === "online") {
                this.connectionStatus = this.mode === "online" ? "statusMatchmaking" : "statusOnline";
                return;
            }
            this.connectionStatus = "statusOffline";
        });
        this.session.on("auth", (payload) => {
            this.networkPlayerId = payload?.playerId || null;
        });
        this.session.on("room_list", (payload) => {
            if (payload?.rooms?.length && this.mode === "online" && this.screenState === screenStates.matchmaking) {
                this.banner = payload.rooms[0].status === "running" ? "Match in progress" : "Lobby synced";
            }
        });
        this.session.on("match_found", (payload) => {
            if (payload?.roomName) {
                this.banner = payload.roomName;
            }
            if (this.mode === "online" && this.screenState === screenStates.menu) {
                this.screenState = screenStates.matchmaking;
            }
        });
        this.session.on("snapshot", (roomState) => {
            this.roomInfo = roomState;
            this.applyRoomState(roomState);
        });
        this.session.on("game_end", (payload) => {
            if (payload?.banner) {
                this.banner = payload.banner;
            }
            this.connectionStatus = "statusEnded";
            this.screenState = screenStates.gameOver;
        });
        this.session.on("player_action", (payload) => {
            if (payload?.banner) {
                this.banner = payload.banner;
            }
        });
    }

    setLanguage(lang) {
        this.language = lang;
    }

    selectWeapon(weaponId) {
        this.selectedWeapon = weaponId;
        this.player.primaryWeapon = weaponId;
    }

    setServerUrl(url) {
        this.serverUrl = url;
    }

    async connect(url) {
        this.setServerUrl(url);
        return this.session.connect(url);
    }

    async startOnline(url) {
        const connected = await this.enterOnlineLobby(url);
        if (connected) {
            this.connectionStatus = "statusMatchmaking";
            this.session.startMatchRequest(this.selectedMap, this.selectedWeapon);
        }
        return connected;
    }

    async enterOnlineLobby(url) {
        const connected = await this.connect(url);
        this.mode = connected ? "online" : "offline";
        if (connected) {
            this.player = createPlayer(this.selectedWeapon);
            this.currentMap = getMapById(this.selectedMap);
            this.remotePlayers = [];
            this.mobs = [];
            this.projectiles = [];
            this.pickups = [];
            this.roomInfo = null;
            this.elapsedSeconds = 0;
            this.screenState = screenStates.matchmaking;
            this.connectionStatus = "statusOnline";
            this.banner = "";
            this.pendingSkillTrigger = false;
            return true;
        }
        this.beginRound(false);
        return connected;
    }

    startOffline() {
        this.mode = "offline";
        this.beginRound(false);
    }

    beginRound(isOnline) {
        this.currentMap = pickRandomMap();
        this.selectedMap = this.currentMap.id;
        this.player = createPlayer(this.selectedWeapon);
        this.remotePlayers = [];
        this.mobs = [];
        this.projectiles = [];
        this.pickups = [];
        this.elapsedSeconds = 0;
        this.banner = "";
        this.playersAlive = isOnline ? 1 : matchRules.minPlayers;
        this.screenState = screenStates.playing;
        this.connectionStatus = isOnline ? "statusMatch" : "statusOffline";
        this.spawnInitialMobs();
    }

    spawnInitialMobs() {
        const baseCount = this.mode === "online" ? 4 : this.deviceProfile.initialOfflineMobs;
        for (let index = 0; index < baseCount; index += 1) {
            this.spawnMob();
        }
    }

    spawnMob() {
        const angle = Math.random() * Math.PI * 2;
        const radius = randomBetween(280, 700);
        const levelScale = 1 + Math.floor(this.elapsedSeconds / 40);
        const mob = {
            x: this.player.x + Math.cos(angle) * radius,
            y: this.player.y + Math.sin(angle) * radius,
            radius: 20 + levelScale * 2,
            health: 24 + levelScale * 10,
            maxHealth: 24 + levelScale * 10,
            speed: 90 + levelScale * 8,
            damage: 8 + levelScale * 2,
        };
        clampInsideWorld(mob, this.currentMap);
        this.mobs.push(mob);
    }

    update(dt, inputState) {
        if (inputState.pausePressed) {
            this.togglePause();
        }

        if (this.mode === "online") {
            if (inputState.skillPressed) {
                this.pendingSkillTrigger = true;
            }

            if (this.screenState === screenStates.paused || this.screenState === screenStates.menu || this.screenState === screenStates.gameOver) {
                return;
            }

            if (this.session.status === "online") {
                this.sequenceAccumulator += dt;
                if (this.pendingSkillTrigger || this.sequenceAccumulator >= 1 / 20) {
                    this.sequenceAccumulator = 0;
                    this.session.sendInput(inputState, this.player, { skill: this.pendingSkillTrigger });
                    this.pendingSkillTrigger = false;
                }
            }

            return;
        }

        if (this.screenState === screenStates.paused || this.screenState === screenStates.menu || this.screenState === screenStates.gameOver) {
            return;
        }

        if (this.screenState === screenStates.upgrade) {
            return;
        }

        this.elapsedSeconds += dt;
        this.player.fireTimer -= dt;
        this.player.weapons.poison.cooldown = Math.max(0, this.player.weapons.poison.cooldown - dt);
        this.player.weapons.poison.activeTimer = Math.max(0, this.player.weapons.poison.activeTimer - dt);
        this.player.streakTimer = Math.max(0, this.player.streakTimer - dt);
        this.player.buffTimer = Math.max(0, this.player.buffTimer - dt);
        if (this.player.streakTimer === 0) {
            this.player.streak = 0;
        }

        this.updateLocalMovement(dt, inputState);
        this.updateCombat(dt, inputState);
        this.updateProjectiles(dt);
        this.updateMobs(dt);
        this.updatePickups();
        this.maybeSpawnMob();

        if (this.player.health <= 0 && this.player.alive) {
            this.player.alive = false;
            this.screenState = this.mode === "online" ? screenStates.spectator : screenStates.gameOver;
            this.connectionStatus = this.mode === "online" ? "statusSpectator" : "statusOffline";
        }

        if (this.elapsedSeconds >= matchRules.maxDurationSeconds) {
            this.finishRound();
        }
    }

    updateLocalMovement(dt, inputState) {
        const direction = normalize(inputState.moveX, inputState.moveY);
        const hasInput = Math.abs(inputState.moveX) > 0.05 || Math.abs(inputState.moveY) > 0.05;
        if (hasInput) {
            this.player.x += direction.x * this.player.moveSpeed * dt;
            this.player.y += direction.y * this.player.moveSpeed * dt;
            clampInsideWorld(this.player, this.currentMap);
            resolveObstacleCollision(this.player, this.currentMap);
        }
        if (inputState.skillPressed) {
            this.activateSkill();
        }
    }

    updateCombat(dt, inputState) {
        if (this.player.weapons.poison.level > 0) {
            const poisonRadius = 70 + this.player.weapons.poison.level * 24;
            const activeMultiplier = this.player.weapons.poison.activeTimer > 0 ? 2 : 1;
            for (const mob of this.mobs) {
                if (distance(this.player, mob) <= poisonRadius) {
                    mob.health -= dt * 10 * this.player.weapons.poison.level * activeMultiplier;
                }
            }
        }

        if (this.player.weapons.sword.level > 0) {
            for (const blade of this.getOrbitBlades()) {
                for (const mob of this.mobs) {
                    if (distance(blade, mob) <= blade.radius + mob.radius) {
                        mob.health -= dt * 35 * this.player.weapons.sword.level;
                    }
                }
            }
        }

        if (!inputState.firing || this.player.fireTimer > 0 || this.player.weapons.gun.level <= 0) {
            return;
        }

        const count = Math.min(1 + this.player.weapons.gun.level, 5);
        const baseDirection = this.resolveAimDirection(inputState);
        const spread = count === 1 ? 0 : 0.36;
        for (let index = 0; index < count; index += 1) {
            if (this.projectiles.length >= this.deviceProfile.maxProjectiles) {
                break;
            }
            const offset = count === 1 ? 0 : ((index / (count - 1)) - 0.5) * spread;
            const angle = Math.atan2(baseDirection.y, baseDirection.x) + offset;
            this.projectiles.push({
                x: this.player.x,
                y: this.player.y,
                radius: 7,
                velocityX: Math.cos(angle) * 720,
                velocityY: Math.sin(angle) * 720,
                life: 1.2,
                damage: 16 + this.player.weapons.gun.level * 6,
            });
        }
        this.player.fireTimer = Math.max(0.08, 0.26 - this.player.weapons.gun.level * 0.018);
    }

    updateProjectiles(dt) {
        for (const projectile of this.projectiles) {
            projectile.x += projectile.velocityX * dt;
            projectile.y += projectile.velocityY * dt;
            projectile.life -= dt;
            for (const mob of this.mobs) {
                if (projectile.life > 0 && distance(projectile, mob) <= projectile.radius + mob.radius) {
                    mob.health -= projectile.damage;
                    projectile.life = 0;
                }
            }
        }
        this.projectiles = this.projectiles.filter((projectile) => projectile.life > 0);
    }

    updateMobs(dt) {
        const nextMobs = [];
        for (const mob of this.mobs) {
            const direction = normalize(this.player.x - mob.x, this.player.y - mob.y);
            mob.x += direction.x * mob.speed * dt;
            mob.y += direction.y * mob.speed * dt;
            clampInsideWorld(mob, this.currentMap);
            resolveObstacleCollision(mob, this.currentMap);

            if (distance(mob, this.player) <= this.player.radius + mob.radius) {
                this.player.health -= mob.damage * dt;
            }

            if (mob.health <= 0) {
                this.registerKill(mob);
            } else {
                nextMobs.push(mob);
            }
        }
        this.mobs = nextMobs;
    }

    updatePickups() {
        this.pickups = this.pickups.filter((pickup) => {
            if (distance(pickup, this.player) <= pickup.radius + this.player.radius) {
                if (pickup.type === "health") {
                    this.player.health = Math.min(this.player.maxHealth, this.player.health + 35);
                }
                return false;
            }
            return true;
        });
    }

    maybeSpawnMob() {
        const cap = this.mode === "online" ? 16 : this.deviceProfile.maxOfflineMobs;
        if (this.mobs.length >= cap) {
            return;
        }
        const chance = this.mode === "online" ? 0.02 : this.deviceProfile.offlineSpawnChance;
        if (Math.random() < chance) {
            this.spawnMob();
        }
    }

    registerKill(mob) {
        this.player.kills += 1;
        this.player.exp += 4;
        this.player.health = Math.min(this.player.maxHealth, this.player.health + matchRules.killHeal);
        this.player.buffTimer = matchRules.killBuffSeconds;
        this.player.streak += 1;
        this.player.streakTimer = 4;
        if (this.player.streak === 3) {
            this.banner = translate(this.language, "killStreak3");
        } else if (this.player.streak >= 5) {
            this.banner = translate(this.language, "killStreak5");
        }
        if (Math.random() < 0.18) {
            this.pickups.push({ x: mob.x, y: mob.y, radius: 18, type: "health" });
        }
        if (this.player.exp >= this.player.expToNext) {
            this.player.level += 1;
            this.player.exp = 0;
            this.player.expToNext = Math.floor(this.player.expToNext * 1.35);
            this.openUpgradeSelection();
        }
    }

    activateSkill() {
        if (this.mode === "online") {
            this.pendingSkillTrigger = true;
            return;
        }
        if (this.player.weapons.poison.level <= 0 || this.player.weapons.poison.cooldown > 0) {
            return;
        }
        this.player.weapons.poison.activeTimer = 3;
        this.player.weapons.poison.cooldown = 5;
    }

    resolveAimDirection(inputState) {
        if (this.deviceProfile.isMobile && (inputState.autoAimRequested || !inputState.aimActive)) {
            const target = this.findAutoAimTarget();
            if (target) {
                return normalize(target.x - this.player.x, target.y - this.player.y);
            }
        }
        return normalize(inputState.aimX, inputState.aimY);
    }

    findAutoAimTarget() {
        const liveRemotePlayers = this.remotePlayers.filter((candidate) => candidate.alive !== false);
        const candidates = [...liveRemotePlayers, ...this.mobs];
        if (!candidates.length) {
            return null;
        }

        return candidates.reduce((closest, candidate) => {
            if (!closest) {
                return candidate;
            }
            return distance(candidate, this.player) < distance(closest, this.player) ? candidate : closest;
        }, null);
    }

    findNearestMob() {
        if (!this.mobs.length) {
            return null;
        }
        return this.mobs.reduce((closest, mob) => {
            if (!closest) {
                return mob;
            }
            return distance(mob, this.player) < distance(closest, this.player) ? mob : closest;
        }, null);
    }

    openUpgradeSelection() {
        this.screenState = screenStates.upgrade;
        const pool = [
            {
                id: "health",
                title: translate(this.language, "upgradeHealth"),
                description: "+30 max HP and instant heal.",
                apply: () => {
                    this.player.maxHealth += 30;
                    this.player.health = Math.min(this.player.maxHealth, this.player.health + 30);
                },
            },
            {
                id: "damage",
                title: translate(this.language, "upgradeDamage"),
                description: "+1 gun level and shorter autofire cooldown.",
                apply: () => {
                    this.player.weapons.gun.level = Math.min(this.player.weapons.gun.level + 1, weaponDefinitions.gun.maxLevel);
                },
            },
            {
                id: "poison",
                title: translate(this.language, "upgradePoison"),
                description: "Wider poison field and stronger active pulse.",
                apply: () => {
                    this.player.weapons.poison.level = Math.min(this.player.weapons.poison.level + 1, weaponDefinitions.poison.maxLevel);
                },
            },
            {
                id: "sword",
                title: translate(this.language, "upgradeSword"),
                description: "Add one more orbit saber around the hero.",
                apply: () => {
                    this.player.weapons.sword.level = Math.min(this.player.weapons.sword.level + 1, weaponDefinitions.sword.maxLevel);
                },
            },
            {
                id: "mobility",
                title: translate(this.language, "upgradeMobility"),
                description: "+10% move speed.",
                apply: () => {
                    this.player.moveSpeed += 30;
                },
            },
        ];
        this.upgradeChoices = pool.sort(() => Math.random() - 0.5).slice(0, 3);
    }

    applyUpgrade(id) {
        const selected = this.upgradeChoices.find((choice) => choice.id === id);
        if (!selected) {
            return;
        }
        selected.apply();
        this.upgradeChoices = [];
        this.screenState = screenStates.playing;
    }

    togglePause() {
        if (this.screenState === screenStates.playing) {
            this.screenState = screenStates.paused;
        } else if (this.screenState === screenStates.paused) {
            this.screenState = screenStates.playing;
        }
    }

    finishRound() {
        this.screenState = screenStates.gameOver;
    }

    returnToMenu() {
        if (this.mode === "online") {
            this.session.disconnect();
            this.mode = "offline";
            this.networkPlayerId = null;
            this.roomInfo = null;
            this.remotePlayers = [];
            this.projectiles = [];
            this.pickups = [];
            this.pendingSkillTrigger = false;
        }
        this.screenState = screenStates.menu;
        this.connectionStatus = this.session.status === "online" ? "statusOnline" : "statusOffline";
    }

    applyRoomState(roomState) {
        this.playersAlive = roomState.playersAlive ?? this.playersAlive;
        this.maxPlayers = roomState.maxPlayers ?? this.maxPlayers;
        this.elapsedSeconds = Number(roomState.elapsedSeconds ?? this.elapsedSeconds);
        this.banner = roomState.banner || this.banner;
        if (roomState.mapId) {
            this.currentMap = getMapById(roomState.mapId);
        }

        const localPlayer = (roomState.players || []).find((candidate) => candidate.id === this.networkPlayerId);
        if (localPlayer) {
            this.player.id = localPlayer.id;
            this.player.x = Number(localPlayer.x ?? this.player.x);
            this.player.y = Number(localPlayer.y ?? this.player.y);
            this.player.health = Number(localPlayer.health ?? this.player.health);
            this.player.maxHealth = Number(localPlayer.maxHealth ?? this.player.maxHealth);
            this.player.kills = Number(localPlayer.kills ?? this.player.kills);
            this.player.level = Number(localPlayer.level ?? this.player.level);
            this.player.rank = Number(localPlayer.rank ?? this.player.rank);
            this.player.alive = Boolean(localPlayer.alive);
            this.player.primaryWeapon = localPlayer.weapon || this.player.primaryWeapon;
            const nextWeapons = createWeaponState(localPlayer.weapon || this.selectedWeapon);
            for (const weaponId of Object.keys(nextWeapons)) {
                nextWeapons[weaponId].level = Number(localPlayer.weaponLevels?.[weaponId] ?? 0);
                nextWeapons[weaponId].ultimate = Boolean(localPlayer.weapon === weaponId && localPlayer.ultimate);
            }
            nextWeapons.poison.activeTimer = localPlayer.poisonActive ? 1 : 0;
            this.player.weapons = nextWeapons;
        }

        this.remotePlayers = (roomState.players || []).filter((candidate) => {
            return candidate.id !== this.networkPlayerId && !candidate.isBot;
        }).map((candidate) => ({
            ...candidate,
            radius: 24,
        }));
        this.pickups = roomState.pickups || [];
        this.projectiles = roomState.projectiles || [];
        this.mobs = (roomState.mobs || []).map((mob) => ({
            ...mob,
        }));

        if (roomState.matchStatus === "running") {
            this.connectionStatus = this.player.alive ? "statusMatch" : "statusSpectator";
            this.screenState = this.player.alive ? screenStates.playing : screenStates.spectator;
        } else if (roomState.matchStatus === "ended") {
            this.connectionStatus = "statusEnded";
            this.screenState = screenStates.gameOver;
        } else {
            this.connectionStatus = "statusMatchmaking";
            this.screenState = screenStates.matchmaking;
        }

        this.lastSnapshotAt = Date.now();
    }

    getOrbitBlades() {
        const count = Math.min(
            this.player.weapons.sword.level,
            this.deviceProfile.lowPerformance ? 3 : this.player.weapons.sword.level,
        );
        const blades = [];
        for (let index = 0; index < count; index += 1) {
            const angle = this.elapsedSeconds * 3.4 + (index / Math.max(count, 1)) * Math.PI * 2;
            blades.push({
                x: this.player.x + Math.cos(angle) * 74,
                y: this.player.y + Math.sin(angle) * 74,
                radius: 18,
            });
        }
        return blades;
    }

    getHudViewModel() {
        const poisonCooldown = this.player.weapons.poison.cooldown;
        return {
            health: this.player.health,
            maxHealth: this.player.maxHealth,
            level: this.player.level,
            kills: this.player.kills,
            rank: this.player.rank,
            playersAlive: this.playersAlive,
            maxPlayers: this.maxPlayers,
            timer: formatTimer(this.elapsedSeconds),
            mapName: translate(this.language, this.currentMap.nameKey),
            statusKey: this.connectionStatus,
            poisonCooldown,
            poisonCooldownRatio: poisonCooldown > 0 ? poisonCooldown / 5 : 0,
            skillButtonText: poisonCooldown > 0 ? `${poisonCooldown.toFixed(1)}s` : translate(this.language, "skillReady"),
            fireButtonText: translate(this.language, "onlineButton"),
        };
    }

    getRenderState() {
        return {
            screenState: this.screenState,
            banner: this.banner,
            map: this.currentMap,
            player: this.player,
            remotePlayers: this.remotePlayers,
            mobs: this.mobs,
            projectiles: this.projectiles,
            pickups: this.pickups,
            orbitBlades: this.getOrbitBlades(),
            poisonRadius: this.player.weapons.poison.level > 0 ? 70 + this.player.weapons.poison.level * 24 : 0,
            poisonActive: this.player.weapons.poison.activeTimer > 0,
            fogRadius: this.deviceProfile.fogRadius,
            reducedEffects: this.deviceProfile.lowPerformance,
            roomInfo: this.roomInfo,
        };
    }
}
