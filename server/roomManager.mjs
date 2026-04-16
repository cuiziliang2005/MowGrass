import { WebSocket } from "ws";
import { mapCatalog, matchRules, messageTypes } from "../client/src/config.js";
import { clampInsideWorld, getMapById, resolveObstacleCollision } from "../client/src/maps.js";

const roomStatuses = {
    waiting: "waiting",
    staging: "staging",
    running: "running",
    ended: "ended",
};

const tickRate = 20;
const snapshotRate = 10;

function randomBetween(min, max) {
    return min + Math.random() * (max - min);
}

function normalize(x, y) {
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length };
}

function makeId(prefix = "id") {
    return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function clampAxis(value, fallback = 0) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return fallback;
    }
    return Math.max(-1, Math.min(1, numeric));
}

function sendPacket(socket, type, data) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
        return;
    }

    socket.send(JSON.stringify({ type, data }));
}

function createBaseInput() {
    return {
        moveX: 0,
        moveY: 0,
        aimX: 1,
        aimY: 0,
        firing: false,
        skill: false,
    };
}

function listAvailableWeapons() {
    return ["gun", "poison", "sword"];
}

function createParticipantRecord(id, name, isBot = false) {
    const selectedWeapon = isBot
        ? listAvailableWeapons()[Math.floor(Math.random() * listAvailableWeapons().length)]
        : "gun";

    return {
        id,
        name,
        isBot,
        connected: isBot,
        aiControlled: false,
        role: "contender",
        selectedWeapon,
        weaponLevels: { gun: 1, poison: 0, sword: 0 },
        ultimate: false,
        x: 0,
        y: 0,
        radius: 28,
        health: matchRules.baseHealth,
        maxHealth: matchRules.baseHealth,
        alive: true,
        kills: 0,
        deaths: 0,
        level: 1,
        rank: 1,
        moveSpeed: matchRules.baseMoveSpeed,
        fireCooldown: 0,
        poisonCooldown: 0,
        poisonActiveTimer: 0,
        swordAngle: Math.random() * Math.PI * 2,
        killBuffTimer: 0,
        damageDealt: 0,
        damageTaken: 0,
        expSources: { players: 0, monsters: 0 },
        survivalSeconds: 0,
        lastInputSeq: 0,
        input: createBaseInput(),
        session: null,
        reconnectDeadlineAt: 0,
        botTakeoverAt: 0,
        eliminateAt: 0,
    };
}

function createMobRecord(id, spawn, elapsedSeconds = 0) {
    const levelScale = 1 + Math.floor(elapsedSeconds / 40);
    return {
        id,
        x: spawn.x,
        y: spawn.y,
        radius: 20 + levelScale * 2,
        health: 24 + levelScale * 10,
        maxHealth: 24 + levelScale * 10,
        speed: 90 + levelScale * 8,
        damage: 8 + levelScale * 2,
    };
}

function syncCombatProgress(participant) {
    participant.level = Math.min(5, 1 + Math.floor(participant.kills / 2));
    participant.ultimate = participant.kills >= 10;
    participant.weaponLevels = {
        gun: participant.selectedWeapon === "gun" ? participant.level : 0,
        poison: participant.selectedWeapon === "poison" ? participant.level : 0,
        sword: participant.selectedWeapon === "sword" ? participant.level : 0,
    };
}

class BattleRoom {
    constructor({ id, manager, mapId, name }) {
        this.id = id;
        this.manager = manager;
        this.mapId = mapId;
        this.name = name;
        this.maxPlayers = matchRules.maxPlayers;
        this.ownerId = null;
        this.participants = new Map();
        this.mobs = [];
        this.pickups = [];
        this.projectiles = [];
        this.banner = "";
        this.matchStatus = roomStatuses.waiting;
        this.elapsedSeconds = 0;
        this.lastSnapshotAt = 0;
        this.pendingStartAt = 0;
    }

    get map() {
        return getMapById(this.mapId);
    }

    listParticipants() {
        return [...this.participants.values()];
    }

    listHumans() {
        return this.listParticipants().filter((participant) => !participant.isBot);
    }

    listConnectedHumans() {
        return this.listHumans().filter((participant) => participant.connected);
    }

    listContenders() {
        return this.listParticipants().filter((participant) => participant.role === "contender");
    }

    listAliveContenders() {
        return this.listContenders().filter((participant) => participant.alive);
    }

    getSpawnPoint() {
        return {
            x: randomBetween(120, this.map.worldWidth - 120),
            y: randomBetween(120, this.map.worldHeight - 120),
        };
    }

    getMobSpawnPoint(anchor = null) {
        const target = anchor || this.listAliveContenders()[0] || {
            x: this.map.worldWidth / 2,
            y: this.map.worldHeight / 2,
        };
        const angle = Math.random() * Math.PI * 2;
        const radius = randomBetween(280, 700);
        const spawn = {
            x: target.x + Math.cos(angle) * radius,
            y: target.y + Math.sin(angle) * radius,
        };
        clampInsideWorld(spawn, this.map);
        return spawn;
    }

    buildSummary() {
        const spectators = this.listHumans().filter((participant) => participant.role === "spectator").length;
        const owner = this.ownerId ? this.participants.get(this.ownerId) || null : null;
        return {
            id: this.id,
            name: this.name,
            mapId: this.mapId,
            maxPlayers: this.maxPlayers,
            connectedHumans: this.listConnectedHumans().length,
            participants: this.listContenders().length,
            spectators,
            status: this.matchStatus,
            ownerId: this.ownerId,
            ownerName: owner?.name || "",
        };
    }

    sendToParticipant(participant, type, data) {
        sendPacket(participant.session?.socket, type, data);
    }

    broadcast(type, data) {
        for (const participant of this.listParticipants()) {
            this.sendToParticipant(participant, type, data);
        }
    }

    setBanner(message) {
        this.banner = message;
        this.broadcast(messageTypes.playerAction, { banner: message, roomId: this.id });
    }

    ensureOwner() {
        if (this.ownerId && this.participants.has(this.ownerId)) {
            return;
        }

        this.ownerId = this.listHumans().find((participant) => participant.role === "contender")?.id || null;
    }

    buildMatchFoundPayload() {
        return {
            roomId: this.id,
            roomName: this.name,
            mapId: this.mapId,
            status: this.matchStatus,
        };
    }

    addSession(session, weaponChoice = "gun") {
        let participant = this.participants.get(session.playerId);
        let isNewParticipant = false;

        if (!participant) {
            isNewParticipant = true;
            participant = createParticipantRecord(session.playerId, session.name, false);
            participant.role = "contender";
            participant.alive = true;
            participant.health = participant.maxHealth;
            this.participants.set(participant.id, participant);
        }

        participant.session = session;
        participant.connected = true;
        participant.aiControlled = false;
        participant.reconnectDeadlineAt = 0;
        participant.botTakeoverAt = 0;
        participant.eliminateAt = 0;
        if (weaponChoice) {
            this.applyWeaponChoice(participant, weaponChoice);
        }

        if (this.matchStatus === roomStatuses.running && isNewParticipant) {
            this.resetParticipant(participant);
            this.setBanner(`${participant.name} joined the room`);
        }

        session.currentRoomId = this.id;
        this.ensureOwner();
        this.sendToParticipant(participant, messageTypes.matchFound, this.buildMatchFoundPayload());
        return participant;
    }

    removeParticipant(playerId) {
        this.participants.delete(playerId);
        if (this.ownerId === playerId) {
            this.ownerId = null;
            this.ensureOwner();
        }
    }

    disconnectSession(session) {
        const participant = this.participants.get(session.playerId);
        if (!participant) {
            return false;
        }

        participant.session = null;
        participant.connected = false;
        if (this.matchStatus === roomStatuses.running && participant.role === "contender" && participant.alive) {
            const now = Date.now();
            participant.input = createBaseInput();
            participant.reconnectDeadlineAt = now + matchRules.reconnectWindowSeconds * 1000;
            participant.botTakeoverAt = now + matchRules.botTakeoverSeconds * 1000;
            participant.eliminateAt = participant.botTakeoverAt + matchRules.reconnectWindowSeconds * 1000;
            this.setBanner(`${participant.name} disconnected`);
            return true;
        }

        this.removeParticipant(session.playerId);
        return true;
    }

    resetParticipant(participant) {
        const spawn = this.getSpawnPoint();
        participant.x = spawn.x;
        participant.y = spawn.y;
        participant.health = participant.maxHealth;
        participant.alive = true;
        participant.role = "contender";
        participant.kills = 0;
        participant.deaths = 0;
        participant.level = 1;
        participant.rank = 1;
        participant.fireCooldown = 0;
        participant.poisonCooldown = 0;
        participant.poisonActiveTimer = 0;
        participant.killBuffTimer = 0;
        participant.damageDealt = 0;
        participant.damageTaken = 0;
        participant.expSources = { players: 0, monsters: 0 };
        participant.survivalSeconds = 0;
        participant.input = createBaseInput();
        participant.aiControlled = false;
        participant.reconnectDeadlineAt = 0;
        participant.botTakeoverAt = 0;
        participant.eliminateAt = 0;
        syncCombatProgress(participant);
    }

    fillBotsToMinimum() {
        while (this.listContenders().length < matchRules.minPlayers) {
            const botId = makeId("bot");
            const bot = createParticipantRecord(botId, `BOT ${this.listParticipants().length + 1}`, true);
            syncCombatProgress(bot);
            this.participants.set(botId, bot);
        }
    }

    prepareForLobby() {
        this.pendingStartAt = 0;
        this.elapsedSeconds = 0;
        this.banner = "";
        this.mobs = [];
        this.pickups = [];
        this.projectiles = [];
        this.matchStatus = roomStatuses.waiting;

        for (const participant of this.listParticipants()) {
            if (participant.isBot) {
                this.participants.delete(participant.id);
                continue;
            }

            if (!participant.connected) {
                this.participants.delete(participant.id);
                continue;
            }

            participant.role = "contender";
            participant.alive = true;
            participant.health = participant.maxHealth;
            participant.input = createBaseInput();
            participant.aiControlled = false;
            participant.reconnectDeadlineAt = 0;
            participant.botTakeoverAt = 0;
            participant.eliminateAt = 0;
            participant.fireCooldown = 0;
            participant.poisonCooldown = 0;
            participant.poisonActiveTimer = 0;
            participant.killBuffTimer = 0;
        }

        this.ensureOwner();
    }

    spawnMob(anchor = null) {
        const mobId = makeId("mob");
        const spawn = this.getMobSpawnPoint(anchor);
        this.mobs.push(createMobRecord(mobId, spawn, this.elapsedSeconds));
    }

    spawnInitialMobs() {
        const aliveContenders = this.listAliveContenders();
        const baseCount = Math.min(12, Math.max(6, aliveContenders.length * 4));
        for (let index = 0; index < baseCount; index += 1) {
            const anchor = aliveContenders.length > 0
                ? aliveContenders[index % aliveContenders.length]
                : null;
            this.spawnMob(anchor);
        }
    }

    applyWeaponChoice(participant, weapon) {
        if (!listAvailableWeapons().includes(weapon)) {
            return;
        }

        participant.selectedWeapon = weapon;
        syncCombatProgress(participant);
    }

    startMatch({ selectedMap, requestedBy }) {
        if (!this.participants.has(requestedBy)) {
            return false;
        }

        if (this.ownerId && requestedBy !== this.ownerId) {
            return false;
        }

        if (mapCatalog.some((candidate) => candidate.id === selectedMap)) {
            this.mapId = selectedMap;
        }

        if (this.matchStatus === roomStatuses.ended) {
            this.prepareForLobby();
        }

        if (this.matchStatus === roomStatuses.running) {
            return true;
        }

        this.pendingStartAt = this.pendingStartAt || (Date.now() + 1500);
        this.matchStatus = roomStatuses.staging;
        this.setBanner("Match starting");
        return true;
    }

    launchMatch() {
        this.pendingStartAt = 0;

        this.mobs = [];
        this.pickups = [];
        this.projectiles = [];
        this.elapsedSeconds = 0;
        this.matchStatus = roomStatuses.running;

        for (const participant of this.listParticipants()) {
            if (participant.isBot) {
                this.participants.delete(participant.id);
            }
        }

        for (const participant of this.listParticipants()) {
            if (participant.role === "spectator" && !participant.connected) {
                this.participants.delete(participant.id);
            }
        }

        for (const participant of this.listContenders()) {
            this.resetParticipant(participant);
        }

        this.spawnInitialMobs();

        this.manager.sendRoomList();
        this.setBanner("Match started");
        return true;
    }

    finishMatch() {
        this.matchStatus = roomStatuses.ended;
        const winner = this.listAliveContenders()[0]
            || this.listContenders().sort((left, right) => right.kills - left.kills)[0]
            || null;
        this.banner = winner ? `${winner.name} wins` : "Match ended";
        this.manager.sendRoomList();
        const leaderboard = this.listContenders().sort((left, right) => {
            if (left.rank !== right.rank) {
                return left.rank - right.rank;
            }
            return right.kills - left.kills;
        }).map((participant) => ({
            id: participant.id,
            name: participant.name,
            kills: participant.kills,
            rank: participant.rank,
            alive: participant.alive,
            damageDealt: Math.round(participant.damageDealt),
            damageTaken: Math.round(participant.damageTaken),
        }));
        this.manager.recordMatchResult(this, leaderboard);
        this.broadcast(messageTypes.gameEnd, {
            roomId: this.id,
            banner: this.banner,
            winnerId: winner?.id || null,
        });
        this.broadcast(messageTypes.playerStats, {
            roomId: this.id,
            leaderboard,
        });
    }

    updateRanks() {
        const aliveCount = this.listAliveContenders().length;
        const ordered = this.listContenders().sort((left, right) => {
            if (left.alive !== right.alive) {
                return left.alive ? -1 : 1;
            }
            if (left.kills !== right.kills) {
                return right.kills - left.kills;
            }
            return right.health - left.health;
        });

        ordered.forEach((participant, index) => {
            participant.rank = participant.alive ? Math.max(1, aliveCount - participant.kills) : index + 1;
        });
    }

    dropHealthPickup(x, y) {
        this.pickups.push({
            id: makeId("pickup"),
            x,
            y,
            radius: 16,
            type: "health",
        });
    }

    registerKill(killer, victim) {
        if (killer && killer.id !== victim.id) {
            killer.kills += 1;
            killer.health = Math.min(killer.maxHealth, killer.health + matchRules.killHeal);
            killer.killBuffTimer = matchRules.killBuffSeconds;
            killer.expSources.players += 10;
            syncCombatProgress(killer);
            if (killer.kills === 3) {
                this.banner = `${killer.name} triple kill`;
            } else if (killer.kills >= 5) {
                this.banner = `${killer.name} kill streak`;
            }
        } else {
            this.banner = `${victim.name} was eliminated`;
        }

        victim.alive = false;
        victim.health = 0;
        victim.deaths += 1;
        victim.role = "spectator";
        victim.aiControlled = false;
        this.dropHealthPickup(victim.x, victim.y);
        this.broadcast(messageTypes.playerDeath, {
            roomId: this.id,
            killerId: killer?.id || null,
            victimId: victim.id,
            banner: this.banner,
        });
    }

    damageParticipant(target, damage, source) {
        if (!target || !target.alive) {
            return;
        }

        const effectiveDamage = damage * (source?.killBuffTimer > 0 ? 1.25 : 1);
        target.health = Math.max(0, target.health - effectiveDamage);
        target.damageTaken += effectiveDamage;
        if (source) {
            source.damageDealt += effectiveDamage;
        }
        if (target.health <= 0) {
            this.registerKill(source, target);
        }
    }

    registerMobKill(killer, mob) {
        if (!killer || !mob) {
            return;
        }

        killer.kills += 1;
        killer.health = Math.min(killer.maxHealth, killer.health + matchRules.killHeal);
        killer.killBuffTimer = matchRules.killBuffSeconds;
        killer.expSources.monsters += 4;
        syncCombatProgress(killer);
        if (Math.random() < 0.18) {
            this.dropHealthPickup(mob.x, mob.y);
        }
    }

    damageMob(mob, damage, source) {
        if (!mob || mob.health <= 0) {
            return;
        }

        const effectiveDamage = damage * (source?.killBuffTimer > 0 ? 1.25 : 1);
        mob.health = Math.max(0, mob.health - effectiveDamage);
        if (mob.health <= 0) {
            this.registerMobKill(source, mob);
        }
    }

    moveParticipant(participant, dt) {
        if (!participant.alive) {
            return;
        }

        const direction = normalize(participant.input.moveX, participant.input.moveY);
        const hasMovement = Math.abs(participant.input.moveX) > 0.05 || Math.abs(participant.input.moveY) > 0.05;
        if (!hasMovement) {
            return;
        }

        participant.x += direction.x * participant.moveSpeed * dt;
        participant.y += direction.y * participant.moveSpeed * dt;
        clampInsideWorld(participant, this.map);
        resolveObstacleCollision(participant, this.map);
    }

    maybeActivatePoison(participant) {
        if (participant.selectedWeapon !== "poison" || participant.poisonCooldown > 0 || !participant.alive) {
            return;
        }
        if (!participant.input.skill) {
            return;
        }

        participant.poisonActiveTimer = 3;
        participant.poisonCooldown = 5;
        this.banner = `${participant.name} released poison`;
    }

    processPoisonAndSword(participant, dt) {
        if (!participant.alive) {
            return;
        }

        const others = this.listAliveContenders().filter((candidate) => candidate.id !== participant.id);
        if (participant.selectedWeapon === "poison") {
            const radius = 70 + participant.weaponLevels.poison * 24;
            const multiplier = participant.poisonActiveTimer > 0 ? 2 : 1;
            for (const other of others) {
                const distance = Math.hypot(participant.x - other.x, participant.y - other.y);
                if (distance <= radius) {
                    this.damageParticipant(other, dt * 8 * participant.weaponLevels.poison * multiplier, participant);
                }
            }
            for (const mob of this.mobs) {
                const distance = Math.hypot(participant.x - mob.x, participant.y - mob.y);
                if (distance <= radius) {
                    this.damageMob(mob, dt * 10 * participant.weaponLevels.poison * multiplier, participant);
                }
            }
        }

        if (participant.selectedWeapon === "sword") {
            const swordCount = Math.max(1, participant.weaponLevels.sword);
            for (let index = 0; index < swordCount; index += 1) {
                const angle = participant.swordAngle + (index / swordCount) * Math.PI * 2;
                const bladeX = participant.x + Math.cos(angle) * 72;
                const bladeY = participant.y + Math.sin(angle) * 72;
                for (const other of others) {
                    const distance = Math.hypot(bladeX - other.x, bladeY - other.y);
                    if (distance <= 38) {
                        this.damageParticipant(other, dt * 26 * participant.weaponLevels.sword, participant);
                    }
                }
                for (const mob of this.mobs) {
                    const distance = Math.hypot(bladeX - mob.x, bladeY - mob.y);
                    if (distance <= 38) {
                        this.damageMob(mob, dt * 35 * participant.weaponLevels.sword, participant);
                    }
                }
            }
        }
    }

    createProjectile(participant, angle) {
        this.projectiles.push({
            id: makeId("projectile"),
            ownerId: participant.id,
            x: participant.x,
            y: participant.y,
            radius: 6,
            velocityX: Math.cos(angle) * 760,
            velocityY: Math.sin(angle) * 760,
            life: 1.1,
            damage: 18 + participant.weaponLevels.gun * 6,
        });
    }

    processFiring(participant) {
        if (participant.selectedWeapon !== "gun" || participant.fireCooldown > 0 || !participant.input.firing || !participant.alive) {
            return;
        }

        const spreadCount = Math.min(1 + participant.weaponLevels.gun, 5);
        const aim = normalize(participant.input.aimX, participant.input.aimY);
        const baseAngle = Math.atan2(aim.y, aim.x);
        const spread = spreadCount === 1 ? 0 : 0.34;
        for (let index = 0; index < spreadCount; index += 1) {
            const offset = spreadCount === 1 ? 0 : ((index / (spreadCount - 1)) - 0.5) * spread;
            this.createProjectile(participant, baseAngle + offset);
        }

        participant.fireCooldown = Math.max(0.09, 0.28 - participant.weaponLevels.gun * 0.02);
    }

    updateProjectiles(dt) {
        const participants = this.listContenders();
        this.projectiles = this.projectiles.filter((projectile) => {
            projectile.x += projectile.velocityX * dt;
            projectile.y += projectile.velocityY * dt;
            projectile.life -= dt;
            if (projectile.life <= 0) {
                return false;
            }

            for (const participant of participants) {
                if (participant.id === projectile.ownerId || !participant.alive) {
                    continue;
                }

                const distance = Math.hypot(projectile.x - participant.x, projectile.y - participant.y);
                if (distance <= 30) {
                    const owner = participants.find((candidate) => candidate.id === projectile.ownerId) || null;
                    this.damageParticipant(participant, projectile.damage, owner);
                    return false;
                }
            }

            for (const mob of this.mobs) {
                const distance = Math.hypot(projectile.x - mob.x, projectile.y - mob.y);
                if (distance <= projectile.radius + mob.radius) {
                    const owner = participants.find((candidate) => candidate.id === projectile.ownerId) || null;
                    this.damageMob(mob, projectile.damage, owner);
                    return false;
                }
            }

            return true;
        });
    }

    updatePickups() {
        this.pickups = this.pickups.filter((pickup) => {
            for (const participant of this.listAliveContenders()) {
                const distance = Math.hypot(pickup.x - participant.x, pickup.y - participant.y);
                if (distance <= pickup.radius + 20) {
                    if (pickup.type === "health") {
                        participant.health = Math.min(participant.maxHealth, participant.health + 35);
                    }
                    return false;
                }
            }

            return true;
        });
    }

    updateMobs(dt) {
        const aliveContenders = this.listAliveContenders();
        const nextMobs = [];
        for (const mob of this.mobs) {
            const target = aliveContenders.reduce((closest, contender) => {
                if (!closest) {
                    return contender;
                }
                const contenderDistance = Math.hypot(contender.x - mob.x, contender.y - mob.y);
                const closestDistance = Math.hypot(closest.x - mob.x, closest.y - mob.y);
                return contenderDistance < closestDistance ? contender : closest;
            }, null);

            if (target) {
                const direction = normalize(target.x - mob.x, target.y - mob.y);
                mob.x += direction.x * mob.speed * dt;
                mob.y += direction.y * mob.speed * dt;
                clampInsideWorld(mob, this.map);
                resolveObstacleCollision(mob, this.map);
                const distance = Math.hypot(target.x - mob.x, target.y - mob.y);
                if (distance <= (target.radius || 28) + mob.radius) {
                    this.damageParticipant(target, mob.damage * dt, null);
                }
            }

            if (mob.health > 0) {
                nextMobs.push(mob);
            }
        }
        this.mobs = nextMobs;
    }

    maybeSpawnMob() {
        const cap = Math.max(10, this.listConnectedHumans().length * 8);
        if (this.mobs.length >= cap) {
            return;
        }

        if (Math.random() < 0.02) {
            const aliveContenders = this.listAliveContenders();
            const anchor = aliveContenders.length > 0
                ? aliveContenders[Math.floor(Math.random() * aliveContenders.length)]
                : null;
            this.spawnMob(anchor);
        }
    }

    processBotAi(participant) {
        if ((!participant.isBot && !participant.aiControlled) || !participant.alive) {
            return;
        }

        const humans = this.listContenders().filter((candidate) => {
            return candidate.id !== participant.id && candidate.alive && !candidate.isBot;
        });
        const opponents = humans.length > 0
            ? humans
            : this.listContenders().filter((candidate) => candidate.id !== participant.id && candidate.alive);
        const target = opponents.sort((left, right) => {
            const leftDistance = Math.hypot(participant.x - left.x, participant.y - left.y);
            const rightDistance = Math.hypot(participant.x - right.x, participant.y - right.y);
            return leftDistance - rightDistance;
        })[0];

        if (!target) {
            participant.input.moveX = 0;
            participant.input.moveY = 0;
            participant.input.firing = false;
            return;
        }

        const dx = target.x - participant.x;
        const dy = target.y - participant.y;
        const distance = Math.hypot(dx, dy) || 1;
        participant.input.aimX = dx / distance;
        participant.input.aimY = dy / distance;
        if (participant.selectedWeapon === "gun") {
            participant.input.moveX = distance > 420 ? dx / distance : 0;
            participant.input.moveY = distance > 420 ? dy / distance : 0;
            participant.input.firing = distance < 720;
        } else {
            participant.input.moveX = dx / distance;
            participant.input.moveY = dy / distance;
            participant.input.firing = false;
        }
        participant.input.skill = participant.selectedWeapon === "poison"
            && participant.poisonCooldown <= 0
            && distance < 220;
    }

    handleInput(session, data = {}) {
        const participant = this.participants.get(session.playerId);
        if (!participant || participant.role !== "contender") {
            return;
        }

        this.applyWeaponChoice(participant, data.weapon || participant.selectedWeapon);
        participant.aiControlled = false;
        participant.connected = true;
        participant.lastInputSeq = Number(data.seq ?? participant.lastInputSeq);
        participant.input.moveX = clampAxis(data.moveX, participant.input.moveX);
        participant.input.moveY = clampAxis(data.moveY, participant.input.moveY);
        participant.input.aimX = clampAxis(data.aimX, participant.input.aimX);
        participant.input.aimY = clampAxis(data.aimY, participant.input.aimY);
        participant.input.firing = Boolean(data.firing);
        participant.input.skill = Boolean(data.skill);
    }

    buildSnapshot() {
        const contenders = this.listContenders();
        const spectators = this.listHumans().filter((participant) => participant.role === "spectator").length;
        return {
            roomId: this.id,
            roomName: this.name,
            mapId: this.mapId,
            maxPlayers: this.maxPlayers,
            playersAlive: contenders.filter((participant) => participant.alive).length,
            spectators,
            ownerId: this.ownerId,
            matchStatus: this.matchStatus,
            elapsedSeconds: this.elapsedSeconds,
            banner: this.banner,
            pickups: this.pickups.map((pickup) => ({
                id: pickup.id,
                x: pickup.x,
                y: pickup.y,
                radius: pickup.radius,
                type: pickup.type,
            })),
            projectiles: this.projectiles.map((projectile) => ({
                id: projectile.id,
                x: projectile.x,
                y: projectile.y,
                radius: projectile.radius,
            })),
            mobs: this.mobs.map((mob) => ({
                id: mob.id,
                x: mob.x,
                y: mob.y,
                radius: mob.radius,
                health: Math.round(mob.health),
                maxHealth: mob.maxHealth,
            })),
            players: contenders.map((participant) => ({
                id: participant.id,
                name: participant.name,
                x: participant.x,
                y: participant.y,
                health: Math.round(participant.health),
                maxHealth: participant.maxHealth,
                weapon: participant.selectedWeapon,
                weaponLevels: participant.weaponLevels,
                level: participant.level,
                kills: participant.kills,
                rank: participant.rank,
                alive: participant.alive,
                isBot: participant.isBot,
                poisonActive: participant.poisonActiveTimer > 0,
                ultimate: participant.ultimate,
                connected: participant.connected,
                aiControlled: participant.aiControlled,
            })),
        };
    }

    broadcastSnapshot(force = false) {
        const now = Date.now();
        if (!force && now - this.lastSnapshotAt < 1000 / snapshotRate) {
            return;
        }

        this.lastSnapshotAt = now;
        this.broadcast(messageTypes.gameState, this.buildSnapshot());
    }

    processDisconnectLifecycle(now) {
        for (const participant of this.listContenders()) {
            if (participant.isBot || participant.connected || !participant.alive) {
                continue;
            }

            if (!participant.aiControlled && participant.botTakeoverAt && now >= participant.botTakeoverAt) {
                participant.aiControlled = true;
                this.banner = `${participant.name} is now AI-controlled`;
            }
            if (participant.eliminateAt && now >= participant.eliminateAt) {
                this.registerKill(null, participant);
            }
        }
    }

    update(dt) {
        if (this.matchStatus !== roomStatuses.running) {
            return;
        }

        this.elapsedSeconds += dt;
        const participants = this.listContenders();
        for (const participant of participants) {
            participant.fireCooldown = Math.max(0, participant.fireCooldown - dt);
            participant.poisonCooldown = Math.max(0, participant.poisonCooldown - dt);
            participant.poisonActiveTimer = Math.max(0, participant.poisonActiveTimer - dt);
            participant.killBuffTimer = Math.max(0, participant.killBuffTimer - dt);
            participant.swordAngle += dt * 3.4;
            if (participant.alive) {
                participant.survivalSeconds += dt;
            }

            this.processBotAi(participant);
            this.moveParticipant(participant, dt);
            this.maybeActivatePoison(participant);
            this.processFiring(participant);
            participant.input.skill = false;
        }

        for (const participant of participants) {
            this.processPoisonAndSword(participant, dt);
        }

        this.updateProjectiles(dt);
        this.updateMobs(dt);
        this.updatePickups();
        this.maybeSpawnMob();
        this.updateRanks();

        const aliveCount = this.listAliveContenders().length;
        const contenderCount = this.listContenders().length;
        const aliveHumanCount = this.listHumans().filter((participant) => {
            return participant.role === "contender" && participant.alive;
        }).length;
        const matchCanResolve = contenderCount > 1;
        if (aliveHumanCount === 0 || (matchCanResolve && aliveCount <= 1) || this.elapsedSeconds >= matchRules.maxDurationSeconds) {
            this.finishMatch();
        }
    }

    tick(dt, now) {
        if (this.matchStatus === roomStatuses.staging && this.pendingStartAt && now >= this.pendingStartAt) {
            this.launchMatch();
            this.broadcastSnapshot(true);
        }
        this.processDisconnectLifecycle(now);
        this.update(dt);
        this.broadcastSnapshot(false);
    }

    isReusableWaitingRoom() {
        return this.matchStatus !== roomStatuses.running && this.listHumans().length < this.maxPlayers;
    }

    canDelete() {
        return this.listHumans().length === 0 && this.matchStatus !== roomStatuses.running;
    }
}

export class RoomManager {
    constructor({ persistence = null } = {}) {
        this.rooms = new Map();
        this.sessionsByPlayerId = new Map();
        this.sessionsByResumeToken = new Map();
        this.persistence = persistence;
    }

    buildHealthSummary() {
        const rooms = [...this.rooms.values()];
        return {
            rooms: rooms.length,
            connectedHumans: rooms.reduce((sum, room) => sum + room.listConnectedHumans().length, 0),
            activeMatches: rooms.filter((room) => room.matchStatus === roomStatuses.running).length,
            tickRate,
            snapshotRate,
        };
    }

    recordMatchResult(room, leaderboard) {
        if (!this.persistence) {
            return;
        }
        void this.persistence.recordMatch({
            roomId: room.id,
            mapId: room.mapId,
            leaderboard,
        });
    }

    attachConnection(socket) {
        let session = null;

        socket.on("message", (buffer) => {
            let packet;
            try {
                packet = JSON.parse(buffer.toString());
            } catch {
                sendPacket(socket, messageTypes.playerAction, { banner: "Invalid packet" });
                return;
            }

            if (!session) {
                if (packet.type !== messageTypes.handshake) {
                    sendPacket(socket, messageTypes.playerAction, { banner: "Handshake required" });
                    return;
                }
                session = this.establishSession(socket, packet.data || {});
                return;
            }

            this.handlePacket(session, packet);
        });

        socket.on("close", () => {
            if (!session) {
                return;
            }
            this.handleDisconnect(session);
        });
    }

    establishSession(socket, data) {
        const requestedResumeToken = typeof data.resumeToken === "string" ? data.resumeToken.trim() : "";
        let session = requestedResumeToken ? this.sessionsByResumeToken.get(requestedResumeToken) || null : null;
        let recovered = false;

        if (session && session.socket) {
            session = null;
        }

        if (session) {
            recovered = true;
            session.socket = socket;
            session.lastSeenAt = Date.now();
            const room = session.currentRoomId ? this.rooms.get(session.currentRoomId) || null : null;
            if (room) {
                if (room.matchStatus === roomStatuses.ended) {
                    room.prepareForLobby();
                }
                room.addSession(session);
                room.broadcastSnapshot(true);
            }
        } else {
            session = {
                playerId: makeId("player"),
                resumeToken: makeId("resume"),
                name: `P-${Math.random().toString(36).slice(-4)}`,
                socket,
                currentRoomId: null,
                lastSeenAt: Date.now(),
            };
            this.sessionsByPlayerId.set(session.playerId, session);
            this.sessionsByResumeToken.set(session.resumeToken, session);
        }

        sendPacket(socket, messageTypes.auth, {
            playerId: session.playerId,
            resumeToken: session.resumeToken,
            currentRoomId: session.currentRoomId,
            recovered,
        });
        sendPacket(socket, messageTypes.playerAction, {
            banner: recovered ? `Reconnected as ${session.name}` : `Connected as ${session.name}`,
        });
        this.sendRoomList(socket);
        if (session.currentRoomId) {
            const room = this.rooms.get(session.currentRoomId);
            room?.broadcastSnapshot(true);
        }
        return session;
    }

    handlePacket(session, packet) {
        session.lastSeenAt = Date.now();
        if (packet.type === messageTypes.heartbeat) {
            return;
        }

        if (packet.type === messageTypes.roomList) {
            this.sendRoomList(session.socket);
            return;
        }

        if (packet.type === messageTypes.createRoom) {
            const room = this.createRoom({
                name: packet.data?.name,
                mapId: packet.data?.selectedMap,
            });
            this.moveSessionToRoom(session, room, packet.data?.weapon || "gun");
            this.sendRoomList();
            room.broadcastSnapshot(true);
            return;
        }

        if (packet.type === messageTypes.joinRoom) {
            const room = this.rooms.get(packet.data?.roomId);
            if (!room) {
                sendPacket(session.socket, messageTypes.playerAction, { banner: "Room not found" });
                return;
            }
            this.moveSessionToRoom(session, room, packet.data?.weapon || "gun");
            this.sendRoomList();
            room.broadcastSnapshot(true);
            return;
        }

        if (packet.type === messageTypes.leaveRoom) {
            this.leaveCurrentRoom(session, true);
            this.sendRoomList();
            return;
        }

        if (packet.type === messageTypes.startMatch) {
            const room = this.ensureRoomForSession(
                session,
                packet.data?.selectedMap,
                packet.data?.weapon || "gun",
            );
            if (!room) {
                sendPacket(session.socket, messageTypes.playerAction, { banner: "Unable to allocate room" });
                return;
            }

            const participant = room.participants.get(session.playerId);
            if (participant) {
                room.applyWeaponChoice(participant, packet.data?.weapon || participant.selectedWeapon);
            }

            if (room.matchStatus !== roomStatuses.running) {
                const started = room.startMatch({
                    selectedMap: packet.data?.selectedMap,
                    requestedBy: session.playerId,
                });
                if (!started) {
                    sendPacket(session.socket, messageTypes.playerAction, { banner: "Only the host can start the room" });
                    return;
                }
                this.sendRoomList();
            }
            room.broadcastSnapshot(true);
            return;
        }

        if (packet.type === messageTypes.playerInput) {
            const room = session.currentRoomId ? this.rooms.get(session.currentRoomId) || null : null;
            if (!room) {
                return;
            }
            room.handleInput(session, packet.data);
            room.broadcastSnapshot(true);
        }
    }

    handleDisconnect(session) {
        session.lastSeenAt = Date.now();
        session.socket = null;
        const room = session.currentRoomId ? this.rooms.get(session.currentRoomId) || null : null;
        if (!room) {
            return;
        }
        room.disconnectSession(session);
        if (room.matchStatus !== roomStatuses.running) {
            session.currentRoomId = null;
        }
        if (room.canDelete()) {
            this.rooms.delete(room.id);
        }
        this.sendRoomList();
    }

    createRoom({ name, mapId } = {}) {
        const room = new BattleRoom({
            id: makeId("room"),
            manager: this,
            name: typeof name === "string" && name.trim() ? name.trim() : `Arena Room ${this.rooms.size + 1}`,
            mapId: mapCatalog.some((candidate) => candidate.id === mapId) ? mapId : mapCatalog[0].id,
        });
        this.rooms.set(room.id, room);
        return room;
    }

    leaveCurrentRoom(session, explicit = false) {
        const room = session.currentRoomId ? this.rooms.get(session.currentRoomId) || null : null;
        if (!room) {
            session.currentRoomId = null;
            return;
        }

        room.removeParticipant(session.playerId);
        session.currentRoomId = null;
        if (explicit) {
            sendPacket(session.socket, messageTypes.playerAction, { banner: "Left room" });
        }
        if (room.canDelete()) {
            this.rooms.delete(room.id);
        } else {
            room.broadcastSnapshot(true);
        }
    }

    moveSessionToRoom(session, room, weapon) {
        if (session.currentRoomId && session.currentRoomId !== room.id) {
            this.leaveCurrentRoom(session, false);
        }

        if (room.matchStatus === roomStatuses.ended) {
            room.prepareForLobby();
        }

        room.addSession(session, weapon);
        room.broadcastSnapshot(true);
    }

    ensureRoomForSession(session, selectedMap, weapon) {
        if (session.currentRoomId) {
            const existingRoom = this.rooms.get(session.currentRoomId) || null;
            if (existingRoom) {
                if (!existingRoom.participants.has(session.playerId)) {
                    existingRoom.addSession(session, weapon);
                }
                return existingRoom;
            }
            session.currentRoomId = null;
        }

        const room = [...this.rooms.values()].find((candidate) => {
            if (!candidate.isReusableWaitingRoom()) {
                return false;
            }
            if (selectedMap && candidate.mapId === selectedMap) {
                return true;
            }
            return !selectedMap;
        }) || this.createRoom({ mapId: selectedMap });

        this.moveSessionToRoom(session, room, weapon);
        return room;
    }

    buildRoomListPayload() {
        return {
            rooms: [...this.rooms.values()].map((room) => room.buildSummary()),
        };
    }

    sendRoomList(socket = null) {
        const payload = this.buildRoomListPayload();
        if (socket) {
            sendPacket(socket, messageTypes.roomList, payload);
            return;
        }

        for (const session of this.sessionsByPlayerId.values()) {
            sendPacket(session.socket, messageTypes.roomList, payload);
        }
    }

    tick(dt) {
        const now = Date.now();
        for (const room of [...this.rooms.values()]) {
            room.tick(dt, now);
            if (room.canDelete()) {
                this.rooms.delete(room.id);
            }
        }
    }
}