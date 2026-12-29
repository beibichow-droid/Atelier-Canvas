import { calcInputImageNodeDisplaySize } from '../utils/imageOptimizer';

export type SizeLabel = { w: number; h: number };

export type MaterialSaveRequestLike = {
    name: string;
    type?: 'image' | 'video' | 'audio' | 'file';
};

export type PoseLibraryPanelState = {
    open: boolean;
};

export function parseCanvasSizeLabel(raw: unknown): SizeLabel | null {
    if (typeof raw !== 'string') return null;
    const m = raw.trim().match(/^(\d+)\s*[×xX]\s*(\d+)$/);
    if (!m) return null;
    const w = Number(m[1]);
    const h = Number(m[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

export function calcWrappedInputImageNodeSize(naturalWidth: number, naturalHeight: number) {
    return calcInputImageNodeDisplaySize(naturalWidth, naturalHeight);
}

export function loadPoseLibraryPanelState(storageKey: string): PoseLibraryPanelState {
    try {
        const s = localStorage.getItem(storageKey);
        if (s) {
            const p = JSON.parse(s) as { open?: boolean };
            return { open: !!p?.open };
        }
    } catch {}
    return { open: false };
}

export function savePoseLibraryPanelState(storageKey: string, open: boolean) {
    try {
        localStorage.setItem(storageKey, JSON.stringify({ open }));
    } catch {}
}

export function sanitizeMaterialFileBaseName(name: string) {
    const raw = String(name || '').replace(/\.[^/.]+$/, '');
    const cleaned = raw
        .replace(/[\\/:*?"<>|]/g, ' ')
        .replace(/[\x00-\x1F\x7F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || '素材';
}

export function getMaterialSaveExtension(blob: Blob, request: MaterialSaveRequestLike) {
    const nameExt = request.name.trim().match(/\.([a-zA-Z0-9+]+)$/);
    if (nameExt) return nameExt[1].toLowerCase();

    const t = (blob.type || '').toLowerCase();
    if (t === 'audio/mp4' || t === 'audio/x-m4a') return 'm4a';
    if (t.startsWith('audio/mpeg') || t === 'audio/mp3') return 'mp3';
    if (t.startsWith('audio/')) {
        const sub = (t.split('/')[1] || '').split(';')[0].trim();
        if (sub === 'wav' || sub === 'wave') return 'wav';
        if (sub === 'ogg' || sub === 'oga') return 'ogg';
        if (sub === 'flac') return 'flac';
        if (sub === 'aac') return 'aac';
        if (sub === 'opus') return 'opus';
        if (sub === 'mp4') return 'm4a';
        if (sub && /^[a-z0-9]+$/i.test(sub)) return sub;
        return 'mp3';
    }
    if (t === 'video/mp4' || t.includes('mp4')) return 'mp4';
    if (t.startsWith('video/')) {
        const sub = (t.split('/')[1] || 'mp4').split(';')[0].trim();
        return sub.replace(/[^a-z0-9]/gi, '') || 'mp4';
    }
    if (t.startsWith('image/')) return (t.split('/')[1] || 'png').replace('jpeg', 'jpg').split(';')[0].trim();
    if (request.type === 'video') return 'mp4';
    if (request.type === 'audio') return 'mp3';
    return 'png';
}
