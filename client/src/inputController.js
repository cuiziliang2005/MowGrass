import { designHeight, designWidth } from "./config.js";

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

export class InputController {
    constructor(elements, options = {}) {
        this.elements = elements;
        this.isMobile = Boolean(options.isMobile);
        this.keyboard = new Set();
        this.state = {
            moveX: 0,
            moveY: 0,
            aimX: 1,
            aimY: 0,
            firing: false,
            aimActive: false,
            autoAimRequested: false,
            skillPressed: false,
            pausePressed: false,
        };
        this.joystickPointerId = null;
        this.aimPointerId = null;
        this.firePointerId = null;
        this.bind();
    }

    bind() {
        const touchTargets = [
            this.elements.canvas,
            this.elements.joystickZone,
            this.elements.aimZone,
        ];
        for (const target of touchTargets) {
            target?.addEventListener("touchmove", (event) => {
                event.preventDefault();
            }, { passive: false });
        }

        window.addEventListener("keydown", (event) => {
            this.keyboard.add(event.code);
            if (event.code === "Space") {
                this.state.skillPressed = true;
            }
            if (event.code === "Escape") {
                this.state.pausePressed = true;
            }
        });

        window.addEventListener("keyup", (event) => {
            this.keyboard.delete(event.code);
        });

        this.bindJoystick();
        this.bindAimPad();
    }

    bindJoystick() {
        const zone = this.elements.joystickZone;
        const stick = this.elements.joystickStick;
        const radius = () => zone.clientWidth * (this.isMobile ? 0.48 : 0.32);

        const updateStick = (clientX, clientY) => {
            const rect = zone.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const dx = clientX - centerX;
            const dy = clientY - centerY;
            const distance = Math.hypot(dx, dy);
            const limit = radius();
            const nx = distance > 0 ? dx / distance : 0;
            const ny = distance > 0 ? dy / distance : 0;
            const amount = clamp(distance / limit, 0, 1);
            const moveX = nx * amount;
            const moveY = ny * amount;
            this.state.moveX = moveX;
            this.state.moveY = moveY;
            stick.style.transform = `translate(calc(-50% + ${moveX * limit}px), calc(-50% + ${moveY * limit}px))`;
        };

        zone.addEventListener("pointerdown", (event) => {
            this.joystickPointerId = event.pointerId;
            updateStick(event.clientX, event.clientY);
            zone.setPointerCapture(event.pointerId);
        });

        zone.addEventListener("pointermove", (event) => {
            if (event.pointerId === this.joystickPointerId) {
                updateStick(event.clientX, event.clientY);
            }
        });

        const reset = (event) => {
            if (event.pointerId === this.joystickPointerId) {
                this.joystickPointerId = null;
                this.state.moveX = 0;
                this.state.moveY = 0;
                stick.style.transform = "translate(-50%, -50%)";
            }
        };

        zone.addEventListener("pointerup", reset);
        zone.addEventListener("pointercancel", reset);
    }

    bindAimPad() {
        const zone = this.elements.aimZone;
        const reticle = this.elements.aimReticle;
        const radius = () => zone.clientWidth * (this.isMobile ? 0.46 : 0.34);

        const updateAim = (clientX, clientY) => {
            const rect = zone.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const dx = clientX - centerX;
            const dy = clientY - centerY;
            const distance = Math.hypot(dx, dy);
            const nx = distance > 0 ? dx / distance : 1;
            const ny = distance > 0 ? dy / distance : 0;
            const limited = Math.min(distance, radius());
            this.state.aimX = nx;
            this.state.aimY = ny;
            reticle.style.transform = `translate(calc(-50% + ${nx * limited}px), calc(-50% + ${ny * limited}px))`;
        };

        zone.addEventListener("pointerdown", (event) => {
            this.aimPointerId = event.pointerId;
            this.state.aimActive = true;
            this.state.autoAimRequested = false;
            this.state.firing = true;
            zone.setPointerCapture(event.pointerId);
            updateAim(event.clientX, event.clientY);
        });

        zone.addEventListener("pointermove", (event) => {
            if (event.pointerId === this.aimPointerId) {
                updateAim(event.clientX, event.clientY);
            }
        });

        const reset = (event) => {
            if (event.pointerId === this.aimPointerId) {
                this.aimPointerId = null;
                this.state.aimActive = false;
                this.state.firing = false;
                reticle.style.transform = "translate(-50%, -50%)";
            }
        };

        zone.addEventListener("pointerup", reset);
        zone.addEventListener("pointercancel", reset);

        window.addEventListener("mousemove", (event) => {
            const canvasRect = this.elements.canvas.getBoundingClientRect();
            if (
                event.clientX < canvasRect.left
                || event.clientX > canvasRect.right
                || event.clientY < canvasRect.top
                || event.clientY > canvasRect.bottom
            ) {
                return;
            }
            const scale = Math.max(canvasRect.width / designWidth, canvasRect.height / designHeight);
            const visibleWidth = canvasRect.width / scale;
            const visibleHeight = canvasRect.height / scale;
            const relativeX = ((event.clientX - canvasRect.left) / canvasRect.width - 0.5) * visibleWidth;
            const relativeY = ((event.clientY - canvasRect.top) / canvasRect.height - 0.5) * visibleHeight;
            const distance = Math.hypot(relativeX, relativeY) || 1;
            this.state.aimX = relativeX / distance;
            this.state.aimY = relativeY / distance;
        });

        window.addEventListener("mousedown", () => {
            this.state.firing = true;
        });
        window.addEventListener("mouseup", () => {
            this.state.firing = false;
        });
    }

    consumeFrameState() {
        const keyboardX = (this.keyboard.has("KeyD") || this.keyboard.has("ArrowRight") ? 1 : 0)
            - (this.keyboard.has("KeyA") || this.keyboard.has("ArrowLeft") ? 1 : 0);
        const keyboardY = (this.keyboard.has("KeyS") || this.keyboard.has("ArrowDown") ? 1 : 0)
            - (this.keyboard.has("KeyW") || this.keyboard.has("ArrowUp") ? 1 : 0);

        if (this.joystickPointerId === null) {
            this.state.moveX = keyboardX;
            this.state.moveY = keyboardY;
        }

        const snapshot = { ...this.state };
        this.state.skillPressed = false;
        this.state.pausePressed = false;
        return snapshot;
    }
}
