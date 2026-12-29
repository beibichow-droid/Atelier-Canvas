import type { Director3DPersistedState } from './director3dPersistence';
import type { AspectRatio } from './types';

/** Live handle of the open 3D workbench, used by external agents; null while closed or still loading. */
export interface DirectorAgentPort {
    getScene: () => Director3DPersistedState;
    replaceScene: (scene: Director3DPersistedState) => void;
    /** Renders one camera's framed view; resolves a PNG data URL or null when nothing could be rendered. */
    captureCamera: (cameraId: string, aspectRatio?: AspectRatio) => Promise<string | null>;
    close: () => void;
}

let current: DirectorAgentPort | null = null;
const waiters = new Set<() => void>();

export function setDirectorAgentPort(port: DirectorAgentPort | null) {
    current = port;
    if (port) for (const wake of [...waiters]) wake();
}

export function getDirectorAgentPort() {
    return current;
}

export function waitForDirectorAgentPort(timeoutMs: number): Promise<DirectorAgentPort | null> {
    if (current) return Promise.resolve(current);
    return new Promise((resolve) => {
        const done = () => { waiters.delete(done); window.clearTimeout(timer); resolve(current); };
        const timer = window.setTimeout(done, timeoutMs);
        waiters.add(done);
    });
}
