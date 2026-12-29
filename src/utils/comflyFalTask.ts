import type { HistoryItem } from '../types';
import { pickFalImageUrls } from './falComflyApi';
import { pickHunyuan3dFalResult, type Hunyuan3dFalResult } from './hunyuan3dFal';
import { platformApiFetch, type PlatformAuth } from './platformApi';
import { loadEndpointConnections, sharedEndpointId } from '../config/endpointConnections';

export type ComflyFalTaskRecord = {
    taskId: string;
    requestId: string;
    modelPath: string;
    prompt: string;
    status: string;
    createdAt: number;
    imageUrls: string[];
    model3d: Hunyuan3dFalResult | null;
    raw: Record<string, unknown>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function readString(...values: unknown[]): string {
    for (const value of values) {
        const text = String(value || '').trim();
        if (text) return text;
    }
    return '';
}

function normalizePrompt(value: string): string {
    return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function extractPromptFromComflyFalInput(raw: unknown): string {
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return '';
        try {
            return extractPromptFromComflyFalInput(JSON.parse(trimmed));
        } catch {
            return trimmed;
        }
    }
    const rec = asRecord(raw);
    if (!rec) return '';
    return readString(rec.prompt, rec.positive_prompt, rec.caption);
}

export function extractFalModelPathFromUrl(url: string): string {
    const text = String(url || '').trim();
    if (!text) return '';
    const marker = '/fal/';
    const idx = text.toLowerCase().indexOf(marker);
    const rest = idx >= 0 ? text.slice(idx + marker.length) : text.replace(/^https?:\/\/[^/]+\//, '');
    return rest.replace(/\/requests\/[^/]+(?:\/status)?\/?$/i, '').replace(/^\/+|\/+$/g, '');
}

export function parseComflyFalTaskRecord(raw: unknown): ComflyFalTaskRecord | null {
    const rec = asRecord(raw);
    if (!rec) return null;
    const data = asRecord(rec.data) || rec;
    const nested = asRecord(data.data) || data;
    const properties = asRecord(rec.properties);
    const taskId = readString(rec.task_id, rec.taskId, data.request_id, data.requestId, rec.request_id);
    if (!taskId) return null;
    const responseUrl = readString(data.response_url, rec.response_url, nested.response_url);
    const statusUrl = readString(data.status_url, rec.status_url);
    const modelPath = extractFalModelPathFromUrl(responseUrl || statusUrl);
    const prompt = extractPromptFromComflyFalInput(properties?.input)
        || extractPromptFromComflyFalInput(rec.prompt)
        || extractPromptFromComflyFalInput(nested.prompt);
    const imageUrls = pickFalImageUrls(nested);
    return {
        taskId,
        requestId: readString(data.request_id, data.requestId, rec.request_id, rec.requestId, taskId),
        modelPath,
        prompt,
        status: readString(data.status, rec.status, nested.status).toUpperCase(),
        createdAt: Number(rec.created_at || rec.submit_time || rec.updated_at || 0) || 0,
        imageUrls: imageUrls.length ? imageUrls : pickFalImageUrls(data).length ? pickFalImageUrls(data) : pickFalImageUrls(rec),
        model3d: pickHunyuan3dFalResult(nested) || pickHunyuan3dFalResult(data) || pickHunyuan3dFalResult(rec),
        raw: rec,
    };
}

function unwrapTaskList(payload: unknown): unknown[] {
    const rec = asRecord(payload);
    if (Array.isArray(payload)) return payload;
    if (!rec) return [];
    const data = rec.data;
    if (Array.isArray(data)) return data;
    const bag = asRecord(data);
    if (!bag) return [];
    if (Array.isArray(bag.items)) return bag.items;
    if (Array.isArray(bag.data)) return bag.data;
    if (Array.isArray(bag.records)) return bag.records;
    if (Array.isArray(bag.list)) return bag.list;
    return [];
}

export function matchComflyFalTaskForHistory(
    item: Pick<HistoryItem, 'prompt' | 'startTime' | 'falModelPath' | 'type'>,
    tasks: ComflyFalTaskRecord[],
): ComflyFalTaskRecord | null {
    const prompt = normalizePrompt(String(item.prompt || ''));
    const wantedPath = String(item.falModelPath || '').trim().toLowerCase();
    const want3d = item.type === '3d';
    const scored = tasks
        .map((task) => {
            const taskPrompt = normalizePrompt(task.prompt);
            const path = task.modelPath.toLowerCase();
            const kindOk = want3d
                ? Boolean(task.model3d || path.includes('3d') || path.includes('hunyuan') || path.includes('tripo'))
                : Boolean(task.imageUrls.length > 0 || (!path.includes('hunyuan-3d') && !path.includes('/3d/')));
            if (!kindOk) return null;
            let score = 0;
            if (wantedPath && path && (path === wantedPath || path.includes(wantedPath) || wantedPath.includes(path))) {
                score += 8;
            }
            if (prompt && taskPrompt) {
                if (taskPrompt === prompt) score += 10;
                else if (taskPrompt.includes(prompt.slice(0, 24)) || prompt.includes(taskPrompt.slice(0, 24))) score += 6;
            }
            if (task.status === 'SUCCESS' || task.status === 'COMPLETED' || task.status === 'SUCCEEDED') score += 3;
            if (task.imageUrls.length || task.model3d) score += 2;
            const start = Number(item.startTime || 0);
            if (start > 0 && task.createdAt > 0) {
                const delta = Math.abs(task.createdAt * (task.createdAt > 1e12 ? 1 : 1000) - start);
                if (delta < 15 * 60 * 1000) score += 2;
            }
            return score > 0 ? { task, score } : null;
        })
        .filter((row): row is { task: ComflyFalTaskRecord; score: number } => Boolean(row))
        .sort((a, b) => b.score - a.score || b.task.createdAt - a.task.createdAt);
    return scored[0]?.task || null;
}

function readPlatformAuth(baseUrl: string, apiKey: string): PlatformAuth {
    let systemToken = '';
    let userId = '';
    try {
        const requested = sharedEndpointId(baseUrl);
        const active = sharedEndpointId(localStorage.getItem('qiaodoumayi_global_base_url') || '');
        if (requested && requested === active) {
            systemToken = localStorage.getItem('qiaodoumayi_platform_system_token') || '';
            userId = localStorage.getItem('qiaodoumayi_platform_user_id') || '';
        } else if (requested) {
            const platform = loadEndpointConnections()[requested]?.platform;
            systemToken = platform?.systemToken || '';
            userId = platform?.userId || '';
        }
    } catch {
        // ignore
    }
    return {
        baseUrl,
        systemToken: systemToken || apiKey,
        userId,
    };
}

export async function listComflyFalTasks(options: {
    apiKey: string;
    baseUrl: string;
}): Promise<ComflyFalTaskRecord[]> {
    const apiKey = String(options.apiKey || '').trim();
    const baseUrl = String(options.baseUrl || '').replace(/\/+$/, '');
    if (!apiKey || !baseUrl) return [];
    const auth = readPlatformAuth(baseUrl, apiKey);
    const paths = [
        '/api/task/self?p=1&page_size=50&platform=fal-ai',
        '/api/task/self?p=1&page_size=50',
    ];
    for (const path of paths) {
        try {
            const payload = await platformApiFetch({
                auth,
                path,
                assertSuccess: false,
            });
            const items = unwrapTaskList(payload)
                .map(parseComflyFalTaskRecord)
                .filter((item): item is ComflyFalTaskRecord => Boolean(item));
            if (items.length > 0) return items;
        } catch {
            // 管理端接口失败时换下一档，不直连 ai.comfly.org 以免 CORS
        }
    }
    return [];
}

export async function resolveComflyFalTaskForHistory(
    item: HistoryItem,
    options: { apiKey: string; baseUrl: string },
): Promise<ComflyFalTaskRecord | null> {
    const tasks = await listComflyFalTasks(options);
    if (tasks.length === 0) return null;
    return matchComflyFalTaskForHistory(item, tasks);
}
