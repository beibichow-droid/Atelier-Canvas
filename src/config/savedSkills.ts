/**
 * 本地已保存的 Skill 列表（Chat Skill 模式中「保存为 Skill」后写入，Agent 节点可读取并应用）
 */

export const SAVED_SKILLS_KEY = 'qiaodoumayi_saved_skills';

/** 同窗口内 Skill 库变更（storage 事件仅在其它标签页触发，故用 CustomEvent 同步 UI） */
export const SAVED_SKILLS_CHANGED_EVENT = 'qiaodoumayi-saved-skills-changed';

export interface SavedSkillItem {
    id: string;
    name: string;
    content: string;
    description?: string;
    createdAt: number;
}

function generateId(): string {
    return 'skill-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

function emitSavedSkillsChanged(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SAVED_SKILLS_CHANGED_EVENT));
}

function scheduleMirrorPromptWordsDir(): void {
    void (async () => {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.syncPromptWordsSavedSkills(getSavedSkills());
        } catch (e) {
            console.warn('[savedSkills] 同步到资源缓存 Prompt words 失败:', e);
        }
    })();
}

function afterSavedSkillsMutation(): void {
    emitSavedSkillsChanged();
    scheduleMirrorPromptWordsDir();
}

/**
 * 在资源缓存目录就绪后调用：把当前 localStorage 中的 Skill 全量写入 `Prompt words/saved_skills.json`
 */
export async function syncSavedSkillsToPromptWordsDir(): Promise<void> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.syncPromptWordsSavedSkills(getSavedSkills());
    } catch (e) {
        console.warn('[savedSkills] syncSavedSkillsToPromptWordsDir 失败:', e);
    }
}

export function getSavedSkills(): SavedSkillItem[] {
    try {
        const raw = localStorage.getItem(SAVED_SKILLS_KEY);
        if (!raw) return [];
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

export function addSavedSkill(item: { name: string; content: string; description?: string }): SavedSkillItem {
    const list = getSavedSkills();
    const description = item.description?.trim();
    const newItem: SavedSkillItem = {
        id: generateId(),
        name: item.name.trim() || `Skill ${new Date().toLocaleString()}`,
        content: item.content,
        ...(description ? { description } : {}),
        createdAt: Date.now(),
    };
    list.unshift(newItem);
    localStorage.setItem(SAVED_SKILLS_KEY, JSON.stringify(list));
    afterSavedSkillsMutation();

    return newItem;
}

export function deleteSavedSkill(id: string): void {
    const list = getSavedSkills().filter((s) => s.id !== id);
    localStorage.setItem(SAVED_SKILLS_KEY, JSON.stringify(list));
    afterSavedSkillsMutation();
}

export function updateSavedSkill(id: string, updates: { name?: string; content?: string; description?: string }): void {
    const list = getSavedSkills().map((s) =>
        s.id === id ? { ...s, ...updates } : s
    );
    localStorage.setItem(SAVED_SKILLS_KEY, JSON.stringify(list));
    afterSavedSkillsMutation();
}

/** 从 JSON 文件单条解析出的可合并字段（不含 id） */
export type NormalizedImportedSkillFields = Pick<SavedSkillItem, 'name' | 'content'>;

/**
 * 校验并规范化导入条目：须含字符串 `content`；`name` 与 `content` trim 后不能同时为空。
 */
export function normalizeImportedEntry(raw: unknown): NormalizedImportedSkillFields | null {
    if (raw === null || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    if (typeof o.content !== 'string') return null;
    const name = typeof o.name === 'string' ? o.name : '';
    const content = o.content;
    if (name.trim() === '' && content.trim() === '') return null;
    return {
        name: name.trim() || `Skill ${new Date().toLocaleString()}`,
        content,
    };
}

/**
 * 在现有列表末尾追加导入项，每条分配新 id（避免与已有或他机 id 冲突）。
 */
export function mergeImportedSavedSkills(
    existing: SavedSkillItem[],
    imports: NormalizedImportedSkillFields[]
): SavedSkillItem[] {
    const now = Date.now();
    const appended: SavedSkillItem[] = imports.map((fields, i) => ({
        id: generateId(),
        name: fields.name,
        content: fields.content,
        createdAt: now + i,
    }));
    return [...existing, ...appended];
}

export type ImportSavedSkillsResult =
    | { ok: true; added: number }
    | { ok: false; message: string };

/**
 * 解析 `saved_skills.json` 兼容文本：根为数组，或 `{ "skills": [...] }`。
 * 成功后写入 localStorage 并调用 `afterSavedSkillsMutation()`（同窗口事件 + 资源缓存镜像）。
 */
export function importSavedSkillsFromJsonText(jsonText: string): ImportSavedSkillsResult {
    let parsed: unknown;
    try {
        parsed = JSON.parse(jsonText);
    } catch {
        return { ok: false, message: 'JSON 解析失败，请检查文件是否为合法 JSON。' };
    }

    let rows: unknown[];
    if (Array.isArray(parsed)) {
        rows = parsed;
    } else if (parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { skills?: unknown }).skills)) {
        rows = (parsed as { skills: unknown[] }).skills;
    } else {
        return { ok: false, message: 'JSON 结构不支持：根须为数组，或包含 skills 数组的对象。' };
    }

    const normalized: NormalizedImportedSkillFields[] = [];
    for (const row of rows) {
        const n = normalizeImportedEntry(row);
        if (n) normalized.push(n);
    }

    if (normalized.length === 0) {
        return { ok: false, message: '文件中没有可导入的 Skill（需含字符串 content，且 name 与 content 不能同时为空）。' };
    }

    try {
        const merged = mergeImportedSavedSkills(getSavedSkills(), normalized);
        localStorage.setItem(SAVED_SKILLS_KEY, JSON.stringify(merged));
        afterSavedSkillsMutation();
    } catch (e) {
        console.error('[savedSkills] importSavedSkillsFromJsonText 写入失败:', e);
        return { ok: false, message: '写入本地存储失败，请检查浏览器是否禁用存储或空间已满。' };
    }

    return { ok: true, added: normalized.length };
}

/**
 * 将 .txt / .md 全文作为单条 Skill 导入（不限字数截断）。
 */
export function importSavedSkillFromPlainText(
    text: string,
    fileName?: string
): ImportSavedSkillsResult {
    if (!text.trim()) {
        return { ok: false, message: '文件内容为空' };
    }
    const baseName =
        (fileName || '').replace(/\.(txt|md)$/i, '').trim() ||
        fileName?.trim() ||
        `Skill ${new Date().toLocaleString()}`;
    try {
        addSavedSkill({ name: baseName, content: text });
    } catch (e) {
        console.error('[savedSkills] importSavedSkillFromPlainText 写入失败:', e);
        return { ok: false, message: '写入本地存储失败，请检查浏览器是否禁用存储或空间已满。' };
    }
    return { ok: true, added: 1 };
}

/**
 * 按扩展名分流：.txt / .md 全文单条导入；其余按 saved_skills.json 结构合并导入。
 */
export function importSavedSkillsFromFileText(
    fileName: string,
    text: string
): ImportSavedSkillsResult {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        return importSavedSkillFromPlainText(text, fileName);
    }
    return importSavedSkillsFromJsonText(text);
}
