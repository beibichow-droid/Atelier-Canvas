/**
 * 生成历史提示词旁路：权威源为 history_db.history_prompts；
 * 旧版缓存目录 localStorage/qiaodoumayi_history_prompts.json 仅作迁移/降级。
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';
import type { HistoryItem } from '../types';
import { isHistoryPromptPreview, preferFullHistoryPrompt } from './historyListLoadPolicy';
import {
    ensureHistorySqlite,
    historySqliteGetMeta,
    historySqliteGetPrompt,
    historySqliteSetMeta,
    historySqliteUpsertPrompts,
    PROMPTS_SIDECAR_MIGRATED_META,
} from './historySqlite';

/** 旁路 key（落在缓存目录 localStorage/ 下，不进浏览器配额） */
export const HISTORY_PROMPTS_SIDECAR_KEY = `${STORAGE_KEYS.HISTORY}_prompts`;

type PromptMap = Record<string, string>;

function isUsableFullPrompt(prompt: string | undefined | null): prompt is string {
    return typeof prompt === 'string' && !!prompt.trim() && !isHistoryPromptPreview(prompt);
}

function parsePromptMap(raw: string | null | undefined): PromptMap {
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw) as PromptMap;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

async function readPromptMap(): Promise<PromptMap> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (!localCacheManager.isAvailable()) return {};
        const raw = await localCacheManager.readDiskLocalStorageEntry(HISTORY_PROMPTS_SIDECAR_KEY);
        return parsePromptMap(raw);
    } catch {
        return {};
    }
}

async function writePromptMap(map: PromptMap): Promise<void> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (!localCacheManager.isAvailable()) return;
        await localCacheManager.writeDiskLocalStorageEntry(
            HISTORY_PROMPTS_SIDECAR_KEY,
            JSON.stringify(map),
        );
    } catch (e) {
        console.warn('[historyPromptSidecar] 写入失败:', e);
    }
}

/** 按 taskId 取全文：SQLite 优先，旁路 JSON 降级 */
export async function lookupHistoryPromptSidecar(taskId: string): Promise<string | null> {
    const id = String(taskId || '').trim();
    if (!id) return null;
    try {
        if (await ensureHistorySqlite()) {
            const fromSql = await historySqliteGetPrompt(id);
            if (isUsableFullPrompt(fromSql)) return fromSql;
        }
    } catch {
        // ignore
    }
    const map = await readPromptMap();
    const prompt = map[id];
    return isUsableFullPrompt(prompt) ? prompt : null;
}

/**
 * 把条目里的非预览提示词写入 SQLite（预览永不覆盖全文）。
 * 旁路 JSON 仅在未完成迁移时双写；迁移后不再整表读写。
 */
export async function upsertHistoryPromptsToSidecar(
    items: Array<Pick<HistoryItem, 'id' | 'prompt'> | { id: string; prompt?: string }>,
): Promise<void> {
    if (!Array.isArray(items) || items.length === 0) return;

    const rows: Array<{ id: string; promptFull: string }> = [];
    for (const item of items) {
        const id = String(item?.id || '').trim();
        if (!id || !isUsableFullPrompt(item.prompt)) continue;
        rows.push({ id, promptFull: item.prompt });
    }
    if (!rows.length) return;

    let sqlOk = false;
    try {
        if (await ensureHistorySqlite()) {
            await historySqliteUpsertPrompts(rows);
            sqlOk = true;
        }
    } catch (e) {
        console.warn('[historyPromptSidecar] SQLite upsert failed:', e);
    }

    // 已迁完且 SQL 可用：不再整表读写旁路 JSON
    if (sqlOk) {
        try {
            const migrated = await historySqliteGetMeta(PROMPTS_SIDECAR_MIGRATED_META);
            if (migrated === '1') return;
        } catch {
            // fall through to dual-write
        }
    }

    const map = await readPromptMap();
    let changed = false;
    for (const row of rows) {
        const next = preferFullHistoryPrompt(row.promptFull, map[row.id]);
        if (next && next !== map[row.id]) {
            map[row.id] = next;
            changed = true;
        }
    }
    if (changed) await writePromptMap(map);
}

/** 一次性把旁路 JSON 灌入 history_prompts */
export async function migrateHistoryPromptSidecarToSqliteIfNeeded(): Promise<boolean> {
    if (!(await ensureHistorySqlite())) return false;
    const migrated = await historySqliteGetMeta(PROMPTS_SIDECAR_MIGRATED_META);
    if (migrated === '1') return true;
    try {
        const map = await readPromptMap();
        const entries = Object.entries(map)
            .map(([id, promptFull]) => ({
                id: String(id || '').trim(),
                promptFull: String(promptFull || '').trim(),
            }))
            .filter((p) => p.id && isUsableFullPrompt(p.promptFull));
        if (entries.length > 0) {
            const chunk = 200;
            for (let i = 0; i < entries.length; i += chunk) {
                await historySqliteUpsertPrompts(entries.slice(i, i + chunk));
            }
            console.log(`[historyPromptSidecar] migrated ${entries.length} prompts → SQLite`);
        }
        await historySqliteSetMeta(PROMPTS_SIDECAR_MIGRATED_META, '1');
        return true;
    } catch (e) {
        console.warn('[historyPromptSidecar] migrate failed:', e);
        return false;
    }
}
