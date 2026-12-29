import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { describeAgentTool, listRegisteredAgentTools } from '../agentToolRegistry';
import {
    decideAgentToolApproval,
    saveAgentRuntimePermission,
    saveSkillSourcePermission,
} from '../agentRuntimePermission';
import { CANVAS_PRODUCTION_PERMISSION_LS_KEY } from '../canvasProductionPermission';

function installMemoryLocalStorage() {
    const store = new Map<string, string>();
    const memory: Storage = {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: (key) => (store.has(key) ? store.get(key)! : null),
        key: (index) => [...store.keys()][index] ?? null,
        removeItem: (key) => {
            store.delete(key);
        },
        setItem: (key, value) => {
            store.set(key, String(value));
        },
    };
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: memory,
    });
}

describe('agent runtime permission', () => {
    beforeEach(() => {
        installMemoryLocalStorage();
        saveAgentRuntimePermission({ skillCanvasAccess: 'ask', canvasFileAccess: 'deny', skillSources: {} });
    });
    afterEach(() => {
        Reflect.deleteProperty(globalThis, 'localStorage');
    });

    it('registers read/write/generation/external capabilities without cost fields', () => {
        const tools = listRegisteredAgentTools();
        expect(tools.some((item) => item.name === 'execute_canvas_action')).toBe(true);
        expect(tools.some((item) => item.name === 'write_file')).toBe(true);
        expect(describeAgentTool('execute_canvas_action', 'run_generation').capability.generates).toBe(true);
        expect(describeAgentTool('execute_canvas_action', 'delete_node').risk).toBe('high');
        expect(JSON.stringify(tools)).not.toMatch(/maxCost|token/i);
    });

    it('denies system directory writes and unauthorized cross-calls', () => {
        expect(decideAgentToolApproval({
            tool: 'write_file', agent: 'local-skill', protectedPath: true,
        }).decision).toBe('deny');
        expect(decideAgentToolApproval({
            tool: 'write_file', agent: 'canvas',
        }).decision).toBe('deny');
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action', action: 'create_node', agent: 'local-skill',
        }).decision).toBe('ask');
    });

    it('remembers per-skill canvas access and still asks for high-risk canvas writes', () => {
        localStorage.setItem(CANVAS_PRODUCTION_PERMISSION_LS_KEY, 'production');
        saveSkillSourcePermission('skill-poster', { canvasAccess: 'allow' });
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action',
            action: 'update_node',
            agent: 'local-skill',
            skillId: 'skill-poster',
        }).decision).toBe('allow');
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action',
            action: 'delete_node',
            agent: 'local-skill',
            skillId: 'skill-poster',
        }).decision).toBe('ask');
    });

    it('lets authorized canvas agents use in-workspace files', () => {
        saveAgentRuntimePermission({ canvasFileAccess: 'allow' });
        expect(decideAgentToolApproval({
            tool: 'list_dir', agent: 'canvas',
        }).decision).toBe('allow');
        expect(decideAgentToolApproval({
            tool: 'write_file', agent: 'canvas',
        }).decision).toBe('allow');
        expect(decideAgentToolApproval({
            tool: 'write_file', agent: 'canvas', outsideWorkspace: true,
        }).decision).toBe('ask');
        expect(decideAgentToolApproval({
            tool: 'write_file', agent: 'canvas', protectedPath: true,
        }).decision).toBe('deny');
    });

    it('lets skills edit and generate on the canvas by default without extra approval', () => {
        localStorage.clear();
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action', action: 'create_node', agent: 'local-skill',
        }).decision).toBe('allow');
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action', action: 'run_generation', agent: 'local-skill',
        }).decision).toBe('allow');
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action', action: 'delete_node', agent: 'local-skill',
        }).decision).toBe('ask');
    });

    it('migrates a legacy stored ask to allow but keeps deny', () => {
        localStorage.setItem('qiaodoumayi_agent_runtime_permission_v1', JSON.stringify({ skillCanvasAccess: 'ask', canvasFileAccess: 'deny', skillSources: {} }));
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action', action: 'create_node', agent: 'local-skill',
        }).decision).toBe('allow');
        localStorage.setItem('qiaodoumayi_agent_runtime_permission_v1', JSON.stringify({ skillCanvasAccess: 'deny', canvasFileAccess: 'deny', skillSources: {} }));
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action', action: 'create_node', agent: 'local-skill',
        }).decision).toBe('deny');
    });

    it('denies skill canvas tools when the source is blocked', () => {
        saveAgentRuntimePermission({ skillCanvasAccess: 'deny' });
        expect(decideAgentToolApproval({
            tool: 'execute_canvas_action',
            action: 'create_node',
            agent: 'local-skill',
        }).decision).toBe('deny');
    });
});
