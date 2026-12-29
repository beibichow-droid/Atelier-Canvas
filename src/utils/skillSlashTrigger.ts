/** 光标前未结束的 /Skill 片段。http:// 这类不当触发。 */
export function findActiveSlashSkillRange(
    text: string,
    cursorPos: number,
): { start: number; end: number } | null {
    const pos = Math.max(0, Math.min(cursorPos, text.length));
    let i = pos - 1;
    while (i >= 0) {
        const ch = text[i];
        if (ch === '/') {
            const prev = i > 0 ? text[i - 1] : '';
            if (prev === '/' || prev === ':') return null;
            if (prev && !/\s/.test(prev)) return null;
            return { start: i, end: pos };
        }
        if (/\s/.test(ch)) break;
        i -= 1;
    }
    return null;
}

export function getSlashSkillQuery(text: string, cursorPos: number): string | null {
    const range = findActiveSlashSkillRange(text, cursorPos);
    if (!range) return null;
    return text.slice(range.start + 1, range.end);
}

export function removeActiveSlashSkillFromText(
    text: string,
    cursorPos: number,
): { text: string; cursor: number } {
    const range = findActiveSlashSkillRange(text, cursorPos);
    if (!range) return { text, cursor: cursorPos };
    return {
        text: text.slice(0, range.start) + text.slice(range.end),
        cursor: range.start,
    };
}
