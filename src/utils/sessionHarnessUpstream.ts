import type { SessionPluginId } from './sessionHarness';

export const SESSION_HARNESS_UPSTREAM_COMMIT = '639ed015397290b3745d163aafe02ffee4aa3f84';
export const SESSION_HARNESS_UPSTREAM_SOURCE = `https://github.com/deepseek-ai/deepseek-harness/tree/${SESSION_HARNESS_UPSTREAM_COMMIT}/packages/bundle/web-app/presets`;

export type UpstreamSessionPreset = 'standard' | 'ptc';
export type UpstreamPluginDefault = 'enabled' | 'disabled' | 'windows-only' | 'non-windows-only';
export type UpstreamSessionPlugin = {
    id: string;
    title: string;
    description: string;
    presets: readonly UpstreamSessionPreset[];
    defaultStatus: Partial<Record<UpstreamSessionPreset, UpstreamPluginDefault>>;
    migration: 'adapted' | 'partial' | 'unavailable';
    localPlugins?: readonly SessionPluginId[];
    migrationNote?: string;
};

const BOTH = ['standard', 'ptc'] as const;
const ENABLED = { standard: 'enabled', ptc: 'enabled' } as const;
const DISABLED = { standard: 'disabled', ptc: 'disabled' } as const;

// Leaf rows from standard.patch.yml (29) and ptc.patch.yml (30), excluding Cordis groups.
// This is reference data, not a runtime catalog; the canvas host does not mount these packages.
export const SESSION_HARNESS_UPSTREAM_PLUGINS: readonly UpstreamSessionPlugin[] = [
    { id: 'persona', title: 'persona', description: '按预设组合智能体身份、模型和工作目录说明', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['persona'] },
    { id: 'agent-instructions', title: 'agent-instructions', description: '加载 AGENTS / CLAUDE 项目规则及本地覆盖，按文件位置补充嵌套规则', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['agent-instructions'], migrationNote: '只加载当前工作区规则，保留宿主记忆隔离' },
    { id: 'tool-bash', title: 'tool-bash', description: '非 Windows 系统的 Bash 命令工具', presets: BOTH, defaultStatus: { standard: 'non-windows-only', ptc: 'non-windows-only' }, migration: 'adapted', localPlugins: ['tool-bash'] },
    { id: 'tool-pwsh', title: 'tool-pwsh', description: 'Windows 系统的 PowerShell 命令工具', presets: BOTH, defaultStatus: { standard: 'windows-only', ptc: 'windows-only' }, migration: 'adapted', localPlugins: ['tool-pwsh'] },
    { id: 'tool-fs', title: 'tool-fs', description: '读取、写入、精确编辑文件及读取图片', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-fs'] },
    { id: 'tool-fs-search', title: 'tool-fs-search', description: '按 Glob 和关键词发现工作区文件', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-fs-search'] },
    { id: 'tool-jobs', title: 'tool-jobs', description: '查看后台任务、读取输出及停止任务', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-jobs'] },
    { id: 'skill-filesystem', title: 'skill-filesystem', description: '从本地技能目录发现技能名称、说明和资源路径', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['skill-filesystem'], migrationNote: '使用工作区 .dsh/skills、.agents/skills、.claude/skills 和 skills，保留现有宿主目录边界' },
    { id: 'tool-skill', title: 'tool-skill', description: '按需加载一个已发现的技能正文', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-skill'] },
    { id: 'command-goal', title: 'command-goal', description: '用 /goal 设置同一会话的持续目标', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['command-goal'] },
    { id: 'tool-goal', title: 'tool-goal', description: '读取、创建及更新目标状态，核实执行权限', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-goal'] },
    { id: 'plan-mode', title: 'plan-mode', description: '仅探索与规划，通过 exit_plan_mode 展示完整计划并等待批准后执行', presets: BOTH, defaultStatus: ENABLED, migration: 'unavailable' },
    { id: 'compaction-basic', title: 'compaction-basic', description: '压缩长会话上下文并保留必要历史', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['compaction-basic'] },
    { id: 'command-compact', title: 'command-compact', description: '用 /compact 手动压缩会话上下文', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['command-compact'] },
    { id: 'tool-result-pruner', title: 'tool-result-pruner', description: '裁剪过长工具结果，保留可回查的原始输出', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-result-pruner'] },
    { id: 'tool-subagent-control', title: 'tool-subagent-control', description: '等待、跟进、终止或向已有子智能体发送任务', presets: BOTH, defaultStatus: ENABLED, migration: 'unavailable' },
    { id: 'tool-subagent-list-agents', title: 'tool-subagent-list-agents', description: '查询子智能体身份与执行状态', presets: BOTH, defaultStatus: ENABLED, migration: 'unavailable' },
    { id: 'tool-subagent', title: 'tool-subagent', description: '以独立任务启动可继续运行的子智能体', presets: BOTH, defaultStatus: ENABLED, migration: 'unavailable' },
    { id: 'tool-subagent-fork', title: 'tool-subagent-fork', description: '继承当前会话上下文并启动可继续运行的子智能体', presets: BOTH, defaultStatus: ENABLED, migration: 'unavailable' },
    { id: 'tool-subagent-codex', title: 'tool-subagent-codex', description: '通过外部 Codex 提供方执行一次性子任务', presets: BOTH, defaultStatus: DISABLED, migration: 'unavailable' },
    { id: 'tool-subagent-claude-code', title: 'tool-subagent-claude-code', description: '通过外部 Claude Code 提供方执行一次性子任务', presets: BOTH, defaultStatus: DISABLED, migration: 'unavailable' },
    { id: 'workflow-ptc', title: 'workflow-ptc', description: '为工作流提供基于 PTC 的子任务执行后端', presets: BOTH, defaultStatus: { standard: 'enabled', ptc: 'disabled' }, migration: 'unavailable' },
    { id: 'tool-workflow', title: 'tool-workflow', description: '定义并执行具有依赖关系的工作流', presets: BOTH, defaultStatus: { standard: 'enabled', ptc: 'disabled' }, migration: 'unavailable' },
    { id: 'tool-ralph', title: 'tool-ralph', description: '按指定目标循环运行子智能体，带轮数上限', presets: BOTH, defaultStatus: DISABLED, migration: 'unavailable' },
    { id: 'tool-ask-user', title: 'tool-ask-user', description: '向用户提出结构化问题并等待真实回答', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-ask-user'] },
    { id: 'tool-todo', title: 'tool-todo', description: '在多步工作开始前创建任务清单，整表更新真实进度', presets: BOTH, defaultStatus: ENABLED, migration: 'adapted', localPlugins: ['tool-todo'] },
    { id: 'tool-web', title: 'tool-web', description: '通过独立网页服务执行 web_search 与 web_fetch', presets: BOTH, defaultStatus: ENABLED, migration: 'partial', localPlugins: ['tool-web'], migrationNote: '已适配网页读取与 Brave Search，可添加到当前会话；未移植上游所有搜索提供方与抓取服务' },
    { id: 'tool-presentation', title: 'tool-presentation', description: '将已注册的工具以 PTC 代码编排方式提供给模型', presets: ['ptc'], defaultStatus: { ptc: 'enabled' }, migration: 'adapted', localPlugins: ['tool-run-code'], migrationNote: '使用一次性 Worker 编排当前对话工具，不运行上游持久 Node 解释器' },
    { id: 'present', title: 'present', description: '将当前工作区中已存在的文件登记为交付物，供用户直接打开', presets: BOTH, defaultStatus: ENABLED, migration: 'unavailable', migrationNote: '当前 task_result 可验证交付文件，但尚未提供上游独立 present 工具与交付事件' },
    { id: 'tool-plugin-manager', title: 'tool-plugin-manager', description: '管理当前配置中的插件、扩展包及启用状态', presets: BOTH, defaultStatus: DISABLED, migration: 'partial', localPlugins: ['tool-preset-author'], migrationNote: '创造模式已提供预设与现有会话插件组合编辑；未接入扩展包安装或 Cordis 配置编辑' },
];

export const SESSION_HARNESS_UPSTREAM_UNAVAILABLE = SESSION_HARNESS_UPSTREAM_PLUGINS.filter(plugin => plugin.migration === 'unavailable');
