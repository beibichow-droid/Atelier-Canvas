import { useEffect, useRef, useState } from 'react';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from './mediaHostingOss';

type Listener = (visible: boolean) => void;
type ObserverGroup = { observer: IntersectionObserver; listeners: Map<Element, Listener> };
const groups = new Map<Element, ObserverGroup>();

/** 同一画布共用一个观察器，仅在装饰进入或离开缓冲区时通知对应组件。 */
export function observeCanvasGenerationDecoration(element: HTMLElement, listener: Listener): () => void {
    const root = element.closest('#canvas-bg')?.parentElement;
    if (!root || typeof IntersectionObserver === 'undefined') {
        listener(true);
        return () => {};
    }
    let group = groups.get(root);
    if (!group) {
        const listeners = new Map<Element, Listener>();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const listener = listeners.get(entry.target);
                if (!listener) continue;
                listener(entry.isIntersecting);
            }
        }, { root, rootMargin: '64px', threshold: 0 });
        group = { observer, listeners };
        groups.set(root, group);
    }
    group.listeners.set(element, listener);
    group.observer.observe(element);
    const current = group;
    return () => {
        current.listeners.delete(element);
        current.observer.unobserve(element);
        if (current.listeners.size === 0) {
            current.observer.disconnect();
            groups.delete(root);
        }
    };
}

/** 初次测量前保持原显示；存储模式切换不依赖整张画布重新挂载。 */
export function useCanvasGenerationDecorationVisibility() {
    const ref = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    useEffect(() => {
        let stop = () => {};
        const bind = () => {
            stop();
            setVisible(true);
            if (ref.current) stop = observeCanvasGenerationDecoration(ref.current, setVisible);
        };
        bind();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, bind);
        return () => {
            stop();
            window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, bind);
        };
    }, []);
    return { ref, visible };
}

export type GenerationDecorationVideoResume = { source: string; time: number; pausedAt: number };

/** 装饰视频在离屏期间不解码，回屏后按经过的时间接续；用户播放器不使用此策略。 */
export function getGenerationDecorationVideoResumeTime(
    resume: GenerationDecorationVideoResume | null, source: string, duration: number, now = Date.now(),
): number | null {
    if (!resume || resume.source !== source || !Number.isFinite(duration) || duration <= 0) return null;
    return (resume.time + Math.max(0, now - resume.pausedAt) / 1000) % duration;
}
