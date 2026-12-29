import type { Connection } from '../../types';

/** Semantic port routing shared by drag-connect and create-and-connect flows. */
export function resolveCanvasConnectionInputType(
    sourceNodeType: string | undefined,
    targetNodeType: string | undefined,
): Connection['inputType'] | undefined {
    return targetNodeType === 'custom-agent' &&
        (sourceNodeType === 'text-node' ||
            sourceNodeType === 'novel-input' ||
            sourceNodeType === 'custom-agent')
        ? 'agent_user_input'
        : undefined;
}
