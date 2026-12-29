import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { harnessPluginCommand } from '../../cli/qiaodoumay-cli/lib/harness-plugins.mjs';

vi.hoisted(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() }); });
vi.mock('./codexAgentCompletion', () => ({ completeCodexAgentTurn: vi.fn() }));
vi.mock('../stores/projectMemoryStore', () => ({ ensureProjectMemoryHydrated: async () => {}, retrieveProjectMemories: () => [], buildProjectMemoryPromptParts: () => ({ standing: '', related: '', usageHint: '' }), recordProjectMemoryUsage: vi.fn() }));
vi.mock('../utils/localSkillContext', async original => ({ ...await original<typeof import('../utils/localSkillContext')>(), loadLocalSkillWorkspacePromptParts: async () => ({ stable: '', dynamic: '' }) }));
vi.mock('../utils/localSkillWorkspace', async original => ({ ...await original<typeof import('../utils/localSkillWorkspace')>(), findLocalSkillInstructionFile: async () => null }));
vi.mock('../utils/qdmCli', () => ({ hasNativeShell: () => true, runQdmCli: vi.fn() }));

import { completeCodexAgentTurn } from './codexAgentCompletion';
import { runLocalSkillAgentLoop } from './localSkillAgent.service';
import { runQdmCli } from '../utils/qdmCli';
import { harnessPackageCommand, harnessPackageStatus, harnessPackageTools, type HarnessPackage } from '../utils/studioHarnessPackages';
import { DESIGN_ASSISTANT_PRESET } from '../utils/sessionHarness';
import { DEFAULT_HARNESS_PLUGIN_CONFIG } from '../utils/studioHarnessPlugins';
import { conversationScopeKey } from '../utils/conversationBinding';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('loads an enabled local plugin into a Harness turn and sends its real execution result back to the model', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atelier-harness-chat-'));
    try {
        const source = path.join(root, 'source'), workspace = path.join(root, 'workspace'), store = path.join(root, 'store');
        await fs.mkdir(source); await fs.mkdir(workspace);
        await fs.writeFile(path.join(source, 'package.json'), JSON.stringify({ name: 'design-chat-fixture', version: '1.0.0', type: 'module', atelierHarness: { version: 1, entry: './index.mjs', tools: [{ name: 'design_brief', description: 'Return a design brief', parameters: { type: 'object', properties: { subject: { type: 'string' } }, required: ['subject'] } }] } }));
        await fs.writeFile(path.join(source, 'index.mjs'), 'export function runTool(name, args, context) { return { subject: args.subject, cwd: process.cwd(), scope: context.scope }; }');
        const storage = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
        vi.mocked(runQdmCli).mockImplementation(async args => ({ ok: true, code: 0, timedOut: false, durationMs: 0, stderr: '', stdout: JSON.stringify({ ok: true, data: await harnessPluginCommand(JSON.parse(args[2]), store) }) }));
        const scope = conversationScopeKey('studio-home', workspace, 'design-thread');
        const installed = await harnessPackageCommand<{ plugin: { id: string } }>(scope, 'install', { source, trusted: true });
        const [plugin] = await harnessPackageCommand<HarnessPackage[]>(scope, 'list');
        expect(harnessPackageStatus(plugin).label).toBe('未启用');
        expect(harnessPackageStatus({ ...plugin, compatible: false, reason: '需要 Cordis 宿主' })).toMatchObject({ label: '需要适配', hint: '需要 Cordis 宿主' });
        expect(await harnessPackageTools(scope)).toEqual([]);
        await harnessPackageCommand(scope, 'enable', { id: installed.plugin.id, enabled: true });
        const [tool] = await harnessPackageTools(scope);
        const model = vi.mocked(completeCodexAgentTurn);
        model.mockResolvedValueOnce({ message: { role: 'assistant', content: '', reasoning_content: '', tool_calls: [{ id: 'design-call', type: 'function', function: { name: tool.definition.function.name, arguments: JSON.stringify({ subject: 'island poster' }) } }] } })
            .mockResolvedValueOnce({ message: { role: 'assistant', content: 'Design brief received.', reasoning_content: '', tool_calls: [] } });
        const result = await runLocalSkillAgentLoop({ rootPath: workspace, baseUrl: '', apiKey: '', modelName: 'codex-chat:gpt-6-astra', userText: 'Use the design brief plugin.', historyMessages: [], coding: true, permission: 'full', preset: DESIGN_ASSISTANT_PRESET, harnessScope: scope, harnessLimits: DEFAULT_HARNESS_PLUGIN_CONFIG, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } });
        expect(model.mock.calls[0][0].tools).toContainEqual(tool.definition);
        expect(result.toolSteps[0]).toMatchObject({ tool: tool.definition.function.name, ok: true });
        const enabled = { ...plugin, enabled: true };
        expect(harnessPackageStatus(enabled).hint).toContain('尚无调用记录');
        expect(harnessPackageStatus({ ...enabled, tools: [] }).label).toBe('无可调用工具');
        const failed = { ...result.toolSteps[0], ok: false, preview: '缺少服务配置' };
        expect(harnessPackageStatus(enabled, [failed])).toMatchObject({ label: '最近调用失败', hint: '缺少服务配置' });
        expect(harnessPackageStatus(enabled, [failed, ...result.toolSteps]).hint).toContain('最近一次调用成功');
        expect(harnessPackageStatus(enabled, [failed, { ...result.toolSteps[0], status: 'running' }]).label).toBe('最近调用失败');
        const returned = model.mock.calls[1][0].messages.find(message => message.role === 'tool');
        const output = JSON.parse(String(returned?.content).split('\n【执行记录 ID】')[0]);
        expect(output).toMatchObject({ subject: 'island poster', scope });
        expect(output.cwd.toLowerCase()).toBe(workspace.toLowerCase());
        expect(await harnessPackageTools(conversationScopeKey('studio-home', workspace, 'other-thread'))).toEqual([]);
        await harnessPackageCommand(scope, 'enable', { id: installed.plugin.id, enabled: false });
        expect(await harnessPackageTools(scope)).toEqual([]);
    } finally {
        const target = path.resolve(root);
        if (!target.startsWith(path.resolve(os.tmpdir()) + path.sep)) throw new Error('Unexpected test directory');
        await fs.rm(target, { recursive: true, force: true });
    }
}, 15000);
