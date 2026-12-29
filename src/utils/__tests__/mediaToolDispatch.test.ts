import { describe, expect, it } from 'vitest';
import {
    MEDIA_TOOL_DISPATCH,
    allowsUpstreamMediaTool,
    getAcceptedUpstreamTools,
    withIsolatedToolDispatchSettings,
} from '../mediaToolDispatch';

describe('mediaToolDispatch', () => {
    it('未标记时继承全部上游工具', () => {
        const node = { settings: {} };
        expect(getAcceptedUpstreamTools(node)).toBeNull();
        expect(allowsUpstreamMediaTool(node, MEDIA_TOOL_DISPATCH.lighting)).toBe(true);
        expect(allowsUpstreamMediaTool(node, MEDIA_TOOL_DISPATCH.angle)).toBe(true);
    });

    it('隔离节点不继承上游灯光/角度', () => {
        const settings = withIsolatedToolDispatchSettings(
            { lighting: { isActive: true } },
            { multiAngle: { isActive: true } },
        );
        const node = { settings };
        expect(getAcceptedUpstreamTools(node)).toEqual([]);
        expect(allowsUpstreamMediaTool(node, MEDIA_TOOL_DISPATCH.lighting)).toBe(false);
        expect(allowsUpstreamMediaTool(node, MEDIA_TOOL_DISPATCH.angle)).toBe(false);
        expect(settings.multiAngle).toEqual({ isActive: true });
    });
});
