/** SoonStudio / New API 渠道分组：请求体 `group` + `X-Group`，与画布「Key 分组」不是同一件事。 */
import { soonDirectChatProtocol } from '../../utils/soonDirectChat';

const SKIP = new Set(['', '其他', 'unknown']);

export function readChannelGroups(row: Record<string, unknown> | undefined): string[] | undefined {
    if (!row) return;
    const raw = row.groups ?? row.enable_groups ?? row.channelGroups;
    if (!Array.isArray(raw)) return;
    const groups = [...new Set(raw.filter((value): value is string => typeof value === 'string').map((value) => value.trim()).filter((value) => value && !SKIP.has(value)))];
    return groups.length ? groups : undefined;
}

export function mergeChannelGroups(previous?: string[], next?: string[]): string[] | undefined {
    const groups = [...new Set([...(previous || []), ...(next || [])])];
    return groups.length ? groups : undefined;
}

export function isSoonStudioUrl(url: string): boolean {
    try { return new URL(url).hostname.toLowerCase().includes('soonstudio.ai'); }
    catch { return /soonstudio\.ai/i.test(String(url || '')); }
}

export function pickNewApiModelGroup(groups: string[] | undefined): string | undefined {
    if (!groups?.length) return;
    if (groups.includes('origin')) return 'origin';
    if (groups.includes('default')) return 'default';
    return groups[0];
}

/** SoonStudio 模型页 `#/model/typesafe/jev-latest` 的渠道分组。 */
export function isJevChatModel(modelName: string | undefined): boolean {
    return /^jev(?:$|[-_])/i.test(String(modelName || '').trim());
}

export function resolveProviderChatGroup(baseUrl: string, channelGroups?: string[], modelName?: string): string | undefined {
    const picked = pickNewApiModelGroup(channelGroups);
    if (picked) return picked;
    if (!isSoonStudioUrl(baseUrl)) return undefined;
    // Soon 直连由所选 Key 的分组策略路由，固定 origin 会覆盖用户选择。
    if (soonDirectChatProtocol(baseUrl, modelName)) return undefined;
    return isJevChatModel(modelName) ? 'typesafe' : 'origin';
}

export function newApiGroupHeaders(group: string | undefined): Record<string, string> {
    return group ? { 'X-Group': group } : {};
}

export function readSupportedModelGroupsFromError(errorText: string): string[] {
    const text = String(errorText || '');
    try {
        const parsed = JSON.parse(text) as { error?: { supported_groups?: unknown; message?: unknown }; supported_groups?: unknown };
        const raw = parsed?.error?.supported_groups ?? parsed?.supported_groups;
        if (Array.isArray(raw)) {
            const groups = raw.filter((value): value is string => typeof value === 'string' && value.trim().length > 0).map((value) => value.trim());
            if (groups.length) return groups;
        }
        const message = typeof parsed?.error?.message === 'string' ? parsed.error.message : text;
        const listed = message.match(/supported group:\s*([A-Za-z0-9_-]+)/i);
        if (listed?.[1]) return [listed[1]];
    } catch {
        const listed = text.match(/supported group:\s*([A-Za-z0-9_-]+)/i);
        if (listed?.[1]) return [listed[1]];
    }
    return [];
}

export function withNewApiModelGroup<T extends Record<string, unknown>>(body: T, group: string | undefined): T {
    if (!group) return body;
    return { ...body, group };
}
