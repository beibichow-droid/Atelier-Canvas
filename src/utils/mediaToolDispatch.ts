import type { CanvasNode, NodeSettings } from '../types';

/** 工具分发到下游时隔离的操作类型（灯光 / 角度 / 标记 / 文字编辑 / 移动对象） */
export const MEDIA_TOOL_DISPATCH = {
    lighting: 'lighting',
    angle: 'angle',
    textEdit: 'textEdit',
    moveObject: 'moveObject',
    markers: 'markers',
    portraitTexture: 'portraitTexture',
    moodAdjust: 'moodAdjust',
} as const;

export type MediaToolDispatch =
    (typeof MEDIA_TOOL_DISPATCH)[keyof typeof MEDIA_TOOL_DISPATCH];

/** 工具发送新建的下游节点：不继承上游其它工具状态，只使用本节点快照 */
export const ISOLATED_ACCEPTED_UPSTREAM_TOOLS: MediaToolDispatch[] = [];

export function getAcceptedUpstreamTools(
    node: { settings?: Pick<NodeSettings, 'acceptedUpstreamTools'> | Record<string, unknown> } | null | undefined,
): MediaToolDispatch[] | null {
    const raw = node?.settings?.acceptedUpstreamTools;
    if (!Array.isArray(raw)) return null;
    return raw.filter((item): item is MediaToolDispatch =>
        Object.values(MEDIA_TOOL_DISPATCH).includes(item as MediaToolDispatch),
    );
}

/** 未标记隔离时保持旧行为（手动画线继承全部）；隔离节点只吃白名单 */
export function allowsUpstreamMediaTool(
    node: { settings?: Pick<NodeSettings, 'acceptedUpstreamTools'> | Record<string, unknown> } | null | undefined,
    tool: MediaToolDispatch,
): boolean {
    const accepted = getAcceptedUpstreamTools(node);
    if (accepted === null) return true;
    return accepted.includes(tool);
}

export function withIsolatedToolDispatchSettings(
    baseSettings: NodeSettings | Record<string, unknown> | undefined,
    patch: Record<string, unknown>,
): NodeSettings {
    return {
        ...(baseSettings || {}),
        ...patch,
        acceptedUpstreamTools: [...ISOLATED_ACCEPTED_UPSTREAM_TOOLS],
    };
}

export function isToolDispatchIsolatedNode(node: CanvasNode | null | undefined): boolean {
    return getAcceptedUpstreamTools(node) !== null;
}
