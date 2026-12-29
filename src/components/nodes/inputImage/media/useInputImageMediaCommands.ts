import { useLayoutEffect, useRef, useState } from 'react';
import type { InputMediaPorts } from './mediaPorts';
import { createInputMediaCommands } from './createInputMediaCommands';
import { defaultMediaIO } from './defaultMediaIO';

export function useInputImageMediaCommands(ports: Omit<InputMediaPorts, 'io'> & { io?: InputMediaPorts['io'] }) {
    const latest = useRef<InputMediaPorts>({ ...ports, io: ports.io ?? defaultMediaIO });
    latest.current = { ...ports, io: ports.io ?? defaultMediaIO };
    const [commands] = useState(() => createInputMediaCommands(() => latest.current));
    useLayoutEffect(() => {
        commands.session.activate();
        const off = ports.document?.subscribe(commands.session.clear);
        return () => { off?.(); commands.session.dispose(); };
    }, [commands, ports.document, ports.node.id]);
    useLayoutEffect(() => { commands.session.observe(); });
    return commands;
}

