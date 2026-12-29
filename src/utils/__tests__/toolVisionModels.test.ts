import { describe, expect, it, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    isTauri: true,
    nativeBridge: true,
    antigravityText: vi.fn(),
    geminiWebText: vi.fn(),
    resolveBlob: vi.fn(),
}));

vi.mock('../tauriProxy', () => ({
    isTauriEnvironment: () => mocks.isTauri,
}));

vi.mock('../../app/workspaceBrowser/workspaceBrowserBridge', () => ({
    workspaceBrowserBridge: {
        get native() { return mocks.nativeBridge; },
    },
}));

vi.mock('../../services/antigravityChat', () => ({
    generateAntigravityText: (...args: unknown[]) => mocks.antigravityText(...args),
}));

vi.mock('../../app/workspaceBrowser/geminiWebChat', () => ({
    generateGeminiWebText: (...args: unknown[]) => mocks.geminiWebText(...args),
}));

vi.mock('../agentAliyunOssMedia', () => ({
    resolveOriginalImageBlobForGenApi: (...args: unknown[]) => mocks.resolveBlob(...args),
}));

import { requestCanvasAccountVision, resolveToolVisionChatConfig, withToolVisionChatModels } from '../toolVisionModels';
import { shouldShowGatewayKeyPicker } from '../platformGroupTokens';

describe('toolVisionModels', () => {
    beforeEach(() => {
        mocks.isTauri = true;
        mocks.nativeBridge = true;
        mocks.antigravityText.mockReset();
        mocks.geminiWebText.mockReset();
        mocks.resolveBlob.mockReset();
    });

    it('appends visual Antigravity models and Gemini Web models for tool vision lists', () => {
        const base = [{ id: 'gemini-3.8-flash', modelName: 'gemini-3.8-flash', provider: 'Gemini 3.8 Flash', type: 'Chat' as const, key: 'k', url: 'https://api.example.com' }];
        const list = withToolVisionChatModels(base, ['antigravity:gemini-3.8-flash-high'], { requireImages: true });
        expect(list.some(m => m.id === 'antigravity:gemini-3.8-flash-medium')).toBe(true);
        expect(list.some(m => m.id === 'antigravity:gemini-3.8-flash-high')).toBe(true);
        expect(list.some(m => m.id === 'antigravity:gpt-oss-120b-medium')).toBe(false);
        expect(list.some(m => m.id === 'gemini-web:auto')).toBe(true);
        expect(list.some(m => m.id === 'gemini-web:neon')).toBe(true);
    });

    it('resolves Antigravity effort variants and Gemini Web configs by id', () => {
        expect(resolveToolVisionChatConfig('antigravity:gemini-3.8-flash-high', [])?.modelName).toBe('gemini-3.8-flash-high');
        expect(resolveToolVisionChatConfig('gemini-web:neon', [])?.modelName).toBe('neon');
    });

    it('routes Antigravity and Gemini Web vision calls and returns null for standard HTTP models', async () => {
        mocks.antigravityText.mockResolvedValue('{"parts":[]}');
        const ag = resolveToolVisionChatConfig('antigravity:gemini-3.8-flash-medium', [])!;
        await expect(requestCanvasAccountVision(ag, '识别部件', ['data:image/png;base64,AA=='])).resolves.toBe('{"parts":[]}');
        expect(mocks.antigravityText).toHaveBeenCalledOnce();

        const fakeBlob = new Blob(['png'], { type: 'image/png' });
        mocks.resolveBlob.mockResolvedValue(fakeBlob);
        mocks.geminiWebText.mockImplementation(async (opts: { references: () => Promise<Blob[]> }) => {
            const blobs = await opts.references();
            expect(blobs).toEqual([fakeBlob]);
            return '{"ok":true}';
        });
        const web = resolveToolVisionChatConfig('gemini-web:neon', [])!;
        await expect(requestCanvasAccountVision(web, '分析画面', ['data:image/png;base64,AA=='])).resolves.toBe('{"ok":true}');
        expect(mocks.geminiWebText).toHaveBeenCalledOnce();

        const httpModel = { id: 'gpt-5.4', modelName: 'gpt-5.4', provider: 'GPT 5.4', type: 'Chat' as const, key: 'k', url: 'https://api.example.com' };
        await expect(requestCanvasAccountVision(httpModel, 'hi', [])).resolves.toBeNull();
    });

    it('hides gateway key picker for Antigravity and Gemini Web configs', () => {
        const ag = resolveToolVisionChatConfig('antigravity:gemini-3.8-flash-medium', [])!;
        const web = resolveToolVisionChatConfig('gemini-web:neon', [])!;
        expect(shouldShowGatewayKeyPicker(ag, 'https://ai.comfly.chat')).toBe(false);
        expect(shouldShowGatewayKeyPicker(web, 'https://ai.comfly.chat')).toBe(false);
    });
});
