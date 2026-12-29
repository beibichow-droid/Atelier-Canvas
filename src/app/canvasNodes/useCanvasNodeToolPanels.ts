import { useCallback, useState } from 'react';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';

/** 导演面板影响节点层；提示词面板沿用逐节点 store，不订阅根组件。 */
export function useCanvasNodeToolPanels() {
    const [genInlineDirectorUiNodeIds, setGenInlineDirectorUiNodeIds] = useState<Set<string>>(() => new Set());
    const registerGenInlineDirectorUi = useCallback((nodeId: string, active: boolean) => {
        setGenInlineDirectorUiNodeIds((prev) => {
            const has = prev.has(nodeId);
            if (active ? has : !has) return prev;
            const next = new Set(prev);
            if (active) next.add(nodeId);
            else next.delete(nodeId);
            return next;
        });
    }, []);
    /** 绘画/视频悬浮提示词开合：走模块 store，避免 App 整树随开合重渲染 */
    const registerGenPromptPanelUi = useCallback((nodeId: string, active: boolean) => {
        setGenPromptPanelOpen(nodeId, active);
    }, []);
    
    return { genInlineDirectorUiNodeIds, registerGenInlineDirectorUi, registerGenPromptPanelUi };
}
