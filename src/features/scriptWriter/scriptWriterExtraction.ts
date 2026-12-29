import type { ExtractedCharacter, ExtractedProp, ExtractedScene, ExtractionResult, ScriptProject } from '../../hooks/useScriptWriter';

export interface SettingSource { sourceId: string; quote: string }
export interface ExtractionSource { id: string; episodeId?: string; label: string; text: string }
export type ExtractionKind = 'characters' | 'scenes' | 'props';
const kinds: ExtractionKind[] = ['characters', 'scenes', 'props'];
const LIMIT = 12000;

/** 从同一份剧本读取；正文和场次都保留，避免修改正文后仍只分析旧场次。 */
export function scriptExtractionContext(project: Pick<ScriptProject, 'outline' | 'episodes'>) {
    const sources: ExtractionSource[] = [];
    const add = (id: string, label: string, text: string, episodeId?: string) => {
        let remaining = text.trim(), part = 0;
        while (remaining) {
            const newline = remaining.lastIndexOf('\n', LIMIT);
            const end = remaining.length <= LIMIT ? remaining.length : newline > LIMIT / 2 ? newline : LIMIT;
            sources.push({ id: `${id}:${part++}`, episodeId, label, text: remaining.slice(0, end) });
            remaining = remaining.slice(end).trimStart();
        }
    };
    for (const ep of project.episodes) {
        const label = `${ep.segmentDetail ? '片段' : '第'} ${ep.index}${ep.segmentDetail ? '' : ' 集'} · ${ep.title}`;
        const body = ep.content.trim();
        const script = ep.expandedScript?.trim() || ep.scenes?.map(s => `SCENE ${s.sceneNumber} ${s.location || ''}\n${s.characters || ''}\n${s.content}`).join('\n\n') || '';
        if (body) add(`${ep.id}:body`, `${label} · 正文`, body, ep.id);
        if (script && script !== body) add(`${ep.id}:script`, `${label} · 场次剧本`, script, ep.id);
        if (ep.segmentDetail) {
            const d = ep.segmentDetail;
            add(`${ep.id}:segment`, `${label} · 片段内容`, [d.subject, d.setting, ...d.timeline.map(t => `${t.timeRange} ${t.description}`), d.audio, d.narration].filter(Boolean).join('\n'), ep.id);
        }
        if (!body && !script && !ep.segmentDetail) add(`${ep.id}:outline`, `${label} · 梗概`, ep.outline || '', ep.id);
    }
    if (!sources.length) add('outline', '故事大纲', project.outline);
    const batches: ExtractionSource[][] = [];
    let size = 0;
    for (const source of sources) {
        if (!batches.length || size + source.text.length > LIMIT) { batches.push([]); size = 0; }
        batches[batches.length - 1].push(source);
        size += source.text.length;
    }
    const snapshot = JSON.stringify(sources);
    let hash = 2166136261;
    for (let i = 0; i < snapshot.length; i++) hash = Math.imul(hash ^ snapshot.charCodeAt(i), 16777619);
    return { sources, batches, fingerprint: `${snapshot.length}:${hash >>> 0}`,
        episodeCount: new Set(sources.map(s => s.episodeId).filter(Boolean)).size,
        characters: sources.reduce((sum, s) => sum + s.text.length, 0) };
}

export const extractionSourceRules = `
## 剧本关联
输入是当前项目的剧本片段，每段都有真实 sourceId 和来源标题。仅提取这些原文中出现的角色、地点和道具；不要根据常识新增人物或剧情。正文是故事依据，场次剧本补充拍摄信息；不得将未明确的细节当作原文事实。
同一角色、地点或道具使用一致名称，合并重复项。每条结果必须增加 sources 数组，格式：[{"sourceId":"输入中的真实 sourceId","quote":"该来源中逐字复制的一小段原文"}]。摘录须包含能辨认该设定的上下文，不超过 160 字；可以关联多个来源。不得编造 sourceId 或改写摘录。
本段确实没有某类设定时返回空数组。多段分析的结果会统一合并。`;

function quoteAround(text: string, name: string): string {
    const at = text.indexOf(name);
    if (at < 0) return '';
    return text.slice(Math.max(0, at - 16), Math.min(text.length, at + name.length + 28)).trim();
}

/** 从场次标记、对白和 @ # 直接列出名字，不等模型写绘图提示词。 */
export function draftScriptExtraction(sources: ExtractionSource[]): ExtractionResult {
    const characters = new Map<string, ExtractedCharacter>();
    const scenes = new Map<string, ExtractedScene>();
    const props = new Map<string, ExtractedProp>();
    const skip = /^(内|外|日|夜|场景|人物|景别|旁白|画外音|时间|地点|备注|镜头|时长)$/;
    const clean = (name: string) => name.replace(/\s*[（(][^）)]*[）)]/g, '').trim();
    const add = <T extends { sources?: SettingSource[] }>(map: Map<string, T>, name: string, make: (quote: string) => T, source: ExtractionSource, max = 12) => {
        const trimmed = clean(name);
        if (!trimmed || trimmed.length > max || skip.test(trimmed)) return;
        const quote = quoteAround(source.text, trimmed);
        if (quote.length < 2 || !source.text.includes(quote)) return;
        const prev = map.get(trimmed);
        const link = { sourceId: source.id, quote };
        if (prev) {
            prev.sources = [...(prev.sources || []), link].filter((item, index, list) => list.findIndex(other => other.sourceId === item.sourceId && other.quote === item.quote) === index);
        } else map.set(trimmed, make(quote));
    };
    for (const source of sources) {
        for (const match of source.text.matchAll(/【人物】\s*([^\n]+)/g)) {
            for (const name of match[1].split(/[、,，/]/)) add(characters, name, quote => ({ id: '', name: clean(name), role: '配角', description: '剧本中的人物', visualPrompt: '', sources: [{ sourceId: source.id, quote }] }), source);
        }
        for (const match of source.text.matchAll(/^([^：:\n【△#@]{1,12})[：:]/gm)) add(characters, match[1], quote => ({ id: '', name: clean(match[1]), role: '配角', description: '剧本中的人物', visualPrompt: '', sources: [{ sourceId: source.id, quote }] }), source);
        for (const match of source.text.matchAll(/@([^\s@#，。、]{1,12})/g)) add(characters, match[1], quote => ({ id: '', name: match[1], role: '配角', description: '剧本中的人物', visualPrompt: '', sources: [{ sourceId: source.id, quote }] }), source);
        for (const match of source.text.matchAll(/【场景】\s*([^\n]{1,24})/g)) {
            const place = clean(match[1]).replace(/^(内|外)景?\s*/, '').replace(/\s*(日|夜|清晨|黄昏)$/, '').trim();
            add(scenes, place, quote => ({ id: '', name: place, description: '剧本中的场景', visualPrompt: '', sources: [{ sourceId: source.id, quote }] }), source, 24);
        }
        for (const match of source.text.matchAll(/#([^\s@#，。、]{1,12})/g)) add(props, match[1], quote => ({ id: '', name: match[1], description: '剧本中的道具', visualPrompt: '', owner: '', sources: [{ sourceId: source.id, quote }] }), source);
    }
    return { characters: [...characters.values()], scenes: [...scenes.values()], props: [...props.values()] };
}

/** 截断在半个对象上时，收回最后一个写完的括号再补上未闭合的数组。 */
function closeCutJson(text: string): string {
    const start = text.indexOf('{');
    if (start < 0) return text;
    const slice = text.slice(start);
    let inStr = false, esc = false, end = -1;
    const stack: string[] = [];
    let saved: string[] = [];
    for (let i = 0; i < slice.length; i++) {
        const ch = slice[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
        else if ((ch === '}' || ch === ']') && stack.at(-1) === ch) {
            stack.pop();
            end = i;
            saved = stack.slice();
        }
    }
    return end < 0 ? text : slice.slice(0, end + 1).replace(/,\s*$/, '') + saved.reverse().join('');
}

/** 模型输出是外部输入；无效或无出处的结果不覆盖现有设定。partial 只保留已经写完的条目。 */
export function parseScriptExtraction(text: string, sources: ExtractionSource[], only?: ExtractionKind, partial = false): ExtractionResult {
    const matched = text.match(/\{[\s\S]*\}/)?.[0];
    let raw: Record<string, unknown> | undefined;
    for (const candidate of [matched, partial ? closeCutJson(text) : '']) {
        if (!candidate) continue;
        try { raw = JSON.parse(candidate); break; } catch { /* 下一种补全 */ }
    }
    if (!raw) throw new Error('模型未返回有效设定，原有内容已保留');
    const result: ExtractionResult = { characters: [], scenes: [], props: [] };
    for (const kind of kinds) {
        if (only && only !== kind) continue;
        if (!Array.isArray(raw?.[kind])) {
            if (partial) continue;
            throw new Error('设定格式不完整，原有内容已保留');
        }
        const items: Array<ExtractedScene & { role?: string; owner?: string }> = [];
        for (const item of raw[kind] as Record<string, unknown>[]) {
            try {
                const name = typeof item.name === 'string' ? item.name.trim() : '';
                const description = typeof item.description === 'string' ? item.description.trim() : '';
                if (!name || !description) throw new Error('设定字段不完整，原有内容已保留');
                const visualPrompt = typeof item.visualPrompt === 'string' ? item.visualPrompt.trim() : '';
                const links: SettingSource[] = [];
                for (const ref of Array.isArray(item.sources) ? item.sources as Array<{ sourceId?: string; quote?: string }> : []) {
                    const source = sources.find(s => s.id === ref?.sourceId);
                    const quote = typeof ref?.quote === 'string' ? ref.quote.trim() : '';
                    if (source && quote.length >= 2 && quote.length <= 200 && source.text.includes(quote)) links.push({ sourceId: source.id, quote });
                }
                if (!links.length) {
                    const source = sources.find(entry => entry.text.includes(name));
                    const quote = source ? quoteAround(source.text, name) : '';
                    if (source && quote.length >= 2 && quote.length <= 200 && source.text.includes(quote)) links.push({ sourceId: source.id, quote });
                }
                if (!links.length) throw new Error(`「${name}」缺少可核对的剧本出处，原有内容已保留，请重试`);
                items.push({ id: '', name, description, visualPrompt, sources: links,
                    ...(kind === 'characters' ? { role: typeof item.role === 'string' ? item.role : '配角' } : {}),
                    ...(kind === 'props' ? { owner: typeof item.owner === 'string' ? item.owner : '' } : {}) });
            } catch (error) {
                if (!partial) throw error;
            }
        }
        if (kind === 'characters') result.characters = items.map(item => ({ ...item, role: item.role || '配角' }));
        else result[kind] = items;
    }
    return result;
}

/** 同名更新沿用画布发送 ID；补充提取不重复建卡。 */
export function mergeScriptExtractions(previous: ExtractionResult | undefined, results: ExtractionResult[], id: () => string, only?: ExtractionKind): ExtractionResult {
    const merged: ExtractionResult = { characters: [], scenes: [], props: [] };
    const key = (name: string) => name.trim().replace(/\s+/g, '').toLocaleLowerCase();
    for (const kind of kinds) {
        const old = previous?.[kind] || [];
        if (only && only !== kind) { (merged[kind] as typeof old) = old; continue; }
        const items = new Map<string, (typeof old)[number]>();
        const refreshed = new Set<string>();
        if (only) for (const item of old) items.set(key(item.name), item);
        for (const result of results) for (const item of result[kind]) {
            const name = key(item.name), existing = items.get(name);
            const refs = [...(refreshed.has(name) ? existing?.sources || [] : []), ...(item.sources || [])];
            items.set(name, { ...item, id: existing?.id || old.find(p => key(p.name) === name)?.id || id(),
                sources: refs.filter((ref, i) => refs.findIndex(r => r.sourceId === ref.sourceId && r.quote === ref.quote) === i) });
            refreshed.add(name);
        }
        (merged[kind] as typeof old) = [...items.values()];
    }
    return merged;
}
