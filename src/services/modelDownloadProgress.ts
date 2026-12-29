import type { LocalModelDownloadProgress } from '../components/UI/LocalModelDownloadPanel';

type Download = { id: number; title: string; progress: LocalModelDownloadProgress; cancel?: () => void };
let nextId = 0;
let downloads: Download[] = [];
const listeners = new Set<() => void>();
export const modelDownloadSnapshot = () => downloads;
export const subscribeModelDownloads = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

// Downloads hidden inside browser inference still need visible byte progress.
export function beginModelDownload(title: string, cancel?: () => void) {
    const id = ++nextId;
    let closed = false;
    const publish = () => listeners.forEach(listener => listener());
    return {
        update(progress: LocalModelDownloadProgress) {
            if (closed) return;
            const entry = { id, title, progress, cancel };
            downloads = downloads.some(item => item.id === id) ? downloads.map(item => item.id === id ? entry : item) : [...downloads, entry];
            publish();
        },
        close() { if (closed) return; closed = true; downloads = downloads.filter(item => item.id !== id); publish(); },
    };
}
