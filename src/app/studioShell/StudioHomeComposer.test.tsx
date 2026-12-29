import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StudioHomeComposer } from './StudioHomeComposer';
import * as desktop from '../../utils/tauriProxy';
import { workspaceBrowserBridge } from '../workspaceBrowser/workspaceBrowserBridge';

const models = vi.hoisted(() => [
    { id: 'api-chat', provider: 'API Chat', modelName: 'api-chat', type: 'Chat' },
    { id: 'custom-chat', provider: 'Custom Chat', modelName: 'custom-chat', type: 'Chat', isCustom: true },
]);
vi.mock('./studioHomeChat', async original => ({
    ...await original<typeof import('./studioHomeChat')>(),
    listStudioHomeChatModels: () => models,
}));
vi.mock('../../components/UI/ChatModelDropdown', () => ({
    ChatModelDropdown: ({ models: options, showChannelBar, renderWebChannel }: import('../../components/UI/ChatModelDropdown').ChatModelDropdownProps) =>
        createElement('div', { 'data-model-options': options.map(model => model.id).join(','), 'data-channel-filter': showChannelBar },
            renderWebChannel?.('flow-web', ''), renderWebChannel?.('gemini-web', '')),
}));
vi.mock('../../utils/qdmCli', () => ({ hasNativeShell: () => true, runQdmCli: vi.fn() }));
vi.mock('../../components/nodes/genImageVideo/PromptInputWithTags', () => ({
    PromptInputWithTags: ({ connectorAtMentionItems = [] }: { connectorAtMentionItems?: Array<{ token: string }> }) =>
        createElement('div', { 'data-connector-mentions': connectorAtMentionItems.map(item => item.token).join(',') }),
}));

describe('composer model channel controls', () => {
    it.each(['chat', 'local-skill'] as const)('offers desktop Gemini and Flow in the %s model picker without treating media as chat', productMode => {
        const shell = vi.spyOn(desktop, 'isTauriEnvironment').mockReturnValue(true);
        const native = vi.spyOn(workspaceBrowserBridge, 'native', 'get').mockReturnValue(true);
        try {
            const html = renderToStaticMarkup(createElement(StudioHomeComposer, {
                value: '', files: [], modelId: 'gemini-web:neon', reasoningEffort: 'medium', sending: false,
                productMode, voiceEnabled: false, onChange: vi.fn(), onFilesChange: vi.fn(), onModelChange: vi.fn(),
                onPlatformGroupChange: vi.fn(), onGeminiApiFormatChange: vi.fn(),
                onReasoningChange: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn(),
            }));
            expect(html).toContain('gemini-web:neon');
            expect(html).toContain('Nano Banana 3');
            expect(html).toContain('Omni 1.2 Flash');
            expect(html).toContain('4 Carbon');
            expect(html).not.toMatch(/data-model-options="[^"]*flow-web/);
            expect(html).not.toContain('studio-home-key-picker');
            expect(html).not.toContain('studio-home-gemini-format');
        } finally { shell.mockRestore(); native.mockRestore(); }
    });
    it('offers the account catalog and keeps a saved Antigravity variant in the desktop Harness', () => {
        const shell = vi.spyOn(desktop, 'isTauriEnvironment').mockReturnValue(true);
        const props = { value: '', files: [], modelId: 'antigravity:gemini-4-neon-xhigh', reasoningEffort: 'high' as const,
            sending: false, voiceEnabled: false, onChange: vi.fn(), onFilesChange: vi.fn(), onModelChange: vi.fn(),
            onReasoningChange: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn() };
        try {
            const harness = renderToStaticMarkup(createElement(StudioHomeComposer, { ...props, productMode: 'local-skill' }));
            expect(harness).toContain('antigravity:gemini-4-neon-medium');
            expect(harness).toContain(props.modelId);
            const chat = renderToStaticMarkup(createElement(StudioHomeComposer, { ...props, productMode: 'chat' }));
            expect(chat).toContain('antigravity:gemini-4-neon-medium');
            expect(chat).toContain(props.modelId);
            for (const placement of ['home', 'thread'] as const) {
                const plainChat = renderToStaticMarkup(createElement(StudioHomeComposer, { ...props, productMode: 'chat', placement }));
                expect(plainChat).not.toContain('aria-label="图片生成设置"');
            }
            expect(harness).toContain('aria-label="图片生成设置"');
        } finally { shell.mockRestore(); }
    });
    it.each(['chat', 'local-skill'] as const)('keeps %s channel selection inside the model menu without a duplicate dock entry', productMode => {
        for (const placement of ['home', 'thread'] as const) {
            const html = renderToStaticMarkup(createElement(StudioHomeComposer, {
                value: '', files: [], modelId: 'custom-chat', reasoningEffort: 'high', sending: false,
                productMode, placement, voiceEnabled: false,
                onChange: vi.fn(), onFilesChange: vi.fn(), onModelChange: vi.fn(),
                onReasoningChange: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn(),
            }));
            expect(html).not.toContain('data-gen-model-channel-bar');
            expect(html).not.toContain('studio-composer-dock-channels');
            expect(html).toContain('data-model-options="api-chat,custom-chat"');
            expect(html).toContain('data-channel-filter="true"');
        }
    });
});

it('offers Photoshop only through @ when connected, with no permanent toolbar button', () => {
    let enabled = true;
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'atelier_photoshop_connector_enabled' && enabled ? '1' : null, setItem: vi.fn() });
    const props = { value: '', files: [], modelId: 'custom-chat', reasoningEffort: 'high' as const, sending: false, voiceEnabled: false,
        onChange: vi.fn(), onFilesChange: vi.fn(), onModelChange: vi.fn(), onReasoningChange: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn() };
    try {
        const enabledHtml = renderToStaticMarkup(createElement(StudioHomeComposer, { ...props, productMode: 'local-skill' }));
        expect(enabledHtml).toContain('data-connector-mentions="@Photoshop"');
        expect(enabledHtml).not.toContain('studio-photoshop-mention');
        expect(enabledHtml).not.toContain('引用 Photoshop 连接器');
        expect(renderToStaticMarkup(createElement(StudioHomeComposer, { ...props, productMode: 'chat' }))).toContain('data-connector-mentions=""');
        enabled = false;
        expect(renderToStaticMarkup(createElement(StudioHomeComposer, { ...props, productMode: 'local-skill' }))).toContain('data-connector-mentions=""');
    } finally { vi.unstubAllGlobals(); }
});
