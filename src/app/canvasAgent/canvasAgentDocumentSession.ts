const sessions = new Map<string, string>();
const storageKey = (projectId: string | null) => `atelier.canvasAgent.documentSession:${projectId ?? '__none__'}`;

function savedSession(projectId: string | null): string | undefined {
    const key = storageKey(projectId);
    try { return localStorage.getItem(key) || sessions.get(key); }
    catch { return sessions.get(key); }
}

/** Stable across app restarts; background access does not require visiting the canvas first. */
export function stableDocumentSessionId(projectId: string | null): string {
    const saved = savedSession(projectId);
    if (saved) return saved;
    const id = crypto.randomUUID(), key = storageKey(projectId);
    sessions.set(key, id);
    try { localStorage.setItem(key, id); } catch { /* Retain the identity for this app session. */ }
    return id;
}

export function matchesCanvasDocumentSession(projectId: string | null | undefined, documentSessionId: string | undefined): boolean {
    return !!projectId && !!documentSessionId && savedSession(projectId) === documentSessionId;
}
