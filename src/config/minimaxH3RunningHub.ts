/**
 * Infinite-Canvas 2026.08.04：MiniMax H3 适配 RunningHub 国际站工作流。
 * 国内站大量工作流已不可调用，创建时默认 rhUseOverseas=true。
 */
import type { RhAppLibraryItem } from '../types';

export const MINIMAX_H3_RH_WORKFLOW_ID = '2084608321469898754';
export const MINIMAX_H3_RH_WORKFLOW_TITLE = 'Minimax-多参视频生成';
export const MINIMAX_H3_RH_NODE_NAME = 'MiniMax H3';
/** 右键 Comfy UI 子菜单的创建类型，addNode 会映射为 rh-comfy */
export const MINIMAX_H3_RH_CREATE_TYPE = 'rh-comfy-minimax-h3';
export const MINIMAX_H3_RH_THUMBNAIL = '/runninghub/workflow-2084608321469898754.jpg';
export const MINIMAX_H3_RH_SEEDED_KEY = 'qiaodoumayi_rh_minimax_h3_seeded_v1';

export function isMinimaxH3RhWorkflowId(id: string | undefined | null): boolean {
    return String(id || '').trim() === MINIMAX_H3_RH_WORKFLOW_ID;
}

export function minimaxH3RhComfySettings(): Record<string, unknown> {
    return {
        workflowId: MINIMAX_H3_RH_WORKFLOW_ID,
        rhUseOverseas: true,
    };
}

export function createBundledMinimaxH3RhLibraryItem(): RhAppLibraryItem {
    return {
        id: `rh_workflow_${MINIMAX_H3_RH_WORKFLOW_ID}_bundled`,
        type: 'workflow',
        webappId: MINIMAX_H3_RH_WORKFLOW_ID,
        webappName: MINIMAX_H3_RH_WORKFLOW_TITLE,
        customName: MINIMAX_H3_RH_NODE_NAME,
        covers: [{ thumbnailUri: MINIMAX_H3_RH_THUMBNAIL }],
        createdAt: Date.now(),
        rhUseOverseas: true,
    };
}

/** 仅首次启动写入应用库；用户删除后不再强行加回 */
export function ensureBundledMinimaxH3RhWorkflow(items: RhAppLibraryItem[]): RhAppLibraryItem[] {
    const list = Array.isArray(items) ? items : [];
    if (typeof localStorage !== 'undefined') {
        try {
            if (localStorage.getItem(MINIMAX_H3_RH_SEEDED_KEY) === '1') return list;
            localStorage.setItem(MINIMAX_H3_RH_SEEDED_KEY, '1');
        } catch {
            /* ignore quota / private mode */
        }
    }
    if (list.some((item) => item.type === 'workflow' && isMinimaxH3RhWorkflowId(item.webappId))) {
        return list;
    }
    return [createBundledMinimaxH3RhLibraryItem(), ...list];
}
