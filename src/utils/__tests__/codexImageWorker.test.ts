import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const mocks = vi.hoisted(() => ({
    catalog: vi.fn(),
    startThread: vi.fn(),
    runStreamed: vi.fn(),
    codex: vi.fn(),
}));
vi.mock('../../../electron/codex-chat-worker.mjs', () => ({
    resolveChatCodexPath: () => 'C:/Codex/current/codex.exe',
    runCodexChat: mocks.catalog,
}));
vi.mock('@openai/codex-sdk', () => ({
    Codex: class {
        constructor(options: unknown) { mocks.codex(options); }
        startThread(options: unknown) {
            mocks.startThread(options);
            return { id: '', runStreamed: mocks.runStreamed };
        }
    },
}));

import { runCodexImageGeneration } from '../../../electron/codex-image-worker.mjs';

let outputDir = '';
afterEach(async () => {
    vi.resetAllMocks();
    if (outputDir) {
        expect(path.dirname(outputDir)).toBe(os.tmpdir());
        await rm(outputDir, { recursive: true, force: true });
    }
    outputDir = '';
});

it('uses the shared runtime and its default image-capable model instead of host config', async () => {
    outputDir = await mkdtemp(path.join(os.tmpdir(), 'codex-image-worker-test-'));
    mocks.catalog.mockResolvedValue({ connected: true, models: [
        { model: 'text-only', isDefault: true, inputModalities: ['text'] },
        { model: 'older', inputModalities: ['text', 'image'] },
        { model: 'available-default', isDefault: true, inputModalities: ['text', 'image'], defaultReasoningEffort: 'low' },
    ] });
    mocks.runStreamed.mockResolvedValue({ events: (async function* () {
        yield { type: 'thread.started', thread_id: 'image-thread' };
        yield { type: 'item.completed', item: { type: 'mcp_tool_call', result: {
            content: [{ type: 'image', mimeType: 'image/png', data: 'aW1hZ2U=' }],
        } } };
    })() });

    const result = await runCodexImageGeneration({
        prompt: '保留参考图角色', ratio: '16:9', background: 'transparent',
        references: ['C:/references/cat.png'], outputDir, taskId: 'one-image',
    });
    expect(result).toMatchObject({ ok: true, threadId: 'image-thread' });
    expect(mocks.codex).toHaveBeenCalledWith({
        codexPathOverride: 'C:/Codex/current/codex.exe', config: { model_provider: 'openai' },
    });
    expect(mocks.startThread).toHaveBeenCalledWith(expect.objectContaining({
        model: 'available-default', modelReasoningEffort: 'low',
    }));
    expect(mocks.runStreamed.mock.calls[0][0]).toEqual([
        { type: 'text', text: expect.stringContaining('User prompt: 保留参考图角色') },
        { type: 'local_image', path: 'C:/references/cat.png' },
    ]);
    expect(mocks.runStreamed.mock.calls[0][0][0].text).toContain('Requested aspect ratio: 16:9');
    expect(mocks.runStreamed.mock.calls[0][0][0].text).toContain('Requested background: transparent');
});

it('stops before inference when the account has no compatible model', async () => {
    mocks.catalog.mockResolvedValue({ connected: true, models: [{ model: 'text-only', inputModalities: ['text'] }] });
    await expect(runCodexImageGeneration({ prompt: 'draw' })).rejects.toThrow('图片输入');
    expect(mocks.startThread).not.toHaveBeenCalled();
    expect(mocks.runStreamed).not.toHaveBeenCalled();
});
