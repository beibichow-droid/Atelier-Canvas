import { useEffect, useMemo, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode, ChatSession } from '../../types';
import { canvasNodeHasCreativeOutput, syncCreativeProjectWithCanvas } from '../../utils/chatAgentCreativeProject';

export function collectCanvasAgentCreativeOutputSignature(nodes: CanvasNode[] | undefined): string {
    return (nodes ?? [])
        .filter((node) => node.type === 'gen-image' || node.type === 'gen-video')
        .map(
            (node) =>
                `${node.id}:${canvasNodeHasCreativeOutput(node) ? 1 : 0}:${node.isGenerating ? 1 : 0}:${String(node.content || '').slice(0, 24)}`,
        )
        .join('|');
}

export function collectSubmittedCreativeGenerationIds(
    nodes: CanvasNode[],
    generationNodeIds: readonly string[][],
): Set<string> {
    const submitted = new Set(
        nodes
            .filter((node) => (node.type === 'gen-image' || node.type === 'gen-video') && node.isGenerating)
            .map((node) => node.id),
    );
    for (const ids of generationNodeIds) {
        for (const id of ids) submitted.add(id);
    }
    return submitted;
}

/** Chat creative-project mirror. Reads latest nodes via ref; does not own generate(). */
export function useChatAgentCreativeProjectSync(params: {
    nodes: CanvasNode[];
    nodesRef: MutableRefObject<CanvasNode[]>;
    chatSessions: ChatSession[];
    currentChatId: string | null;
    setChatSessions: Dispatch<SetStateAction<ChatSession[]>>;
}) {
    const chatSessionsRef = useRef(params.chatSessions);
    chatSessionsRef.current = params.chatSessions;
    const currentChatIdRef = useRef(params.currentChatId);
    currentChatIdRef.current = params.currentChatId;

    const outputSignature = useMemo(
        () => collectCanvasAgentCreativeOutputSignature(params.nodes),
        [params.nodes],
    );

    useEffect(() => {
        const session = chatSessionsRef.current.find((item) => item.id === currentChatIdRef.current);
        const project = session?.agentCreativeProject;
        if (!project || project.phase === 'draft' || project.phase === 'awaiting_approval') return;
        const nodes = params.nodesRef.current ?? [];
        const submitted = collectSubmittedCreativeGenerationIds(
            nodes,
            project.tasks.map((task) => task.generationNodeIds),
        );
        const synced = syncCreativeProjectWithCanvas(project, { nodes }, submitted);
        if (synced === project) return;
        params.setChatSessions((previous) =>
            previous.map((item) => {
                if (item.id !== currentChatIdRef.current) return item;
                return {
                    ...item,
                    agentCreativeProject: synced,
                    messages: item.messages.map((message) =>
                        message.agentCreativeProject
                            ? { ...message, agentCreativeProject: synced }
                            : message,
                    ),
                };
            }),
        );
    }, [outputSignature, params.nodesRef, params.setChatSessions]);

    return { chatSessionsRef, currentChatIdRef };
}
