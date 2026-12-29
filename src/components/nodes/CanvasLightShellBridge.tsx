/**
 * qiaodomayi：点击升完整壳时不卸轻壳画面，等完整壳同源图画上再揭掉轻壳。
 */
import React, { useEffect, useState } from 'react';

const paintedNodeIds = new Set<string>();
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((listener) => {
        try {
            listener();
        } catch {
            /* noop */
        }
    });
}

export function markCanvasNodeFullShellPainted(nodeId: string): void {
    const id = String(nodeId || '').trim();
    if (!id || paintedNodeIds.has(id)) return;
    paintedNodeIds.add(id);
    emit();
}

export function clearCanvasNodeFullShellPainted(nodeId: string): void {
    const id = String(nodeId || '').trim();
    if (!id || !paintedNodeIds.has(id)) return;
    paintedNodeIds.delete(id);
    emit();
}

export function isCanvasNodeFullShellPainted(nodeId: string): boolean {
    return paintedNodeIds.has(String(nodeId || '').trim());
}

function useKeepLightShellUnderFull(nodeId: string, useLightThumb: boolean): boolean {
    const [painted, setPainted] = useState(() => isCanvasNodeFullShellPainted(nodeId));

    useEffect(() => {
        const onChange = () => setPainted(isCanvasNodeFullShellPainted(nodeId));
        listeners.add(onChange);
        onChange();
        return () => {
            listeners.delete(onChange);
        };
    }, [nodeId]);

    useEffect(() => {
        if (!useLightThumb) return;
        clearCanvasNodeFullShellPainted(nodeId);
        setPainted(false);
    }, [useLightThumb, nodeId]);

    return useLightThumb || !painted;
}

export function CanvasLightShellBridge({
    nodeId,
    useLightThumb,
    light,
    full,
}: {
    nodeId: string;
    useLightThumb: boolean;
    light: React.ReactNode;
    full?: React.ReactNode;
}) {
    const keepLight = useKeepLightShellUnderFull(nodeId, useLightThumb);
    const bridging = keepLight && !useLightThumb;

    return (
        <div className="relative h-full w-full">
            {keepLight ? (
                <div className={useLightThumb ? 'h-full w-full' : 'absolute inset-0 z-0'}>
                    {light}
                </div>
            ) : null}
            {!useLightThumb && full ? (
                <div
                    className={bridging ? 'absolute inset-0 z-[1]' : 'h-full w-full'}
                    data-canvas-shell-bridging={bridging ? 'true' : undefined}
                >
                    {full}
                </div>
            ) : null}
        </div>
    );
}
