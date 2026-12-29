import {
    getCanvasPanning, getCanvasZooming, isCanvasViewInteracting,
    subscribeCanvasPanActivity, subscribeCanvasZoomActivity, subscribeCanvasViewInteracting,
} from './canvasDragState';
import { CONNECTION_FLOW_MAX_ACTIVE } from './connectionFlowAppearance';
import { isWorkspaceBrowserActive, subscribeWorkspaceSurface } from '../app/workspaceBrowser/workspaceSurfaceStore';

type Flow = { animations: SVGAnimationElement[]; visible: boolean; running: boolean; priority: number };
const flows = new Map<SVGGElement, Flow>();
let observer: IntersectionObserver | null = null;
let reducedMotion: MediaQueryList | null = null;
let dispose: (() => void) | null = null;

/** 只在进入/离开、手势边界和可见性变化时执行；没有逐帧 JS 或 React 更新。 */
function refresh() {
    const suspended = document.hidden || reducedMotion?.matches || getCanvasPanning()
        || getCanvasZooming() || isCanvasViewInteracting() || isWorkspaceBrowserActive();
    const active = suspended ? [] : [...flows.entries()]
        .filter(([, flow]) => flow.visible)
        .sort((a, b) => b[1].priority - a[1].priority)
        .slice(0, CONNECTION_FLOW_MAX_ACTIVE);
    const allowed = new Set(active.map(([group]) => group));
    for (const [group, flow] of flows) {
        if (!flow.running || allowed.has(group)) continue;
        flow.animations.forEach(animation => animation.endElement());
        flow.running = false;
        group.style.visibility = 'hidden';
    }
    for (const [group, flow] of active) {
        if (flow.running) continue;
        group.style.visibility = 'visible';
        flow.animations.forEach(animation => animation.beginElement());
        flow.running = true;
    }
}

export function registerConnectionFlowMotion(group: SVGGElement, priority: number): () => void {
    if (!dispose) {
        reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotion.addEventListener('change', refresh);
        document.addEventListener('visibilitychange', refresh);
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const flow = flows.get(entry.target as SVGGElement);
                if (flow) flow.visible = entry.isIntersecting;
            }
            refresh();
        });
        const unsubscribe = [subscribeCanvasPanActivity(refresh), subscribeCanvasZoomActivity(refresh),
            subscribeCanvasViewInteracting(refresh), subscribeWorkspaceSurface(refresh)];
        dispose = () => {
            unsubscribe.forEach(stop => stop());
            observer?.disconnect();
            reducedMotion?.removeEventListener('change', refresh);
            document.removeEventListener('visibilitychange', refresh);
            observer = null;
            reducedMotion = null;
            dispose = null;
        };
    }
    // IntersectionObserver 首次回调前不启动，避免屏外选中线先空跑一帧。
    flows.set(group, { animations: Array.from(group.querySelectorAll('animate')),
        visible: false, running: false, priority });
    group.style.visibility = 'hidden';
    observer!.observe(group);
    return () => {
        const flow = flows.get(group);
        if (flow?.running) flow.animations.forEach(animation => animation.endElement());
        observer?.unobserve(group);
        flows.delete(group);
        if (flows.size === 0) dispose?.();
        else refresh();
    };
}
