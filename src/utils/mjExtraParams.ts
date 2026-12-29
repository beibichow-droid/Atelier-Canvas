/** MJ「其他参数」输入框 -- 自动补全项 */
export const MJ_EXTRA_PARAM_SUGGESTIONS = [
    { flag: '--stylize', label: 'stylize', description: '风格化 0-1000' },
    { flag: '--hd', label: 'hd', description: '支持 V8 系列和 V9' },
    { flag: '--weird', label: 'weird', description: '抽象度 0-3000' },
    { flag: '--chaos', label: 'chaos', description: '随机性 0-100' },
    { flag: '--raw', label: 'raw', description: '提升美学' },
    { flag: '--profile', label: 'profile', description: 'P值种子' },
] as const;

/** 光标前正在输入的 -- 片段（用于自动补全） */
export function getMjExtraParamPartialToken(
    text: string,
    cursorPos: number,
): { start: number; end: number; token: string } | null {
    const before = text.slice(0, cursorPos);
    const match = before.match(/--[\w-]*$/);
    if (!match) return null;
    const token = match[0];
    return { start: cursorPos - token.length, end: cursorPos, token };
}

/** 根据已输入的 -- 前缀过滤补全项 */
export function filterMjExtraParamSuggestions(token: string) {
    const lower = token.toLowerCase();
    return MJ_EXTRA_PARAM_SUGGESTIONS.filter((item) => item.flag.toLowerCase().startsWith(lower));
}

/** 从 MJ prompt 中提取已存在的 --flag（小写） */
function collectMjFlagsInPrompt(prompt: string): Set<string> {
    const flags = new Set<string>();
    const re = /--([a-zA-Z][\w-]*)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(prompt)) !== null) {
        flags.add(m[1].toLowerCase());
    }
    return flags;
}

/** 将用户输入规范为可追加的 MJ 参数字符串（保留原样，仅整理空白） */
export function normalizeMjExtraParamsInput(raw: string): string {
    return String(raw || '').replace(/\s+/g, ' ').trim();
}

/** 提示词内的版本优先。按实际发送的版本处理参数，不改写节点上保留的旧版设置。 */
export function resolveMjImagineSettings(st: Record<string, unknown>, text: string, soon: boolean) {
    let prompt = text.trim();
    let extra = normalizeMjExtraParamsInput(String(st.mjExtraParams || ''));
    if (extra && !extra.startsWith('--')) extra = '--' + extra;
    const versionFlag = /(?:^|\s)--(v|version|niji)\s+(\d+(?:\.\d+)?)(?=\s|$)/i;
    const inline = prompt.match(versionFlag);
    const selected = String(st.mjVersion || '--v 7').trim();
    const isV9 = inline
        ? inline[1].toLowerCase() !== 'niji' && Number(inline[2]) === 9
        : selected === '--v 9' || /(?:^|\s)--(?:v|version)\s+9(?:\.0)?(?=\s|$)/i.test(extra);
    let version = inline ? '' : selected;
    if (soon && !isV9) {
        extra = extra.replace(/(?:^|\s)--(?:v|version|niji)\s+\d+(?:\.\d+)?(?=\s|$)/gi, '').trim();
    }
    let mode = String((isV9 && st.mjV9Mode) || st.mjMode || 'fast');
    if (soon || isV9) {
        const speed = (prompt + ' ' + extra).match(/(?:^|\s)--(fast|relax|turbo)(?=\s|$)/i);
        mode = speed?.[1].toLowerCase() || mode;
        if (mode !== 'relax' && (mode !== 'turbo' || isV9)) mode = 'fast';
        const speedFlags = /(?:^|\s)--(?:fast|relax|turbo)(?=\s|$)/gi;
        prompt = prompt.replace(speedFlags, '').trim();
        extra = extra.replace(speedFlags, '').trim();
    }
    if (isV9) {
        const clean = (value: string) => value
            .replace(/(?:^|\s)--(?:v|version|niji|q|quality|ow|cw|cref|oref)(?=\s|$)(?:\s+(?!--)\S+)?/gi, '')
            .replace(/(^|\s)--style\s+raw(?=\s|$)/gi, '$1--raw')
            .trim();
        prompt = clean(prompt);
        extra = clean(extra);
        version = '--v 9';
    }
    return { prompt, extra, version, isV9, mode };
}

/**
 * 将「其他参数」追加到 MJ prompt 末尾。
 * - 自动跳过主提示词中已存在的同名 --flag，避免重复
 * - 支持 `--stylize 250 --hd --profile xxx` 或 `stylize 250 --hd` 等写法
 */
export function appendMjExtraParamsToPrompt(prompt: string, rawExtra: string): string {
    const extra = normalizeMjExtraParamsInput(rawExtra);
    if (!extra) return prompt.trim();

    let normalized = extra;
    if (!normalized.startsWith('--')) {
        normalized = `--${normalized}`;
    }

    const segments = normalized.split(/\s+(?=--)/).map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0) return prompt.trim();

    const existingFlags = collectMjFlagsInPrompt(prompt);
    const toAppend: string[] = [];

    for (const seg of segments) {
        const flagMatch = seg.match(/^--([a-zA-Z][\w-]*)/);
        if (!flagMatch) continue;
        const flag = flagMatch[1].toLowerCase();
        if (existingFlags.has(flag)) continue;
        toAppend.push(seg);
        existingFlags.add(flag);
    }

    if (toAppend.length === 0) return prompt.trim();
    return `${prompt.trim()} ${toAppend.join(' ')}`.trim();
}
