import { toolboxExecution } from '../features/toolbox/toolboxService';
/**
 * 统一 Agent 工具注册表。
 * generates = 会触发生成请求；external = 离开当前工作区/画布。
 */

export type AgentToolSurface = 'canvas' | 'filesystem' | 'command' | 'shared';
export type AgentToolRisk = 'low' | 'medium' | 'high';

export type AgentToolCapability = {
    read: boolean;
    write: boolean;
    generates: boolean;
    external: boolean;
};

export type RegisteredAgentTool = {
    name: string;
    surface: AgentToolSurface;
    risk: AgentToolRisk;
    capability: AgentToolCapability;
    summary: string;
};

const READ = { read: true, write: false, generates: false, external: false };
const WRITE = { read: false, write: true, generates: false, external: false };
const GENERATE = { read: false, write: true, generates: true, external: false };
const SHARED_ASK = { read: true, write: false, generates: false, external: false };

const TOOLS: RegisteredAgentTool[] = [
    { name: 'list_toolbox_tools', surface: 'shared', risk: 'low', capability: READ, summary: '发现工具页能力' },
    { name: 'get_toolbox_tool', surface: 'shared', risk: 'low', capability: READ, summary: '读取工具参数与用途' },
    { name: 'run_toolbox_tool', surface: 'filesystem', risk: 'medium', capability: GENERATE, summary: '执行工具并保存作品' },
    { name: 'browser', surface: 'shared', risk: 'medium', capability: { ...WRITE, external: true }, summary: '操作当前会话浏览器' },
    { name: 'transcribe_audio', surface: 'filesystem', risk: 'low', capability: { ...READ, external: true }, summary: '识别音频文字' },
    { name: 'synthesize_speech', surface: 'filesystem', risk: 'medium', capability: { ...WRITE, external: true }, summary: '合成语音并保存' },
    ...['web_search', 'web_fetch'].map(name => ({ name, surface: 'shared' as const, risk: 'low' as const, capability: { ...READ, external: true }, summary: name === 'web_search' ? '搜索网页' : '读取网页' })),
    ...['update_plan', 'fact_register', 'read_process', 'stop_process', 'list_skills', 'read_execution', 'read_chat_history'].map(name => ({ name, surface: 'shared' as const, risk: 'low' as const, capability: READ, summary: name })),
    { name: 'get_canvas_state', surface: 'canvas', risk: 'low', capability: READ, summary: '读取画布状态' },
    { name: 'get_project_report', surface: 'canvas', risk: 'low', capability: READ, summary: '读取项目报告' },
    { name: 'find_canvas_nodes', surface: 'canvas', risk: 'low', capability: READ, summary: '查找画布节点' },
    { name: 'analyze_canvas_images', surface: 'canvas', risk: 'low', capability: READ, summary: '分析画布图片' },
    { name: 'list_generation_models', surface: 'canvas', risk: 'low', capability: READ, summary: '列出生成模型' },
    { name: 'get_workflow_hint', surface: 'canvas', risk: 'low', capability: READ, summary: '读取工作流说明' },
    { name: 'load_skill', surface: 'shared', risk: 'low', capability: READ, summary: '加载 Skill 正文' },
    { name: 'request_asset_decision', surface: 'shared', risk: 'low', capability: SHARED_ASK, summary: '资产选择' },
    { name: 'ask_user_choice', surface: 'shared', risk: 'low', capability: SHARED_ASK, summary: '向用户提问' },
    { name: 'upsert_creative_project_plan', surface: 'canvas', risk: 'low', capability: WRITE, summary: '更新生产计划' },
    { name: 'execute_canvas_action', surface: 'canvas', risk: 'medium', capability: WRITE, summary: '改画布' },
    { name: 'list_dir', surface: 'filesystem', risk: 'low', capability: READ, summary: '列出目录' },
    { name: 'glob', surface: 'filesystem', risk: 'low', capability: READ, summary: '匹配文件' },
    { name: 'read_file', surface: 'filesystem', risk: 'low', capability: READ, summary: '读取文件' },
    { name: 'grep', surface: 'filesystem', risk: 'low', capability: READ, summary: '搜索文件' },
    { name: 'view_image', surface: 'filesystem', risk: 'low', capability: READ, summary: '查看图片' },
    { name: 'write_file', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '写入文件' },
    { name: 'edit_file', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '编辑文件' },
    { name: 'mkdir', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '创建目录' },
    { name: 'copy_file', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '复制文件' },
    { name: 'move_file', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '移动文件' },
    { name: 'transform_image', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '改图片文件' },
    { name: 'delete_file', surface: 'filesystem', risk: 'high', capability: WRITE, summary: '删除文件' },
    { name: 'run_qiaodoumay_cli', surface: 'command', risk: 'high', capability: { read: true, write: true, generates: true, external: true }, summary: '运行画布 CLI' },
    { name: 'run_command', surface: 'command', risk: 'high', capability: { read: true, write: true, generates: false, external: true }, summary: '运行开发命令' },
    { name: 'win_bash', surface: 'command', risk: 'high', capability: { read: true, write: true, generates: false, external: true }, summary: '在持久 bash 运行命令' },
    { name: 'run_code', surface: 'filesystem', risk: 'low', capability: READ, summary: '批量读取并汇总' },
    { name: 'generate_video', surface: 'shared', risk: 'medium', capability: GENERATE, summary: '生成视频并保存到历史' },
    { name: 'generate_audio', surface: 'shared', risk: 'medium', capability: GENERATE, summary: '通过画布音频节点生成配音、音乐或音效' },
    { name: 'get_audio_generation', surface: 'shared', risk: 'low', capability: READ, summary: '读取画布音频模型和音色' },
    { name: 'read_video_audio', surface: 'filesystem', risk: 'low', capability: READ, summary: '读取原视频音轨及转写' },
    { name: 'extract_ui_layers', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '提取透明UI原像素图层' },
    { name: 'package_video_assets', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '验证并打包逐镜素材' },
    { name: 'read_video', surface: 'filesystem', risk: 'low', capability: READ, summary: '读取原视频的真实采样帧' },
    { name: 'save_video_storyboard', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '保存分镜提示词和原片参考帧' },
    { name: 'compose_video', surface: 'filesystem', risk: 'medium', capability: WRITE, summary: '合成并保存实际视频' },
    { name: 'get_video_generation', surface: 'shared', risk: 'low', capability: READ, summary: '读取本会话视频任务' },
    { name: 'generate_image', surface: 'shared', risk: 'medium', capability: GENERATE, summary: '生成图片并保存到历史' },
    { name: 'delegate_bot', surface: 'shared', risk: 'medium', capability: WRITE, summary: '分配 Bot 任务并等待成果' },
    { name: 'get_image_generation', surface: 'shared', risk: 'low', capability: READ, summary: '读取本会话图片任务' },
    { name: 'list_presets', surface: 'shared', risk: 'low', capability: READ, summary: '列出会话预设' },
    { name: 'read_preset', surface: 'shared', risk: 'low', capability: READ, summary: '读取会话预设' },
    { name: 'write_preset', surface: 'shared', risk: 'medium', capability: WRITE, summary: '保存自定义预设' },
];

const CANVAS_ACTION_RISK: Record<string, { risk: AgentToolRisk; capability: AgentToolCapability; summary: string }> = {
    get_canvas_state: { risk: 'low', capability: READ, summary: '读取画布' },
    create_node: { risk: 'medium', capability: WRITE, summary: '新建节点' },
    update_node: { risk: 'medium', capability: WRITE, summary: '修改节点' },
    connect_nodes: { risk: 'medium', capability: WRITE, summary: '连接节点' },
    connect_multi_refs: { risk: 'medium', capability: WRITE, summary: '连接多参考' },
    select_node: { risk: 'low', capability: READ, summary: '定位节点' },
    run_generation: { risk: 'medium', capability: GENERATE, summary: '提交生成' },
    create_image_series: { risk: 'medium', capability: GENERATE, summary: '批量生成' },
    gen_image: { risk: 'medium', capability: GENERATE, summary: '按明确参考创建并生成图片' },
    write_text: { risk: 'medium', capability: WRITE, summary: '写入文字节点' },
    create_gen_image: { risk: 'medium', capability: GENERATE, summary: '创建并生成' },
    batch_actions: { risk: 'medium', capability: WRITE, summary: '批量画布动作' },
    arrange_nodes: { risk: 'low', capability: WRITE, summary: '整理节点排列' },
    rename_project: { risk: 'low', capability: WRITE, summary: '重命名画布项目' },
    delete_node: { risk: 'high', capability: WRITE, summary: '删除节点' },
    cleanup_orphan_nodes: { risk: 'high', capability: WRITE, summary: '清理孤立节点' },
    director_create: { risk: 'medium', capability: WRITE, summary: '新建 3D 导演台' },
    director_get_scene: { risk: 'low', capability: READ, summary: '读取 3D 导演台场景' },
    director_edit_scene: { risk: 'medium', capability: WRITE, summary: '编辑 3D 导演台场景' },
    director_capture: { risk: 'medium', capability: WRITE, summary: '3D 机位截图写回画布' },
    undo: { risk: 'medium', capability: WRITE, summary: '撤销画布操作' },
    redo: { risk: 'medium', capability: WRITE, summary: '重做画布操作' },
};

export function listRegisteredAgentTools(): RegisteredAgentTool[] {
    return TOOLS.slice();
}

export function getRegisteredAgentTool(name: string): RegisteredAgentTool | null {
    return TOOLS.find((item) => item.name === name) ?? null;
}

export function describeAgentTool(name: string, action?: string, parameters?: unknown): RegisteredAgentTool {
    const base = getRegisteredAgentTool(name) || {
        name,
        surface: 'shared' as const,
        risk: 'medium' as const,
        capability: WRITE,
        summary: name,
    };
    if (name === 'run_toolbox_tool') return { ...base, capability: ['local', 'document', 'native'].includes(toolboxExecution(action || '', parameters)) ? WRITE : GENERATE };
    if (name === 'execute_canvas_action' && action) {
        const extra = CANVAS_ACTION_RISK[action];
        if (extra) {
            return {
                ...base,
                risk: extra.risk,
                capability: extra.capability,
                summary: extra.summary,
            };
        }
    }
    return base;
}

export function isCanvasFileTool(name: string): boolean {
    const tool = getRegisteredAgentTool(name);
    return tool?.surface === 'filesystem';
}

export function isSkillCanvasTool(name: string): boolean {
    return name === 'execute_canvas_action';
}

export const CANVAS_AGENT_FILE_TOOL_NAMES = [
    'list_dir',
    'read_file',
    'write_file',
    'edit_file',
    'grep',
    'glob',
] as const;
