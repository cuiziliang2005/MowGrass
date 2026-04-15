export function deriveHttpBase(serverUrl) {
    try {
        const parsed = new URL(serverUrl);
        parsed.protocol = parsed.protocol === "wss:" ? "https:" : "http:";
        parsed.pathname = "";
        parsed.search = "";
        parsed.hash = "";
        return parsed.origin;
    } catch {
        return "http://127.0.0.1:11760";
    }
}

async function fetchJson(serverUrl, path) {
    const response = await fetch(`${deriveHttpBase(serverUrl)}${path}`, {
        headers: {
            Accept: "application/json",
        },
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return response.json();
}

export async function fetchLeaderboard(serverUrl) {
    const payload = await fetchJson(serverUrl, "/leaderboard");
    return payload.leaderboard || [];
}

export async function fetchHistory(serverUrl) {
    const payload = await fetchJson(serverUrl, "/history");
    return payload.matches || [];
}