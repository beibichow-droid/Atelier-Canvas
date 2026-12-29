/**
 * Agent → canvas write lock. Separate from canvas-interacting so Agent commits
 * are not deferred behind their own lock (that would never flush).
 *
 * `pendingPublish` keeps React from copying stale state back onto the live
 * refs between a deferred write and the captured flush.
 */
let writeDepth = 0;
let pendingPublish = false;

export function beginCanvasAgentWrite(): void {
    writeDepth += 1;
}

export function endCanvasAgentWrite(): void {
    if (writeDepth > 0) writeDepth -= 1;
}

export function isCanvasAgentWriting(): boolean {
    return writeDepth > 0;
}

export function markCanvasAgentDocumentPending(): void {
    pendingPublish = true;
}

export function clearCanvasAgentDocumentPending(): void {
    pendingPublish = false;
}

/** False while Agent refs are ahead of React and must not be overwritten. */
export function isCanvasAgentDocumentLive(): boolean {
    return writeDepth === 0 && !pendingPublish;
}

export function resetCanvasAgentWriteForTests(): void {
    writeDepth = 0;
    pendingPublish = false;
}
