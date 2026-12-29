/**
 * 状态初始化工具函数
 * 用于从 localStorage 安全地初始化应用状态
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';
import {
    HIDDEN_PROMPT_LIBRARY_IDS,
    HIDDEN_PROMPT_LIBRARY_NAMES,
    PROMPT_LIBRARY_KEY,
    formatPromptLibraryDisplayName,
} from '../config/prompts';
import { BUILTIN_PROMPT_LIBRARY_ITEMS } from '../config/promptTemplateLibrary';
import type { HistoryItem, Character, PromptItem, Theme } from '../types';
import { sanitizeHistoryItemOnLoad } from './globalOssMaterial';
import { filterDeletedHistoryItems } from './historyPersistence';

/**
 * 初始化历史记录
 * 【修复】自动去除重复ID，确保历史记录ID唯一
 * 媒体按 _assetId 在面板/灯箱按需解析，启动时不灌 blob:
 */
export function initializeHistory(): HistoryItem[] {
    try {
        const saved = localStorage.getItem(STORAGE_KEYS.HISTORY);
        let history = saved ? JSON.parse(saved) : [];
        
        // 【修复】去除重复ID，只保留第一个
        const seen = new Set<string>();
        const uniqueHistory = filterDeletedHistoryItems(
            history
                .filter((item: HistoryItem) => {
                    if (seen.has(item.id)) {
                        console.warn(`[initializeHistory] 发现重复的历史记录ID: ${item.id}，已过滤`);
                        return false;
                    }
                    seen.add(item.id);
                    return true;
                })
                .map((item: HistoryItem) => sanitizeHistoryItemOnLoad(item))
        );
        
        // 如果过滤掉了重复项，更新localStorage
        if (uniqueHistory.length !== history.length) {
            console.log(`[initializeHistory] 已过滤 ${history.length - uniqueHistory.length} 个重复的历史记录`);
            try {
                localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(uniqueHistory));
            } catch (e) {
                console.error('[initializeHistory] 更新localStorage失败:', e);
            }
        }
        
        return uniqueHistory;
    } catch {
        return [];
    }
}

/** Agent 节点原先使用的 storage key，用于一次性迁移 */
const AGENT_PROMPT_LIBRARY_KEY = 'qiaodoumayi_agent_prompt_library';

/**
 * 初始化提示词库（统一存储，与 Agent 节点共用）
 * 合并默认提示词和用户自定义提示词
 * 【修复】从 PROMPT_LIBRARY_KEY 读取；若为空则从旧 AGENT key 迁移，实现画布与 Agent 同步
 */
export function initializePromptLibrary(): PromptItem[] {
    try {
        let parsed: PromptItem[] = [];
        const saved = localStorage.getItem(PROMPT_LIBRARY_KEY);
        if (saved) {
            parsed = JSON.parse(saved);
        } else {
            // 迁移：若旧 Agent key 有数据，合并到统一库
            const agentSaved = localStorage.getItem(AGENT_PROMPT_LIBRARY_KEY);
            if (agentSaved) {
                const agentParsed = JSON.parse(agentSaved) as PromptItem[];
                parsed = agentParsed;
                try {
                    localStorage.setItem(PROMPT_LIBRARY_KEY, JSON.stringify(parsed));
                    localStorage.removeItem(AGENT_PROMPT_LIBRARY_KEY);
                } catch {}
            }
        }
        const existingIds = new Set(parsed.map((p: PromptItem) => p.id));
        const builtinById = new Map(BUILTIN_PROMPT_LIBRARY_ITEMS.map((item) => [item.id, item]));
        const merged = parsed
            .filter((item) => {
                const name = formatPromptLibraryDisplayName(item.name);
                return !HIDDEN_PROMPT_LIBRARY_IDS.has(item.id) && !HIDDEN_PROMPT_LIBRARY_NAMES.has(name);
            })
            .map((item) => {
                const builtin = builtinById.get(item.id);
                if (builtin) {
                    return { ...item, name: builtin.name };
                }
                return { ...item, name: formatPromptLibraryDisplayName(item.name) };
            });
        BUILTIN_PROMPT_LIBRARY_ITEMS.forEach((def) => {
            if (!existingIds.has(def.id)) {
                merged.unshift(def);
            }
        });
        return merged;
    } catch {
        return BUILTIN_PROMPT_LIBRARY_ITEMS;
    }
}

/**
 * 初始化角色库
 */
export function initializeCharacterLibrary(): Character[] {
    try {
        const saved = localStorage.getItem(STORAGE_KEYS.CHARACTERS);
        return saved ? JSON.parse(saved) : [];
    } catch {
        return [];
    }
}

/**
 * 初始化主题
 */
export function initializeTheme(): Theme {
    try {
        const saved = localStorage.getItem(STORAGE_KEYS.THEME);
        return (saved === 'light' || saved === 'dark') ? saved : 'dark';
    } catch {
        return 'dark';
    }
}

/**
 * 初始化性能模式
 */
export function initializePerformanceMode(): boolean {
    try {
        const saved = localStorage.getItem(STORAGE_KEYS.PERFORMANCE_MODE);
        return saved === 'true';
    } catch {
        return false;
    }
}

/**
 * 初始化项目名称
 */
export function initializeProjectName(): string {
    try {
        const saved = localStorage.getItem(STORAGE_KEYS.PROJECT_NAME);
        return saved || '未命名项目';
    } catch {
        return '未命名项目';
    }
}
