import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

const defaultState = {
    schemaVersion: 1,
    players: {},
    matches: [],
};

function toSafeName(name) {
    return typeof name === "string" && name.trim() ? name.trim() : "Unknown";
}

export class PersistenceStore {
    constructor(dataDirectory = process.env.ANDROID_ARENA_DATA_DIR || path.join(process.cwd(), ".runtime-data")) {
        this.dataDirectory = dataDirectory;
        this.dataFile = path.join(this.dataDirectory, "leaderboard.json");
        this.state = { ...defaultState };
        this.loadingPromise = null;
        this.writeQueue = Promise.resolve();
    }

    async ensureLoaded() {
        if (!this.loadingPromise) {
            this.loadingPromise = this.load();
        }
        await this.loadingPromise;
    }

    async load() {
        await mkdir(this.dataDirectory, { recursive: true });
        try {
            const raw = await readFile(this.dataFile, "utf8");
            const parsed = JSON.parse(raw);
            this.state = {
                ...defaultState,
                ...parsed,
                players: parsed.players || {},
                matches: Array.isArray(parsed.matches) ? parsed.matches : [],
            };
        } catch {
            this.state = { ...defaultState };
            await this.flush();
        }
    }

    async flush() {
        await mkdir(this.dataDirectory, { recursive: true });
        this.writeQueue = this.writeQueue.then(() => {
            return writeFile(this.dataFile, JSON.stringify(this.state, null, 2), "utf8");
        });
        await this.writeQueue;
    }

    async recordMatch({ roomId, mapId, leaderboard }) {
        await this.ensureLoaded();
        const finishedAt = new Date().toISOString();
        const normalizedBoard = (leaderboard || []).map((entry) => ({
            id: entry.id,
            name: toSafeName(entry.name),
            kills: Number(entry.kills || 0),
            rank: Number(entry.rank || 99),
            damageDealt: Number(entry.damageDealt || 0),
            damageTaken: Number(entry.damageTaken || 0),
        }));

        for (const entry of normalizedBoard) {
            const player = this.state.players[entry.id] || {
                id: entry.id,
                name: entry.name,
                matches: 0,
                wins: 0,
                totalKills: 0,
                totalDamageDealt: 0,
                totalDamageTaken: 0,
                bestRank: 99,
                lastPlayedAt: finishedAt,
            };
            player.name = entry.name;
            player.matches += 1;
            player.wins += entry.rank === 1 ? 1 : 0;
            player.totalKills += entry.kills;
            player.totalDamageDealt += entry.damageDealt;
            player.totalDamageTaken += entry.damageTaken;
            player.bestRank = Math.min(player.bestRank, entry.rank);
            player.lastPlayedAt = finishedAt;
            this.state.players[entry.id] = player;
        }

        this.state.matches.unshift({
            roomId,
            mapId,
            finishedAt,
            leaderboard: normalizedBoard,
        });
        this.state.matches = this.state.matches.slice(0, 40);
        await this.flush();
    }

    async getLeaderboard(limit = 10) {
        await this.ensureLoaded();
        return Object.values(this.state.players)
            .sort((left, right) => {
                if (left.wins !== right.wins) {
                    return right.wins - left.wins;
                }
                if (left.totalKills !== right.totalKills) {
                    return right.totalKills - left.totalKills;
                }
                if (left.bestRank !== right.bestRank) {
                    return left.bestRank - right.bestRank;
                }
                return right.matches - left.matches;
            })
            .slice(0, limit);
    }

    async getRecentMatches(limit = 10) {
        await this.ensureLoaded();
        return this.state.matches.slice(0, limit);
    }
}