import { useLayoutEffect, useRef, useState } from 'react';
import type { NodeCommandPorts } from './nodeCommandPorts';
import { defaultNodeCommandIO } from './defaultNodeCommandIO';
import { createNodePatchQueue } from './createNodePatchQueue';
import { createNodeDeletionCommands } from './createNodeDeletionCommands';

/** Compatibility boundary over the existing React document; not a second document store. */
export function useCanvasNodeCommands(ports: Omit<NodeCommandPorts, 'io'> & { io?: NodeCommandPorts['io'] }) {
    const latest = useRef<NodeCommandPorts>({ ...ports, io: ports.io ?? defaultNodeCommandIO });
    latest.current = { ...ports, io: ports.io ?? defaultNodeCommandIO };
    const active = useRef(false);
    const [queue] = useState(() => createNodePatchQueue(() => latest.current));
    const [commands] = useState(() => ({
        updateNode: queue.updateNode,
        updateNodeSettings: queue.updateNodeSettings,
        ...createNodeDeletionCommands(() => latest.current, queue.cancel, () => active.current),
    }));
    useLayoutEffect(() => {
        active.current = true;
        queue.activate();
        const off = ports.document.subscribe(queue.clear);
        return () => { active.current = false; off(); queue.dispose(); };
    }, [ports.document, queue]);
    return commands;
}

