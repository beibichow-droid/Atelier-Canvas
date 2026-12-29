import { beforeEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const mocks = vi.hoisted(() => ({ buttons: [] as any[], states: 0, execution: 'jimeng', request: vi.fn(), ready: vi.fn(), publish: vi.fn(), publishError: '' }));
vi.mock('react', async original => {
    const react = await original<typeof import('react')>();
    return { ...react, useState: (value: any) => {
        const index = mocks.states++;
        return react.useState(index === 2 ? '生成一个白模展台' : value === 'local' ? mocks.execution : value);
    } };
});
vi.mock('react/jsx-dev-runtime', async original => {
    const runtime = await original<any>();
    return { ...runtime, jsxDEV: (...args: any[]) => { if (args[0] === 'button') mocks.buttons.push(args[1]); return runtime.jsxDEV(...args); } };
});
vi.mock('../../../utils/codexChat', () => ({ isCodexChatModel: () => false, withCodexChatModels: (models: any) => models }));
vi.mock('../../../utils/modelSettingsMemory', () => ({ getModelSettings: () => ({}) }));
vi.mock('../../../utils/platformGroupTokens', () => ({ PLATFORM_GROUP_AUTO: 'auto', PLATFORM_GROUP_MODEL_KEY: 'model', shouldShowGatewayKeyPicker: () => false }));
vi.mock('../../../hooks/usePlatformGroupTokens', () => ({ useOpenRouterSendPlatform: () => {} }));
vi.mock('../../../utils/reasoningEffort', () => ({ resolveMergedChatModelSelection: (id: string) => ({ id }) }));
vi.mock('../../../config/api.manager', () => ({ apiConfigManager: { getGlobalBaseUrl: () => '' } }));
vi.mock('../../../components/UI/ChatModelDropdown', () => ({ ChatModelDropdown: () => null }));
vi.mock('../../../components/UI/PlatformGroupPicker', () => ({ PlatformGroupPicker: () => null }));
vi.mock('../../../app/studioShell/Typewriter', () => ({ Typewriter: () => null }));
vi.mock('../../../i18n/uiLanguage', () => ({ useUiLanguage: () => {}, tUi: (s: string) => s }));
vi.mock('../smartBuildRequest', () => ({ requestSmartBuild: mocks.request }));
vi.mock('./JimengDirectorPanel', async () => {
    const React = await import('react');
    return { JimengDirectorPanel: React.forwardRef((props: any, ref: any) => {
        ref.current = { assertReady: mocks.ready, publish: mocks.publish.mockImplementation(async (scene: any) => { if (mocks.publishError) throw new Error(mocks.publishError); props.onApply(scene); }) };
        return null;
    }) };
});
import { SmartBuildPanel } from './SmartBuildPanel';
import type { Director3DPersistedState } from '../director3dPersistence';

beforeEach(() => {
    vi.clearAllMocks(); mocks.buttons = []; mocks.states = 0; mocks.execution = 'jimeng'; mocks.ready.mockReset(); mocks.publishError = '';
    mocks.request.mockResolvedValue(JSON.stringify({ objects: [{ kind: 'geometry', geometry: 'box', name: '展台', position: [0, 0.5, 0] }], camera: { position: [4, 3, 6], lookAt: [0, 1, 0] } }));
});
function render() {
    const onApply = vi.fn(), onClose = vi.fn();
    const html = renderToStaticMarkup(createElement(SmartBuildPanel, { apiConfigs: [{ id: 'test-model', type: 'Chat' } as any], chatModel: 'test-model', globalApiKey: '',
        scene: { settings: {} } as Director3DPersistedState, onApply, onClose }));
    const send = mocks.buttons.find(b => b['aria-label'] === (mocks.execution === 'jimeng' ? '生成雏形' : '开始搭建'));
    expect(send).toBeDefined();
    return { html, send, onApply, onClose };
}
it('imports the CLI result and returns to the scene after publishing', async () => {
    const { send, onApply, onClose, html } = render();
    expect(html).toContain('即梦 CLI');
    send.onClick();
    await vi.waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce());
    expect(mocks.ready).toHaveBeenCalledWith('scene');
    expect(mocks.request.mock.calls[0][4]).toMatchObject({ execution: 'jimeng', style: 'blockout' });
    expect(mocks.publish.mock.calls[0][0].objects.some((o: any) => o.kind === 'geometry')).toBe(true);
    expect(onApply).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
});
it('keeps the panel open and does not apply a scene when CLI publishing fails', async () => {
    mocks.publishError = 'director.main_camera_required';
    const { send, onApply, onClose } = render();
    send.onClick();
    await vi.waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce());
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
});
it('checks the remote target and unresolved job before spending an LLM call', async () => {
    mocks.ready.mockImplementation(() => { throw new Error('请选择即梦画布'); });
    const { send, onApply } = render();
    send.onClick();
    expect(mocks.ready).toHaveBeenCalledOnce();
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
});
it('retains direct local generation as the default execution path', async () => {
    mocks.execution = 'local';
    const { send, onApply, onClose } = render();
    send.onClick();
    await vi.waitFor(() => expect(onApply).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalledOnce();
    expect(mocks.publish).not.toHaveBeenCalled();
});
