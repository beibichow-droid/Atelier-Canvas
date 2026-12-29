import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../utils/sessionHarnessCode', () => ({ runSessionCode: vi.fn() }));
vi.mock('./codexAgentCompletion', () => ({ completeCodexAgentTurn: vi.fn() }));
vi.mock('../utils/qdmCli', () => ({ hasNativeShell: () => true, runQdmCli: vi.fn() }));
vi.mock('@tauri-apps/api/core', async original => ({ ...await original<typeof import('@tauri-apps/api/core')>(), invoke: vi.fn() }));
vi.mock('../stores/agentRuntimeApprovalStore', () => ({ ensureAgentToolApproved: vi.fn(async () => true) }));
vi.mock('../stores/projectMemoryStore', () => ({ ensureProjectMemoryHydrated: async () => {}, retrieveProjectMemories: () => [], buildProjectMemoryPromptParts: () => ({ standing: '', related: '', usageHint: '' }), recordProjectMemoryUsage: () => [] }));
vi.mock('../utils/localSkillContext', async original => ({ ...await original<typeof import('../utils/localSkillContext')>(), loadLocalSkillWorkspacePromptParts: async () => ({ stable: '', dynamic: '' }) }));
vi.mock('../utils/localSkillWorkspace', async original => ({ ...await original<typeof import('../utils/localSkillWorkspace')>(), ensureLocalSkillAssetProtocolScope: async () => {}, findLocalSkillInstructionFile: async () => null }));
import { completeCodexAgentTurn } from './codexAgentCompletion';
import { runLocalSkillAgentLoop } from './localSkillAgent.service';
import { selectCanvasAgentRoundTools, executeAgentTool } from './canvasChatAgent.service';
import { invoke } from '@tauri-apps/api/core';
import { photoshopTools, runPhotoshopTool } from '../utils/photoshopConnector';
import { ensureAgentToolApproved } from '../stores/agentRuntimeApprovalStore';

const model = vi.mocked(completeCodexAgentTurn);
const bridge = vi.mocked(invoke);
const turn = (name?: string, args = {}) => ({ message: { role: 'assistant', content: name ? '' : '真实预览已检查', tool_calls: name ? [{ id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] : [] } });
beforeEach(() => {
    vi.clearAllMocks();
    const values = new Map([['atelier_photoshop_connector_enabled', '1']]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
    bridge.mockImplementation(async command => command === 'photoshop_connector' ? { ok: true, data: { state: { version: '27.8', documents: [], activeDocumentId: 42 }, preview: { path: 'C:/workspace/preview.png', dataUrl: 'data:image/png;base64,REAL_PIXELS' } } } : undefined);
});

it('uses the existing selected model, current permissions and real image input on the next round', async () => {
    model.mockResolvedValueOnce(turn('photoshop_execute', { code: 'return 42;', document_id: 42 }) as never).mockResolvedValueOnce(turn('photoshop_preview', { document_id: 42 }) as never).mockResolvedValueOnce(turn() as never);
    const result = await runLocalSkillAgentLoop({ rootPath: 'C:/workspace', baseUrl: '', apiKey: '', modelName: 'codex-chat:gpt-6-astra', userText: '在 PS 修改并检查预览', historyMessages: [], coding: true, preset: 'minimal', permission: 'ask', callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } });
    expect(result.toolSteps.filter(step => !step.ok)).toEqual([]);
    expect(ensureAgentToolApproved).toHaveBeenCalledOnce();
    expect(model.mock.calls.every(call => call[0].modelName === 'codex-chat:gpt-6-astra')).toBe(true);
    const replay = JSON.stringify(model.mock.calls[2][0]);
    expect(replay).toContain('data:image/png;base64,REAL_PIXELS');
    expect(bridge.mock.calls.filter(call => call[0] === 'photoshop_connector').map(call => (call[1] as { request: { action: string } }).request.action)).toEqual(['execute', 'preview']);
});

it('removes tools and rejects dispatch when the connector is disabled', async () => {
    localStorage.setItem('atelier_photoshop_connector_enabled', '0');
    expect(photoshopTools()).toEqual([]);
    await expect(runPhotoshopTool('photoshop_execute', { code: 'return 1;' }, 'C:/workspace')).rejects.toThrow('未启用');
    expect(bridge).not.toHaveBeenCalledWith('photoshop_connector', expect.anything());
});

it('keeps Photoshop available in canvas image tasks and applies approval before native execution', async () => {
    const names = selectCanvasAgentRoundTools({ loopMode: 'execute', imageTaskOnly: true }).map(tool => tool.function.name);
    expect(names).toContain('photoshop_execute');
    vi.mocked(ensureAgentToolApproved).mockResolvedValueOnce(false);
    const result = await executeAgentTool({} as never, 'photoshop_execute', { code: 'return 1;', document_id: 42 }, {} as never, '', '');
    expect(result.ok).toBe(false);
    expect(bridge).not.toHaveBeenCalledWith('photoshop_connector', expect.anything());
});
