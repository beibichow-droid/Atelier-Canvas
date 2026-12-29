import type { toCanvasProjectBarProps } from './toCanvasStageViewport';

/** 空画布开屏 UI：进入涂鸦模式即视为进入画布状态，与双击一致隐藏欢迎条与项目快捷栏 */
export function shouldDismissCanvasEmptyStateForTool(activeTool: string): boolean {
    return activeTool === 'doodle';
}

/** Stage chrome slots only. No generate(), no document clear, no dismiss setter. */
export function toCanvasEmptyStateChrome(
    session: {
        emptyStateDismissed: boolean;
    },
    extras: {
        nodeCount: number;
        projectBar: Parameters<typeof toCanvasProjectBarProps>[0];
    },
) {
    return {
        emptyState: {
            nodeCount: extras.nodeCount,
            emptyStateDismissed: session.emptyStateDismissed,
            projectBar: extras.projectBar,
        },
    };
}
