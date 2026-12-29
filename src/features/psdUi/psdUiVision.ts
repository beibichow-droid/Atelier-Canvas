import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { readFileAsDataUrl } from '../../utils/tauriBinaryIpc';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { loadChatApiProtocol } from '../../utils/webSearchChat';
import type {
    PsdStructure,
    PsdStructureNode,
    PsdUiArtboard,
    PsdUiOverrideEntry,
    PsdUiOverrides,
    PsdUiPlan,
    PsdUiRules,
} from './psdUi';

export type AiSuggestionCategory = 'nineSlice' | 'merge' | 'split' | 'button' | 'solid' | 'skip' | 'slot' | 'text' | 'naming';

export type AiUiSuggestion = {
    layerId: number;
    currentName: string;
    category: AiSuggestionCategory;
    action: '9s' | 'no9s' | 'merge' | 'group' | 'btn' | 'img' | 'solid' | 'skip' | 'slot' | 'notext' | 'keeptext' | 'meta';
    nineSlice?: 'auto' | [number, number, number, number] | false;
    button?: boolean;
    name?: string;
    file?: string;
    role?: string;
    anchor?: string;
    slotKind?: string;
    reason: string;
};

export type AiAnalysisResult = {
    summary: string;
    suggestions: AiUiSuggestion[];
    rawText: string;
};

const VALID_ANCHORS = new Set([
    'stretch', 'top-stretch', 'bottom-stretch', 'left-stretch', 'right-stretch',
    'top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right',
    'bottom-left', 'bottom-center', 'bottom-right',
]);

const VALID_ACTIONS = new Set(['9s', 'no9s', 'merge', 'group', 'btn', 'img', 'solid', 'skip', 'slot', 'notext', 'keeptext', 'meta']);

const VALID_CATEGORIES = new Set<AiSuggestionCategory>([
    'nineSlice', 'merge', 'split', 'button', 'solid', 'skip', 'slot', 'text', 'naming',
]);

/** 将本地大图缩放并压成轻量 JPEG DataURL（最大边 1024px），防止网关请求体过大或超时。 */
async function compressPreviewDataUrl(dataUrl: string, maxEdge = 1024): Promise<string> {
    if (!dataUrl || typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('预览图解码失败'));
            el.src = dataUrl;
        });
        const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return dataUrl;
        ctx.fillStyle = '#141418';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        canvas.width = canvas.height = 1;
        return compressed;
    } catch {
        return dataUrl;
    }
}

/** 压缩图层树摘要给 LLM（聚焦当前画板内的可见关键节点，控制 token 体积同时保留全部层级与尺寸上下文）。 */
export function buildCompactLayerDigest(
    structure: PsdStructure,
    artboard: PsdUiArtboard | null,
    maxLines = 150,
): { digest: string; validIds: Map<number, string> } {
    const validIds = new Map<number, string>();
    const roots = artboard
        ? structure.tree.filter(n => n.id === artboard.id)
        : structure.tree;
    const ox = artboard ? artboard.bbox[0] : 0;
    const oy = artboard ? artboard.bbox[1] : 0;
    const [cw, ch] = artboard ? artboard.canvas : structure.canvas;

    const lines: string[] = [];
    const visit = (nodes: PsdStructureNode[], depth: number, parentVisible: boolean) => {
        for (const n of nodes) {
            validIds.set(n.id, n.name);
            const vis = parentVisible && n.visible !== false;
            if (!vis) continue;
            if (lines.length < maxLines) {
                const [x0, y0, x1, y1] = n.bbox || [0, 0, 0, 0];
                const lx = Math.max(0, x0 - ox);
                const ly = Math.max(0, y0 - oy);
                const lw = Math.max(0, Math.min(cw, x1 - ox) - lx);
                const lh = Math.max(0, Math.min(ch, y1 - oy) - ly);
                const extras: string[] = [];
                if (n.shape?.type) {
                    const rad = n.shape.radii ? Math.max(...Object.values(n.shape.radii)) : 0;
                    extras.push(rad > 0 ? `${n.shape.type}(r=${Math.round(rad)})` : n.shape.type);
                }
                if (n.solidColor) extras.push(`color=${n.solidColor}`);
                if (n.text?.content) extras.push(`txt="${n.text.content.slice(0, 16).replace(/\n/g, ' ')}"`);
                if (n.fx?.length) extras.push(`fx=${n.fx.map(f => f.type).join('+')}`);
                const ext = n as PsdStructureNode & {
                    clipInfo?: { kind: string }[];
                    soTexts?: { text?: { content?: string } }[];
                };
                if (ext.clipInfo?.length) extras.push(`clip=${ext.clipInfo.map(c => c.kind).join('+')}`);
                if (ext.soTexts?.length) {
                    extras.push(`soTxt="${ext.soTexts.map(t => t.text?.content || '').join('/').slice(0, 16).replace(/\n/g, ' ')}"`);
                }
                if (n.children?.length) extras.push(`kids=${n.children.length}`);
                lines.push(`${'  '.repeat(depth)}id=${n.id} [${n.kind}] "${n.name}" (${lx},${ly} ${lw}x${lh})${extras.length ? ' ' + extras.join(' ') : ''}`);
            }
            if (n.children?.length) visit(n.children, depth + 1, vis);
        }
    };
    visit(roots, 0, true);
    return { digest: lines.join('\n'), validIds };
}

/** 当前程序给出的切图方案摘要（让 LLM 审查“现在会切成什么样”，而不是只看原始图层）。 */
export function buildPlanDigest(plan: PsdUiPlan, artboard: PsdUiArtboard | null, maxLines = 140): string {
    const lines: string[] = [];
    const ox = artboard ? artboard.bbox[0] : 0;
    const oy = artboard ? artboard.bbox[1] : 0;
    const visit = (nodes: PsdUiPlan['nodes'], depth: number) => {
        for (const n of nodes) {
            if (lines.length >= maxLines) return;
            if (artboard && n.artboardRoot && n.artboard !== artboard.id) continue;
            const b = n.bbox;
            const rect = b ? ` (${b[0] - ox},${b[1] - oy} ${b[2] - b[0]}x${b[3] - b[1]})` : '';
            const pad = '  '.repeat(depth);
            if (n.type === 'image') {
                if (n.exportMode === 'slot') {
                    lines.push(`${pad}#${n.src} 占位slot(${n.slotKind || ''}) "${n.name}"${rect}`);
                } else if (n.exportMode === 'solid') {
                    lines.push(`${pad}#${n.src} 纯色 "${n.name}" ${n.solidColor || ''}${rect}`);
                } else {
                    const flags = [
                        n.role,
                        n.nineSlice ? '9s' : '',
                        n.button ? 'btn' : '',
                        n.soHide?.length ? '去SO字' : '',
                        (n.layers?.length || 0) > 1 ? `合${n.layers?.length}层` : '',
                    ].filter(Boolean).join(',');
                    lines.push(`${pad}#${n.src} 图 ${n.file}.png [${(n.layers || []).join(',')}] ${flags}${rect}`);
                }
            } else if (n.type === 'text') {
                lines.push(`${pad}#${n.src} TMP "${(n.text?.content || '').replace(/<[^>]+>/g, '').slice(0, 14).replace(/\n/g, ' ')}"${rect}`);
            } else if (!n.artboardRoot) {
                lines.push(`${pad}#${n.src} 组 "${n.name}"${n.button ? ' btn' : ''}`);
            }
            if (n.children?.length) visit(n.children, n.artboardRoot ? depth : depth + 1);
        }
    };
    visit(plan.nodes, 0);
    return lines.join('\n');
}

/** 组装发送给视觉 LLM 的 Unity 游戏 UI 切图分析提示词。 */
export function buildUnityUiVisionPrompt(options: {
    plan: PsdUiPlan;
    artboard: PsdUiArtboard | null;
    rules: PsdUiRules;
    layerDigest: string;
    userInstruction?: string;
}): string {
    const { plan, artboard, rules, layerDigest, userInstruction } = options;
    const screenName = artboard ? artboard.name : (plan.psd.split(/[\\/]/).pop() || 'UI');
    const [cw, ch] = artboard ? artboard.canvas : plan.canvas;
    const [rw, rh] = rules.referenceResolution;
    const issues = (plan.unityAudit?.issues || [])
        .filter(i => (!artboard || i.artboard === artboard.id) && i.severity !== 'info')
        .slice(0, 12)
        .map(i => `- [${i.code}] id=${i.src ?? '-'} ${i.message}`)
        .join('\n');
    const gameRules = (plan.gameRules || '').trim().slice(0, 4200);
    const planDigest = buildPlanDigest(plan, artboard);

    return [
        '你是资深 Unity UGUI 技术美术（TA）与移动端游戏 UI 切图专家。',
        '请结合附带的 UI 设计稿画面、PSD 图层结构、以及程序当前给出的切图方案，按【游戏切图规范】找出方案里不符合规范的地方并给出修正建议。',
        '',
        `【界面信息】名称：${screenName}，当前画布：${cw}×${ch}px，Unity 目标参考分辨率：${rw}×${rh}px（适配：${rules.matchMode}，4px压缩对齐：${rules.align4 ? '开启' : '关闭'}，图集上限：${rules.maxAtlasSize}px）。`,
        '',
        gameRules
            ? `【游戏切图规范（项目规则，必须遵守）】\n${gameRules}\n`
            : [
                '【Unity 切图核心规范】',
                '1. 九宫格/三宫格：弹窗底框、圆角面板、信息条、按钮底、输入框、进度条底/填充、页签、选中框；图标/头像/圆形徽章/异形装饰禁止九宫。',
                '2. 底框与动态内容（技能图标/头像/立绘/道具图）分开，内容只留占位；局部压边的等级条/徽章/红点单独切；进度条底与填充分开。',
                '3. 可本地化文字一律不进切图（含智能对象里的按钮文字），只有艺术字/特效标题字才切图。',
                '4. 列表重复项只保留 1 个模板；同套图标统一尺寸；纯色矩形用纯色 Image；不透明大背景用 JPG；对称花纹只出一半。',
                '',
            ].join('\n'),
        '【可用动作 action】',
        '- "9s"：开启九宫/三宫（nineSlice="auto" 或 [左,上,右,下]）；"no9s"：关闭九宫（图标/头像/圆形徽章/异形装饰）。',
        '- "slot"：动态内容占位——技能图标、头像、立绘、道具图等运行时替换的内容，不切进底框，只留空 Image（可给 slotKind: icon/avatar/portrait/content）。',
        '- "notext"：图里/智能对象里带了可本地化文字（按钮“兑换”等），去字并转 TMP；"keeptext"：确实是艺术字/特效标题字，保留在图里。',
        '- "group"：拆组（框与内容、局部压边的等级条/徽章/红点、星级等需要分开的组）；"merge"：纯装饰无文字的小组合并为一张图。',
        '- "btn"：交互按钮（button=true）；"solid"：纯色无特效矩形改纯色 Image；"skip"：列表重复项/冗余占位（保留第1个模板）；"img"：强制导出为图片；"meta"：只改命名/锚点。',
        '- 命名：关键节点给 PascalCase name、小写 ASCII file（无 .png，按类型加前缀 btn_/icon_/frame_/panel_/bg_/bar_/tab_）及锚点（stretch/top-stretch/bottom-stretch/top-left/top-right/bottom-left/bottom-right/center）。',
        '',
        issues ? `【当前体检警告】\n${issues}\n` : '',
        userInstruction?.trim() ? `【用户要求（最高优先级）】\n${userInstruction.trim()}\n` : '',
        '【PSD 图层结构（id=数字ID [类型] "名称" (画板内x,y 宽x高)；clip=剪贴进来的图层类型，soTxt=智能对象里的文字）】',
        layerDigest,
        '',
        '【程序当前切图方案（#图层ID 类型 文件 [合并的图层] 标记）】',
        planDigest,
        '',
        '【输出要求】',
        '只输出合法 JSON（不要输出任何解释文字、不要注释、不要尾随逗号），直接以 { 开头以 } 结尾：',
        '{"summary":"1句话总结","suggestions":[{"layerId":7973,"category":"nineSlice","action":"9s","nineSlice":"auto","button":false,"name":"Bg_Dialog","file":"bg_dialog","role":"Dialog","anchor":"center","reason":"弹窗底框适合九宫拉伸省显存"},{"layerId":6293,"category":"slot","action":"slot","slotKind":"icon","reason":"技能图标是动态内容"}]}',
        '规则：layerId 必须是上方真实存在的纯整数 ID（slot/notext/keeptext 用承载内容或文字的那个图层/智能对象 ID）；优先修正违反规范的问题，只返回最重要的 8~24 条；reason 控制在 25 字内；category 仅限 nineSlice/merge/split/button/solid/skip/slot/text/naming；action 仅限 9s/no9s/merge/group/btn/img/solid/skip/slot/notext/keeptext/meta。',
    ]
        .filter(Boolean)
        .join('\n');
}

function inferCategory(action: AiUiSuggestion['action'], rawCat?: string): AiSuggestionCategory {
    if (rawCat && VALID_CATEGORIES.has(rawCat as AiSuggestionCategory)) return rawCat as AiSuggestionCategory;
    if (action === '9s' || action === 'no9s') return 'nineSlice';
    if (action === 'merge' || action === 'img') return 'merge';
    if (action === 'group') return 'split';
    if (action === 'btn') return 'button';
    if (action === 'solid') return 'solid';
    if (action === 'skip') return 'skip';
    if (action === 'slot') return 'slot';
    if (action === 'notext' || action === 'keeptext') return 'text';
    return 'naming';
}

function normalizeNineSlice(v: unknown): AiUiSuggestion['nineSlice'] {
    if (v === false || v === 'off' || v === 'none') return false;
    if (v === true || v === 'auto') return 'auto';
    if (Array.isArray(v) && v.length >= 4) {
        const nums = v.slice(0, 4).map(x => Math.max(0, Math.round(Number(x))));
        if (nums.every(n => Number.isFinite(n))) return nums as [number, number, number, number];
    }
    if (typeof v === 'string') {
        const parts = v.split(/[,\s]+/).filter(Boolean).map(x => Math.max(0, Math.round(Number(x))));
        if (parts.length >= 4 && parts.every(n => Number.isFinite(n))) {
            return parts.slice(0, 4) as [number, number, number, number];
        }
    }
    return undefined;
}

function parseLayerId(raw: unknown): number {
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
        const cleaned = raw.trim().replace(/^(?:id\s*=\s*|#)/i, '');
        if (/^\d+$/.test(cleaned)) return Number(cleaned);
    }
    return NaN;
}

/** 去除 JSON 字符串外的 // 与 /* 注释，并清理对象/数组尾随逗号。 */
function sanitizeJsonLoose(input: string): string {
    let out = '';
    let inStr = false;
    let esc = false;
    for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        const next = input[i + 1];
        if (inStr) {
            out += ch;
            if (esc) { esc = false; continue; }
            if (ch === '\\') { esc = true; continue; }
            if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') {
            inStr = true;
            out += ch;
            continue;
        }
        if (ch === '/' && next === '/') {
            while (i < input.length && input[i] !== '\n') i++;
            out += '\n';
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
            i++;
            continue;
        }
        out += ch;
    }
    return out.replace(/,\s*([}\]])/g, '$1').trim();
}

/** 当模型输出在半途截断时，从文本中抢救出所有完整的 {...} 建议对象及 summary。 */
function salvageTruncatedSuggestions(text: string): { summary?: string; suggestions: Record<string, unknown>[] } {
    const summaryMatch = /"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
    let summary: string | undefined;
    if (summaryMatch?.[1]) {
        try { summary = JSON.parse(`"${summaryMatch[1]}"`) as string; } catch { summary = summaryMatch[1]; }
    }

    const startKey = text.indexOf('"suggestions"');
    const searchFrom = startKey >= 0 ? text.indexOf('[', startKey) : text.indexOf('[');
    if (searchFrom < 0) return { summary, suggestions: [] };

    const items: Record<string, unknown>[] = [];
    let depth = 0;
    let objStart = -1;
    let inStr = false;
    let esc = false;

    for (let i = searchFrom; i < text.length; i++) {
        const ch = text[i];
        if (inStr) {
            if (esc) { esc = false; continue; }
            if (ch === '\\') { esc = true; continue; }
            if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') {
            if (depth === 0) objStart = i;
            depth++;
        } else if (ch === '}') {
            depth--;
            if (depth === 0 && objStart >= 0) {
                const slice = sanitizeJsonLoose(text.slice(objStart, i + 1));
                try {
                    const parsed = JSON.parse(slice);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        items.push(parsed as Record<string, unknown>);
                    }
                } catch {
                    // 跳过残缺或非标准项，继续抢救其他完整项
                }
                objStart = -1;
            }
        }
    }
    return { summary, suggestions: items };
}

function extractParsedPayload(rawText: string): { summary?: string; suggestions: unknown[] } {
    // 清除推理标签
    const cleaned = rawText
        .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
        .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
        .trim();

    if (!cleaned) {
        throw new Error('模型返回内容为空（可能思考耗尽或渠道限流），请重试或切换其他视觉模型。');
    }

    const candidates: string[] = [];
    // 1. 优先取所有完整 Markdown 代码块
    const fenceRe = /```(?:json|javascript|js)?\s*\n?([\s\S]*?)```/gi;
    let m: RegExpExecArray | null;
    while ((m = fenceRe.exec(cleaned)) !== null) {
        if (m[1]?.trim()) candidates.push(m[1].trim());
    }
    // 2. 处理未闭合的代码块（被 max_tokens 截断）
    const openFence = /```(?:json)?\s*\n?([\s\S]+)$/i.exec(cleaned);
    if (openFence?.[1]?.trim()) candidates.push(openFence[1].trim());
    // 3. 整体全文
    candidates.push(cleaned);

    // 4. 在每个候选里尝试直接 JSON.parse 或定位包含 suggestions 的最外层花括号/方括号
    for (const rawCand of candidates) {
        const cand = sanitizeJsonLoose(rawCand);
        const tries: string[] = [cand];
        const sIdx = cand.indexOf('"suggestions"');
        if (sIdx >= 0) {
            const braceStart = cand.lastIndexOf('{', sIdx);
            const braceEnd = cand.lastIndexOf('}');
            if (braceStart >= 0 && braceEnd > braceStart) tries.push(cand.slice(braceStart, braceEnd + 1));
        }
        const firstBrace = cand.indexOf('{');
        const lastBrace = cand.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) tries.push(cand.slice(firstBrace, lastBrace + 1));
        const firstArr = cand.indexOf('[');
        const lastArr = cand.lastIndexOf(']');
        if (firstArr >= 0 && lastArr > firstArr) tries.push(cand.slice(firstArr, lastArr + 1));

        for (const t of tries) {
            try {
                const parsed = JSON.parse(t) as unknown;
                if (Array.isArray(parsed)) return { suggestions: parsed };
                if (parsed && typeof parsed === 'object') {
                    const obj = parsed as Record<string, unknown>;
                    const list = Array.isArray(obj.suggestions)
                        ? obj.suggestions
                        : Array.isArray(obj.items)
                            ? obj.items
                            : Array.isArray(obj.layers)
                                ? obj.layers
                                : null;
                    if (list) {
                        return {
                            summary: typeof obj.summary === 'string' ? obj.summary : undefined,
                            suggestions: list,
                        };
                    }
                }
            } catch {
                // 继续尝试下一个候选或截断抢救
            }
        }
    }

    // 5. 截断兜底抢救：即便 JSON 在半途被截断，依然提取出所有已生成完整的建议项
    const salvaged = salvageTruncatedSuggestions(cleaned);
    if (salvaged.suggestions.length > 0) {
        return salvaged;
    }

    const preview = cleaned.replace(/\s+/g, ' ').slice(0, 120);
    console.warn('[PsdUiVision] 无法解析模型原始返回:', cleaned);
    throw new Error(`模型返回非 JSON 内容，请重试或更换模型（返回片段：${preview}…）`);
}

/** 稳健解析 LLM 返回的 JSON 建议，兼容注释、截断、#ID 前缀与纯数组，自动剔除非法/幻觉 layerId。 */
export function parseAiSuggestions(rawText: string, validIds: Map<number, string>): AiAnalysisResult {
    const parsed = extractParsedPayload(rawText);
    const seen = new Set<number>();
    const suggestions: AiUiSuggestion[] = [];

    for (const item of parsed.suggestions) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const layerId = parseLayerId(rec.layerId ?? rec.id ?? rec.layer_id);
        if (!Number.isInteger(layerId) || !validIds.has(layerId) || seen.has(layerId)) continue;

        const rawAction = String(rec.action || 'meta').trim().toLowerCase();
        const action = (VALID_ACTIONS.has(rawAction) ? rawAction : 'meta') as AiUiSuggestion['action'];
        const category = inferCategory(action, typeof rec.category === 'string' ? rec.category : undefined);
        const nineSlice = action === 'no9s'
            ? false
            : action === '9s'
                ? (normalizeNineSlice(rec.nineSlice ?? rec.nine_slice) ?? 'auto')
                : normalizeNineSlice(rec.nineSlice ?? rec.nine_slice);
        const rawAnchor = typeof rec.anchor === 'string' ? rec.anchor.trim().toLowerCase().replace(/_/g, '-') : undefined;
        const anchor = rawAnchor && VALID_ANCHORS.has(rawAnchor) ? rawAnchor : undefined;
        const rawFile = typeof rec.file === 'string'
            ? rec.file.trim().toLowerCase().replace(/\.png$/i, '').replace(/[^a-z0-9_-]/g, '')
            : undefined;
        const rawName = typeof rec.name === 'string' ? rec.name.trim() : undefined;
        const role = typeof rec.role === 'string' && rec.role.trim() ? rec.role.trim() : undefined;
        const button = typeof rec.button === 'boolean' ? rec.button : action === 'btn' ? true : undefined;
        const reason = typeof rec.reason === 'string' && rec.reason.trim() ? rec.reason.trim() : '符合 Unity UI 切图规范建议';
        const slotKind = typeof rec.slotKind === 'string' && /^[a-z]{2,16}$/i.test(rec.slotKind.trim())
            ? rec.slotKind.trim().toLowerCase()
            : undefined;

        seen.add(layerId);
        suggestions.push({
            layerId,
            currentName: validIds.get(layerId) || `#${layerId}`,
            category,
            action,
            nineSlice,
            button,
            name: rawName || undefined,
            file: rawFile || undefined,
            role,
            anchor,
            slotKind,
            reason,
        });
    }

    return {
        summary: parsed.summary?.trim()
            ? parsed.summary.trim()
            : `已识别出 ${suggestions.length} 条 Unity UI 切图优化建议。`,
        suggestions,
        rawText,
    };
}

/** 将用户勾选的 AI 建议合并进 overrides.json，标记 source="ai" 便于后续一键撤销。 */
export function applySuggestionsToOverrides(
    current: PsdUiOverrides,
    suggestions: AiUiSuggestion[],
    selectedLayerIds: Set<number>,
): PsdUiOverrides {
    const next: PsdUiOverrides = { ...current };
    for (const s of suggestions) {
        if (!selectedLayerIds.has(s.layerId)) continue;
        const key = String(s.layerId);
        const prevRaw = next[key];
        const prev: PsdUiOverrideEntry = typeof prevRaw === 'string' ? { tags: prevRaw } : { ...(prevRaw || {}) };
        const entry: PsdUiOverrideEntry = { ...prev, source: 'ai', reason: s.reason };

        if (s.name) entry.name = s.name;
        if (s.file) entry.file = s.file;
        if (s.role) entry.role = s.role;
        if (s.anchor) entry.anchor = s.anchor;
        if (s.button !== undefined) entry.button = s.button;

        if (s.action === 'merge' || s.action === 'group' || s.action === 'img' || s.action === 'solid' || s.action === 'skip' || s.action === 'slot') {
            entry.exportMode = s.action;
        }
        if (s.action === 'slot' && s.slotKind) entry.slotKind = s.slotKind;
        if (s.action === 'notext') entry.hideText = true;
        else if (s.action === 'keeptext') entry.hideText = false;
        if (s.nineSlice !== undefined) {
            entry.nineSlice = s.nineSlice;
        } else if (s.action === '9s') {
            entry.nineSlice = 'auto';
        } else if (s.action === 'no9s') {
            entry.nineSlice = false;
        }
        next[key] = entry;
    }
    return next;
}

/** 清除所有 source="ai" 的覆盖项，保留用户手动修改。 */
export function clearAiOverrides(current: PsdUiOverrides): PsdUiOverrides {
    const next: PsdUiOverrides = {};
    for (const [k, v] of Object.entries(current)) {
        if (typeof v === 'object' && v && v.source === 'ai') continue;
        next[k] = v;
    }
    return next;
}

/** 调用 Atelier 已配置的视觉 LLM 对当前画板执行智能 Unity UI 切图规则识别。 */
export async function runPsdUiVisionAnalysis(options: {
    workdir: string;
    plan: PsdUiPlan;
    structure: PsdStructure;
    artboard: PsdUiArtboard | null;
    rules: PsdUiRules;
    config: ApiConfig;
    chatGroup: string;
    userInstruction?: string;
    signal: AbortSignal;
    onDelta?: (text: string) => void;
}): Promise<AiAnalysisResult> {
    const { workdir, plan, structure, artboard, rules, config, chatGroup, userInstruction, signal, onDelta } = options;

    const { digest, validIds } = buildCompactLayerDigest(structure, artboard);
    const previewFile = artboard ? `${workdir}/${artboard.preview}` : `${workdir}/preview.png`;
    let previewDataUrl = '';
    try {
        previewDataUrl = await readFileAsDataUrl(previewFile);
    } catch {
        try {
            previewDataUrl = await readFileAsDataUrl(`${workdir}/preview.png`);
        } catch {
            previewDataUrl = '';
        }
    }
    if (previewDataUrl) {
        previewDataUrl = await compressPreviewDataUrl(previewDataUrl, 1024);
    }
    signal.throwIfAborted();

    const prompt = buildUnityUiVisionPrompt({ plan, artboard, rules, layerDigest: digest, userInstruction });
    const images = previewDataUrl ? [previewDataUrl] : [];

    // 1. 优先尝试桌面内置看图账号通道（Antigravity / Gemini Web）
    const accountReply = await requestCanvasAccountVision(config, prompt, images, signal, onDelta);
    if (accountReply !== null) {
        signal.throwIfAborted();
        return parseAiSuggestions(accountReply, validIds);
    }

    // 2. 回退到用户配置的 OpenAI / Responses 对话看图接口
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id);
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), config.savedApiKeyId, {
        platformGroup: chatGroup,
        modelId: config.id,
        modelName: config.modelName,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!baseUrl || (!apiKey && !config.localNoAuth)) {
        throw new Error('请先在设置中配置可用的视觉 / 对话模型 API Key，或选择桌面内置模型。');
    }

    const apiProtocol = config.chatProtocol || loadChatApiProtocol();
    const content =
        images.length > 0
            ? [
                  { type: 'text' as const, text: prompt },
                  ...images.map(url => ({ type: 'image_url' as const, image_url: { url } })),
              ]
            : prompt;

    const response = await postAgentChatRequest({
        format: 'openai',
        apiProtocol,
        baseUrl,
        apiKey,
        modelId: config.id,
        modelName: config.modelName || config.id,
        stream: true,
        maxTokens: 16000,
        temperature: 0.2,
        signal,
        messages: [{ role: 'user', content }],
    });
    if (!response.ok) {
        throw new Error(`AI 识别请求失败（HTTP ${response.status}），请检查所选看图模型配置。`);
    }

    let latestFull = '';
    const text = await readAgentChatStream({
        response,
        format: apiProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai',
        logPrefix: '[PsdUiVision]',
        onDelta: fullText => {
            latestFull = fullText;
            onDelta?.(fullText);
        },
    });
    signal.throwIfAborted();
    return parseAiSuggestions(text || latestFull, validIds);
}
