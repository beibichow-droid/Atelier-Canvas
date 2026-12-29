import { afterEach, expect, it, vi } from 'vitest';
import { readCanvasMcpImageModels, registerCanvasMcpHost } from './canvasMcpHost';

afterEach(() => registerCanvasMcpHost(null));
it('lists image models from the bound canvas even when another project is foreground', async () => {
    const call = vi.fn(async () => ({ projectId: 'ui', documentSessionId: 'ui-session', visibleModels: [
        { type: 'Image', id: 'paint', channel: 'official' }, { type: 'Chat', id: 'chat' },
    ] }));
    registerCanvasMcpHost({ call, context: () => ({ projectId: 'other', documentSessionId: 'other-session', ready: true }), projectName: () => 'other' });
    expect(await readCanvasMcpImageModels('ui', 'ui-session')).toEqual([{ type: 'Image', id: 'paint', channel: 'official' }]);
    expect(call).toHaveBeenCalledWith({ operation: 'state', projectId: 'ui', documentSessionId: 'ui-session' });
});
it('does not offer models from a mismatched scope', async () => {
    registerCanvasMcpHost({ call: async () => ({projectId: 'other', documentSessionId: 'session', visibleModels: []}),
        context: () => ({projectId: 'other', documentSessionId: 'session', ready: true}), projectName: () => 'other' });
    await expect(readCanvasMcpImageModels('ui', 'session')).rejects.toThrow('无法核对');
});
