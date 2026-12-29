import { useCallback, useLayoutEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { addWindowPointerFollow } from '../../utils/windowPointerFollow';

type Ports = {
    setHover: (enabled: boolean) => void;
    begin?: () => void;
    hideDial?: () => void;
    startInput: (event: MouseEvent) => void;
    startOutput: (event: MouseEvent) => void;
};

/** Owns only the >6px initiation session. The existing canvas controller owns the actual wire. */
export function useConnectorGesture(ports: Ports) {
    const latest = useRef(ports), mounted = useRef(false);
    const cleanupRef = useRef<(() => void) | null>(null);
    useLayoutEffect(() => { latest.current = ports; });
    useLayoutEffect(() => {
        mounted.current = true;
        // 起手会话不随卸载取消：远景下按下连接点会清选中，节点在完整壳与轻壳之间切换，
        // 若在此清理，未过 6px 的拉线会被直接吞掉。会话在 pointerup 时自行结束。
        return () => { mounted.current = false; };
    }, []);
    return useCallback((event: MouseEvent | PointerEvent, direction: 'input' | 'output') => {
        if (!mounted.current || event.button !== 0) return;
        event.stopPropagation(); event.preventDefault();
        latest.current.setHover(true);
        // 选中态清除推迟到真正起线：远景下清选中会让节点从完整壳切回轻壳，
        // 按下即卸载会连带清掉本次手势，表现为「缩小后拉线被取消」。
        latest.current.hideDial?.();
        cleanupRef.current?.();
        if (!mounted.current) return;
        const x = event.clientX, y = event.clientY;
        let started = false;
        const cleanup = () => {
            unbind();
            if (cleanupRef.current === cleanup) cleanupRef.current = null;
        };
        const unbind = addWindowPointerFollow(point => {
            if (started || Math.hypot(point.clientX - x, point.clientY - y) <= 6) return;
            started = true;
            const synthetic = { clientX: point.clientX, clientY: point.clientY,
                stopPropagation: () => {}, preventDefault: () => {} } as MouseEvent;
            const ports = latest.current;
            if (direction === 'input') ports.startInput(synthetic);
            else ports.startOutput(synthetic);
            ports.begin?.();
        }, () => {
            cleanup();
        }, { capture: true });
        cleanupRef.current = cleanup;
    }, []);
}
