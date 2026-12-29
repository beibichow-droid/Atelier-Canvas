// 模态框状态管理 Hook
// 合并所有弹窗相关的状态

import { useState, useCallback } from 'react';
import { createSkillWorkflowSession } from '../app/externalInput/skillWorkflowSession';
import type { LightboxItem } from '../components/UI';
import type { HistoryItem } from '../types';
import {
    setSettingsOpen,
    setStorageManageOpen,
    closeSettingsAndStoragePanels,
} from '../utils/settingsStorageModalStore';
import { closeConsolePanel } from '../utils/consolePanelStore';
import { setHistoryOpen } from '../utils/historyPanelOpenStore';
import { setBatchManageOpen } from '../utils/batchManageModalStore';

export function useModals() {
    // Lightbox 状态
    const [lightboxItem, setLightboxItem] = useState<HistoryItem | LightboxItem | null>(null);
    const [lightboxOpen, setLightboxOpen] = useState(false);

    // 设置 / 存储：开合走模块 store，避免 App 根订阅导致画布整树重渲染
    // （取值请用 useSettingsOpen / useStorageManageOpen，仅挂在 AppModalStack）

    // 生成历史：开合走模块 store（取值请用 useIsHistoryOpen，仅挂在 HistoryPanelHost / LeftToolbar 等）

    // 批量素材管理：开合走模块 store（取值请用 useBatchManageOpen，仅挂在 AppModalStack）

    // 提示词库编辑器
    const [promptLibraryEditorOpen, setPromptLibraryEditorOpen] = useState(false);

    // 角色创建弹窗
    const [createCharacterOpen, setCreateCharacterOpen] = useState(false);

    // 从 Skill 生成工作流弹窗
    const [skillWorkflowSession] = useState(createSkillWorkflowSession);

    // 本地缓存设置
    const [localCacheSettingsOpen, setLocalCacheSettingsOpen] = useState(false);

    // 打开 Lightbox
    const openLightbox = useCallback((item: HistoryItem | LightboxItem) => {
        setLightboxItem(item);
        setLightboxOpen(true);
    }, []);

    // 关闭 Lightbox
    const closeLightbox = useCallback(() => {
        setLightboxOpen(false);
        // 延迟清空 item，避免关闭动画时内容消失
        setTimeout(() => setLightboxItem(null), 300);
    }, []);

    // 关闭所有模态框
    const closeAllModals = useCallback(() => {
        setLightboxOpen(false);
        closeSettingsAndStoragePanels();
        closeConsolePanel();
        setHistoryOpen(false);
        setBatchManageOpen(false);
        setPromptLibraryEditorOpen(false);
        setCreateCharacterOpen(false);
        skillWorkflowSession.close();
        setLocalCacheSettingsOpen(false);
    }, [skillWorkflowSession]);

    return {
        // Lightbox
        lightboxItem,
        lightboxOpen,
        setLightboxItem,
        setLightboxOpen,
        openLightbox,
        closeLightbox,

        // 设置 / 存储（setter 稳定，不触发 App 重渲染；open 标志由 store 提供）
        setSettingsOpen,
        setStorageManageOpen,

        // 生成历史（setter 稳定；open 标志由 historyPanelOpenStore 提供）
        setHistoryOpen,

        // 批量素材管理（setter 稳定；open 标志由 batchManageModalStore 提供）
        setBatchManageOpen,

        // 其他模态框
        promptLibraryEditorOpen,
        setPromptLibraryEditorOpen,
        createCharacterOpen,
        setCreateCharacterOpen,
        skillWorkflowSession,
        localCacheSettingsOpen,
        setLocalCacheSettingsOpen,

        // 工具函数
        closeAllModals,
    };
}
