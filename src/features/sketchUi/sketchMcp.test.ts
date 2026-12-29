import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeSketchCanvas, sketchMcpInstructions } from './sketchMcp';
vi.mock('../../utils/localBridge', () => ({ getLocalBridgeInfo: async () => ({ token: 'fixture', bridgeRunning: true }) }));
const target = { projectId: 'p', documentSessionId: 's', styleSkill: 'island-style', title: '副本', width: 750, height: 1334 };

describe('精绘画布连接', () => {
    afterEach(() => vi.unstubAllGlobals());
    it('verifies the authenticated project and session without a write', async () => {
        const fetch = vi.fn(async () => Response.json({ ...target, projectName: 'UI界面' }));
        vi.stubGlobal('fetch', fetch);
        await expect(probeSketchCanvas('p', 's', new AbortController().signal)).resolves.toBe('UI界面');
        expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/canvas/v1/request'), expect.objectContaining({
            headers: expect.objectContaining({ Authorization: 'Bearer fixture' }),
            body: JSON.stringify({ operation: 'state', projectId: 'p', documentSessionId: 's' }),
        }));
    });
    it('does not show ready for an unbound front canvas or denied access', async () => {
        const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...target, projectId: 'other' }))
            .mockResolvedValueOnce(Response.json({ error: 'denied' }, { status: 403 }));
        vi.stubGlobal('fetch', fetch);
        await expect(probeSketchCanvas('p', 's', new AbortController().signal)).rejects.toThrow('不匹配');
        await expect(probeSketchCanvas('p', 's', new AbortController().signal)).rejects.toThrow('denied');
    });
    it('includes the active task or unsaved brief and the layer drawing tool', () => {
        const draft = sketchMcpInstructions({ ...target, brief: '挑战按钮', sourcePath: 'C:/brief.png' });
        for (const text of ['挑战按钮', 'C:/brief.png', '750 × 1334', 'island-style', 'sketch_ui_draw_layer']) expect(draft).toContain(text);
        expect(sketchMcpInstructions({ ...target, workdir: 'C:/job' })).toContain('C:/job');
    });
});
