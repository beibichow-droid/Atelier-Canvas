/**
 * 剧本模式 Skill 库：合并 Saved Skills + Agent 提示词库，供智能分集/大致时长使用
 * 当用户选择 Skill 时，以 Skill 提示词替代默认分集逻辑
 */

import { getSavedSkills } from './savedSkills';
import { PROMPT_LIBRARY_KEY } from './prompts';
import { hydrateSkillLibraryItem, resolveSkillLibraryItem } from './localFileSkills';

export interface ScriptSkillOption {
    id: string;
    name: string;
    prompt: string;
    source: 'skill' | 'agent';
}

/** 合并 Skill 库 + Agent 提示词库，返回剧本模式可选的 Skill 列表 */
export function getScriptSkillOptions(): ScriptSkillOption[] {
    const result: ScriptSkillOption[] = [];

    // 1. Saved Skills（Chat Skill 模式保存的）
    const skills = getSavedSkills();
    for (const s of skills) {
        result.push({
            id: `skill:${s.id}`,
            name: s.name,
            prompt: s.content,
            source: 'skill',
        });
    }

    // 2. Agent 提示词库
    try {
        const raw = localStorage.getItem(PROMPT_LIBRARY_KEY);
        if (raw) {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) {
                for (const item of list) {
                    if (item && typeof item.id === 'string' && typeof item.prompt === 'string') {
                        result.push({
                            id: `agent:${item.id}`,
                            name: (item.name || item.id) as string,
                            prompt: item.prompt,
                            source: 'agent',
                        });
                    }
                }
            }
        }
    } catch {
        // ignore parse error
    }

    return result;
}

/** 根据合并后的 id 获取对应 prompt */
export function getScriptSkillPrompt(mergedId: string | null | undefined): string | null {
    if (!mergedId?.trim()) return null;
    const options = getScriptSkillOptions();
    const opt = options.find(o => o.id === mergedId);
    return opt?.prompt ?? null;
}

/** 和 Agent 共用本地读取，保留旧剧本的 skill:/agent: 标识。每次请求读取本地文件最新内容。 */
export async function loadScriptSkillPrompt(id: string | null | undefined): Promise<string | null> {
    if (!id?.trim()) return null;
    const preset = getScriptSkillPrompt(id);
    if (preset?.trim()) return preset;
    const skill = await hydrateSkillLibraryItem(resolveSkillLibraryItem(id.startsWith('skill:') ? id.slice(6) : id));
    if (!skill?.content.trim()) throw new Error('所选 Skill 不存在或内容为空，请重新选择。');
    return skill.content;
}
