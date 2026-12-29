type PauseFn = () => void;

let currentId: string | null = null;
let pauseCurrent: PauseFn | undefined;

/** 全画布同时只播一个音频（qiaodoumayi requestPlay / notifyPause） */
export function requestAudioPlay(id: string, pauseFn: PauseFn): void {
    if (currentId && currentId !== id) pauseCurrent?.();
    currentId = id;
    pauseCurrent = pauseFn;
}

export function notifyAudioPause(id: string): void {
    if (currentId !== id) return;
    currentId = null;
    pauseCurrent = undefined;
}

export function getPlayingAudioId(): string | null {
    return currentId;
}
