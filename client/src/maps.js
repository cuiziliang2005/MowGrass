import { mapCatalog } from "./config.js";

export function getMapById(id) {
    return mapCatalog.find((candidate) => candidate.id === id) || mapCatalog[0];
}

export function pickRandomMap() {
    return mapCatalog[Math.floor(Math.random() * mapCatalog.length)];
}

export function clampInsideWorld(entity, map) {
    entity.x = Math.max(0, Math.min(map.worldWidth, entity.x));
    entity.y = Math.max(0, Math.min(map.worldHeight, entity.y));
}

export function resolveObstacleCollision(entity, map) {
    for (const obstacle of map.obstacles) {
        const nearestX = Math.max(obstacle.x, Math.min(entity.x, obstacle.x + obstacle.width));
        const nearestY = Math.max(obstacle.y, Math.min(entity.y, obstacle.y + obstacle.height));
        const dx = entity.x - nearestX;
        const dy = entity.y - nearestY;
        const distanceSquared = dx * dx + dy * dy;
        const radius = entity.radius || 0;

        if (distanceSquared < radius * radius) {
            const distance = Math.sqrt(distanceSquared) || 1;
            const overlap = radius - distance;
            entity.x += (dx / distance) * overlap;
            entity.y += (dy / distance) * overlap;
        }
    }
}
