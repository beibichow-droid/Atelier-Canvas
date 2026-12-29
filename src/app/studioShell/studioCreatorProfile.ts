import { useEffect, useSyncExternalStore } from 'react';
import { readCreatorMeta, writeCreatorMeta } from '../../utils/creatorStatsStore';

export type CreatorProfile = { name: string; bio: string; avatar: string };
export const DEFAULT_CREATOR_PROFILE: CreatorProfile = { name: '创作者', bio: '把灵感，变成看得见的作品。', avatar: '' };
let profile = DEFAULT_CREATOR_PROFILE;
let loaded: Promise<void> | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function loadCreatorProfile(): Promise<void> {
    return loaded ||= readCreatorMeta<CreatorProfile>('profile').then(saved => {
        if (saved) {
            profile = { name: typeof saved.name === 'string' && saved.name.trim() ? saved.name.trim().slice(0, 32) : DEFAULT_CREATOR_PROFILE.name, bio: typeof saved.bio === 'string' ? saved.bio.slice(0, 100) : '', avatar: /^data:image\/(png|jpeg|webp);base64,/.test(saved.avatar) ? saved.avatar : '' };
            listeners.forEach(listener => listener());
        }
    }).catch(error => { loaded = undefined; throw error; });
}
export async function saveCreatorProfile(next: CreatorProfile): Promise<void> {
    const name = next.name.trim();
    if (!name) throw new Error('请填写昵称');
    const saved = { name: name.slice(0, 32), bio: next.bio.trim().slice(0, 100), avatar: next.avatar };
    await writeCreatorMeta('profile', saved);
    profile = saved;
    listeners.forEach(listener => listener());
}
export function useCreatorProfile() {
    useEffect(() => { void loadCreatorProfile().catch(() => {}); }, []);
    return useSyncExternalStore(subscribe, () => profile, () => DEFAULT_CREATOR_PROFILE);
}

export async function readLocalCreatorAvatar(file: File): Promise<string> {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('请选择 PNG、JPG、WebP 或 GIF 图片');
    if (file.size > 10 * 1024 * 1024) throw new Error('请选择小于 10 MB 的头像');
    const url = URL.createObjectURL(file);
    try {
        const image = new Image(); image.src = url; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
        const context = canvas.getContext('2d'); if (!context) throw new Error('头像处理失败');
        const size = Math.min(image.naturalWidth, image.naturalHeight);
        context.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 256, 256);
        return canvas.toDataURL('image/png');
    } finally { URL.revokeObjectURL(url); }
}
