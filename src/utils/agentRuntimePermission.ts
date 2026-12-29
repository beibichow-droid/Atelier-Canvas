/**
 * Canvas Agent 与 Local Skill 共用的运行时权限。
 * 文件边界沿用 Local Skill 档位；画布沿用 Production 档位；交叉调用单独授权。
 */

import {
    localSkillApprovalDecision,
    loadLocalSkillPermission,
    type LocalSkillOperationKind,
    type LocalSkillPermissionMode,
} from './localSkillPermission';
import {
    loadCanvasProductionPermission,
} from './canvasProductionPermission';
import type { ProductionPermissionProfile } from './productionRun';
import { describeAgentTool, type AgentToolRisk } from './agentToolRegistry';

export type AgentCrossCallAccess = 'deny' | 'ask' | 'allow';
export type AgentRuntimeDecision = 'allow' | 'ask' | 'deny';
export type AgentKind = 'canvas' | 'local-skill';

export const AGENT_CROSS_CALL_OPTIONS: Array<{
    value: AgentCrossCallAccess;
    title: string;
    description: string;
}> = [
    { value: 'deny', title: '禁止', description: '不允许跨边界调用' },
    { value: 'ask', title: '每次询问', description: '调用前弹出统一审批条' },
    { value: 'allow', title: '允许', description: '已授权的非高风险操作可直接执行' },
];

export function agentWorkspaceSourceId(rootPath?: string): string | undefined {
    const path = String(rootPath || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    return path ? `workspace:${path}` : undefined;
}

export type SkillSourcePermission = {
    skillId: string;
    fileMode?: LocalSkillPermissionMode;
    canvasAccess?: AgentCrossCallAccess;
};

export type AgentRuntimePermissionState = {
    skillCanvasAccess: AgentCrossCallAccess;
    canvasFileAccess: AgentCrossCallAccess;
    skillSources: Record<string, SkillSourcePermission>;
};

export const AGENT_RUNTIME_PERMISSION_LS_KEY = 'qiaodoumayi_agent_runtime_permission_v1';

// v2：Skill 调画布默认直接放行（高风险操作仍询问）。
const PERMISSION_VERSION = 2;

const DEFAULT_STATE: AgentRuntimePermissionState = {
    skillCanvasAccess: 'allow',
    canvasFileAccess: 'deny',
    skillSources: {},
};

function isCrossCall(value: unknown): value is AgentCrossCallAccess {
    return value === 'deny' || value === 'ask' || value === 'allow';
}

export function loadAgentRuntimePermission(): AgentRuntimePermissionState {
    try {
        const raw = localStorage.getItem(AGENT_RUNTIME_PERMISSION_LS_KEY);
        if (!raw) return { ...DEFAULT_STATE, skillSources: {} };
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const skillSources: Record<string, SkillSourcePermission> = {};
        if (parsed.skillSources && typeof parsed.skillSources === 'object') {
            for (const [id, value] of Object.entries(parsed.skillSources as Record<string, unknown>)) {
                if (!value || typeof value !== 'object') continue;
                const row = value as Record<string, unknown>;
                skillSources[id] = {
                    skillId: id,
                    fileMode: row.fileMode === 'ask' || row.fileMode === 'assist' || row.fileMode === 'full'
                        ? row.fileMode
                        : undefined,
                    canvasAccess: isCrossCall(row.canvasAccess) ? row.canvasAccess : undefined,
                };
            }
        }
        // 旧版本保存的 'ask' 多半是当时的默认值，迁移为新默认 'allow'；用户选的 'deny' 保留。
        const legacy = parsed.version !== PERMISSION_VERSION;
        const storedSkillCanvas = isCrossCall(parsed.skillCanvasAccess) ? parsed.skillCanvasAccess : DEFAULT_STATE.skillCanvasAccess;
        return {
            skillCanvasAccess: legacy && storedSkillCanvas === 'ask' ? 'allow' : storedSkillCanvas,
            canvasFileAccess: isCrossCall(parsed.canvasFileAccess) ? parsed.canvasFileAccess : 'deny',
            skillSources,
        };
    } catch {
        return { ...DEFAULT_STATE, skillSources: {} };
    }
}

export function saveAgentRuntimePermission(patch: Partial<AgentRuntimePermissionState>): AgentRuntimePermissionState {
    const current = loadAgentRuntimePermission();
    const next: AgentRuntimePermissionState = {
        skillCanvasAccess: patch.skillCanvasAccess ?? current.skillCanvasAccess,
        canvasFileAccess: patch.canvasFileAccess ?? current.canvasFileAccess,
        skillSources: patch.skillSources ?? current.skillSources,
    };
    try {
        localStorage.setItem(AGENT_RUNTIME_PERMISSION_LS_KEY, JSON.stringify({ ...next, version: PERMISSION_VERSION }));
    } catch {
        /* ignore */
    }
    return next;
}

export function saveSkillSourcePermission(skillId: string, patch: Omit<SkillSourcePermission, 'skillId'>): void {
    const id = String(skillId || '').trim();
    if (!id) return;
    const current = loadAgentRuntimePermission();
    saveAgentRuntimePermission({
        skillSources: {
            ...current.skillSources,
            [id]: { ...current.skillSources[id], ...patch, skillId: id },
        },
    });
}

export function resolveSkillCanvasAccess(skillId?: string): AgentCrossCallAccess {
    const state = loadAgentRuntimePermission();
    const id = String(skillId || '').trim();
    if (id && state.skillSources[id]?.canvasAccess) return state.skillSources[id].canvasAccess!;
    return state.skillCanvasAccess;
}

export function resolveSkillFileMode(skillId?: string): LocalSkillPermissionMode {
    const state = loadAgentRuntimePermission();
    const id = String(skillId || '').trim();
    if (id && state.skillSources[id]?.fileMode) return state.skillSources[id].fileMode!;
    return loadLocalSkillPermission();
}

function canvasWriteDecision(profile: ProductionPermissionProfile, risk: AgentToolRisk, generates: boolean): AgentRuntimeDecision {
    if (risk === 'high') return 'ask';
    if (profile === 'preview') return 'ask';
    if (profile === 'supervised' && (risk !== 'low' || generates)) return 'ask';
    return 'allow';
}

export function decideAgentToolApproval(input: {
    tool: string;
    action?: string;
    parameters?: unknown;
    agent: AgentKind;
    skillId?: string;
    outsideWorkspace?: boolean;
    protectedPath?: boolean;
    commandKind?: LocalSkillOperationKind;
    fileMode?: LocalSkillPermissionMode;
}): { decision: AgentRuntimeDecision; reason: string; risk: AgentToolRisk } {
    const described = describeAgentTool(input.tool, input.action, input.parameters);
    if (input.tool === 'browser') {
        const read = ['tabs', 'snapshot', 'wait', 'screenshot', 'scroll', 'console', 'network'].includes(input.action || '');
        const decision = read ? 'allow' : localSkillApprovalDecision(input.fileMode ?? resolveSkillFileMode(input.skillId), 'command-mutate');
        return { decision, reason: read ? '读取当前会话网页' : '浏览器交互遵循当前权限模式', risk: read ? 'low' : 'medium' };
    }
    if (input.protectedPath && described.capability.write) {
        return { decision: 'deny', reason: '拒绝写入或修改系统目录', risk: 'high' };
    }

    const runtime = loadAgentRuntimePermission();
    if (input.agent === 'local-skill' && described.surface === 'canvas') {
        const access = resolveSkillCanvasAccess(input.skillId);
        if (access === 'deny') {
            return { decision: 'deny', reason: '当前 Skill 未授权使用画布工具', risk: described.risk };
        }
        if (access === 'ask') {
            return { decision: 'ask', reason: 'Skill 调用画布需要批准', risk: described.risk };
        }
        // 已授权的 Skill 直接改画布/生成，不再叠加画布生产档位审批；删除等高风险操作仍需确认。
        if (described.risk === 'high') {
            return { decision: 'ask', reason: '高风险画布操作需要确认', risk: described.risk };
        }
        return { decision: 'allow', reason: 'Skill 已获画布授权', risk: described.risk };
    }
    if (input.agent === 'canvas' && described.surface === 'filesystem') {
        if (runtime.canvasFileAccess === 'deny') {
            return { decision: 'deny', reason: '画布 Agent 未授权使用文件工具', risk: described.risk };
        }
        if (runtime.canvasFileAccess === 'ask') {
            return { decision: 'ask', reason: '画布 Agent 改文件需要批准', risk: described.risk };
        }
    }

    if (described.surface === 'filesystem') {
        const fileMode = input.fileMode ?? (input.agent === 'local-skill'
            ? resolveSkillFileMode(input.skillId)
            : loadLocalSkillPermission());
        const operation: LocalSkillOperationKind = described.risk === 'high' ? 'write' : described.capability.write ? 'write' : 'read';
        const decision = localSkillApprovalDecision(fileMode, operation, Boolean(input.outsideWorkspace));
        return {
            decision,
            reason: decision === 'ask' ? '越过工作区或写入需要批准' : '文件操作允许',
            risk: described.risk,
        };
    }

    if (described.surface === 'command') {
        const fileMode = input.fileMode ?? resolveSkillFileMode(input.skillId);
        const decision = localSkillApprovalDecision(fileMode, input.commandKind || 'command-mutate');
        return {
            decision,
            reason: decision === 'ask' ? '命令执行需要批准' : '命令允许',
            risk: described.risk,
        };
    }

    if (described.surface === 'canvas') {
        const profile = loadCanvasProductionPermission();
        if (!described.capability.write && !described.capability.generates) {
            return { decision: 'allow', reason: '只读画布工具', risk: described.risk };
        }
        const decision = canvasWriteDecision(profile, described.risk, described.capability.generates);
        return {
            decision,
            reason: decision === 'ask' ? '画布改动或生成需要批准' : '当前画布权限允许执行',
            risk: described.risk,
        };
    }

    return { decision: 'allow', reason: '共享工具', risk: described.risk };
}

export function agentRuntimePermissionPrompt(input: {
    agent: AgentKind;
    skillId?: string;
    workspacePath?: string;
}): string {
    const runtime = loadAgentRuntimePermission();
    const canvas = loadCanvasProductionPermission();
    const fileMode = resolveSkillFileMode(input.skillId);
    if (input.agent === 'local-skill') {
        const canvasAccess = resolveSkillCanvasAccess(input.skillId);
        return [
            `【统一权限】文件档位 ${fileMode}；画布档位 ${canvas}；Skill 调画布：${canvasAccess}。`,
            canvasAccess === 'deny' ? '不要调用 execute_canvas_action。' : '需要改画布时调用 execute_canvas_action；系统会按当前档位审批。',
            '文件写入、命令和画布修改走同一套运行时审批。不要改系统目录。',
        ].join('\n');
    }
    return [
        `【统一权限】画布档位 ${canvas}；画布调文件：${runtime.canvasFileAccess}。`,
        runtime.canvasFileAccess === 'deny'
            ? '不要调用 list_dir / write_file 等文件工具，除非用户已授权。'
            : '已授权时可在绑定工作区内使用文件工具；写入仍可能需要批准。',
        '删除节点、清理孤立节点和高风险命令始终需要确认。',
    ].join('\n');
}
