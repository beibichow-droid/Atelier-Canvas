import { isCanvasViewInteracting, subscribeCanvasViewInteracting } from '../../utils/canvasDragState';
import { loadCoreNodesGroup } from './nodeGroups/lazyNodeGroups';

/** 首屏预拉取常用节点组 chunk（core：图入/文字/预览/生图/生视频），避免新建/首击节点时 Suspense 占位闪屏 */
export function preloadCoreNodeChunks(): void {
    void loadCoreNodesGroup().catch(() => {});
    scheduleIdleGenFullPromptChunks();
}

/**
 * 冷启动第一次点击生成节点前：空闲时并行预热「完整生图/视频节点壳 + 完整底栏」重 chunk，
 * 避免刚进入画布首次点开提示词面板时现场串联下载解析 280KB+ 主壳与 178KB+ 底栏造成卡顿。
 * 若此时正处于平移/缩放手势中，等手势结束再启动，不抢占交互帧。
 */
let idleGenPromptPrefetchScheduled = false;
function scheduleIdleGenFullPromptChunks(): void {
    if (idleGenPromptPrefetchScheduled) return;
    idleGenPromptPrefetchScheduled = true;

    const triggerPrefetch = () => {
        void import('./genImageVideo/GenImageVideoNodeRouter')
            .then((m) => m.preloadGenImageVideoNodeChunks())
            .catch(() => {});
    };

    const runWhenNotInteracting = () => {
        if (!isCanvasViewInteracting()) {
            triggerPrefetch();
            return;
        }
        const unsubscribe = subscribeCanvasViewInteracting((active) => {
            if (!active) {
                unsubscribe();
                triggerPrefetch();
            }
        });
    };

    const w = globalThis as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
        setTimeout?: (cb: () => void, ms?: number) => unknown;
    };
    if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(runWhenNotInteracting, { timeout: 300 });
    } else {
        w.setTimeout?.(runWhenNotInteracting, 80);
    }
}
