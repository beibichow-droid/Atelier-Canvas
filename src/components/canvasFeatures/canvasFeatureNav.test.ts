import { expect, it } from 'vitest';
import {
    CANVAS_FEATURE_NAV_ITEMS,
    CANVAS_FEATURE_PAGE_TITLES,
    firstVisibleCanvasFeatureNavId,
    hasAnyCanvasFeature,
    resolveCanvasFeatureAvailability,
    visibleCanvasFeatureNavItems,
} from './canvasFeatureNav';

it('keeps feature nav mapped to current canvas tool groups', () => {
    expect(CANVAS_FEATURE_NAV_ITEMS.map((item) => item.id)).toEqual([
        'connection',
        'canvas',
        'interaction',
        'node',
        'channels',
        'sound',
    ]);
    expect(CANVAS_FEATURE_NAV_ITEMS.map((item) => item.label)).toEqual(['连线', '画布', '交互', '节点', '模型渠道', '提示音']);
    for (const item of CANVAS_FEATURE_NAV_ITEMS) {
        expect(CANVAS_FEATURE_PAGE_TITLES[item.id]).toBe(item.label);
    }
});

it('hides empty feature groups and picks the first visible page', () => {
    const onlyNode = resolveCanvasFeatureAvailability({
        hasDeleteButton: true,
    });
    expect(onlyNode).toEqual({
        connection: false,
        canvas: false,
        interaction: false,
        node: true,
        channels: false,
        sound: false,
    });
    expect(visibleCanvasFeatureNavItems(onlyNode).map((item) => item.id)).toEqual(['node']);
    expect(firstVisibleCanvasFeatureNavId(onlyNode)).toBe('node');
});

it('treats hit width, guides and preview hide as their own groups', () => {
    expect(resolveCanvasFeatureAvailability({ hasHitWidth: true, hasLineColor: true }).connection).toBe(true);
    expect(resolveCanvasFeatureAvailability({ hasLineColor: true }).connection).toBe(true);
    expect(resolveCanvasFeatureAvailability({ hasAlignmentGuides: true, hasBgGlow: true }).canvas).toBe(true);
    expect(resolveCanvasFeatureAvailability({ hasCompactPromptParams: true }).canvas).toBe(true);
    expect(resolveCanvasFeatureAvailability({ hasHideInputPreviews: true }).node).toBe(true);
});

it('treats flow and node animation as available when only mode callbacks exist', () => {
    const availability = resolveCanvasFeatureAvailability({
        hasFlowAnim: true,
        hasNodeAnim: true,
    });
    expect(availability.connection).toBe(true);
    expect(availability.node).toBe(true);
    expect(firstVisibleCanvasFeatureNavId(availability)).toBe('connection');
});

it('reports whether any feature group is available', () => {
    expect(hasAnyCanvasFeature(resolveCanvasFeatureAvailability({}))).toBe(false);
    expect(hasAnyCanvasFeature(resolveCanvasFeatureAvailability({ hasSound: true }))).toBe(true);
});

it('shows the completion sound page only when the host provides it', () => {
    expect(resolveCanvasFeatureAvailability({}).sound).toBe(false);
    expect(resolveCanvasFeatureAvailability({ hasSound: true }).sound).toBe(true);
});
