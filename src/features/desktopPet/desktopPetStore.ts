import { useSyncExternalStore } from 'react';
import { parsePetManifest, type CodexPetManifest } from './desktopPetFormat';

export const DESKTOP_PET_SETTINGS_KEY = 'qiaodoumayi_desktop_pet_v1';
export const DESKTOP_PET_INDEX_KEY = 'qiaodoumayi_desktop_pets_index_v1';
export const DESKTOP_PET_CHANGED_EVENT = 'qiaodoumayi-desktop-pet-changed';
export const BUNDLED_PET_ID = 'codex';

export type DesktopPetSize = 'small' | 'medium' | 'large';
export type DesktopPetLinkMode = 'all' | 'generate' | 'off';

export type DesktopPetSettings = {
    enabled: boolean;
    size: DesktopPetSize;
    activePetId: string;
    pos: { x: number; y: number } | null;
    linkMode: DesktopPetLinkMode;
    lookAtPointer: boolean;
    hoverAnimate: boolean;
    personality: string;
    notifyGeneration: boolean;
    notifyAgent: boolean;
    notifyCanvas: boolean;
    hourlyChime: boolean;
    chimeIntervalMinutes: number;
    speakReplies: boolean;
    speakNotifications: boolean;
};

export function clampChimeInterval(minutes: unknown): number {
    const n = Math.round(Number(minutes));
    return Number.isFinite(n) ? Math.min(240, Math.max(1, n)) : 60;
}

export type DesktopPetRecord = CodexPetManifest & {
    source: 'bundled' | 'imported';
    spritesheetUrl?: string;
};

const BUNDLED_PETS: DesktopPetRecord[] = ([
    ['codex', 'Codex · 小机器人', '蓝色的 Codex 创作伙伴。'],
    ['dewey', 'Dewey · 小水滴', '安静陪伴创作的小水滴。'],
    ['fireball', 'Fireball · 小火苗', '充满活力的小火苗。'],
    ['hoots', 'Hoots · 猫头鹰', '专注细节的猫头鹰伙伴。'],
    ['rocky', 'Rocky · 小石头', '稳稳陪你完成任务的小石头。'],
    ['seedy', 'Seedy · 小芽苗', '陪新灵感一起发芽的小伙伴。'],
    ['stacky', 'Stacky · 叠叠机器人', '陪你专注工作的叠叠机器人。'],
    ['bsod', 'BSOD · 蓝屏小伙伴', '调皮的蓝屏小伙伴。'],
    ['null-signal', 'Null Signal · 静默信号', '安静陪伴的黑色小机器人。'],
] as const).map(([id, displayName, description]): DesktopPetRecord => ({
    id, displayName, description,
    spriteVersionNumber: 2,
    spritesheetPath: 'spritesheet.webp',
    source: 'bundled',
    spritesheetUrl: `/desktop-pets/${id}/spritesheet.webp`,
}));
const BUNDLED_PET = BUNDLED_PETS[0];

const isBundledPetId = (id: string) => BUNDLED_PETS.some((pet) => pet.id === id);

const DEFAULT_SETTINGS: DesktopPetSettings = {
    enabled: true,
    size: 'medium',
    activePetId: BUNDLED_PET_ID,
    pos: null,
    linkMode: 'all',
    lookAtPointer: true,
    hoverAnimate: false,
    personality: '温柔、活泼、简洁的画布创作伙伴，称呼自己为麻衣。',
    notifyGeneration: true,
    notifyAgent: true,
    notifyCanvas: false,
    hourlyChime: false,
    chimeIntervalMinutes: 60,
    speakReplies: false,
    speakNotifications: false,
};

const listeners = new Set<() => void>();
let cachedSettings = DEFAULT_SETTINGS;
let cachedCatalog: DesktopPetRecord[] = BUNDLED_PETS;
let cacheReady = false;

function readStorage(key: string): string | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key: string, value: string): void {
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
        /* quota / private mode */
    }
}

function emit(): void {
    for (const listener of listeners) listener();
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(DESKTOP_PET_CHANGED_EVENT));
    }
}

function safeParse<T>(raw: string | null, fallback: T): T {
    if (!raw) return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

function normalizeSettings(raw: Partial<DesktopPetSettings> | null | undefined): DesktopPetSettings {
    const size = raw?.size === 'small' || raw?.size === 'large' ? raw.size : 'medium';
    const linkMode = raw?.linkMode === 'generate' || raw?.linkMode === 'off' ? raw.linkMode : 'all';
    const pos =
        raw?.pos && Number.isFinite(raw.pos.x) && Number.isFinite(raw.pos.y)
            ? { x: raw.pos.x, y: raw.pos.y }
            : null;
    return {
        enabled: raw?.enabled === true,
        size,
        activePetId: raw?.activePetId === 'miaomiao' ? BUNDLED_PET_ID : String(raw?.activePetId || BUNDLED_PET_ID),
        pos,
        linkMode,
        lookAtPointer: raw?.lookAtPointer !== false,
        hoverAnimate: raw?.hoverAnimate === true,
        personality: typeof raw?.personality === 'string' ? raw.personality.slice(0, 2000) : DEFAULT_SETTINGS.personality,
        notifyGeneration: raw?.notifyGeneration !== false,
        notifyAgent: raw?.notifyAgent !== false,
        notifyCanvas: raw?.notifyCanvas === true,
        hourlyChime: raw?.hourlyChime === true,
        chimeIntervalMinutes: clampChimeInterval(raw?.chimeIntervalMinutes ?? DEFAULT_SETTINGS.chimeIntervalMinutes),
        speakReplies: raw?.speakReplies === true,
        speakNotifications: raw?.speakNotifications === true,
    };
}

function readSettings(): DesktopPetSettings {
    const raw = readStorage(DESKTOP_PET_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return normalizeSettings(safeParse<Partial<DesktopPetSettings>>(raw, {}));
}

function readCatalog(): DesktopPetRecord[] {
    const imported = safeParse<DesktopPetRecord[]>(readStorage(DESKTOP_PET_INDEX_KEY), []).filter(
        (item) => item && item.source === 'imported' && item.id && !isBundledPetId(item.id),
    );
    return [...BUNDLED_PETS, ...imported];
}

function ensureCache(): void {
    if (cacheReady) return;
    cachedSettings = readSettings();
    cachedCatalog = readCatalog();
    cacheReady = true;
}

export function getDesktopPetSettings(): DesktopPetSettings {
    ensureCache();
    return cachedSettings;
}

export function setDesktopPetSettings(patch: Partial<DesktopPetSettings>): DesktopPetSettings {
    const next = normalizeSettings({ ...getDesktopPetSettings(), ...patch });
    cachedSettings = next;
    cacheReady = true;
    writeStorage(DESKTOP_PET_SETTINGS_KEY, JSON.stringify(next));
    emit();
    return next;
}

export function getDesktopPetCatalog(): DesktopPetRecord[] {
    ensureCache();
    return cachedCatalog;
}

function saveCatalog(records: DesktopPetRecord[]): void {
    const imported = records.filter((item) => item.source === 'imported' && !isBundledPetId(item.id));
    cachedCatalog = [...BUNDLED_PETS, ...imported];
    cacheReady = true;
    writeStorage(DESKTOP_PET_INDEX_KEY, JSON.stringify(imported));
    emit();
}

export function upsertImportedPet(record: DesktopPetRecord): DesktopPetRecord[] {
    const catalog = getDesktopPetCatalog().filter((item) => item.id !== record.id || item.source === 'bundled');
    const next = [...catalog.filter((item) => item.source === 'bundled'), record, ...catalog.filter((item) => item.source === 'imported' && item.id !== record.id)];
    saveCatalog(next);
    return next;
}

export function removeImportedPet(id: string): DesktopPetRecord[] {
    const next = getDesktopPetCatalog().filter((item) => item.id !== id || item.source === 'bundled');
    saveCatalog(next);
    const settings = getDesktopPetSettings();
    if (settings.activePetId === id) setDesktopPetSettings({ activePetId: BUNDLED_PET_ID });
    return next;
}

export function getActiveDesktopPet(): DesktopPetRecord {
    const settings = getDesktopPetSettings();
    return getDesktopPetCatalog().find((item) => item.id === settings.activePetId) ?? BUNDLED_PET;
}

export function subscribeDesktopPetSettings(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useDesktopPetSettings(): DesktopPetSettings {
    return useSyncExternalStore(subscribeDesktopPetSettings, getDesktopPetSettings, getDesktopPetSettings);
}

export function useDesktopPetCatalog(): DesktopPetRecord[] {
    return useSyncExternalStore(subscribeDesktopPetSettings, getDesktopPetCatalog, getDesktopPetCatalog);
}

export function recordFromManifest(manifest: CodexPetManifest, source: 'bundled' | 'imported', spritesheetUrl?: string): DesktopPetRecord {
    return { ...manifest, source, spritesheetUrl };
}

export function bundledPet(): DesktopPetRecord {
    return BUNDLED_PET;
}

export function parseImportedManifest(raw: unknown, fallbackId: string): CodexPetManifest {
    return parsePetManifest(raw, fallbackId);
}
