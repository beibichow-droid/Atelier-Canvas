/**
 * NB3 直接拆层后的部件分析：看图模型给每个图层命名、接骨骼父子关系、定关节点，
 * 并指出被遮挡或拆分后缺失、需要补画的位置。
 */
export type LayerBox = { name: string; bbox: [number, number, number, number] };
export type LayerAnalysis = { index: number; name: string; parent: number | null; pivot: [number, number] | null; missing: string };
/** 一次分析最多附带几张图层图，避免超出看图接口的图片数量上限。 */
export const LAYER_ANALYSIS_BATCH = 10;

export function buildLayerAnalysisPrompt(layers: LayerBox[], from: number, to: number, instruction = ''): string {
    const list = layers.map((l, i) => `${i + 1}. ${l.name || '未命名'} <bbox>${l.bbox.join(' ')}</bbox>`).join('\n');
    const extra = instruction.trim();
    return `你是专业游戏 2D Spine 角色拆件师。角色立绘已由 AI 直接拆成 ${layers.length} 个透明图层，按从后到前排列。第 1 张图是完整原图；后面依次是第 ${from} 到第 ${to} 号图层（灰底仅便于查看，已裁到图层自身范围）。
全部图层清单（编号、当前名称、在原图中的千分坐标框 x1 y1 x2 y2）：
${list}
${extra ? `用户拆件要求：${extra}\n` : ''}只分析第 ${from} 到第 ${to} 号图层，对照原图判断：
1. name：简短中文部件名（如 头部、后发、左上臂、右小腿与脚、武器）。
2. parent：按 Spine 骨骼层级填父图层编号（如 前臂→上臂→躯干→骨盆，头→躯干），根部件填 0，不能形成循环。
3. pivot：该部件在原图中的转动关节点，千分坐标 [x,y]（肩、肘、腕、髋、膝、颈等关节圆心）。
4. missing：与原图对比，这个部件被其他部件遮挡或拆分时缺掉、需要补画的位置和内容（例如「被躯干遮住的肩部」「肘部连接端需补圆」）；完整无缺填空字符串。
只返回紧凑单行 JSON，不要代码块和解释：{"layers":[{"index":${from},"name":"左上臂","parent":3,"pivot":[420,380],"missing":"被躯干遮住的肩部"}]}`;
}

function extractJson(text: string): unknown {
    const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { return JSON.parse(cleaned); } catch { /* fall through */ }
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('部件分析返回格式无效');
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { throw new Error('部件分析返回格式无效'); }
}

export function parseLayerAnalysis(text: string, count: number, from = 1, to = count): LayerAnalysis[] {
    const data = extractJson(text) as { layers?: unknown } | unknown[];
    const rows = Array.isArray(data) ? data : Array.isArray((data as { layers?: unknown })?.layers) ? (data as { layers: unknown[] }).layers : null;
    if (!rows) throw new Error('部件分析返回格式无效');
    const seen = new Set<number>();
    const out: LayerAnalysis[] = [];
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const rec = row as Record<string, unknown>;
        const index = Math.round(Number(rec.index));
        if (!Number.isFinite(index) || index < from || index > to || seen.has(index)) continue;
        seen.add(index);
        const p = Math.round(Number(rec.parent));
        const parent = Number.isFinite(p) && p >= 1 && p <= count && p !== index ? p : null;
        const pv = rec.pivot;
        const pivot = Array.isArray(pv) && pv.length === 2 && pv.every(n => typeof n === 'number' && Number.isFinite(n))
            ? pv.map(n => Math.max(0, Math.min(1000, Math.round(n as number)))) as [number, number] : null;
        out.push({
            index,
            name: typeof rec.name === 'string' ? rec.name.trim().slice(0, 40) : '',
            parent,
            pivot,
            missing: typeof rec.missing === 'string' ? rec.missing.trim().slice(0, 300) : '',
        });
    }
    return out.sort((a, b) => a.index - b.index);
}

/** parents 为 1 起的父编号（null 表示根）；断开所有循环。 */
export function breakParentCycles(parents: (number | null)[]): (number | null)[] {
    const next = [...parents];
    for (let i = 0; i < next.length; i++) {
        const seen = new Set([i + 1]);
        for (let p = next[i]; p !== null; p = next[p - 1] ?? null) {
            if (seen.has(p)) { next[i] = null; break; }
            seen.add(p);
        }
    }
    return next;
}
