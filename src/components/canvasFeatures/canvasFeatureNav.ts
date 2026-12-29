export type CanvasFeatureNavId = 'connection' | 'canvas' | 'interaction' | 'node' | 'channels' | 'sound';

export const CANVAS_FEATURE_NAV_ITEMS: readonly { id: CanvasFeatureNavId; label: string }[] = [
    { id: 'connection', label: '连线' },
    { id: 'canvas', label: '画布' },
    { id: 'interaction', label: '交互' },
    { id: 'node', label: '节点' },
    { id: 'channels', label: '模型渠道' },
    { id: 'sound', label: '提示音' },
];

export const CANVAS_FEATURE_PAGE_TITLES: Record<CanvasFeatureNavId, string> = {
    connection: '连线',
    canvas: '画布',
    interaction: '交互',
    node: '节点',
    channels: '模型渠道',
    sound: '提示音',
};

export interface CanvasFeatureAvailability {
    connection: boolean;
    canvas: boolean;
    node: boolean;
    interaction: boolean;
    channels: boolean;
    sound: boolean;
}

export function resolveCanvasFeatureAvailability(flags: {
    hasConnectionDisplay?: boolean;
    hasWireTilt?: boolean;
    hasWireMarquee?: boolean;
    hasFlowAnim?: boolean;
    hasStrokeWidth?: boolean;
    hasOpacity?: boolean;
    hasHitWidth?: boolean;
    hasLineColor?: boolean;
    hasFollow?: boolean;
    hasGrid?: boolean;
    hasSnap?: boolean;
    hasMinimap?: boolean;
    hasGridSpacing?: boolean;
    hasGridDot?: boolean;
    hasAlignmentGuides?: boolean;
    hasLocateAnimation?: boolean;
    hasBgGlow?: boolean;
    hasCompactPromptParams?: boolean;
    hasHideInputPreviews?: boolean;
    hasDeleteButton?: boolean;
    hasTimer?: boolean;
    hasNodeDragLift?: boolean;
    hasNodeAnim?: boolean;
    hasInteraction?: boolean;
    hasModelChannels?: boolean;
    hasSound?: boolean;
}): CanvasFeatureAvailability {
    return {
        connection: !!(
            flags.hasConnectionDisplay ||
            flags.hasWireTilt ||
            flags.hasWireMarquee ||
            flags.hasFlowAnim ||
            flags.hasStrokeWidth ||
            flags.hasOpacity ||
            flags.hasHitWidth ||
            flags.hasLineColor
        ),
        canvas: !!(
            flags.hasFollow ||
            flags.hasGrid ||
            flags.hasSnap ||
            flags.hasMinimap ||
            flags.hasGridSpacing ||
            flags.hasGridDot ||
            flags.hasAlignmentGuides ||
            flags.hasLocateAnimation ||
            flags.hasBgGlow ||
            flags.hasCompactPromptParams
        ),
        node: !!(
            flags.hasDeleteButton ||
            flags.hasTimer ||
            flags.hasNodeDragLift ||
            flags.hasNodeAnim ||
            flags.hasHideInputPreviews
        ),
        interaction: !!flags.hasInteraction,
        channels: !!flags.hasModelChannels,
        sound: !!flags.hasSound,
    };
}

export function visibleCanvasFeatureNavItems(availability: CanvasFeatureAvailability) {
    return CANVAS_FEATURE_NAV_ITEMS.filter((item) => availability[item.id]);
}

export function firstVisibleCanvasFeatureNavId(
    availability: CanvasFeatureAvailability,
): CanvasFeatureNavId {
    return visibleCanvasFeatureNavItems(availability)[0]?.id ?? 'connection';
}

export function hasAnyCanvasFeature(availability: CanvasFeatureAvailability) {
    return Object.values(availability).some(Boolean);
}
