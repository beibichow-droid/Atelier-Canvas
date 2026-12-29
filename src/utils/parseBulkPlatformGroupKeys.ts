import { isValidStoredTokenKey, normalizePlatformTokenKey } from './platformGroupTokens';

export interface ParsedGroupKeyEntry {
    group: string;
    key: string;
    isNewGroup: boolean;
}

export interface BulkGroupKeyParseResult {
    items: ParsedGroupKeyEntry[];
    skippedInvalid: number;
    unmatchedKeys: string[];
}

const NOISE_LABELS = new Set([
    'key',
    'api',
    'apikey',
    'api_key',
    'api-key',
    'token',
    'secret',
    'bearer',
    'authorization',
    'auth',
    'password',
    'value',
    'id',
    'status',
    'enabled',
    'disabled',
    'active',
    'http',
    'https',
    'url',
    'sk',
    'model',
    'type',
    'group',
    'name',
]);

const GROUP_SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._\-\u4e00-\u9fa5]{0,39}$/;
const SK_TOKEN_RE = /sk-[A-Za-z0-9._*\u2026-]+/g;
const MASKED_HINT_RE = /\*|\.{3}|…/;

function isUsableGroupKey(raw: string): boolean {
    const normalized = normalizePlatformTokenKey(raw);
    return (
        isValidStoredTokenKey(normalized) &&
        !normalized.startsWith('sk-soon-integration_') &&
        !normalized.startsWith('sk-soon-query_')
    );
}

function cleanGroupCandidate(raw: string): string {
    return raw
        .trim()
        .replace(/^[-*•·\d.)\]]+\s*/, '')
        .replace(/^(?:分组(?:名(?:称)?)?|group|name|token|备注)\s*[:：=]\s*/i, '')
        .replace(/^["'`]+|["'`,;:：]+$/g, '')
        .trim();
}

function stripTokenPrefix(name: string): string {
    return name
        .replace(/^platform-group-/i, '')
        .replace(/^qdm-/i, '')
        .trim();
}

function matchKnownGroup(candidate: string, knownByLower: Map<string, string>): string | null {
    const cleaned = cleanGroupCandidate(candidate);
    if (!cleaned) return null;
    const direct = knownByLower.get(cleaned.toLowerCase());
    if (direct) return direct;
    const stripped = stripTokenPrefix(cleaned);
    if (stripped) {
        const byStripped = knownByLower.get(stripped.toLowerCase());
        if (byStripped) return byStripped;
    }
    return null;
}

function extractCleanRawKey(raw: string): string {
    return raw
        .trim()
        .replace(/^bearer\s+/i, '')
        .replace(/^["'`]+|["'`,;)\]}]+$/g, '')
        .trim();
}

function isKeyLikeString(raw: string): boolean {
    const t = extractCleanRawKey(raw);
    if (!t) return false;
    return /^sk-/i.test(t) || (MASKED_HINT_RE.test(t) && t.length >= 6);
}

/**
 * 智能解析用户从平台后台、表格、聊天记录或 JSON 粘贴的分组 API Key 文本。
 * 支持：
 * 1. JSON 对象 / 数组 / Soon 同步返回结构
 * 2. 单行映射（`default: sk-...`、`svip = sk-...`、`vip\tsk-...`、`qdm-fal sk-...`、`fal → sk-...`）
 * 3. 多行卡片/表格复制（分组名在上方 1~3 行，密钥在下方）
 */
export function parseBulkPlatformGroupKeys(
    rawText: string,
    knownGroups: readonly string[] = [],
): BulkGroupKeyParseResult {
    const source = String(rawText || '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .trim()
        .replace(/^```(?:\w+)?\s*\n?/, '')
        .replace(/\n?```$/, '')
        .trim();

    if (!source) {
        return { items: [], skippedInvalid: 0, unmatchedKeys: [] };
    }

    const knownByLower = new Map<string, string>();
    for (const g of knownGroups) {
        const trimmed = g.trim();
        if (trimmed) knownByLower.set(trimmed.toLowerCase(), trimmed);
    }

    const matched = new Map<string, ParsedGroupKeyEntry>();
    let skippedInvalid = 0;
    const unmatchedKeys: string[] = [];

    const record = (groupName: string, rawKey: string, allowUnknown: boolean): boolean => {
        const keyCandidate = extractCleanRawKey(rawKey);
        if (!keyCandidate) return false;
        const known = matchKnownGroup(groupName, knownByLower);
        let targetGroup = known;
        if (!targetGroup && allowUnknown) {
            const stripped = stripTokenPrefix(cleanGroupCandidate(groupName));
            if (stripped && GROUP_SLUG_RE.test(stripped) && !NOISE_LABELS.has(stripped.toLowerCase())) {
                targetGroup = stripped;
            }
        }
        if (!targetGroup) return false;

        if (!isUsableGroupKey(keyCandidate)) {
            skippedInvalid += 1;
            return true;
        }
        const normalized = normalizePlatformTokenKey(keyCandidate);
        matched.set(targetGroup, {
            group: targetGroup,
            key: normalized,
            isNewGroup: !knownByLower.has(targetGroup.toLowerCase()),
        });
        return true;
    };

    // 1. JSON 解析路径
    if (source.startsWith('{') || source.startsWith('[')) {
        try {
            const parsed: unknown = JSON.parse(source);
            const handleObjectEntry = (entry: Record<string, unknown>) => {
                const groupVal =
                    (typeof entry.group === 'string' && entry.group) ||
                    (entry.group && typeof entry.group === 'object' && typeof (entry.group as { id?: unknown }).id === 'string'
                        ? (entry.group as { id: string }).id
                        : '') ||
                    (typeof entry.groupId === 'string' && entry.groupId) ||
                    (typeof entry.group_id === 'string' && entry.group_id) ||
                    (typeof entry.name === 'string' && entry.name) ||
                    (entry.key && typeof entry.key === 'object' && typeof (entry.key as { name?: unknown }).name === 'string'
                        ? (entry.key as { name: string }).name
                        : '');
                const keyVal =
                    typeof entry.apiKey === 'string' ? entry.apiKey
                        : typeof entry.api_key === 'string' ? entry.api_key
                            : typeof entry.key === 'string' ? entry.key
                                : typeof entry.token === 'string' ? entry.token
                                    : '';
                if (!groupVal) return;
                if (!keyVal) {
                    if (entry.apiKey === null || entry.api_key === null) skippedInvalid += 1;
                    return;
                }
                record(groupVal, keyVal, true);
            };

            if (Array.isArray(parsed)) {
                for (const item of parsed) {
                    if (item && typeof item === 'object' && !Array.isArray(item)) {
                        handleObjectEntry(item as Record<string, unknown>);
                    }
                }
            } else if (parsed && typeof parsed === 'object') {
                const root = parsed as Record<string, unknown>;
                if (Array.isArray(root.data)) {
                    for (const item of root.data) {
                        if (item && typeof item === 'object' && !Array.isArray(item)) {
                            handleObjectEntry(item as Record<string, unknown>);
                        }
                    }
                } else {
                    for (const [k, v] of Object.entries(root)) {
                        if (typeof v === 'string') {
                            if (!record(k, v, true) && isKeyLikeString(v)) {
                                if (isUsableGroupKey(v)) unmatchedKeys.push(normalizePlatformTokenKey(v));
                                else skippedInvalid += 1;
                            }
                        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
                            const nested = v as Record<string, unknown>;
                            const nestedKey =
                                typeof nested.apiKey === 'string' ? nested.apiKey
                                    : typeof nested.api_key === 'string' ? nested.api_key
                                        : typeof nested.key === 'string' ? nested.key
                                            : typeof nested.token === 'string' ? nested.token
                                                : '';
                            if (nestedKey) record(k, nestedKey, true);
                        }
                    }
                }
            }
            return {
                items: [...matched.values()],
                skippedInvalid,
                unmatchedKeys,
            };
        } catch {
            // 不是合法 JSON，继续走文本逐行识别
        }
    }

    // 2. 文本逐行 / 多行表格解析
    const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    let pendingGroup: { name: string; distance: number } | null = null;
    const bumpPending = () => {
        if (!pendingGroup) return;
        pendingGroup.distance += 1;
        if (pendingGroup.distance > 3) pendingGroup = null;
    };

    for (const line of lines) {
        // 2a. 尝试从同行提取 sk-... token
        const skMatches = line.match(SK_TOKEN_RE);
        if (skMatches && skMatches.length > 0) {
            const firstToken = skMatches[0];
            const tokenIndex = line.indexOf(firstToken);
            const beforeRaw = line
                .slice(0, tokenIndex)
                .replace(/\bbearer\b/gi, '')
                .replace(/\b(?:api[_\s-]?key|token|key)\b\s*[:：=]?\s*$/i, '')
                .replace(/[\s:：=,，;；|\t→>-]+$/g, '')
                .trim();

            if (beforeRaw) {
                // 如果左侧含多列（如表格粘贴），优先取最接近 key 或匹配已知分组的片段
                const parts = beforeRaw.split(/[\t|,，]+/).map((p) => p.trim()).filter(Boolean);
                let matchedBefore = false;
                for (let i = parts.length - 1; i >= 0; i--) {
                    const known = matchKnownGroup(parts[i], knownByLower);
                    if (known) {
                        record(known, firstToken, false);
                        matchedBefore = true;
                        pendingGroup = null;
                        break;
                    }
                }
                if (!matchedBefore) {
                    const wsTokens = beforeRaw.split(/[\t|,，\s]+/).map((p) => p.trim()).filter(Boolean);
                    for (let i = wsTokens.length - 1; i >= 0; i--) {
                        const known = matchKnownGroup(wsTokens[i], knownByLower);
                        if (known) {
                            record(known, firstToken, false);
                            matchedBefore = true;
                            pendingGroup = null;
                            break;
                        }
                    }
                }
                if (!matchedBefore) {
                    const lastPart = parts[parts.length - 1] || beforeRaw;
                    if (record(lastPart, firstToken, true)) {
                        pendingGroup = null;
                        continue;
                    }
                } else {
                    continue;
                }
            }

            // 左侧没有分组名：尝试结合上方 1~3 行捕获的分组名
            if (pendingGroup) {
                record(pendingGroup.name, firstToken, true);
                pendingGroup = null;
                continue;
            }

            // 兜底：有效 key 但无对应分组
            if (isUsableGroupKey(firstToken)) {
                unmatchedKeys.push(normalizePlatformTokenKey(firstToken));
            } else {
                skippedInvalid += 1;
            }
            continue;
        }

        // 2b. 检查无 sk- 前缀但带明确分隔符的键值对（如 default: <16+ char key>）
        const sepMatch = /^([^\t:：=]+?)\s*[:：=\t]\s*([^\s,，;；]+)$/.exec(line);
        if (sepMatch) {
            const left = sepMatch[1].trim();
            const right = extractCleanRawKey(sepMatch[2]);
            const known = matchKnownGroup(left, knownByLower);
            if (known && (isKeyLikeString(right) || /^[A-Za-z0-9_-]{20,}$/.test(right))) {
                record(known, right, false);
                pendingGroup = null;
                continue;
            }
        }

        // 2c. 独立分组名行（仅匹配已知分组或显式标注「分组: xxx」，避免误吃普通说明文字）
        const explicitGroupMatch = /^(?:分组(?:名(?:称)?)?|group)\s*[:：=]\s*(.+)$/i.exec(line);
        if (explicitGroupMatch) {
            const name = cleanGroupCandidate(explicitGroupMatch[1]);
            if (name) {
                pendingGroup = { name: matchKnownGroup(name, knownByLower) || stripTokenPrefix(name), distance: 0 };
                continue;
            }
        }
        const cells = line.split(/[\t|,\s]+/).map((cell) => cell.trim()).filter(Boolean);
        let foundKnown: string | null = null;
        for (const cell of cells) {
            const known = matchKnownGroup(cell, knownByLower);
            if (known) {
                foundKnown = known;
                break;
            }
        }
        if (foundKnown) {
            pendingGroup = { name: foundKnown, distance: 0 };
        } else {
            bumpPending();
        }
    }

    return {
        items: [...matched.values()],
        skippedInvalid,
        unmatchedKeys,
    };
}
