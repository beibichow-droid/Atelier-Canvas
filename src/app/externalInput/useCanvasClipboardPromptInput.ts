import { useEffect, useLayoutEffect, useMemo, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { createClipboardPromptInput } from './clipboardPromptInput';

type Options = {
    document: GenerationDocumentSession; nodes: CanvasNode[];
    nodesRef: MutableRefObject<CanvasNode[]>; selectedNodeIdsRef: MutableRefObject<Set<string>>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    isBlocked: () => boolean; applied: (nodeId: string) => void; error: (message: string) => void;
};

/** 只注册键盘入口，输入读取及迟到提交由独立命令负责。 */
export function useCanvasClipboardPromptInput(options: Options) {
    const latest = useRef(options);
    const command = useMemo(() => createClipboardPromptInput(() => ({
        document: latest.current.document, readNodes: () => latest.current.nodesRef.current,
        setNodes: latest.current.setNodes, readText: () => navigator.clipboard.readText(),
        applied: id => latest.current.applied(id), error: message => latest.current.error(message),
    })), []);
    useLayoutEffect(() => { latest.current = options; command.observe(options.nodes); });
    useEffect(() => {
        command.activate();
        const handle = (event: KeyboardEvent) => {
            if (!['c', 'C', 'v', 'V'].includes(event.key) || (!event.ctrlKey && !event.metaKey) || event.repeat || event.altKey) return;
            if (latest.current.isBlocked()) return;
            const target = event.target instanceof HTMLElement ? event.target : null;
            if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable ||
                target.closest('[contenteditable="true"]') || target.closest('[data-chat-copy-zone]'))) return;
            if (window.getSelection()?.toString().trim()) return;
            const ids = latest.current.selectedNodeIdsRef.current;
            if (ids.size !== 1) return;
            const node = latest.current.nodesRef.current.find(item => item.id === [...ids][0]);
            if (!node || (node.type !== 'gen-image' && node.type !== 'gen-video')) return;
            event.preventDefault(); event.stopPropagation();
            void command.replace(node);
        };
        window.addEventListener('keydown', handle, true);
        return () => { command.dispose(); window.removeEventListener('keydown', handle, true); };
    }, [command]);
}
