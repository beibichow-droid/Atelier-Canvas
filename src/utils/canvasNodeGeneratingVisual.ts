/**
 * ComfyUI 风格：不等待 React commit，先在节点壳上标记「生成中」，
 *
 * 避免点击发送与拖画布争抢同一帧的主线程。
 */

import { taskRuntimeStore } from '../stores/taskRuntimeStore';
import { STORAGE_KEYS } from '../config/nodeDefaults';
import {
    isGenerationNodeAnimationEnabled,
    parseGenerationNodeAnimationMode,
    type GenerationNodeAnimationMode,
} from './generationNodeAnimationMode';

function readStoredGenerationNodeAnimationMode(): GenerationNodeAnimationMode {
    try {
        return parseGenerationNodeAnimationMode(
            typeof localStorage === 'undefined'
                ? null
                : localStorage.getItem(STORAGE_KEYS.ENABLE_GENERATION_NODE_ANIMATION),
        );
    } catch {
        return 'default';
    }
}

let generationNodeAnimationModePref: GenerationNodeAnimationMode = readStoredGenerationNodeAnimationMode();
const generationNodeAnimationModeListeners = new Set<() => void>();
const activeGenerationVisualNodeIds = new Set<string>();
/** 秒表起点外置：裁剪卸载重挂时不从 0s 跳。 */
const generationTimerStartedAtByNodeId = new Map<string, number>();

/** 多任务并发时自动降级装饰层，不增加新的用户开关。 */
export const GENERATION_VISUAL_AUTO_DEGRADE_THRESHOLD = 6;

export function shouldAutoDegradeGenerationVisual(activeCount: number): boolean {
    return activeCount >= GENERATION_VISUAL_AUTO_DEGRADE_THRESHOLD;
}

export function isNodeGeneratingVisualActive(nodeId: string): boolean {
    return activeGenerationVisualNodeIds.has(nodeId);
}

export function getGenerationNodeAnimationMode(): GenerationNodeAnimationMode {
    return generationNodeAnimationModePref;
}

export function getEnableGenerationNodeAnimationPref(): boolean {
    return isGenerationNodeAnimationEnabled(generationNodeAnimationModePref);
}

export function subscribeGenerationNodeAnimationMode(listener: () => void): () => void {
    generationNodeAnimationModeListeners.add(listener);
    return () => {
        generationNodeAnimationModeListeners.delete(listener);
    };
}

export function markGenerationTimerStart(nodeId: string, at = Date.now()): number {
    const existing = generationTimerStartedAtByNodeId.get(nodeId);
    if (existing != null) return existing;
    generationTimerStartedAtByNodeId.set(nodeId, at);
    return at;
}

export function getGenerationTimerStartedAt(nodeId: string): number | null {
    return generationTimerStartedAtByNodeId.get(nodeId) ?? null;
}

export function clearGenerationTimerStart(nodeId: string): void {
    generationTimerStartedAtByNodeId.delete(nodeId);
}

/** 轻壳 ↔ 完整壳切换时，用已走过的时间把 CSS 动画接上，避免粒子从头播。 */
export function getGenerationVisualElapsedSeconds(nodeId: string | undefined, now = Date.now()): number {
    if (!nodeId) return 0;
    const started = generationTimerStartedAtByNodeId.get(nodeId);
    if (started == null) return 0;
    return Math.max(0, (now - started) / 1000);
}

function applyGeneratingVisualDom(nodeId: string, active: boolean): void {
    if (typeof document === 'undefined') return;
    const safeId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(nodeId) : nodeId;
    const el = document.querySelector(`[data-node-id="${safeId}"].node-wrapper`) as HTMLElement | null;
    if (!el) return;
    if (active) {
        el.classList.add('node-generating-visual');
        const simple = !isGenerationNodeAnimationEnabled(generationNodeAnimationModePref);
        el.classList.toggle('node-generating-visual--simple', simple);
        el.setAttribute('data-generating-visual', 'true');
    } else {
        el.classList.remove('node-generating-visual');
        el.classList.remove('node-generating-visual--simple');
        el.removeAttribute('data-generating-visual');
    }
}

type GenerationVisualDensityListener = (degraded: boolean, activeCount: number) => void;
const densityListeners = new Set<GenerationVisualDensityListener>();
/** 上次批量刷新的 --simple 开关值：仅在动画开关翻转时全 DOM 扫描，避免每次起/止生成都 querySelectorAll */
let lastAppliedSimplePref: boolean | null = null;

function syncGenerationVisualDensityMarker(): void {
    const activeCount = activeGenerationVisualNodeIds.size;
    const degraded = shouldAutoDegradeGenerationVisual(activeCount);
    if (typeof document !== 'undefined') {
        document.body?.classList.toggle('generation-visual-density-high', degraded);
        if (document.body) {
            document.body.dataset.activeGenerationVisualCount = String(activeCount);
        }
        const simple = !isGenerationNodeAnimationEnabled(generationNodeAnimationModePref);
        // 节点各自的 applyGeneratingVisualDom 已在起/止生成时设好 --simple class，
        // 这里的全量 querySelectorAll 只在动画开关翻转时（需要刷新所有已生成节点）才需要。
        if (simple !== lastAppliedSimplePref) {
            lastAppliedSimplePref = simple;
            document.querySelectorAll('.node-wrapper.node-generating-visual').forEach((el) => {
                el.classList.toggle('node-generating-visual--simple', simple);
            });
        }
    }
    densityListeners.forEach((listener) => {
        try {
            listener(degraded, activeCount);
        } catch {
            /* noop */
        }
    });
}

export function getActiveGenerationVisualCount(): number {
    return activeGenerationVisualNodeIds.size;
}

export function isGenerationVisualAutoDegraded(): boolean {
    return shouldAutoDegradeGenerationVisual(activeGenerationVisualNodeIds.size);
}

/** 多任务自动降级：壳层改静态占位，不必等 App 整树 props。 */
export function subscribeGenerationVisualDensity(
    listener: GenerationVisualDensityListener,
): () => void {
    densityListeners.add(listener);
    listener(
        shouldAutoDegradeGenerationVisual(activeGenerationVisualNodeIds.size),
        activeGenerationVisualNodeIds.size,
    );
    return () => {
        densityListeners.delete(listener);
    };
}

/** 裁剪重挂后只补 class，不改 Set、不广播事件，避免 App 因已在集合中的节点再 commit。 */
export function syncNodeGeneratingVisualDom(nodeId: string): void {
    if (!activeGenerationVisualNodeIds.has(nodeId)) return;
    applyGeneratingVisualDom(nodeId, true);
}

/** 项目切换时清掉可能已卸载节点的计数，并返回需要广播关闭的节点。 */
export function resetNodeGeneratingVisualTracking(): string[] {
    const nodeIds = [...activeGenerationVisualNodeIds];
    activeGenerationVisualNodeIds.clear();
    generationTimerStartedAtByNodeId.clear();
    taskRuntimeStore.clearGeneratingIntent();
    syncGenerationVisualDensityMarker();
    return nodeIds;
}

/** 与「功能」菜单「生成动画」三选同步，刷新已标记节点壳 class */
export function setGenerationNodeAnimationMode(mode: GenerationNodeAnimationMode): void {
    if (generationNodeAnimationModePref === mode) return;
    generationNodeAnimationModePref = mode;
    syncGenerationVisualDensityMarker();
    generationNodeAnimationModeListeners.forEach((listener) => {
        try {
            listener();
        } catch {
            /* noop */
        }
    });
}

export function setEnableGenerationNodeAnimationPref(enabled: boolean): void {
    if (enabled) {
        if (generationNodeAnimationModePref === 'off') setGenerationNodeAnimationMode('default');
        return;
    }
    setGenerationNodeAnimationMode('off');
}

export function setNodeGeneratingVisual(nodeId: string, active: boolean): void {
    if (active) {
        activeGenerationVisualNodeIds.add(nodeId);
        markGenerationTimerStart(nodeId);
        taskRuntimeStore.beginNodeGenerating(nodeId);
        // 旧图留给轻壳毛玻璃底（qiaodomayi）；遮罩盖在上面，不再清空记忆以免点击升壳闪空。
    } else {
        activeGenerationVisualNodeIds.delete(nodeId);
        clearGenerationTimerStart(nodeId);
        taskRuntimeStore.endNodeGenerating(nodeId);
    }
    applyGeneratingVisualDom(nodeId, active);
    syncGenerationVisualDensityMarker();

    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent('canvasNodeGeneratingVisual', {
            detail: {
                nodeId,
                active,
                activeCount: activeGenerationVisualNodeIds.size,
                autoDegraded: shouldAutoDegradeGenerationVisual(activeGenerationVisualNodeIds.size),
            },
        }),
    );
}

/** 历史任务终态后收起壳层动画。轻壳不挂完整节点，不能等成片上屏的 effect。 */
taskRuntimeStore.subscribeTerminal((task) => {
    const nodeId = task.nodeId;
    if (!nodeId || !activeGenerationVisualNodeIds.has(nodeId)) return;
    if (taskRuntimeStore.getNodeGeneratingSnapshot(nodeId)) return;
    setNodeGeneratingVisual(nodeId, false);
});
