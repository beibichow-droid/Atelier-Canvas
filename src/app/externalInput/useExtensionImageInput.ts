import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createExtensionImageCommand, type ExtensionImagePorts } from './createExtensionImageCommand';
import { getCurrentModelSettings } from '../../utils/modelSettingsManager';

export function useExtensionImageInput(ports: Pick<ExtensionImagePorts, 'document' | 'setNodes' | 'setConnections' | 'generateId'> & {
    canvasRef: RefObject<HTMLDivElement | null>;
    view: import('../../types').ViewState;
    setSelectedNodeId: ExtensionImagePorts['select'];
}) {
    const latest = useRef(ports); latest.current = ports;
    const lifetime = useRef({});
    const active = useRef(false);
    const [command] = useState(() => createExtensionImageCommand(() => {
        const p = latest.current, token = lifetime.current;
        return { ...p, select: p.setSelectedNodeId,
            active: () => active.current && lifetime.current === token,
            viewport: () => ({ view: p.view, size: p.canvasRef.current?.getBoundingClientRect() ?? null }),
            defaultSettings: () => (getCurrentModelSettings('Image') ?? {}) as Record<string, unknown>,
            resolve: async (...args) => {
                const { resolveUrlForInputImageCanvas } = await import('../../utils/inputImageCanvasDrop');
                return resolveUrlForInputImageCanvas(...args);
            },
        };
    }));
    useLayoutEffect(() => {
        active.current = true;
        return () => { active.current = false; lifetime.current = {}; };
    }, []);
    return command;
}

