import { designHeight, designWidth } from "./config.js";

export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.context = canvas.getContext("2d");
        this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        this.viewport = { width: designWidth, height: designHeight, offsetX: 0, offsetY: 0, scale: 1 };
        this.resize();
        window.addEventListener("resize", () => this.resize());
    }

    resize() {
        const width = window.innerWidth;
        const height = window.innerHeight;
        this.canvas.width = Math.round(width * this.pixelRatio);
        this.canvas.height = Math.round(height * this.pixelRatio);
        this.canvas.style.width = `${width}px`;
        this.canvas.style.height = `${height}px`;
        this.context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
        const scale = Math.min(width / designWidth, height / designHeight);
        this.viewport = {
            width,
            height,
            scale,
            offsetX: (width - designWidth * scale) / 2,
            offsetY: (height - designHeight * scale) / 2,
        };
    }

    toScreen(x, y, player) {
        const cameraX = player.x - designWidth / 2;
        const cameraY = player.y - designHeight / 2;
        return {
            x: this.viewport.offsetX + (x - cameraX) * this.viewport.scale,
            y: this.viewport.offsetY + (y - cameraY) * this.viewport.scale,
        };
    }

    render(state) {
        const ctx = this.context;
        ctx.clearRect(0, 0, this.viewport.width, this.viewport.height);
        ctx.fillStyle = "#04131d";
        ctx.fillRect(0, 0, this.viewport.width, this.viewport.height);
        this.drawWorld(state);
        if (state.banner) {
            ctx.fillStyle = "rgba(4, 19, 29, 0.82)";
            ctx.fillRect(this.viewport.width / 2 - 160, this.viewport.offsetY + 16, 320, 50);
            ctx.fillStyle = "#fefae0";
            ctx.font = "700 24px Avenir Next";
            ctx.textAlign = "center";
            ctx.fillText(state.banner, this.viewport.width / 2, this.viewport.offsetY + 48);
        }
    }

    drawWorld(state) {
        const ctx = this.context;
        const player = state.player;
        const cameraX = player.x - designWidth / 2;
        const cameraY = player.y - designHeight / 2;

        ctx.save();
        ctx.translate(this.viewport.offsetX, this.viewport.offsetY);
        ctx.scale(this.viewport.scale, this.viewport.scale);
        ctx.translate(-cameraX, -cameraY);

        ctx.fillStyle = "#0a2431";
        ctx.fillRect(0, 0, state.map.worldWidth, state.map.worldHeight);

        ctx.strokeStyle = "rgba(91, 192, 190, 0.15)";
        ctx.lineWidth = 1;
        for (let x = 0; x <= state.map.worldWidth; x += 120) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, state.map.worldHeight);
            ctx.stroke();
        }
        for (let y = 0; y <= state.map.worldHeight; y += 120) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(state.map.worldWidth, y);
            ctx.stroke();
        }

        for (const obstacle of state.map.obstacles) {
            ctx.fillStyle = "rgba(255, 138, 91, 0.14)";
            ctx.fillRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height);
            ctx.strokeStyle = "rgba(255, 138, 91, 0.32)";
            ctx.strokeRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height);
        }

        for (const pickup of state.pickups) {
            ctx.fillStyle = pickup.type === "health" ? "#80ed99" : "#ffd166";
            ctx.beginPath();
            ctx.arc(pickup.x, pickup.y, pickup.radius, 0, Math.PI * 2);
            ctx.fill();
        }

        if (state.poisonRadius > 0) {
            ctx.strokeStyle = state.poisonActive ? "rgba(128, 237, 153, 0.9)" : "rgba(128, 237, 153, 0.35)";
            ctx.lineWidth = state.poisonActive ? 7 : 3;
            ctx.beginPath();
            ctx.arc(player.x, player.y, state.poisonRadius, 0, Math.PI * 2);
            ctx.stroke();
        }

        for (const projectile of state.projectiles) {
            ctx.fillStyle = "#ffd166";
            ctx.beginPath();
            ctx.arc(projectile.x, projectile.y, projectile.radius, 0, Math.PI * 2);
            ctx.fill();
        }

        for (const mob of state.mobs) {
            ctx.fillStyle = "#ff6b6b";
            ctx.beginPath();
            ctx.arc(mob.x, mob.y, mob.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(255,255,255,0.15)";
            ctx.fillRect(mob.x - mob.radius, mob.y - mob.radius - 12, mob.radius * 2, 6);
            ctx.fillStyle = "#f94144";
            ctx.fillRect(mob.x - mob.radius, mob.y - mob.radius - 12, (mob.health / mob.maxHealth) * mob.radius * 2, 6);
        }

        for (const remotePlayer of state.remotePlayers) {
            ctx.globalAlpha = remotePlayer.alive === false ? 0.35 : 1;
            ctx.fillStyle = remotePlayer.isBot ? "#ff6b6b" : "#5bc0be";
            ctx.beginPath();
            ctx.arc(remotePlayer.x, remotePlayer.y, remotePlayer.radius || 24, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fefae0";
            ctx.font = "600 14px Avenir Next";
            ctx.textAlign = "center";
            ctx.fillText(remotePlayer.name || remotePlayer.id, remotePlayer.x, remotePlayer.y - 34);
            ctx.globalAlpha = 1;
        }

        for (const blade of state.orbitBlades) {
            ctx.strokeStyle = "#72ddf7";
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(blade.x, blade.y, blade.radius, 0, Math.PI * 2);
            ctx.stroke();
        }

        ctx.fillStyle = "#fefae0";
        ctx.beginPath();
        ctx.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ff8a5b";
        ctx.beginPath();
        ctx.arc(player.x, player.y, player.radius * 0.46, 0, Math.PI * 2);
        ctx.fill();

        if (state.map.fog) {
            ctx.fillStyle = "rgba(4, 19, 29, 0.42)";
            ctx.fillRect(0, 0, state.map.worldWidth, state.map.worldHeight);
            const gradient = ctx.createRadialGradient(player.x, player.y, 20, player.x, player.y, 240);
            gradient.addColorStop(0, "rgba(4, 19, 29, 0)");
            gradient.addColorStop(1, "rgba(4, 19, 29, 0.9)");
            ctx.globalCompositeOperation = "destination-out";
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.arc(player.x, player.y, 240, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalCompositeOperation = "source-over";
        }

        ctx.restore();
    }
}
