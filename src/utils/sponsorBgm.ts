/**
 * 赞助墙 BGM：Vite 打包的 mp3 + 单例 HTMLAudioElement（new Audio）
 * WebView2 / Tauri 下比 <audio ref> 更容易在用户点击后成功出声
 */
import sponsorBgmBundledUrl from '../assets/audio/sponsor-bgm.mp3?url';

export const SPONSOR_BGM_BUNDLED_URL: string = sponsorBgmBundledUrl;

let sponsorBgmInstance: HTMLAudioElement | null = null;

export function ensureSponsorBgmAudio(): HTMLAudioElement {
    if (!sponsorBgmInstance) {
        const a = new Audio(SPONSOR_BGM_BUNDLED_URL);
        a.loop = true;
        a.volume = 1;
        a.preload = 'auto';
        sponsorBgmInstance = a;
    }
    return sponsorBgmInstance;
}

/** 必须在用户点击等手势回调里同步调用（可再 void .catch） */
export function playSponsorBgmFromUserGesture(): Promise<void> {
    const a = ensureSponsorBgmAudio();
    a.muted = false;
    a.volume = 1;
    return a.play();
}

export function pauseSponsorBgm(): void {
    if (!sponsorBgmInstance) return;
    sponsorBgmInstance.pause();
    sponsorBgmInstance.currentTime = 0;
}

export function setSponsorBgmMuted(muted: boolean): void {
    ensureSponsorBgmAudio().muted = muted;
}
