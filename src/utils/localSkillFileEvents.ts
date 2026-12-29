/** Agent 写盘后通知已打开的预览刷新。不进 React。 */

export type LocalSkillFileWriteEvent = {
    rootPath: string;
    relPath: string;
    absPath: string;
};

type Listener = (event: LocalSkillFileWriteEvent) => void;

const listeners = new Set<Listener>();

export function subscribeLocalSkillFileWrite(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function emitLocalSkillFileWrite(event: LocalSkillFileWriteEvent): void {
    for (const listener of listeners) listener(event);
}
