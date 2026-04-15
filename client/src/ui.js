import { mapCatalog, screenStates, weaponDefinitions } from "./config.js";
import { translate } from "./translations.js";

export class GameUI {
    constructor(elements) {
        this.elements = elements;
        this.lang = "zh";
    }

    setLanguage(lang) {
        this.lang = lang;
        for (const node of document.querySelectorAll("[data-i18n]")) {
            node.textContent = translate(lang, node.dataset.i18n);
        }
        this.elements.serverUrlInput.placeholder = translate(lang, "serverPlaceholder");
        this.elements.roomNameInput.placeholder = translate(lang, "roomNamePlaceholder");
        this.elements.screenTitle.textContent = translate(lang, "title");
        this.elements.protocolBadge.textContent = translate(lang, "protocolReady");
    }

    renderWeaponCards(selectedWeapon, onSelect) {
        this.elements.weaponGrid.innerHTML = "";
        for (const weapon of Object.values(weaponDefinitions)) {
            const card = document.createElement("button");
            card.className = `weapon-card${weapon.id === selectedWeapon ? " active" : ""}`;
            card.type = "button";
            card.innerHTML = `<h3>${translate(this.lang, weapon.labelKey)}</h3><p>${translate(this.lang, weapon.descriptionKey)}</p>`;
            card.addEventListener("click", () => onSelect(weapon.id));
            this.elements.weaponGrid.appendChild(card);
        }
    }

    renderUpgradeChoices(choices, onSelect) {
        this.elements.upgradeGrid.innerHTML = "";
        for (const choice of choices) {
            const card = document.createElement("button");
            card.type = "button";
            card.className = "upgrade-card";
            card.innerHTML = `<h3>${choice.title}</h3><p>${choice.description}</p>`;
            card.addEventListener("click", () => onSelect(choice.id));
            this.elements.upgradeGrid.appendChild(card);
        }
    }

    renderRoomList(rooms, onJoin) {
        this.renderRoomListWithState(rooms, {}, onJoin);
    }

    renderRoomListWithState(rooms, state, onJoin) {
        this.elements.roomList.innerHTML = "";
        if (!rooms.length) {
            const empty = document.createElement("div");
            empty.className = "empty-state";
            empty.innerHTML = `<p>${translate(this.lang, "emptyRooms")}</p>`;
            this.elements.roomList.appendChild(empty);
            return;
        }

        for (const room of rooms) {
            const card = document.createElement("article");
            card.className = "room-card";
            const mapNameKey = mapCatalog.find((candidate) => candidate.id === room.mapId)?.nameKey || room.mapId;
            const actionKey = room.status === "running" ? "spectateRoom" : "joinRoom";
            const statusKey = `roomStatus${room.status.charAt(0).toUpperCase()}${room.status.slice(1)}`;
            const badges = [];
            if (room.ownerId === state.currentPlayerId) {
                badges.push(`<span class="chip">${translate(this.lang, "roomHost")}</span>`);
            }
            if (room.id === state.currentRoomId) {
                badges.push(`<span class="chip">${translate(this.lang, "roomCurrentLabel")}</span>`);
            }
            card.innerHTML = `
                <div>
                    <h4>${room.name}</h4>
                    <p>${translate(this.lang, mapNameKey)}</p>
                </div>
                <div class="room-meta">
                    <span class="chip ${room.status}">${translate(this.lang, statusKey)}</span>
                    <span class="chip">${room.connectedHumans}/${room.maxPlayers}</span>
                    <span class="chip">${room.participants}P</span>
                    <span class="chip">${room.spectators}S</span>
                    ${badges.join("")}
                </div>
            `;
            const actionButton = document.createElement("button");
            actionButton.type = "button";
            actionButton.className = room.status === "running" ? "ghost-button" : "secondary-button";
            actionButton.textContent = translate(this.lang, actionKey);
            actionButton.addEventListener("click", () => onJoin(room));
            card.appendChild(actionButton);
            this.elements.roomList.appendChild(card);
        }
    }

    renderLeaderboard(entries) {
        this.elements.leaderboardList.innerHTML = "";
        if (!entries.length) {
            const empty = document.createElement("div");
            empty.className = "empty-state";
            empty.innerHTML = `<p>${translate(this.lang, "leaderboardEmpty")}</p>`;
            this.elements.leaderboardList.appendChild(empty);
            return;
        }

        entries.forEach((entry, index) => {
            const card = document.createElement("article");
            card.className = "leaderboard-card";
            card.innerHTML = `
                <span class="leaderboard-rank">${index + 1}</span>
                <div class="leaderboard-main">
                    <h4>${entry.name}</h4>
                    <div class="leaderboard-stats">
                        <span>${translate(this.lang, "winsLabel")}: ${entry.wins}</span>
                        <span>${translate(this.lang, "matchesLabel")}: ${entry.matches}</span>
                        <span>${translate(this.lang, "hudKills")}: ${entry.totalKills}</span>
                        <span>${translate(this.lang, "bestRankLabel")}: #${entry.bestRank}</span>
                    </div>
                </div>
            `;
            this.elements.leaderboardList.appendChild(card);
        });
    }

    renderCurrentRoom(room, state, actions) {
        const hasRoom = Boolean(room);
        this.elements.currentRoomPanel.classList.toggle("hidden", !hasRoom);
        this.elements.startRoomButton.classList.toggle("hidden", !hasRoom || !state.canStart);
        this.elements.leaveRoomButton.classList.toggle("hidden", !hasRoom);
        this.elements.currentRoomBadges.innerHTML = "";
        this.elements.currentRoomSummary.innerHTML = "";
        if (!hasRoom) {
            return;
        }

        const statusKey = `roomStatus${room.status.charAt(0).toUpperCase()}${room.status.slice(1)}`;
        const mapNameKey = mapCatalog.find((candidate) => candidate.id === room.mapId)?.nameKey || room.mapId;
        const badges = [];
        if (state.isOwner) {
            badges.push(translate(this.lang, "roomHost"));
        }
        if (state.isCurrentPlayerInRoom) {
            badges.push(translate(this.lang, "roomYou"));
        }
        for (const badgeText of badges) {
            const badge = document.createElement("span");
            badge.className = "chip";
            badge.textContent = badgeText;
            this.elements.currentRoomBadges.appendChild(badge);
        }

        const summaryItems = [
            `${translate(this.lang, "hudMap")}: ${translate(this.lang, mapNameKey)}`,
            `${translate(this.lang, "hudState")}: ${translate(this.lang, statusKey)}`,
            `${translate(this.lang, "roomParticipantsLabel")}: ${room.participants}`,
            `${translate(this.lang, "roomSpectatorsLabel")}: ${room.spectators}`,
        ];
        if (room.ownerName) {
            summaryItems.push(`${translate(this.lang, "roomOwnerLabel")}: ${room.ownerName}`);
        }
        for (const item of summaryItems) {
            const chip = document.createElement("span");
            chip.className = "chip";
            chip.textContent = item;
            this.elements.currentRoomSummary.appendChild(chip);
        }

        this.elements.startRoomButton.onclick = actions.onStart;
        this.elements.leaveRoomButton.onclick = actions.onLeave;
    }

    renderHistory(entries) {
        this.elements.historyList.innerHTML = "";
        if (!entries.length) {
            const empty = document.createElement("div");
            empty.className = "empty-state";
            empty.innerHTML = `<p>${translate(this.lang, "historyEmpty")}</p>`;
            this.elements.historyList.appendChild(empty);
            return;
        }

        for (const match of entries) {
            const winner = (match.leaderboard || []).find((entry) => entry.rank === 1) || null;
            const mapNameKey = mapCatalog.find((candidate) => candidate.id === match.mapId)?.nameKey || match.mapId;
            const card = document.createElement("article");
            card.className = "history-card";
            card.innerHTML = `
                <h4>${translate(this.lang, mapNameKey)}</h4>
                <p>${winner ? `${winner.name} #1` : "-"}</p>
                <div class="room-meta">
                    <span class="chip">${new Date(match.finishedAt).toLocaleString()}</span>
                    <span class="chip">${(match.leaderboard || []).length}P</span>
                </div>
            `;
            this.elements.historyList.appendChild(card);
        }
    }

    showScreen(screenState) {
        this.elements.menuScreen.classList.toggle("hidden", screenState !== screenStates.menu && screenState !== screenStates.matchmaking);
        this.elements.upgradeScreen.classList.toggle("hidden", screenState !== screenStates.upgrade);
        this.elements.pauseScreen.classList.toggle("hidden", screenState !== screenStates.paused);
        this.elements.gameOverScreen.classList.toggle("hidden", screenState !== screenStates.gameOver);
        this.elements.hudPanel.classList.toggle("hidden", screenState === screenStates.menu || screenState === screenStates.matchmaking);
    }

    updateHeader(statusKey, titleKey = "title") {
        this.elements.statusLabel.textContent = translate(this.lang, statusKey);
        this.elements.screenTitle.textContent = translate(this.lang, titleKey);
    }

    updateHud(viewModel) {
        this.elements.hudHealth.textContent = `${Math.max(0, Math.ceil(viewModel.health))} / ${viewModel.maxHealth}`;
        this.elements.hudLevel.textContent = String(viewModel.level);
        this.elements.hudKills.textContent = String(viewModel.kills);
        this.elements.hudRank.textContent = `#${viewModel.rank}`;
        this.elements.hudPlayers.textContent = `${viewModel.playersAlive} / ${viewModel.maxPlayers}`;
        this.elements.hudTimer.textContent = viewModel.timer;
        this.elements.hudMap.textContent = viewModel.mapName;
        this.elements.hudState.textContent = translate(this.lang, viewModel.statusKey);
        this.elements.resultKills.textContent = String(viewModel.kills);
        this.elements.resultLevel.textContent = String(viewModel.level);
        this.elements.resultTime.textContent = viewModel.timer;
        this.elements.resultRank.textContent = `#${viewModel.rank}`;
    }
}
