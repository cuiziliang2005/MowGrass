import { createReadStream, existsSync, statSync } from "fs";
import { createServer } from "http";
import { extname, join, normalize } from "path";

const port = Number(process.env.PORT || 8080);
const root = new URL("../client/", import.meta.url);
const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
};

createServer((request, response) => {
    const urlPath = request.url === "/" ? "/index.html" : request.url;
    const safePath = normalize(urlPath).replace(/^\/+/, "");
    const filePath = join(root.pathname, safePath);

    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
    }

    response.writeHead(200, {
        "content-type": types[extname(filePath)] || "application/octet-stream",
        "cache-control": "no-store",
    });
    createReadStream(filePath).pipe(response);
}).listen(port, "0.0.0.0", () => {
    console.log(`android-arena client available at http://0.0.0.0:${port}`);
});
