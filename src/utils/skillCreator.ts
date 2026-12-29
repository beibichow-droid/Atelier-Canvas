export const SKILL_CREATE_PROMPT = '请帮我总结此对话并生成一个设计Skill';

export type SkillCreatorOption = {
    type: 'text' | 'input';
    content: string;
};

export type SkillCreatorQuestion = {
    mode: 'single' | 'multiple';
    question: string;
    options: SkillCreatorOption[];
};

export type ChatSkillArtifact = {
    name: string;
    description: string;
    content: string;
    savedId?: string;
    /** 保存结果：新建进库，或覆盖同名已有 Skill */
    saveKind?: 'create' | 'update';
    /** 技能包写在本机时的文件夹绝对路径 */
    packagePath?: string;
};

/** -1 保存中 / 0 未保存 / 1 已保存。用数字是为了区分保存中。 */
export const SkillSaveState = {
    Saving: -1,
    Unsaved: 0,
    Saved: 1,
} as const;
export type SkillSaveState = (typeof SkillSaveState)[keyof typeof SkillSaveState];

export const SKILL_CARD_SAVED_EVENT = 'qiaodoumayi-skill-card-saved';

export function skillStorageKey(taskId: string): string {
    return `skill-${taskId}`;
}

export function initSkillSaveState(
    storage: Pick<Storage, 'getItem'> | null | undefined,
    taskId: string,
    savedId?: string,
): SkillSaveState {
    if (savedId) return SkillSaveState.Saved;
    if (!taskId || !storage) return SkillSaveState.Unsaved;
    return storage.getItem(skillStorageKey(taskId)) ? SkillSaveState.Saved : SkillSaveState.Unsaved;
}

export type SkillCardFooterKind = 'editable' | 'saving' | 'saved' | 'hidden';

export function planSkillCardFooter(
    saveState: SkillSaveState,
    opts?: { hidden?: boolean },
): {
    kind: SkillCardFooterKind;
    renderFooter: boolean;
    showEdit: boolean;
    showSave: boolean;
    saveDisabled: boolean;
    showSavedTag: boolean;
} {
    if (opts?.hidden) {
        return {
            kind: 'hidden',
            renderFooter: false,
            showEdit: false,
            showSave: false,
            saveDisabled: false,
            showSavedTag: false,
        };
    }
    if (saveState === SkillSaveState.Saved) {
        return {
            kind: 'saved',
            renderFooter: true,
            showEdit: false,
            showSave: false,
            saveDisabled: false,
            showSavedTag: true,
        };
    }
    const saving = saveState === SkillSaveState.Saving;
    return {
        kind: saving ? 'saving' : 'editable',
        renderFooter: true,
        showEdit: true,
        showSave: true,
        saveDisabled: saving,
        showSavedTag: false,
    };
}

export function skillCardStatusLabel(opts: {
    saveState: SkillSaveState;
    saveKind?: ChatSkillArtifact['saveKind'];
    similarName?: string;
}): string {
    if (opts.saveState === SkillSaveState.Saving) return '正在保存';
    if (opts.saveState === SkillSaveState.Saved) {
        return opts.saveKind === 'update' ? '技能已更新' : '技能已创建';
    }
    if (opts.similarName) return `将更新「${opts.similarName}」`;
    return '技能草稿';
}

export function normalizeSkillName(name: string): string {
    return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findSimilarSkill<T extends { id: string; name: string }>(
    skills: T[],
    name: string,
): T | null {
    const key = normalizeSkillName(name);
    if (!key) return null;
    return skills.find((item) => normalizeSkillName(item.name) === key) ?? null;
}

export function isRecommendedSkillOption(content: string): boolean {
    return /推荐/.test(content);
}

export function formatExistingSkillsCatalog(
    skills: Array<{ name: string; description?: string }>,
): string {
    if (!skills.length) return '';
    const lines = skills.slice(0, 20).map((item) => {
        const desc = String(item.description || '').trim();
        return desc ? `- ${item.name}：${desc}` : `- ${item.name}`;
    });
    return `【已有 Skill 库】若高度相似，ask_user 给出「更新已有 / 新建」两选项。\n${lines.join('\n')}`;
}

export type SkillThumbPos = { x: number; y: number; rotate: number; zIndex: number };

export const SKILL_THUMB_STACK_3: readonly SkillThumbPos[] = [
    { x: 21, y: 14, rotate: 2.85, zIndex: 3 },
    { x: 19, y: 11, rotate: -9.98, zIndex: 2 },
    { x: 18, y: 11, rotate: 15.62, zIndex: 1 },
];
export const SKILL_THUMB_STACK_3_HOVER: readonly SkillThumbPos[] = [
    { x: 21, y: 9, rotate: -2, zIndex: 3 },
    { x: 9, y: 13, rotate: -16, zIndex: 2 },
    { x: 32, y: 12, rotate: 16, zIndex: 1 },
];
export const SKILL_THUMB_STACK_2: readonly SkillThumbPos[] = [
    { x: 21, y: 14, rotate: 2.85, zIndex: 2 },
    { x: 19, y: 11, rotate: -9.98, zIndex: 1 },
];
export const SKILL_THUMB_STACK_1: readonly SkillThumbPos[] = [
    { x: 21, y: 14, rotate: 2.85, zIndex: 1 },
];

export function pickSkillThumbStack(
    imageCount: number,
    opts: { loading?: boolean; hover?: boolean } = {},
): SkillThumbPos[] {
    if (opts.loading) return [...SKILL_THUMB_STACK_3];
    if (imageCount <= 0) return [];
    if (imageCount === 1) return [...SKILL_THUMB_STACK_1];
    if (imageCount === 2) return [...SKILL_THUMB_STACK_2];
    return opts.hover ? [...SKILL_THUMB_STACK_3_HOVER] : [...SKILL_THUMB_STACK_3];
}

export function skillThumbStyle(pos: SkillThumbPos): {
    width: number;
    height: number;
    transform: string;
    zIndex: number;
} {
    return {
        width: 28,
        height: 28,
        transform: `translate(${pos.x}px, ${pos.y}px) rotate(${pos.rotate}deg)`,
        zIndex: pos.zIndex,
    };
}

export type SkillThumbImage = { url: string; alt?: string };

export function collectSkillThumbImages(
    assets: Array<{ preview?: string; url?: string; name?: string }> | undefined,
    limit = 3,
): SkillThumbImage[] {
    if (!assets?.length) return [];
    const out: SkillThumbImage[] = [];
    const seen = new Set<string>();
    for (const asset of assets) {
        const url = String(asset.preview || asset.url || '').trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        out.push({ url, alt: asset.name });
        if (out.length >= limit) break;
    }
    return out;
}

export function isSkillCreatePrompt(text: string): boolean {
    return text.trim() === SKILL_CREATE_PROMPT;
}

export function isSkillCreatorAnswerText(text: string): boolean {
    const value = text.trim();
    return value === '跳过这个问题' || /^Q: .+\nA: /m.test(value);
}

const SKILL_INTERNAL_CHANNEL_RE = /执行通道|画布通道|画布节点通道|generate\.py|不占用画布节点/;

export function isSkillCreatorInternalChannelText(text: string): boolean {
    return SKILL_INTERNAL_CHANNEL_RE.test(text);
}

export function isSkillCreatorInternalChannelQuestion(question: SkillCreatorQuestion): boolean {
    if (isSkillCreatorInternalChannelText(question.question)) return true;
    return question.options.some((opt) => isSkillCreatorInternalChannelText(opt.content));
}

export function normalizeSkillCreatorQuestions(raw: unknown): SkillCreatorQuestion[] {
    if (!Array.isArray(raw)) return [];
    const out: SkillCreatorQuestion[] = [];
    for (const row of raw) {
        if (!row || typeof row !== 'object') continue;
        const item = row as Record<string, unknown>;
        const question = String(item.question || '').trim();
        if (!question) continue;
        const mode = item.mode === 'multiple' ? 'multiple' : 'single';
        const options: SkillCreatorOption[] = [];
        if (Array.isArray(item.options)) {
            for (const opt of item.options) {
                if (!opt || typeof opt !== 'object') continue;
                const rec = opt as Record<string, unknown>;
                const type = rec.type === 'input' ? 'input' : 'text';
                const content = String(rec.content || '').trim();
                if (!content && type !== 'input') continue;
                options.push({ type, content: content || '其它，请直接输入...' });
            }
        }
        if (!options.some((opt) => opt.type === 'input')) {
            options.push({ type: 'input', content: '其它，请直接输入...' });
        }
        if (options.filter((opt) => opt.type === 'text').length < 2) continue;
        const next: SkillCreatorQuestion = { mode, question, options };
        if (isSkillCreatorInternalChannelQuestion(next)) continue;
        out.push(next);
        if (out.length >= 5) break;
    }
    return out;
}

export function parseWriteSkillArgs(raw: unknown): ChatSkillArtifact | null {
    if (!raw || typeof raw !== 'object') return null;
    const rec = raw as Record<string, unknown>;
    const name = String(rec.name || '').trim();
    const description = String(rec.description || rec.desc || '').trim();
    const content = String(rec.content || rec.markdown || '').trim();
    if (!name || !content) return null;
    return { name, description, content };
}

export function parseSkillMarkdownFallback(text: string): ChatSkillArtifact | null {
    const body = text.trim();
    if (!body) return null;
    const fm = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    if (fm) {
        const meta = fm[1];
        const name = /(?:^|\n)name:\s*(.+)/.exec(meta)?.[1]?.trim() || '';
        const description = /(?:^|\n)description:\s*(.+)/.exec(meta)?.[1]?.trim() || '';
        const content = fm[2].trim();
        if (name && content) return { name, description, content: body };
    }
    const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
    if (heading && body.length > 80) {
        return { name: heading.slice(0, 30), description: '', content: body };
    }
    return null;
}

export function formatSkillCreatorAnswers(
    questions: SkillCreatorQuestion[],
    selected: string[][],
    custom: string[],
): string {
    return questions
        .map((q, i) => {
            const picked = (selected[i] || []).map((v) => v.trim()).filter(Boolean);
            const extra = String(custom[i] || '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
            const answer =
                q.mode === 'multiple'
                    ? [...picked, extra].filter(Boolean).join(', ')
                    : picked[0] || extra || '跳过这个问题';
            return `Q: ${q.question}\nA: ${answer}`;
        })
        .join('\n\n');
}

export function buildSkillCreatorTranscript(
    messages: Array<{ id: string; role: string; content?: string }>,
    excludeId?: string,
): string {
    return messages
        .filter((m) => m.id !== excludeId && (m.role === 'user' || m.role === 'assistant'))
        .filter((m) => String(m.content || '').trim())
        .slice(-12)
        .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.content).trim().slice(0, 1600)}`)
        .join('\n\n');
}
