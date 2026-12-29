/** 脚本解析（脚本 V2）：剧本 → 镜头行 / 资产 / 双轨提示词。 */

import { extractJsonObjectText } from './shotBreakdown';

export type ScriptParseStage = 'confirm' | 'assets' | 'prompts';
export type ScriptParseStatus = 'idle' | 'running' | 'done' | 'failed';
export type ScriptParsePromptMode = 'concat' | 'smart';
export type ScriptParseAssetRole = 'character' | 'scene' | 'prop';
export type ScriptParsePromptStatus = 'idle' | 'generating' | 'done' | 'stale';
/** 节点上可改的约束；空字符串走默认。 */
export type ScriptParseConstraints = {
    characterSpec?: string;
    sceneSpec?: string;
    propSpec?: string;
    seedance25Rules?: string;
    globalStyle?: string;
};

export type ScriptParseAssetItem = {
    key: string;
    role: ScriptParseAssetRole;
    name: string;
    desc: string;
    outfit?: string;
    traits?: string;
    spec?: string;
    prompt?: string;
    imageUrl?: string;
    nodeId?: string;
};

export type ScriptParseShotRow = {
    shotNo: number;
    durationSec: number;
    scene: string;
    shotSize: string;
    lighting: string;
    dialogue: string;
    sfx: string;
    cameraMove: string;
    refs: {
        characters: string[];
        scenes: string[];
        props: string[];
    };
    prompt: {
        status: ScriptParsePromptStatus;
        imagePrompt: string;
        videoMotionPrompt: string;
        mode: ScriptParsePromptMode;
    };
};

export type ScriptParseResult = {
    scriptTitle: string;
    globalStyle: string;
    shotCount: number;
    rows: ScriptParseShotRow[];
    assets: {
        characters: ScriptParseAssetItem[];
        scenes: ScriptParseAssetItem[];
        props: ScriptParseAssetItem[];
    };
    model?: string;
    createdAt: string;
};

/** 0 = 由模型按叙事自行决定镜头数 */
export const DEFAULT_SCRIPT_PARSE_SHOT_COUNT = 0;
/** qiaodomayi 脚本节点自定义镜头上限 */
export const MAX_SCRIPT_PARSE_SHOT_COUNT = 24;
export const SCRIPT_PARSE_STAGES: Array<{ key: ScriptParseStage; label: string; hint: string }> = [
    { key: 'confirm', label: '确认镜头', hint: '核对时长 / 画面 / 景别 / 运镜' },
    { key: 'assets', label: '准备资产', hint: '角色 / 场景 / 道具设定' },
    { key: 'prompts', label: '合成提示词', hint: '分镜图 + 视频运动双轨' },
];

export const CHARACTER_TURNAROUND_SPEC =
    '高质量专业角色设定图，横向构图，纯白色纯净背景，中性摄影棚灯光，平光布光；布局必须是角色四视图：正面面部头部特写（占图片水平 1/3）+ [全身正面视图 + 全身左侧面视图 + 全身背面视图]（占剩余 2/3，并列排列），四个视图中间用淡灰色(#E2E2E2)的 2px 细线分割；无任何道具或背景物体，不得出现复杂动作、情绪表情、文字、水印、其他角色。';
export const SCENE_SHEET_SPEC =
    '高质量专业场景设定图，2×2 四视角大全景：正面中心线、左前45°、右前45°、背后；同一时间光线与材质；禁人物入画；正视图对称；完整空间层次。';
export const PROP_SHEET_SPEC =
    '高质量专业道具设定图，六视图：正、后、左、右、俯、仰，正交投影，禁透视畸变，禁人物/场景/水印，白底或中性背景，材质清晰。';

/** qiaodomayi styleDescription 句式：题材 + 美术 + 媒介 + 色彩基调 + 光影特征 + 画质 */
export const SCRIPT_PARSE_GLOBAL_STYLE_PRESET =
    '{题材}题材，{美术风格}，{媒介}。色彩基调以{主色与对比}为主，辅以{辅色}；光影特征采用{光影手法}；画质呈现{画质与笔触}。';
export const SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE =
    '盛唐古风题材，新国风二次元美术风格，2D动漫媒介。色彩基调以高对比度、高饱和度的盛唐金红为主，辅以深邃幽蓝与帝王黑金；光影特征采用史诗感的伦勃朗光与强逆光剪影，伴有神圣感的丁达尔效应；画质呈现高清电影感动漫质感，精致的赛璐璐平涂结合局部厚涂笔触。';

export function defaultAssetSpec(role: ScriptParseAssetRole): string {
    if (role === 'character') return CHARACTER_TURNAROUND_SPEC;
    if (role === 'scene') return SCENE_SHEET_SPEC;
    return PROP_SHEET_SPEC;
}

export function resolveAssetSpec(role: ScriptParseAssetRole, constraints?: ScriptParseConstraints | null): string {
    const custom =
        role === 'character' ? constraints?.characterSpec : role === 'scene' ? constraints?.sceneSpec : constraints?.propSpec;
    const trimmed = String(custom || '').trim();
    return trimmed || defaultAssetSpec(role);
}

export function assetRoleLabel(role: ScriptParseAssetRole): string {
    return role === 'character' ? '角色' : role === 'scene' ? '场景' : '道具';
}

export function listScriptParseAssets(result: ScriptParseResult): ScriptParseAssetItem[] {
    return [...result.assets.characters, ...result.assets.scenes, ...result.assets.props];
}

export function buildAssetSheetPrompt(
    item: Pick<ScriptParseAssetItem, 'role' | 'name' | 'desc' | 'outfit' | 'traits' | 'spec'>,
    globalStyle?: string,
): string {
    const identity = String(item.desc || '')
        .split(/[，。,\n]/)[0]
        ?.trim();
    const lines = [
        `名称：${item.name}${identity && identity !== item.name ? `，${identity}` : ''}。`,
        '',
        item.desc ? `描述：${item.desc}` : '',
        item.outfit ? `服装：${item.outfit}` : '',
        `特征：${item.traits || '无'}。`,
        '',
        `构图规范：${item.spec || resolveAssetSpec(item.role)}`,
        globalStyle?.trim() ? `\n[视觉风格：${globalStyle.trim()}]` : '',
    ];
    return lines.filter((line, i, arr) => line !== '' || arr[i - 1] !== '').join('\n').trim();
}

export function scriptParseMissingArtCounts(result: ScriptParseResult | null): { characters: number; scenes: number; props: number } {
    const count = (items: ScriptParseAssetItem[]) => items.filter((item) => !String(item.imageUrl || '').trim()).length;
    if (!result) return { characters: 0, scenes: 0, props: 0 };
    return {
        characters: count(result.assets.characters),
        scenes: count(result.assets.scenes),
        props: count(result.assets.props),
    };
}

export function readScriptParseShotCount(settings: Record<string, unknown> | undefined): number {
    const raw = Number(settings?.scriptParseShotCount);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(MAX_SCRIPT_PARSE_SHOT_COUNT, Math.max(1, Math.round(raw)));
}

export function readScriptParseConstraints(settings: Record<string, unknown> | undefined): ScriptParseConstraints {
    const text = (value: unknown) =>
        typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
    return {
        characterSpec: text(settings?.scriptParseCharacterSpec),
        sceneSpec: text(settings?.scriptParseSceneSpec),
        propSpec: text(settings?.scriptParsePropSpec),
        seedance25Rules: text(settings?.scriptParseSeedance25Rules),
        globalStyle: text(settings?.scriptParseGlobalStyle),
    };
}

export function readScriptParseStage(settings: Record<string, unknown> | undefined): ScriptParseStage {
    const raw = String(settings?.scriptParseStage || '');
    if (raw === 'assets' || raw === 'prompts' || raw === 'confirm') return raw;
    return 'confirm';
}

export function readScriptParseResult(settings: Record<string, unknown> | undefined): ScriptParseResult | null {
    const raw = settings?.scriptParseResult;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return normalizeScriptParseResult(raw);
}

export function scriptParseReadyCount(result: ScriptParseResult | null): number {
    if (!result) return 0;
    return result.rows.filter((row) => row.scene.trim().length > 0).length;
}

export function scriptParsePromptDoneCount(result: ScriptParseResult | null): number {
    if (!result) return 0;
    return result.rows.filter((row) => row.prompt.status === 'done' && row.prompt.imagePrompt.trim()).length;
}

export function scriptParseAssetTotal(result: ScriptParseResult | null): number {
    if (!result) return 0;
    return result.assets.characters.length + result.assets.scenes.length + result.assets.props.length;
}

export type ScriptSceneSpan = { text: string; kind: 'text' | 'character' | 'scene' | 'prop' };
export type ScriptMentionSpan = {
    text: string;
    kind: 'text' | 'mention';
    name?: string;
    role?: ScriptParseAssetRole;
};

function stripAssetNameAlias(name: string): string {
    return String(name || '')
        .replace(/\s*[（(][^）)]*[）)]\s*/g, '')
        .trim();
}

function assetAliasCatalog(
    result: ScriptParseResult | null,
): Array<{ alias: string; name: string; role: ScriptParseAssetRole; key: string }> {
    if (!result) return [];
    const items = listScriptParseAssets(result).filter((item) => item.name.length >= 1);
    const strippedCount = new Map<string, number>();
    for (const item of items) {
        const stripped = stripAssetNameAlias(item.name);
        if (stripped && stripped !== item.name) {
            strippedCount.set(stripped, (strippedCount.get(stripped) || 0) + 1);
        }
    }
    const out: Array<{ alias: string; name: string; role: ScriptParseAssetRole; key: string }> = [];
    for (const item of items) {
        out.push({ alias: item.name, name: item.name, role: item.role, key: item.key });
        const stripped = stripAssetNameAlias(item.name);
        if (stripped && stripped !== item.name && strippedCount.get(stripped) === 1) {
            out.push({ alias: stripped, name: item.name, role: item.role, key: item.key });
        }
    }
    return out.sort((a, b) => b.alias.length - a.alias.length);
}

export function splitAtMentionSpans(text: string, result: ScriptParseResult | null): ScriptMentionSpan[] {
    const raw = String(text || '');
    if (!raw) return [];
    const names = assetAliasCatalog(result);
    if (!names.length) return [{ text: raw, kind: 'text' }];
    const spans: ScriptMentionSpan[] = [];
    let i = 0;
    let buf = '';
    const flush = () => {
        if (!buf) return;
        spans.push({ text: buf, kind: 'text' });
        buf = '';
    };
    while (i < raw.length) {
        const at = raw[i] === '@';
        const start = at ? i + 1 : i;
        const hit = names.find((item) => raw.startsWith(item.alias, start));
        if (hit && (at || hit.alias.length >= 2)) {
            flush();
            spans.push({ text: `@${hit.name}`, kind: 'mention', name: hit.name, role: hit.role });
            i = start + hit.alias.length;
            continue;
        }
        buf += raw[i];
        i += 1;
    }
    flush();
    return spans;
}

export function mentionizeAssetNames(text: string, result: ScriptParseResult): string {
    return splitAtMentionSpans(text, result)
        .map((span) => (span.kind === 'mention' ? `@${span.name}` : span.text))
        .join('');
}

function mergeRefKeys(primary: string[], extra: string[]): string[] {
    const seen = new Set(primary);
    const out = [...primary];
    for (const key of extra) {
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(key);
    }
    return out;
}

function textMentionsAsset(text: string, item: ScriptParseAssetItem, aliases: string[]): boolean {
    if (!text) return false;
    if (text.includes(`@${item.name}`) || text.includes(item.key)) return true;
    return aliases.some((alias) => alias.length >= 2 && text.includes(alias));
}

export function inferShotRefs(
    row: Pick<ScriptParseShotRow, 'scene' | 'refs' | 'prompt'>,
    result: ScriptParseResult,
): ScriptParseShotRow['refs'] {
    const hits = { characters: [] as string[], scenes: [] as string[], props: [] as string[] };
    const text = [row.scene, row.prompt?.imagePrompt, row.prompt?.videoMotionPrompt].filter(Boolean).join('\n');
    const catalog = assetAliasCatalog(result);
    for (const item of listScriptParseAssets(result)) {
        const aliases = catalog.filter((entry) => entry.key === item.key).map((entry) => entry.alias);
        if (!textMentionsAsset(text, item, aliases)) continue;
        if (item.role === 'character') hits.characters.push(item.key);
        else if (item.role === 'scene') hits.scenes.push(item.key);
        else hits.props.push(item.key);
    }
    return {
        characters: mergeRefKeys(row.refs?.characters || [], hits.characters),
        scenes: mergeRefKeys(row.refs?.scenes || [], hits.scenes),
        props: mergeRefKeys(row.refs?.props || [], hits.props),
    };
}

function ensureMentionedAssets(text: string, result: ScriptParseResult, items: ScriptParseAssetItem[]): string {
    let next = mentionizeAssetNames(text, result);
    for (const item of items) {
        if (!item.name) continue;
        if (!next.includes(`@${item.name}`)) next = `@${item.name} ${next}`.trim();
    }
    return next;
}

export function rewritePromptMentionsToSlots(
    text: string,
    result: ScriptParseResult,
    refs: ScriptParseAssetItem[],
): string {
    if (!refs.length) return String(text || '');
    const order = new Map<string, number>();
    refs.forEach((item, i) => {
        const slot = i + 1;
        order.set(item.name, slot);
        order.set(item.key, slot);
        const stripped = stripAssetNameAlias(item.name);
        if (stripped) order.set(stripped, slot);
    });
    let next = splitAtMentionSpans(text, result)
        .map((span) => {
            if (span.kind !== 'mention' || !span.name) return span.text;
            const slot = order.get(span.name);
            return slot ? `@${slot}` : span.text;
        })
        .join('');
    refs.forEach((_, i) => {
        const tag = `@${i + 1}`;
        if (!next.includes(tag)) next = `${tag} ${next}`.trim();
    });
    return next;
}

export function replacePromptVisualStyle(prompt: string, globalStyle?: string): string {
    const body = String(prompt || '')
        .replace(/\s*[,，]?\s*\[视觉风格：[^\]]*\]\s*$/g, '')
        .trimEnd();
    const style = String(globalStyle || '').trim();
    return style ? `${body}\n\n[视觉风格：${style}]` : body;
}

/** 改全局风格：资产/两轨尾部重写 `[视觉风格：…]`，已合成镜头标过期（qiaodomayi styleDescription 链路）。 */
export function applyScriptParseGlobalStyle(result: ScriptParseResult, globalStyle: string): ScriptParseResult {
    const next = String(globalStyle || '').trim();
    const dirty = next !== String(result.globalStyle || '').trim();
    const mapList = (items: ScriptParseAssetItem[]) =>
        items.map((item) => ({
            ...item,
            prompt: replacePromptVisualStyle(item.prompt || buildAssetSheetPrompt(item, next), next),
        }));
    return {
        ...result,
        globalStyle: next,
        assets: {
            characters: mapList(result.assets.characters),
            scenes: mapList(result.assets.scenes),
            props: mapList(result.assets.props),
        },
        rows: result.rows.map((row) => {
            if (!row.prompt.imagePrompt && !row.prompt.videoMotionPrompt) return row;
            return {
                ...row,
                prompt: {
                    ...row.prompt,
                    imagePrompt: replacePromptVisualStyle(row.prompt.imagePrompt, next),
                    videoMotionPrompt: replacePromptVisualStyle(row.prompt.videoMotionPrompt, next),
                    status: dirty && row.prompt.status === 'done' ? 'stale' : row.prompt.status,
                },
            };
        }),
    };
}

export function splitScriptSceneHighlights(scene: string, result: ScriptParseResult | null): ScriptSceneSpan[] {
    const text = String(scene || '');
    if (!text || !result) return text ? [{ text, kind: 'text' }] : [];
    const names: Array<{ name: string; kind: ScriptSceneSpan['kind'] }> = [
        ...result.assets.characters.map((item) => ({ name: item.name, kind: 'character' as const })),
        ...result.assets.scenes.map((item) => ({ name: item.name, kind: 'scene' as const })),
        ...result.assets.props.map((item) => ({ name: item.name, kind: 'prop' as const })),
    ]
        .filter((item) => item.name.length >= 2)
        .sort((a, b) => b.name.length - a.name.length);
    if (!names.length) return [{ text, kind: 'text' }];
    const spans: ScriptSceneSpan[] = [];
    let cursor = 0;
    while (cursor < text.length) {
        let hit: { at: number; name: string; kind: ScriptSceneSpan['kind'] } | null = null;
        for (const item of names) {
            const at = text.indexOf(item.name, cursor);
            if (at < 0) continue;
            if (!hit || at < hit.at) hit = { at, name: item.name, kind: item.kind };
        }
        if (!hit) {
            spans.push({ text: text.slice(cursor), kind: 'text' });
            break;
        }
        if (hit.at > cursor) spans.push({ text: text.slice(cursor, hit.at), kind: 'text' });
        spans.push({ text: hit.name, kind: hit.kind });
        cursor = hit.at + hit.name.length;
    }
    return spans.filter((span) => span.text.length > 0);
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function asNumber(value: unknown, fallback = 0): number {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function asStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.map((item) => asString(item)).filter(Boolean);
}

function assetKey(role: ScriptParseAssetRole, index: number, name: string): string {
    const slug = name.replace(/\s+/g, '').slice(0, 12) || role;
    return `${role}-${index + 1}-${slug}`;
}

function normalizeAsset(
    raw: unknown,
    role: ScriptParseAssetRole,
    index: number,
    globalStyle?: string,
    constraints?: ScriptParseConstraints,
): ScriptParseAssetItem {
    const obj = asRecord(raw);
    const name = asString(obj.name) || `${assetRoleLabel(role)}${index + 1}`;
    const desc = asString(obj.desc) || asString(obj.description) || asString(obj.text);
    const outfit = asString(obj.outfit) || undefined;
    const traits = asString(obj.traits) || asString(obj.feature) || undefined;
    const spec = asString(obj.spec) || resolveAssetSpec(role, constraints);
    const item: ScriptParseAssetItem = {
        key: asString(obj.key) || assetKey(role, index, name),
        role,
        name,
        desc,
        outfit,
        traits,
        spec,
        imageUrl: asString(obj.imageUrl) || asString(obj.image) || undefined,
        nodeId: asString(obj.nodeId) || undefined,
    };
    item.prompt = asString(obj.prompt) || buildAssetSheetPrompt(item, globalStyle);
    return item;
}

function normalizePrompt(raw: unknown): ScriptParseShotRow['prompt'] {
    const obj = asRecord(raw);
    const imagePrompt = asString(obj.imagePrompt) || asString(obj.image) || asString(obj.storyboard);
    const videoMotionPrompt = asString(obj.videoMotionPrompt) || asString(obj.video) || asString(obj.motion);
    const statusRaw = asString(obj.status);
    const status: ScriptParsePromptStatus =
        statusRaw === 'done' || statusRaw === 'generating' || statusRaw === 'stale' || statusRaw === 'idle'
            ? statusRaw
            : imagePrompt
              ? 'done'
              : 'idle';
    const mode: ScriptParsePromptMode = asString(obj.mode) === 'smart' ? 'smart' : 'concat';
    return { status, imagePrompt, videoMotionPrompt, mode };
}

function normalizeRow(raw: unknown, index: number): ScriptParseShotRow {
    const obj = asRecord(raw);
    const refsObj = asRecord(obj.refs);
    const shotNo = Math.max(1, Math.round(asNumber(obj.shotNo, index + 1)));
    const durationSec = Math.max(1, asNumber(obj.durationSec, asNumber(obj.duration, 8)));
    return {
        shotNo,
        durationSec,
        scene: asString(obj.scene) || asString(obj.content) || asString(obj.description),
        shotSize: asString(obj.shotSize) || asString(obj.camera) || asString(obj.shot_size),
        lighting: asString(obj.lighting) || asString(obj.light),
        dialogue: asString(obj.dialogue) || asString(obj.narration),
        sfx: asString(obj.sfx) || asString(obj.sound),
        cameraMove: asString(obj.cameraMove) || asString(obj.camera_move) || asString(obj.move),
        refs: {
            characters: asStringArray(refsObj.characters),
            scenes: asStringArray(refsObj.scenes),
            props: asStringArray(refsObj.props),
        },
        prompt: normalizePrompt(obj.prompt),
    };
}

export function normalizeScriptParseResult(raw: unknown, constraints?: ScriptParseConstraints): ScriptParseResult {
    const obj = asRecord(raw);
    const assetsObj = asRecord(obj.assets);
    const globalStyle = asString(obj.globalStyle) || asString(obj.style);
    const characters = (Array.isArray(assetsObj.characters) ? assetsObj.characters : []).map((item, i) =>
        normalizeAsset(item, 'character', i, globalStyle, constraints),
    );
    const scenes = (Array.isArray(assetsObj.scenes) ? assetsObj.scenes : []).map((item, i) =>
        normalizeAsset(item, 'scene', i, globalStyle, constraints),
    );
    const props = (Array.isArray(assetsObj.props) ? assetsObj.props : []).map((item, i) =>
        normalizeAsset(item, 'prop', i, globalStyle, constraints),
    );
    const rows = (Array.isArray(obj.rows) ? obj.rows : Array.isArray(obj.shots) ? obj.shots : []).map((item, i) =>
        normalizeRow(item, i),
    );
    const shotCount = rows.length || Math.max(1, asNumber(obj.shotCount, DEFAULT_SCRIPT_PARSE_SHOT_COUNT));
    const draft: ScriptParseResult = {
        scriptTitle: asString(obj.scriptTitle) || asString(obj.title) || '未命名剧本',
        globalStyle,
        shotCount,
        rows: rows.map((row, i) => ({ ...row, shotNo: i + 1 })),
        assets: { characters, scenes, props },
        model: asString(obj.model) || undefined,
        createdAt: asString(obj.createdAt) || new Date().toISOString(),
    };
    return {
        ...draft,
        rows: draft.rows.map((row) => ({ ...row, refs: inferShotRefs(row, draft) })),
    };
}

export function parseScriptParseResult(
    text: string,
    meta?: { model?: string; shotCount?: number; constraints?: ScriptParseConstraints },
): ScriptParseResult {
    const jsonStr = extractJsonObjectText(text);
    let parsed: unknown;
    try {
        parsed = JSON.parse(jsonStr);
    } catch {
        throw new Error('模型未返回可解析的 JSON，请换模型或缩短剧本后重试');
    }
    const result = normalizeScriptParseResult(parsed, meta?.constraints);
    if (result.rows.length === 0) throw new Error('未解析出镜头，请检查剧本内容');
    const style = resolveGlobalStyleConstraint(meta?.constraints);
    const sealed = style.mode === 'lock' ? applyScriptParseGlobalStyle(result, style.text) : result;
    return {
        ...sealed,
        rows: sealed.rows.map((row) => ({
            ...row,
            prompt: { status: 'idle', imagePrompt: '', videoMotionPrompt: '', mode: 'concat' },
        })),
        shotCount: sealed.rows.length,
        model: meta?.model || sealed.model,
        createdAt: new Date().toISOString(),
    };
}

function assetByKey(result: ScriptParseResult): Map<string, ScriptParseAssetItem> {
    const map = new Map<string, ScriptParseAssetItem>();
    for (const item of [...result.assets.characters, ...result.assets.scenes, ...result.assets.props]) {
        map.set(item.key, item);
        map.set(item.name, item);
    }
    return map;
}

function assetDesc(item: ScriptParseAssetItem | undefined): string {
    if (!item) return '';
    return [item.name, item.desc, item.outfit ? `服装：${item.outfit}` : '', item.traits ? `特征：${item.traits}` : '']
        .filter(Boolean)
        .join('，');
}

export const SEEDANCE_25_REF_RULES = `参考图使用规则：
角色参考图：只参考图中的角色形象；不参考角度/构图/姿势/表情；多视图时角色不得重复出现（除非分身）。
场景参考图：只参考场景位置/大小/形状/结构；不允许镜像或复制等视觉。
道具参考图：只参考道具大小/形状/结构；含正反面差异的道具需符合正反面逻辑。`;

export function resolveSeedance25Rules(constraints?: ScriptParseConstraints | null): string {
    const trimmed = String(constraints?.seedance25Rules || '').trim();
    return trimmed || SEEDANCE_25_REF_RULES;
}

/** 空 = 模型按默认句式生成；含 {占位} = 当句式；否则锁定为用户原文。 */
export function resolveGlobalStyleConstraint(constraints?: ScriptParseConstraints | null): {
    mode: 'generate' | 'preset' | 'lock';
    text: string;
} {
    const custom = String(constraints?.globalStyle || '').trim();
    if (!custom) return { mode: 'generate', text: SCRIPT_PARSE_GLOBAL_STYLE_PRESET };
    if (/{[^}]+}/.test(custom)) return { mode: 'preset', text: custom };
    return { mode: 'lock', text: custom };
}

export function concatPromptForRow(
    row: ScriptParseShotRow,
    result: ScriptParseResult,
    constraints?: ScriptParseConstraints,
): { imagePrompt: string; videoMotionPrompt: string } {
    const catalog = assetByKey(result);
    const refs = inferShotRefs(row, result);
    const refItems = (keys: string[]) =>
        keys.map((key) => catalog.get(key)).filter((item): item is ScriptParseAssetItem => Boolean(item));
    const characters = refItems(refs.characters);
    const scenes = refItems(refs.scenes);
    const props = refItems(refs.props);
    const sceneText = ensureMentionedAssets(row.scene, result, [...characters, ...scenes, ...props]);
    const named = (items: ScriptParseAssetItem[]) =>
        items.map((item) => `@${item.name}：${item.desc || assetDesc(item)}`).join('\n') || '无';
    const prev = result.rows.find((item) => item.shotNo === row.shotNo - 1);
    const imagePrompt = replacePromptVisualStyle(
        [sceneText, row.shotSize ? `景别：${row.shotSize}` : '', row.lighting ? `光影氛围：${row.lighting}` : '', row.cameraMove ? `运镜：${row.cameraMove}` : '']
            .filter(Boolean)
            .join('，'),
        result.globalStyle,
    );
    const videoMotionPrompt = replacePromptVisualStyle(
        [
            `出场角色：${named(characters)}`,
            '---',
            `背景场景：${named(scenes)}`,
            props.length ? `道具：${named(props)}` : '',
            '---',
            resolveSeedance25Rules(constraints),
            '---',
            `前一个分镜描述：${prev ? mentionizeAssetNames(prev.scene, result) : '故事开篇'}`,
            '当前分镜的分段描述：',
            `时间段：0-${row.durationSec}秒。`,
            `画面：${sceneText}`,
            '禁止：角色不得突然换装或消失，道具不得悬浮或跳变，面部不得扭曲、多指畸形。',
            `约束：保持${row.shotSize || '当前景别'}与既有站位；@资产只参考设定图形象，不参考角度/构图/姿势。`,
            '站位与朝向：按画面描述。',
            `运镜：${row.cameraMove || '固定'}`,
            `音效：${row.sfx || '环境底噪'}`,
            `输出约束：1.保持角色服饰与设定图一致 2.静态道具绝不能跳变 3.正反面逻辑正确 4.运镜连贯 5.时长约 ${row.durationSec} 秒 6.防面部扭曲/多指畸形`,
        ]
            .filter(Boolean)
            .join('\n'),
        result.globalStyle,
    );
    return { imagePrompt, videoMotionPrompt };
}

export function bindAssetNodeIds(
    result: ScriptParseResult,
    pairs: Array<{ key: string; nodeId: string }>,
): ScriptParseResult {
    const map = new Map(pairs.map((item) => [item.key, item.nodeId]));
    const patch = (items: ScriptParseAssetItem[]) =>
        items.map((item) => (map.has(item.key) ? { ...item, nodeId: map.get(item.key) } : item));
    return {
        ...result,
        assets: {
            characters: patch(result.assets.characters),
            scenes: patch(result.assets.scenes),
            props: patch(result.assets.props),
        },
    };
}

export function concatAllPrompts(
    result: ScriptParseResult,
    shotNo?: number,
    constraints?: ScriptParseConstraints,
): ScriptParseResult {
    return {
        ...result,
        rows: result.rows.map((row) => {
            if (shotNo != null && row.shotNo !== shotNo) return row;
            const prompts = concatPromptForRow(row, result, constraints);
            return {
                ...row,
                refs: inferShotRefs(row, result),
                prompt: {
                    status: prompts.imagePrompt ? 'done' : 'idle',
                    imagePrompt: prompts.imagePrompt,
                    videoMotionPrompt: prompts.videoMotionPrompt,
                    mode: 'concat',
                },
            };
        }),
    };
}

export function markPromptsGenerating(result: ScriptParseResult, shotNo?: number): ScriptParseResult {
    return {
        ...result,
        rows: result.rows.map((row) => {
            if (shotNo != null && row.shotNo !== shotNo) return row;
            return { ...row, prompt: { ...row.prompt, status: 'generating' } };
        }),
    };
}

export function applySmartPrompts(
    result: ScriptParseResult,
    prompts: Array<{ shotNo?: number; imagePrompt?: string; videoMotionPrompt?: string }>,
    onlyShotNo?: number,
    constraints?: ScriptParseConstraints,
): ScriptParseResult {
    const byNo = new Map<number, { imagePrompt?: string; videoMotionPrompt?: string }>();
    prompts.forEach((item, index) => {
        const shotNo = Math.round(Number(item.shotNo) || index + 1);
        byNo.set(shotNo, item);
    });
    return {
        ...result,
        rows: result.rows.map((row, index) => {
            if (onlyShotNo != null && row.shotNo !== onlyShotNo) return row;
            const hit = byNo.get(row.shotNo) || byNo.get(index + 1);
            if (!hit && onlyShotNo != null) return row;
            const fallback = concatPromptForRow(row, result, constraints);
            const imagePrompt = replacePromptVisualStyle(
                mentionizeAssetNames(asString(hit?.imagePrompt) || fallback.imagePrompt, result),
                result.globalStyle,
            );
            const videoMotionPrompt = replacePromptVisualStyle(
                mentionizeAssetNames(asString(hit?.videoMotionPrompt) || fallback.videoMotionPrompt, result),
                result.globalStyle,
            );
            return {
                ...row,
                prompt: {
                    status: imagePrompt ? 'done' : 'idle',
                    imagePrompt,
                    videoMotionPrompt,
                    mode: 'smart',
                },
            };
        }),
    };
}

export function parseSmartPromptPayload(text: string): Array<{ shotNo?: number; imagePrompt?: string; videoMotionPrompt?: string }> {
    const jsonStr = extractJsonObjectText(text);
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    const rows = Array.isArray(parsed.prompts)
        ? parsed.prompts
        : Array.isArray(parsed.rows)
          ? parsed.rows
          : Array.isArray(parsed.shots)
            ? parsed.shots
            : [];
    return rows.map((item) => {
        const obj = asRecord(item);
        return {
            shotNo: asNumber(obj.shotNo, 0) || undefined,
            imagePrompt: asString(obj.imagePrompt) || asString(obj.image),
            videoMotionPrompt: asString(obj.videoMotionPrompt) || asString(obj.video),
        };
    });
}

export function scriptParseComposeUsesCredits(mode: ScriptParsePromptMode): boolean {
    return mode === 'smart';
}

export function emptyAsset(
    role: ScriptParseAssetRole,
    index: number,
    globalStyle?: string,
    constraints?: ScriptParseConstraints,
): ScriptParseAssetItem {
    const name = `新${assetRoleLabel(role)}${index + 1}`;
    const item: ScriptParseAssetItem = {
        key: assetKey(role, index, name),
        role,
        name,
        desc: '',
        spec: resolveAssetSpec(role, constraints),
    };
    item.prompt = buildAssetSheetPrompt(item, globalStyle);
    return item;
}

export function emptyShotRow(shotNo: number): ScriptParseShotRow {
    return {
        shotNo,
        durationSec: 8,
        scene: '',
        shotSize: '中景',
        lighting: '',
        dialogue: '',
        sfx: '',
        cameraMove: '固定',
        refs: { characters: [], scenes: [], props: [] },
        prompt: { status: 'idle', imagePrompt: '', videoMotionPrompt: '', mode: 'concat' },
    };
}

export function scriptParseResultToMarkdown(result: ScriptParseResult): string {
    const lines = [
        `# ${result.scriptTitle || '脚本解析'}`,
        result.globalStyle ? `全局风格：${result.globalStyle}` : '',
        `镜头数：${result.rows.length}`,
        '',
        '## 分镜',
    ];
    result.rows.forEach((row) => {
        lines.push(
            `### 镜头 ${row.shotNo} · ${row.durationSec}s`,
            `- 画面：${row.scene || '—'}`,
            `- 景别：${row.shotSize || '—'}`,
            `- 光影：${row.lighting || '—'}`,
            `- 运镜：${row.cameraMove || '—'}`,
            `- 对白：${row.dialogue || '—'}`,
            `- 音效：${row.sfx || '—'}`,
            row.prompt.imagePrompt ? `- 分镜图提示词：${row.prompt.imagePrompt}` : '',
            row.prompt.videoMotionPrompt ? `- 视频运动提示词：${row.prompt.videoMotionPrompt}` : '',
            '',
        );
    });
    const assetBlock = (title: string, items: ScriptParseAssetItem[]) => {
        if (!items.length) return;
        lines.push(`## ${title}`);
        items.forEach((item) => {
            lines.push(`- ${item.name}：${item.prompt || [item.desc, item.outfit, item.traits].filter(Boolean).join('；') || '—'}`);
        });
        lines.push('');
    };
    assetBlock('角色', result.assets.characters);
    assetBlock('场景', result.assets.scenes);
    assetBlock('道具', result.assets.props);
    return lines.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n').trim();
}

export function buildScriptParseSystemPrompt(
    shotCount: number,
    extra?: string,
    constraints?: ScriptParseConstraints,
): string {
    const extraBlock = extra?.trim() ? `\n附加要求：\n${extra.trim()}\n` : '';
    const shotRule =
        shotCount > 0
            ? `请拆成约 ${shotCount} 个镜头（可按叙事增减 1–2 镜，但不要少于 1 镜）。`
            : '镜头数由你根据叙事自行决定，约 6–16 镜：转折多则多拆，过场可合并，不要为凑数灌水。';
    const characterSpec = resolveAssetSpec('character', constraints);
    const sceneSpec = resolveAssetSpec('scene', constraints);
    const propSpec = resolveAssetSpec('prop', constraints);
    const style = resolveGlobalStyleConstraint(constraints);
    const styleBlock =
        style.mode === 'lock'
            ? `globalStyle 必须原样使用用户指定的视觉风格，不要改写：${style.text}`
            : `globalStyle 必须按此预设写全（节点级全片公约，不要三个词打发）：${style.text}
示例：${SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE}`;
    return `你是影视剧本拆镜导演。把用户剧本理解成可拍摄的镜头表，并抽出角色/场景/道具资产。
${shotRule}
只输出 JSON，不要注释或 Markdown。字段：
{
  "scriptTitle": "剧名",
  "globalStyle": "按预设句式写全片视觉公约",
  "rows": [{
    "shotNo": 1,
    "durationSec": 8,
    "scene": "画面描述（主体+动作+空间）",
    "shotSize": "远景/全景/中景/近景/特写",
    "lighting": "光影氛围",
    "dialogue": "对白或旁白，可空",
    "sfx": "音效，可空",
    "cameraMove": "固定/推/拉/摇/移/跟/升降/手持",
    "refs": { "characters": ["角色key"], "scenes": ["场景key"], "props": ["道具key"] }
  }],
    "assets": {
    "characters": [{ "key": "character-1-名字", "name": "角色名", "desc": "身份外貌年龄体型发型", "outfit": "服装鞋帽配饰", "traits": "气质特征", "prompt": "设定图完整提示词" }],
    "scenes": [{ "key": "scene-1-名字", "name": "场景名", "desc": "空间与时代", "prompt": "场景设定图提示词" }],
    "props": [{ "key": "prop-1-名字", "name": "道具名", "desc": "外形用途", "prompt": "道具设定图提示词" }]
  }
}
要求：镜头边界贴合叙事转折；画面描述可直接当分镜；refs 必须引用 assets 里的 key。
${styleBlock}
拆镜时画面描述、光影氛围须服从 globalStyle，不要另开画风。
每个资产 prompt 必须用约束模板（中文，不要写成自由发挥）：
名称：{名字}，{身份一句话}。
描述：{外貌/空间/外形}
服装：{角色才写}
特征：{气质或材质}
构图规范：
角色：${characterSpec}
场景：${sceneSpec}
道具：${propSpec}
[视觉风格：与 globalStyle 一致]
${extraBlock}`;
}

export function buildScriptParseSmartPrompt(
    result: ScriptParseResult,
    shotNo?: number,
    constraints?: ScriptParseConstraints,
): string {
    const rows = shotNo != null ? result.rows.filter((row) => row.shotNo === shotNo) : result.rows;
    const compact = {
        scriptTitle: result.scriptTitle,
        globalStyle: result.globalStyle,
        rows: rows.map((row) => ({
            shotNo: row.shotNo,
            durationSec: row.durationSec,
            scene: row.scene,
            shotSize: row.shotSize,
            lighting: row.lighting,
            dialogue: row.dialogue,
            sfx: row.sfx,
            cameraMove: row.cameraMove,
            refs: row.refs,
        })),
        assets: result.assets,
    };
    const scope = shotNo != null ? `第 ${shotNo} 镜` : '每一镜';
    return `你是 Seedance 2.5 提示词合成器。根据分镜与资产，为${scope}生成两轨提示词。
只输出 JSON：{"prompts":[{"shotNo":1,"imagePrompt":"分镜图提示词","videoMotionPrompt":"视频运动提示词"}]}
这是约束生产：出场角色/场景/道具必须写成 @资产名（例如 @现代沈昭昭、@键盘），不要把设定图全文贴进画面句。@ 会绑定到对应设定图作为参考。
分镜图提示词：静态画面 = 嵌 @实体的画面描述 + 景别/构图 + 光影 + 末尾原样附上 [视觉风格：${result.globalStyle || '…'}]，不要运镜动词。
视频运动提示词必须按 Seedance 2.5 规范、用 --- 分段输出：
出场角色：@名：规格
---
背景场景：@名：规格
---
${resolveSeedance25Rules(constraints)}
---
前一个分镜描述：…
当前分镜的分段描述：
时间段：0-N秒。
画面：…
禁止：…
约束：…
站位与朝向：…
运镜：…
音效：…
输出约束：1.服饰一致 2.静态道具不跳变 3.正反面逻辑 4.运镜连贯 5.时长 6.防面部扭曲/多指畸形
[视觉风格：${result.globalStyle || '…'}]
素材：
${JSON.stringify(compact)}`;
}
