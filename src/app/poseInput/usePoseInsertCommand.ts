import { useLayoutEffect, useRef, useState } from 'react';
import { createPoseInsertCommand, type PoseInsertPorts } from './createPoseInsertCommand';
import { resolvePoseImageForCanvasInsert } from './defaultPoseImagePreparation';

export function usePoseInsertCommand(ports: Omit<PoseInsertPorts, 'active' | 'prepare'> & { prepare?: PoseInsertPorts['prepare'] }) {
    const latest = useRef(ports); latest.current = ports;
    const active = useRef(false), lifetime = useRef({});
    const [command] = useState(() => createPoseInsertCommand(() => {
        const p = latest.current, token = lifetime.current;
        return { ...p, prepare: p.prepare ?? resolvePoseImageForCanvasInsert,
            active: () => active.current && token === lifetime.current };
    }));
    useLayoutEffect(() => { active.current = true;
        return () => { active.current = false; lifetime.current = {}; }; }, []);
    return command;
}
