// Opening waits for a detached command's durable changes before reading the same project.
const writes = new Map<string, Promise<unknown>>();
const openings = new Map<string, { done: Promise<void>; finish: () => void; finishOnCommit: boolean }>();

export function beginCanvasAgentProjectOpen(id: string, finishOnCommit = true) {
    let resolve!: () => void;
    const done = new Promise<void>(end => { resolve = end; });
    const finish = () => {
        if (openings.get(id)?.done === done) openings.delete(id);
        resolve();
    };
    openings.get(id)?.finish();
    openings.set(id, { done, finish, finishOnCommit });
    return finish;
}

export function finishCanvasAgentProjectOpen(id: string) {
    const opening = openings.get(id);
    if (opening?.finishOnCommit) opening.finish();
}

export function waitForCanvasAgentProjectOpen(id: string) {
    return openings.get(id)?.done;
}

export async function waitForCanvasAgentProjectWrite(id: string) {
    await writes.get(id)?.catch(() => {});
}

export async function withCanvasAgentProjectWrite<T>(id: string, run: () => Promise<T>): Promise<T> {
    if (openings.has(id) || writes.has(id)) throw new Error('project_busy: 原画布正在打开或保存，请重新读取原画布');
    const task = Promise.resolve().then(run);
    writes.set(id, task);
    try { return await task; }
    finally { if (writes.get(id) === task) writes.delete(id); }
}
