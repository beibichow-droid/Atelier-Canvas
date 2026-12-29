/**
 * 角色迭代拆层：LLM 评审每个回图图层是否已是单个可动部件。
 * 不合格的图层给出待拆部件清单，交给 Nano Banana 3 二次拆分（单次最多 5 个前景 + 1 个背景）。
 */
import { LAYER_SPLIT_PROMPT_MAX } from './layerSplit';
import { NB3_LAYER_COUNT_MAX, NB3_LAYER_COUNT_MIN } from './nanoBanana3ToolsFal';

export const ITERATIVE_SPLIT_MAX_PARTS = NB3_LAYER_COUNT_MAX - 1;
export const ITERATIVE_SPLIT_ROUNDS_MIN = 1;
export const ITERATIVE_SPLIT_ROUNDS_MAX = 4;
export const ITERATIVE_SPLIT_ROUNDS_DEFAULT = 2;
/** 一次评审最多带几张图层，避免看图接口超出图片数量或输出上限。 */
export const ITERATIVE_REVIEW_BATCH = 6;
/** 整个任务最多保留的前景图层数。 */
export const ITERATIVE_SPLIT_LAYER_CAP = 40;

export type LayerVerdict = {
    index: number;
    name: string;
    ok: boolean;
    discard: boolean;
    parts: string[];
    reason: string;
};

export function clampIterativeRounds(value: unknown): number {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return ITERATIVE_SPLIT_ROUNDS_DEFAULT;
    return Math.min(ITERATIVE_SPLIT_ROUNDS_MAX, Math.max(ITERATIVE_SPLIT_ROUNDS_MIN, n));
}

export function buildLayerReviewPrompt(layerCount: number, instruction = ''): string {
    const extra = instruction.trim();
    return `你是专业游戏 2D Spine 角色拆件审核师。第 1 张图是完整角色立绘；第 2 到第 ${layerCount + 1} 张是 AI 拆出的透明图层（灰底只为便于查看，裁到了图层自身范围），依次编号 1 到 ${layerCount}。
${extra ? `用户拆件要求：${extra}\n` : ''}逐张判断每个图层是否已经是「单个可独立活动的动画部件」：
- 合格（ok=true）：只含一个部件，例如头部、后发、前发、躯干、骨盆、单侧上臂、单侧前臂+手、单侧大腿、单侧小腿+脚、武器、披风、尾巴、独立飘带。随部件一起运动的花纹、阴影和小装饰不需要再拆。
- 不合格（ok=false）：一层里混了两个以上需要分开活动的部件（例如整条手臂含上臂和前臂、两条腿粘在一起、头和身体连在一起、角色和武器在同一层）。在 parts 中按从后到前的绘制顺序列出应拆成的 2 到 ${ITERATIVE_SPLIT_MAX_PARTS} 个部件中文名；部件过多时先拆最大的几块。
- 丢弃（discard=true）：空白、只有零碎残边、重复了其他图层或明显画坏的图层。
只返回紧凑单行 JSON，不要代码块和解释：{"layers":[{"index":1,"name":"左臂","ok":false,"discard":false,"parts":["左上臂","左前臂与手"],"reason":"上臂和前臂在同一层"}]}
必须覆盖全部 ${layerCount} 个图层，index 与图片编号一致，name 用简短中文部件名。`;
}

function stringList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of value) {
        const name = typeof item === 'string' ? item.trim().slice(0, 40) : '';
        if (!name || seen.has(name)) continue;
        seen.add(name);
        out.push(name);
    }
    return out.slice(0, ITERATIVE_SPLIT_MAX_PARTS);
}

function extractJson(text: string): unknown {
    const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { return JSON.parse(cleaned); } catch { /* fall through */ }
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('拆层评审返回格式无效');
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { throw new Error('拆层评审返回格式无效'); }
}

/** 解析评审结果；缺失的图层按合格处理，避免评审漏判导致无限重拆。 */
export function parseLayerReview(text: string, layerCount: number): LayerVerdict[] {
    const data = extractJson(text) as { layers?: unknown } | unknown[];
    const rows = Array.isArray(data) ? data : Array.isArray((data as { layers?: unknown })?.layers) ? (data as { layers: unknown[] }).layers : null;
    if (!rows) throw new Error('拆层评审返回格式无效');
    const byIndex = new Map<number, LayerVerdict>();
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const rec = row as Record<string, unknown>;
        const index = Math.round(Number(rec.index));
        if (!Number.isFinite(index) || index < 1 || index > layerCount || byIndex.has(index)) continue;
        const parts = stringList(rec.parts);
        const discard = rec.discard === true;
        // 只列出 0–1 个部件时无法再拆，按合格保留。
        const ok = discard || rec.ok !== false || parts.length < 2;
        byIndex.set(index, {
            index,
            name: typeof rec.name === 'string' ? rec.name.trim().slice(0, 40) : '',
            ok,
            discard,
            parts: ok ? [] : parts,
            reason: typeof rec.reason === 'string' ? rec.reason.trim().slice(0, 200) : '',
        });
    }
    return Array.from({ length: layerCount }, (_, i) => byIndex.get(i + 1)
        ?? { index: i + 1, name: '', ok: true, discard: false, parts: [], reason: '' });
}

/** 二次拆分的提示词与层数：前景部件数 + 1 个背景层，限制在 NB3 的 3–6 层。 */
export function buildSubSplitRequest(layerName: string, parts: string[], instruction = ''): { prompt: string; numLayers: number } {
    const list = parts.slice(0, ITERATIVE_SPLIT_MAX_PARTS);
    const lines = list.map((part, i) => `${i + 1}. ${part}`).join('；');
    const extra = instruction.trim();
    const prompt = [
        `这是角色立绘中「${layerName || '部件'}」的透明图层。请把它拆成以下 ${list.length} 个独立的动画部件图层（按从后到前排列）：${lines}。`,
        '每层严格保持原图中的位置、尺寸、角度和画风，自然补全被其他部件遮挡的部分，关节连接处略微延伸；不要添加新内容，透明区域保持透明。',
        extra ? `补充要求：${extra}` : '',
    ].filter(Boolean).join('\n');
    return {
        prompt: prompt.slice(0, LAYER_SPLIT_PROMPT_MAX),
        numLayers: Math.min(NB3_LAYER_COUNT_MAX, Math.max(NB3_LAYER_COUNT_MIN, list.length + 1)),
    };
}
