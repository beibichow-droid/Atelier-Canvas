export const WORKAXIS_CANVAS_EVENT = 'atelier-workaxis-canvas';
export type WorkAxisCanvasCommand = 'save' | 'undo' | 'redo' | 'zoom-out' | 'zoom-in' | 'fit' |
    'pan-up' | 'pan-down' | 'pan-left' | 'pan-right';
export type WorkAxisCommand = WorkAxisCanvasCommand | 'home' | 'harness' | 'chat' | 'generation' |
    'plugins' | 'profile' | 'canvas' | 'projects' | 'new-chat' | 'dial-left' | 'dial-right' | 'dial-press';

const keys: Record<string, WorkAxisCommand> = {
    F13: 'home', F14: 'harness', F15: 'chat', F16: 'generation', F17: 'plugins', F18: 'profile',
    F19: 'canvas', F20: 'save', F21: 'projects', F22: 'new-chat', F23: 'undo', F24: 'redo',
};
const shiftedKeys: Record<string, WorkAxisCommand> = {
    F13: 'dial-left', F14: 'dial-right', F15: 'dial-press',
    F16: 'pan-up', F17: 'pan-right', F18: 'pan-down', F19: 'pan-left',
};

export function readWorkAxisShortcut(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'repeat' | 'isComposing' | 'defaultPrevented'>): WorkAxisCommand | null {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.metaKey) return null;
    const code = event.code || event.key;
    if (event.ctrlKey && event.shiftKey) return shiftedKeys[code] ?? null;
    if (event.ctrlKey || event.shiftKey) return null;
    return keys[code] ?? null;
}

export function relativeWorkAxisThread<T extends { id: string }>(threads: T[], activeId: string, step: -1 | 1): T | undefined {
    if (!threads.length) return undefined;
    const index = threads.findIndex(thread => thread.id === activeId);
    if (index === -1) return step === 1 ? threads[0] : threads[threads.length - 1];
    return threads[(index + step + threads.length) % threads.length];
}

export type WorkAxisCanvasRequest = { command: WorkAxisCanvasCommand; handled: boolean };
