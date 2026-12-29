/**
 * 分镜图表分发替换规则
 * 支持格式：
 * - "xxx 替换成 @1" 或 "xxx -> @1"
 * - "我 或 主角 替换成 @1"（多个词用 或/或者 分隔，统一替换）
 * - "帮我将我或者主角替换成@1"（自然语言风格）
 */

/** 解析分发替换规则，支持多词 "A 或 B 替换成 @1" */
export function parseDistributionRules(rulesStr: string): Array<{ search: string; replace: string }> {
    if (!rulesStr?.trim()) return [];
    const rules: Array<{ search: string; replace: string }> = [];
    const lines = rulesStr.split(/[\n;；]/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
        const match = line.match(/(.+?)\s*(替换成|->|=>)\s*(@\d+)\s*$/);
        if (!match) continue;
        const sourcePart = match[1].replace(/^帮我将|^请将|^把|^将/, '').trim();
        const replace = match[3].trim();
        const sources = sourcePart.split(/\s+或\s*者?\s*|\s+或\s+/).map((s) => s.trim()).filter(Boolean);
        for (const s of sources) {
            if (s) rules.push({ search: s, replace });
        }
    }
    return rules;
}

/** 对文本应用分发替换规则 */
export function applyDistributionRules(text: string, rulesStr: string): string {
    const rules = parseDistributionRules(rulesStr);
    if (rules.length === 0) return text;
    let result = text;
    for (const { search, replace } of rules) {
        if (search) result = result.split(search).join(replace);
    }
    return result;
}

/** 对宫格单元格 JSON 内容应用规则（替换 prompt、description_zh、description_en） */
export function applyRulesToCellPrompt(cellPrompt: string, rulesStr: string): string {
    const rules = parseDistributionRules(rulesStr);
    if (rules.length === 0 || !cellPrompt?.trim()) return cellPrompt;
    try {
        const parsed = JSON.parse(cellPrompt);
        const apply = (v: string) => (typeof v === 'string' ? applyDistributionRules(v, rulesStr) : v);
        if (parsed.prompt != null) parsed.prompt = apply(String(parsed.prompt));
        if (parsed.description_zh != null) parsed.description_zh = apply(String(parsed.description_zh));
        if (parsed.description_en != null) parsed.description_en = apply(String(parsed.description_en));
        return JSON.stringify(parsed, null, 2);
    } catch {
        return applyDistributionRules(cellPrompt, rulesStr);
    }
}
