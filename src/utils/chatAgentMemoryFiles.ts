import type { ChatAgentCreativeProject } from './chatAgentCreativeProject';
import { isGenericReferenceName } from './chatAgentVisionAnalysis';

export type ChatAgentMemoryFileId = 'project.md' | 'creative-definition.md';

export type ChatAgentMemoryFile = {
    id: ChatAgentMemoryFileId;
    name: ChatAgentMemoryFileId;
    title: string;
    markdown: string;
    ready: boolean;
    updatedAt?: number;
};

type MemoryFilesInput = {
    project?: ChatAgentCreativeProject | null;
    contextLog?: string;
};

const PHASE_LABEL: Record<ChatAgentCreativeProject['phase'], string> = {
    draft: '规划中',
    awaiting_approval: '等待确认',
    producing: '制作中',
    review: '待验收',
    completed: '已完成',
};

const TASK_STATUS_LABEL: Record<ChatAgentCreativeProject['tasks'][number]['status'], string> = {
    pending: '待排期',
    approved: '已确认',
    generating: '生成中',
    review: '待验收',
    completed: '已完成',
    blocked: '受阻',
};

function cleanInline(value: unknown, max = 500): string {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

function contextValue(contextLog: string | undefined, key: string): string {
    const lines = String(contextLog || '').split(/\r?\n/);
    const prefix = new RegExp(`^-\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[：:]\\s*`);
    const line = lines.find((candidate) => prefix.test(candidate.trim()));
    return line ? cleanInline(line.trim().replace(prefix, ''), 900) : '';
}

function bullet(label: string, value: unknown): string {
    const text = cleanInline(value);
    return text ? `- ${label}：${text}` : '';
}

function listSection(title: string, items: string[]): string[] {
    const values = items.map((item) => cleanInline(item, 240)).filter(Boolean);
    return values.length ? [`## ${title}`, ...values.map((item) => `- ${item}`)] : [];
}

function buildProjectMarkdown(input: MemoryFilesInput): string {
    const { project } = input;
    // 累积式上下文日志中需求脉络以「最近需求」呈现；兼容旧格式「需求」
    const primaryTask = contextValue(input.contextLog, '主要任务');
    const demand = contextValue(input.contextLog, '最近需求') || contextValue(input.contextLog, '需求');
    const latest = contextValue(input.contextLog, '最近成品');
    const confirmed = contextValue(input.contextLog, '已确认');
    if (!project && !primaryTask && !demand && !latest && !confirmed) return '';

    const overview = [
        '# 项目',
        '',
        '## 项目定义',
        project ? bullet('项目', project.name) : '',
        bullet('交付目标', project?.goal || primaryTask || demand),
        primaryTask ? bullet('主要任务', primaryTask) : '',
        project ? bullet('当前阶段', PHASE_LABEL[project.phase]) : '',
    ].filter(Boolean);

    const tasks = project?.tasks.length
        ? [
              '',
              '## 当前任务',
              ...project.tasks.map((task) => {
                  const quantity = task.quantity > 1 ? ` · ${task.quantity}项` : '';
                  const description = cleanInline(task.description, 360);
                  return `- [${task.status === 'completed' ? 'x' : ' '}] ${cleanInline(task.title, 120)}${quantity} · ${TASK_STATUS_LABEL[task.status]}${description ? ` — ${description}` : ''}`;
              }),
          ]
        : [];

    const continuity = [
        primaryTask ? bullet('主要任务', primaryTask) : '',
        demand ? bullet('最近增量', demand) : '',
        confirmed ? bullet('已确认选择', confirmed) : '',
        latest ? bullet('最近成品', latest) : '',
    ].filter(Boolean);

    return [
        ...overview,
        ...tasks,
        ...(continuity.length ? ['', '## 会话延续', ...continuity] : []),
    ].join('\n').trim();
}

function buildCreativeDefinitionMarkdown(input: MemoryFilesInput): string {
    const { project } = input;
    const characterAnchor = contextValue(input.contextLog, '主体/角色锚点');
    const styleAnchor = contextValue(input.contextLog, '风格/画面锚点');
    const primaryRefs = contextValue(input.contextLog, '主要参考');
    const secondaryRefs = contextValue(input.contextLog, '次要参考');
    const confirmed = contextValue(input.contextLog, '已确认');
    const style = project?.styleBible;
    const hasDefinition = Boolean(
        style?.summary || style?.visualLanguage || style?.palette || style?.composition ||
        style?.materials || style?.atmosphere || style?.mustKeep.length || style?.avoid.length ||
        style?.referenceNodeIds.length || characterAnchor || styleAnchor || primaryRefs || secondaryRefs || confirmed,
    );
    if (!hasDefinition) return '';

    const confirmedLines = [
        bullet('创意方向', style?.summary),
        bullet('视觉语言', style?.visualLanguage),
        bullet('色彩与色板', style?.palette),
        bullet('构图', style?.composition),
        bullet('材质与笔触', style?.materials),
        bullet('氛围', style?.atmosphere),
        confirmed ? bullet('用户已确认', confirmed) : '',
    ].filter(Boolean);

    const anchors = [
        primaryRefs ? bullet('主要参考', primaryRefs) : '',
        secondaryRefs ? bullet('次要参考', secondaryRefs) : '',
        characterAnchor ? bullet('主体/角色', characterAnchor) : '',
        styleAnchor ? bullet('风格/画面', styleAnchor) : '',
        style?.referenceNodeIds.length ? bullet('参考节点', style.referenceNodeIds.join('、')) : '',
    ].filter(Boolean);

    return [
        '# 创意定义',
        ...(confirmedLines.length ? ['', '## 已确认', ...confirmedLines] : []),
        ...listSection('必须保留', style?.mustKeep ?? []),
        ...listSection('必须避免', style?.avoid ?? []),
        ...(anchors.length ? ['', '## 参考锚点', ...anchors] : []),
    ].join('\n').trim();
}

export type MemoryFileAnchorMatch = {
    imageIndex: number;
    fileName: string;
    nodeId: string;
};

export type MemoryFileAnchorSource = {
    id: string;
    assetId: string;
    refId: string;
    title: string;
};

const MEMORY_FILE_ANCHOR_RE = /图(\d+)\s*(?:[（(]([^）)]+)[）)])?\s*→\s*node\s+([^\s<；;&]+)/g;

export function replaceMemoryFileAnchors(
    text: string,
    replace: (match: MemoryFileAnchorMatch) => string,
): string {
    return String(text || '').replace(MEMORY_FILE_ANCHOR_RE, (_full, imageIndex, fileName, nodeId) =>
        replace({
            imageIndex: Number(imageIndex),
            fileName: String(fileName || '').trim(),
            nodeId: String(nodeId || '').trim(),
        }),
    );
}

export function resolveMemoryFileAnchor<T extends MemoryFileAnchorSource>(
    pool: T[],
    match: MemoryFileAnchorMatch,
): T | undefined {
    const id = match.nodeId;
    const fileName = match.fileName;
    const stem = fileName.replace(/\.[^.]+$/, '');
    return pool.find((item) => item.assetId === id || item.id === id)
        || pool.find((item) => item.refId === `R${match.imageIndex}`)
        || (fileName
            ? pool.find((item) => item.title === fileName || item.title === stem)
            : undefined);
}

export function memoryFileAnchorLabel(
    title: string | undefined,
    fileName: string,
    imageIndex: number,
): string {
    const name = String(title || '').trim();
    if (name && !isGenericReferenceName(name) && !/^参考\d+$/.test(name)) return name;
    if (fileName && !isGenericReferenceName(fileName)) return fileName;
    return imageIndex > 0 ? `图${imageIndex}` : '';
}

export type MemoryFileNodeMention = {
    nodeId: string;
    title: string;
    role: string;
    fileName?: string;
    imageIndex?: number;
};

const MEMORY_FILE_ROLE_RE = /^(风格|角色\/主体|共同参考|补充材质|风格\/版式|补充)$/;
const MEMORY_FILE_NODE_BLOCK_RE = /node\s+([^\s<；;&（(<]+)（((?:[^（）]|（[^）]*）)*)）/g;
const MEMORY_FILE_BARE_NODE_RE = /node\s+([^\s<；;&（(<]+)/g;

export function replaceMemoryFileNodeMentions(
    text: string,
    replace: (mention: MemoryFileNodeMention) => string,
): string {
    let out = replaceMemoryFileAnchors(text, (match) => replace({
        nodeId: match.nodeId,
        title: match.fileName,
        fileName: match.fileName,
        imageIndex: match.imageIndex,
        role: '',
    }));
    out = out.replace(MEMORY_FILE_NODE_BLOCK_RE, (_full, nodeId, inner) => {
        const segs = String(inner || '').split('｜').map((seg) => seg.trim()).filter(Boolean);
        const first = segs[0] || '';
        if (MEMORY_FILE_ROLE_RE.test(first) && segs.length <= 1) {
            return replace({ nodeId: String(nodeId), title: '', role: first });
        }
        const head = replace({ nodeId: String(nodeId), title: first, role: '' });
        const rest = segs.slice(1).map((seg) => {
            if (seg.includes('node ')) return replaceMemoryFileNodeMentions(seg, replace);
            return seg;
        });
        return [head, ...rest].filter(Boolean).join(' ');
    });
    return out.replace(MEMORY_FILE_BARE_NODE_RE, (_full, nodeId) =>
        replace({ nodeId: String(nodeId), title: '', role: '' }),
    );
}

/**
 * 将会话级创作项目和事实日志投影为两份稳定的“记忆文件”。
 * 文件不是另一套状态源；真实持久状态仍是 project/contextLog，因此不会发生双写漂移。
 */
export function buildChatAgentMemoryFiles(input: MemoryFilesInput): ChatAgentMemoryFile[] {
    const projectMarkdown = buildProjectMarkdown(input);
    const definitionMarkdown = buildCreativeDefinitionMarkdown(input);
    return [
        {
            id: 'creative-definition.md',
            name: 'creative-definition.md',
            title: '创意定义',
            markdown: definitionMarkdown,
            ready: Boolean(definitionMarkdown),
            updatedAt: input.project?.updatedAt,
        },
        {
            id: 'project.md',
            name: 'project.md',
            title: '项目',
            markdown: projectMarkdown,
            ready: Boolean(projectMarkdown),
            updatedAt: input.project?.updatedAt,
        },
    ];
}

export type ChatAgentMemoryFilesPromptParts = {
    /** 回读规则：同一会话内稳定，放 system 前缀。 */
    rules: string;
    /** 文件正文：项目推进后会变，放本轮动态段。 */
    files: string;
};

export function buildChatAgentMemoryFilesPromptParts(input: MemoryFilesInput): ChatAgentMemoryFilesPromptParts {
    const files = buildChatAgentMemoryFiles(input).filter((file) => file.ready);
    if (files.length === 0) return { rules: '', files: '' };
    const fileText = files
        .map((file) => [`----- ${file.name} -----`, file.markdown].join('\n'))
        .join('\n\n');
    const rules = [
        '【项目记忆文件｜每轮启动必须回读】',
        '以下内容是当前会话持久化状态投影出的虚拟项目记忆，完整正文已直接包含在本轮上下文。开始分析、规划或操作画布前，必须先完整阅读；不要只依赖最近一条聊天消息。',
        'project.md 和 creative-definition.md 在此只是上下文段落名，不是磁盘路径。禁止为回读这些虚拟记忆调用 read_file、list_dir 或创建同名磁盘文件；真实 Local Skill 文件仍按其实际路径读取。',
        '【回读与更新规则】',
        '- 信息优先级：主要任务与主要参考 > 本轮用户增量 > 当前画布真实状态 > 记忆文件 > 更早聊天历史。发生冲突时使用更高优先级，并在后续计划更新中修正旧记忆。',
        '- 遇到“这张、刚才的、图二这个角色、按这个风格再做两张”等指代，先读 project.md 的主要任务和 creative-definition.md 的主次参考，再核对画布中真实 nodeId，禁止凭固定图号或本轮新附件标题另起项目。',
        '- project.md 负责目标、阶段、任务和最近成果；creative-definition.md 负责创意方向、视觉约束和参考职责。它们是连续创作依据，不是要求机械复刻的固定提示词模板。',
        '- 用户确认了新事实、参考职责发生变化或生成结果推进任务后，使用创作项目工具更新结构化项目；下一轮会自动生成并回读最新版文件。',
    ].join('\n');
    return { rules, files: fileText };
}

/** 每轮系统提示重新生成，确保模型读取的是最新项目状态，而不是历史消息里的旧快照。 */
export function buildChatAgentMemoryFilesPrompt(input: MemoryFilesInput): string {
    const { rules, files } = buildChatAgentMemoryFilesPromptParts(input);
    if (!rules && !files) return '';
    return [rules, files].filter(Boolean).join('\n');
}
