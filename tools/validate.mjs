import { access } from "fs/promises";

const files = [
    "../client/index.html",
    "../client/styles.css",
    "../client/src/main.js",
    "../client/src/game.js",
    "../client/src/render.js",
    "../client/src/networkSession.js",
    "../client/src/serviceApi.js",
    "../server/persistenceStore.mjs",
    "../server/roomManager.mjs",
    "../server/index.mjs",
];

let ok = true;
for (const file of files) {
    try {
        await access(new URL(file, import.meta.url));
        console.log(`ok ${file}`);
    } catch {
        ok = false;
        console.error(`missing ${file}`);
    }
}

if (!ok) {
    process.exitCode = 1;
}
