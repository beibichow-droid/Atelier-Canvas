/**
 * Agent 问询的**词汇层**：把用户选好的答案编译成 Q:/A:，以及按已定方案拼装快速出图任务。
 *
 * 这里**不做提问决策**。问不问、问什么由模型决定（ask_user_choice 工具），
 * 资格校验（rationale / 轴去重 / 预算）在 chatAgentAskQualify.ts。
 *
 * 原先本文件还带一套正则意图分类驱动的固定题库
 * （deriveAgentAskQuestions，含 131 个中文字面量、46 个 if 分支，
 * 以及只为它服务的 isSuiteAskTask / extractObservedTitle /
 * extractObservedSubject / coveredAskSlots / extractAskRatio）。
 * 该路径在生产代码里从未被调用，只在测试里，已删除 —— 留着它会让读代码的人
 * 以为还有一套正则题库在跑，从而不敢动真正的问询逻辑。
 */
import {
    extractReferenceSemanticLabels,
    extractReferenceVisualRouting,
    extractVisualGroundingTokens,
    isGenericReferenceName,
    selectVisuallyAdoptedReferenceIndexes,
} from './chatAgentVisionAnalysis';
import { AGENT_GEN_ROW_CAPACITY } from './canvasAgentTaskShape';
import { harvestAnalyzedDeliverableCount, isHardPinnedGenerationQuantity, parseConfirmedGenerationCount, parseFollowUpSpokenCount, parseGenerationQuantity } from './chatAgentCreativeIntent';
import { deriveContractAxes } from './chatAgentAskQualify';
import {
    resolveAgentGenerationRatio,
    type AgentRatioSourceSize,
} from './chatAgentRatioResolve';

export type AgentAskMode = 'single' | 'multiple';

export type AgentAskDraft = {
    question: string;
    mode: AgentAskMode;
    selected: string[];
    custom: string;
};

export const AGENT_ASK_SKIP_ALL = 'skip_questions';
export const AGENT_ASK_SKIP_ONE = '跳过这个问题';

export function normalizeAskDraft(input: string): string {
    return String(input || '').replace(/\s*[\r\n]+\s*/g, ' ');
}

export function shouldSubmitAskOnEnter(key: string, isComposing?: boolean): boolean {
    return key === 'Enter' && !isComposing;
}

export function buildAskAnswerText(item: AgentAskDraft): string {
    if (item.mode === 'multiple') {
        const picked = item.selected.join(', ');
        const custom = item.custom.trim();
        if (picked && custom) return `${picked}, ${custom}`;
        return picked || custom;
    }
    return item.selected[0] || item.custom.trim();
}

export function compileAskQuestions(items: readonly AgentAskDraft[]): string {
    const pairs: string[] = [];
    for (const item of items) {
        const answer = buildAskAnswerText(item);
        if (!answer) continue;
        pairs.push(`Q: ${item.question}\nA: ${answer}`);
    }
    return pairs.join('\n');
}

export function isCompiledAskFeedback(text: string): boolean {
    return /^Q:\s+/m.test(String(text || '').trim());
}

export function compileResolvedAskMemory(input: {
    question?: string;
    questions?: Array<{ question: string }>;
    selectedId?: string;
    selectedLabel?: string;
}): string {
    const selectedId = String(input.selectedId || '').trim();
    const selectedLabel = String(input.selectedLabel || '').trim();
    if (selectedId === AGENT_ASK_SKIP_ALL || selectedLabel === AGENT_ASK_SKIP_ALL) return '';
    if (isCompiledAskFeedback(selectedId)) return selectedId;
    if (isCompiledAskFeedback(selectedLabel)) return selectedLabel;
    const question = String(input.questions?.find((item) => item.question.trim())?.question || input.question || '').trim();
    const answer = selectedLabel || selectedId;
    if (!answer || answer === AGENT_ASK_SKIP_ONE) return '';
    if (!question) return `Q: 已确认方向\nA: ${answer}`;
    return `Q: ${question}\nA: ${answer}`;
}

const ASK_CONFIRMATION_HEAD =
    /^(?:已确认方向|已在内部定稿|已内部确认|已选择|已确认)[：:]/;
const ASK_INTERNAL_LOCK_RE = /已在内部定稿|已内部确认/;

export function isAskConfirmationThought(text: string): boolean {
    const value = String(text || '').trim();
    if (!value) return false;
    if (isCompiledAskFeedback(value)) return true;
    if (ASK_INTERNAL_LOCK_RE.test(value)) return true;
    return value.split(/\n{2,}/).some((block) => ASK_CONFIRMATION_HEAD.test(block.trim()));
}

export function confirmationThoughtToAskMemory(text: string): string {
    const value = String(text || '').trim();
    if (!value) return '';
    if (isCompiledAskFeedback(value)) return value;
    const match = value.match(/(?:^|\n)\s*(?:已确认方向|已选择)[：:]\s*([\s\S]+)/);
    if (!match) return '';
    const answer = match[1].split(/\n{2,}/)[0].replace(/\s+/g, ' ').trim();
    return answer ? `Q: 已确认方向\nA: ${answer}` : '';
}

export function stripAskConfirmationCopy(text: string): string {
    const value = String(text || '').trim();
    if (!value) return '';
    return value
        .split(/\n{2,}/)
        .filter((block) => {
            const next = block.trim();
            if (!next) return false;
            if (isCompiledAskFeedback(next)) return false;
            if (ASK_CONFIRMATION_HEAD.test(next)) return false;
            if (ASK_INTERNAL_LOCK_RE.test(next)) return false;
            return true;
        })
        .join('\n\n')
        .trim();
}

export function insertAskMemoryUserMessage<T extends { id: string; role: string; content: string }>(
    messages: T[],
    assistantId: string,
    memoryText: string,
    createMessage: (content: string) => T,
): T[] {
    const text = String(memoryText || '').trim();
    if (!text || !isCompiledAskFeedback(text)) return messages;
    if (messages.some((item) => item.role === 'user' && String(item.content || '').trim() === text)) {
        return messages;
    }
    const index = messages.findIndex((item) => item.id === assistantId);
    if (index < 0) return messages;
    return [...messages.slice(0, index), createMessage(text), ...messages.slice(index)];
}

export type AgentAskTaskKind = 'poster' | 'character' | 'ui' | 'illustration' | 'detail' | 'suite' | 'generic';

export type AgentSuitePage = { id: string; name: string; label: string };

export const DETAIL_SUITE_PAGE_OPTIONS: AgentSuitePage[] = [
    { id: 'hero', name: '首屏', label: '首屏主图（产品英雄图）' },
    { id: 'selling', name: '卖点', label: '卖点 / 功能拆解' },
    { id: 'specs', name: '规格', label: '规格参数' },
    { id: 'scene', name: '场景', label: '场景种草' },
    { id: 'closeup', name: '细节', label: '材质 / 细节特写' },
];

/** 没点选时按画布一行排满：首屏、卖点、规格、场景、细节。 */
export const DEFAULT_DETAIL_SUITE_PAGES = DETAIL_SUITE_PAGE_OPTIONS.slice(0, AGENT_GEN_ROW_CAPACITY);

export function inferAgentAskTaskKind(userText: string): AgentAskTaskKind {
    const text = String(userText || '');
    if (/详情页|电商详情|产品详情|产品页/.test(text)) return 'detail';
    if (/海报|封面|主视觉|\bKV\b|宣传图|买量图/.test(text)) return 'poster';
    if (/(?:UI|界面|图标|落地页)/i.test(text)) return 'ui';
    if (/角色设计|角色设定|设定图|人设|三视图|立绘|角色设计图|人物设计/.test(text)) return 'character';
    if (/3D/.test(text) && /角色|人物/.test(text)) return 'character';
    if (/插画|插图/.test(text)) return 'illustration';
    if (/一套|一组|一批/.test(text) && /设计|做|生成|出/.test(text)) return 'suite';
    return 'generic';
}

export function parseAskFeedbackPairs(text: string): { question: string; answer: string }[] {
    const out: { question: string; answer: string }[] = [];
    const re = /Q: ([\s\S]*?)\nA: ([\s\S]*?)(?=\nQ: |$)/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(String(text || ''))) !== null) {
        out.push({ question: match[1].trim(), answer: match[2].trim() });
    }
    return out;
}

const MAX_FAST_GEN_COUNT = 8;
const FAST_VARIANT_HINTS = [
    '构图更近，主体偏画面一侧，近景或半身',
    '拉开全景，主体居中，留出环境和道具',
    '换一个姿态或机位，仍保持同一角色和风格',
    '细节特写或三分构图，不要重复前几张的站位',
    '略微改变道具摆放和视线方向',
    '换一个景别，主体仍可辨认',
    '同一风格下换一个动作瞬间',
    '构图镜像或斜侧机位，避免复制前一张',
];

/**
 * 与 FAST_VARIANT_HINTS 一一对应的**短标签**，用于节点命名。
 *
 * 节点名要能当把手用 —— 用户后续得能说「把『近景』那张的字体改大」。
 * 「海报1 / 海报2」做不到这一点：用户只能说「第一张」，还得赌自己数对了顺序。
 * Qiaodoumayi 的节点名长这样：「百日宴邀请函-双照上下版」，即 <主体>-<本张差异>。
 */
const FAST_VARIANT_LABELS = [
    '近景',
    '全景',
    '换机位',
    '特写',
    '变道具',
    '换景别',
    '换动作',
    '镜像机位',
];

export function parseSuitePagesFromFeedback(feedback?: string): AgentSuitePage[] {
    const text = String(feedback || '').trim();
    const pairs = parseAskFeedbackPairs(text);
    const answer = pairs.find((item) => /哪几屏|哪几张|这套|张数|模块/.test(item.question))?.answer
        || (!pairs.length ? text : '');
    if (!answer.trim()) return [];
    const picked = DETAIL_SUITE_PAGE_OPTIONS.filter((item) =>
        answer.includes(item.label) || answer.includes(item.name),
    );
    const stripped = answer.replace(
        /^(?:[A-E][\.．、]?\s*)?(?:[一二三四五六七八九十两]|\d+)\s*[张屏页][：:]\s*/u,
        '',
    );
    const listed = stripped
        .split(/[,，、→➡＞>]/)
        .map((part, index) => {
            const label = part.trim();
            return label ? { id: `page_${index + 1}`, name: label.slice(0, 8), label } : null;
        })
        .filter((item): item is AgentSuitePage => Boolean(item));
    if (picked.length >= 2) return picked;
    if (listed.length >= 2) return listed;
    if (picked.length) return picked;
    return listed;
}

/** 一套详情页没点选、也没把张数说死时，按画布一行的详情页清单。超过一行的显式张数交给张数本身。 */
export function resolveAgentSuitePages(userText: string, feedback?: string): AgentSuitePage[] {
    const picked = parseSuitePagesFromFeedback(feedback);
    if (picked.length) return picked.slice(0, MAX_FAST_GEN_COUNT);
    const kind = inferAgentAskTaskKind(userText);
    if (kind === 'detail' && !isHardPinnedGenerationQuantity(userText)) {
        const pinned = parseGenerationQuantity(userText);
        if (pinned > AGENT_GEN_ROW_CAPACITY) return [];
        return DEFAULT_DETAIL_SUITE_PAGES;
    }
    return [];
}

/** 轴名 -> 中文。deriveContractAxes 给的是英文轴名，提示词里要说人话。 */
const AXIS_ZH: Record<string, string> = {
    palette: '色彩体系',
    typography: '字体与字号层级',
    layout: '版面排版',
    composition: '构图',
    subject: '主体',
    lighting: '光影',
};

/**
 * 风格契约 = **声明锁哪个轴、放开哪个轴**，不是声明风格长什么样。
 *
 * 原先这里按关键词选一段固定文案，其中一条是
 *   「锁产品色彩、材质、倒角金属质感与高端调性」
 * 触发条件是 `/风格一致|统一风格|高端/.test(userText)`。
 * 后果：用户只要说了一句带「高端」的话，**婴儿百日宴邀请函也会被塞进「倒角金属质感」**。
 * 这就是你说的「说其他风格时只在提示词前面加了一句话而没有思考」。
 *
 * 现在分两路：
 *   ① 用户在问卷里明确选过「哪一层锁死 / 哪一层可换」—— 用他的选择，措辞是轴级的
 *   ② 没问过 —— 从参考图事实里**导出**真实的锁/放轴，不预设任何具体风格
 *
 * 具体风格（配色、材质、笔触）来自参考图事实和模型自己，不来自这张表。
 */
export function buildAgentStyleContract(input: {
    userText: string;
    feedback?: string;
    pageName?: string;
    /** 本轮看图事实，用于导出真实的锁轴/放轴。 */
    pixelFacts?: string;
    /**
     * 同批张数。>1 时必须出契约 —— 这是"后面几张跑飞"的机制级修复：
     * 没有锁/放轴声明，第 4 张和第 1 张之间没有任何共同约束，
     * 模型只能从参考图重新猜一次，结果就是越往后越不像一套。
     */
    variantCount?: number;
}): string {
    const page = input.pageName ? `本张职责：${input.pageName}。` : '';
    const answer = parseAskFeedbackPairs(String(input.feedback || ''))
        .find((item) => /风格怎么统一|锁死|哪一层/.test(item.question))
        ?.answer || '';

    // ① 用户明确选过轴的分工
    if (/锁屏版|骨架/.test(answer)) {
        return `${page}风格契约：锁版面骨架、字号层级与对齐逻辑；配色和道具可换。本张构图必须与同批其他张不同。`;
    }
    if (/都尽量统一|色彩和版式/.test(answer)) {
        return `${page}风格契约：色彩体系与版面骨架都保持同一套；只改本张信息内容和局部构图。`;
    }
    if (/只要高端|气质/.test(answer)) {
        return `${page}风格契约：锁整体气质与主体识别；版式和配色可换。本张构图必须与同批其他张不同。`;
    }
    if (/锁色彩|材质|每张换构图/.test(answer)) {
        return `${page}风格契约：锁参考图呈现的色彩体系、材质与调性；不绑定这一张的版面排版。本张构图必须与同批其他张不同。`;
    }

    // ② 没问过：从参考图事实导出轴，不塞固定风格
    const axes = deriveContractAxes(String(input.pixelFacts || ''));
    const lockZh = axes.locks.map((axis) => AXIS_ZH[axis] || axis);
    const freeZh = axes.releases.map((axis) => AXIS_ZH[axis] || axis);

    const lock = lockZh.length ? lockZh.join('、') : '参考图呈现的视觉体系';
    const free = freeZh.length ? freeZh.join('、') : '版面排版';

    const wantConsistent =
        (Number(input.variantCount) || 1) > 1
        || /风格一致|统一风格|整套一致|同一套/.test(input.userText)
        || inferAgentAskTaskKind(input.userText) === 'detail'
        || inferAgentAskTaskKind(input.userText) === 'suite';

    if (!wantConsistent && !input.pageName) return page;

    return `${page}风格契约：锁 ${lock}；放开 ${free}。本张必须与同批其他张不同。`;
}

/**
 * 用户原话说了 N 张就一次发 N 张任务卡；成套页选择优先于默认 1 张。
 *
 * 三个解析器**取最大值**，不是取第一个真值。
 *
 * 原先写的是 `a || b || c`，会短路。实测反例：
 *   输入「在帮我来一个这种风格的，我需要三张就行」
 *     parseFollowUpSpokenCount -> 1   （被「来一个」这个口语命中）
 *     parseGenerationQuantity   -> 3   （「三张」）
 *     `1 || 3` = 1                     ← 用户要 3 张，只出了 1 张
 *
 * 「来一个」是口语习惯，而「三张」是用户明确报的数。
 * 明确报了数就一定更大（或相等），所以取 max 既能接住口语，也不会丢掉明确数量。
 * 单独说「再来一个」时 max(1,0,0)=1，行为不变。
 */
export function resolveAgentFastGenCount(userText: string, feedback?: string): number {
    const pages = resolveAgentSuitePages(userText, feedback);
    const requested = Math.max(
        parseFollowUpSpokenCount(userText),
        parseGenerationQuantity(userText),
        harvestAnalyzedDeliverableCount(userText),
        parseConfirmedGenerationCount(feedback || ''),
        pages.length >= 2 ? pages.length : 0,
    );
    if (requested >= 2) return Math.min(MAX_FAST_GEN_COUNT, requested);
    if (pages.length >= 2) return Math.min(MAX_FAST_GEN_COUNT, pages.length);
    return Math.max(1, requested);
}

const FIGURE_TOKEN: Record<string, number> = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, '1': 1, '2': 2, '3': 3, '4': 4,
};

function parseFigureToken(token: string): number {
    return FIGURE_TOKEN[String(token || '').trim()] || 0;
}

function extractLookFactBlocks(facts: string, imageCount: number): Record<number, string> {
    const max = Math.max(0, Math.floor(imageCount) || 0);
    const text = String(facts || '');
    const result: Record<number, string> = {};
    const headings = [...text.matchAll(/图\s*(\d+)\s*(?:名称|命名|短名)\s*[：:]\s*([^\n\r]+)/g)];
    headings.forEach((match, offset) => {
        const index = Number(match[1]);
        if (!Number.isInteger(index) || index < 1 || index > max) return;
        const start = match.index ?? 0;
        const end = offset + 1 < headings.length ? (headings[offset + 1].index ?? text.length) : text.length;
        result[index] = text.slice(start, end).trim();
    });
    return result;
}

function lookBlockBody(block: string): string {
    return String(block || '')
        .replace(/图\s*\d+\s*(?:名称|命名|短名)\s*[：:][^\n\r]+/g, '')
        .replace(/建议职责\s*[：:][^\n\r]+/g, '')
        .replace(/(?:是否采用|建议采用|采用)\s*[：:][^\n\r]+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
}

/** 原话里的「参考图二的这个 / 给图一这个角色」优先于编号默认。 */
export function inferReferenceRolesFromUserText(
    userText: string,
    imageCount: number,
): Record<number, 'style' | 'character'> {
    const text = String(userText || '');
    const max = Math.max(0, Math.floor(imageCount) || 0);
    const roles: Record<number, 'style' | 'character'> = {};
    const assign = (token: string, role: 'style' | 'character') => {
        const index = parseFigureToken(token);
        if (index >= 1 && index <= max) roles[index] = role;
    };
    for (const match of text.matchAll(/参考图\s*([一二三123])[^。\n]{0,12}这个/g)) assign(match[1], 'style');
    for (const match of text.matchAll(/图\s*([一二三123])的这个(?:画面|风格|画风|archetype)?/gi)) assign(match[1], 'style');
    for (const match of text.matchAll(/(?:给|把|帮).{0,8}图\s*([一二三123])这个角色/g)) assign(match[1], 'character');
    for (const match of text.matchAll(/图\s*([一二三123])这个角色/g)) assign(match[1], 'character');
    return roles;
}

/**
 * 从参考图分析结果里挑一个**语义主体名**，用作节点名的前半段。
 *
 * 参考图分析会给出 `图N名称：百日宴邀请函` 这类语义标签。优先选带品类词的那个，
 * 因为主体名通常是「这是什么物料」（邀请函 / 海报 / 详情页），
 * 而不是「画面里是谁」（男婴 / 静卧男孩）—— 后者更适合放进提示词，不适合当节点名。
 */
export function inferFastGenSubject(pixelFacts: string, imageCount: number, poolTitles?: string[]): string {
    const facts = String(pixelFacts || '');
    const labels = facts
        ? extractReferenceSemanticLabels(facts, Math.max(0, Math.floor(imageCount) || 0))
        : {};
    const seen = new Set<string>();
    const names = [
        ...Object.values(labels).map((name) => String(name || '').trim()),
        ...(poolTitles || []).map((name) => String(name || '').trim()),
    ].filter((name) => {
        if (!name || isGenericReferenceName(name) || seen.has(name)) return false;
        seen.add(name);
        return true;
    });
    if (!names.length) return '';

    const CRAFT = /邀请函|海报|封面|详情页|菜单|包装|卡片|名片|立牌|展板|页面|图鉴|KV|主视觉/i;
    return names.find((name) => CRAFT.test(name)) || names[0];
}

const CRAFT_SUBJECT = /邀请函|海报|封面|详情页|菜单|包装|卡片|名片|立牌|展板|页面|图鉴|KV|主视觉/i;

/** 节点名主体：先成品品类，再 standing 任务，最后才用参考语义名。 */
export function resolveReferenceAwareSubject(input: {
    pixelFacts?: string;
    imageCount?: number;
    poolTitles?: string[];
    primaryTask?: string;
}): string {
    const inferred = inferFastGenSubject(input.pixelFacts || '', input.imageCount || 0, input.poolTitles);
    if (inferred && CRAFT_SUBJECT.test(inferred)) return inferred;
    const task = String(input.primaryTask || '').trim();
    if (task) return task;
    return inferred;
}

/**
 * 节点名。目标形状：`<主体>-<本张差异>`，例如「百日宴邀请函-近景」。
 *
 * 优先级：
 *   ① 成套页清单里的页名（首屏 / 卖点 / 规格…）
 *   ② 调用方给的语义主体（来自参考图分析，如「百日宴邀请函」）+ 本张差异标签
 *   ③ 兜底：`<品类><序号>`（海报1）—— 只在完全没有语义来源时用
 *
 * 兜底的「海报1 / 海报2」是旧行为，问题是它**不能当把手用**：
 * 用户后续要引用某一张时只能说「第一张」，而顺序未必和肉眼看到的一致。
 * 模型自己跑 gen_image 时本来就会起语义名（例如「百日宴邀请函 - 抱奶瓶款」），
 * 这个函数是快速通道的兜底，所以至少要给到「主体-差异」这一级。
 */
export function inferAgentFastGenNodeName(
    userText: string,
    index: number,
    feedback?: string,
    opts?: {
        /** 参考图分析出的语义主体，如「百日宴邀请函」。为空时退回品类词。 */
        subject?: string;
        /** 本张在同批中的差异标签；缺省时按 variantIndex 从表里取。 */
        variantLabel?: string;
        /** 同批张数；>1 时才拼差异后缀。 */
        variantCount?: number;
        /** 同批中的序号；缺省用 index。 */
        variantIndex?: number;
    },
): string {
    const page = resolveAgentSuitePages(userText, feedback)[index];
    if (page?.name) return page.name;

    const variantCount = Math.max(1, Math.floor(Number(opts?.variantCount) || 1));
    const variantIndex = Math.max(0, Math.floor(Number(opts?.variantIndex ?? index) || 0));

    const subject = String(opts?.subject || '').trim().replace(/[。，,、\s]+$/, '');
    const kind = inferAgentAskTaskKind(userText);
    const base = subject
        || (kind === 'character'
            ? '角色设计图'
            : kind === 'ui'
                ? '界面'
                : kind === 'illustration'
                    ? '插画'
                    : kind === 'detail'
                        ? '详情页'
                        : kind === 'suite'
                            ? '套图'
                            : '海报');

    if (variantCount <= 1) {
        // 没有同批信息时不能直接丢序号 —— 那会让同批多张拿到同一个节点名。
        // index 0 保持裸名（单张卡的理想形态），之后仍然带序号保证唯一。
        return index > 0 ? `${base}${index + 1}` : base;
    }

    const label = String(opts?.variantLabel || '').trim()
        || FAST_VARIANT_LABELS[variantIndex % FAST_VARIANT_LABELS.length];
    return `${base}-${label}`;
}

export function buildAgentFastImageTask(input: {
    userText: string;
    pixelFacts?: string;
    feedback?: string;
    imageCount: number;
    sourceSize?: AgentRatioSourceSize | null;
    modelId?: string;
    geminiImageFormat?: string;
    prefsRatio?: string;
    variantIndex?: number;
    variantCount?: number;
}): {
    prompt: string;
    references: Array<{ refId: string; use: 'style' | 'character' | 'primary' | 'supplementary' }>;
    ratio?: string;
} {
    const facts = String(input.pixelFacts || '').trim();
    const feedback = String(input.feedback || '').trim();
    const count = Math.max(0, Math.floor(input.imageCount) || 0);
    const pairs = parseAskFeedbackPairs(feedback);
    const title = pairs.find((item) => /主题|标题/.test(item.question))?.answer || '';
    const extras = pairs.find((item) => /文案|LOGO|标识|底部/.test(item.question))?.answer || '';
    const labels = extractReferenceSemanticLabels(facts, count);
    const routing = extractReferenceVisualRouting(facts, count);
    const spokenRoles = inferReferenceRolesFromUserText(input.userText, count);
    const blocks = extractLookFactBlocks(facts, count);
    const indexes = selectVisuallyAdoptedReferenceIndexes(
        Array.from({ length: count }, (_, index) => index + 1),
        routing,
    );
    const adopted = indexes.length ? indexes : Array.from({ length: Math.min(count, 4) }, (_, index) => index + 1);
    const references = adopted.slice(0, 4).map((imageIndex) => {
        const use = routing[imageIndex]?.role
            || spokenRoles[imageIndex]
            || (adopted.length === 1 ? 'primary' : 'supplementary');
        return { refId: `R${imageIndex}`, use };
    });
    const kind = inferAgentAskTaskKind(input.userText);
    const kindLabel = kind === 'character'
        ? '角色设计图'
        : kind === 'ui'
            ? '界面'
            : kind === 'illustration'
                ? '插画'
                : kind === 'detail'
                    ? '详情页'
                    : kind === 'suite'
                        ? '套图'
                        : '海报';
    const styleRef = references.find((item) => item.use === 'style');
    const characterRef = references.find((item) => item.use === 'character');
    const nouns = extractVisualGroundingTokens(facts).slice(0, 10);
    // 看图事实是「图1名称：… / 建议职责：… / 是否采用：…」这种字段格式，
    // extractVisualGroundingTokens 会把这些**字段名**也当成画面名词返回。
    // 混进提示词的【目标】行会读成「主体元素：图名称、建议职责、是否采用、可见文字原文…」，
    // 是把格式当内容。这里把这些结构词滤掉。
    const STRUCTURAL_TOKENS = /^(?:图\s*\d*\s*名称|名称|命名|短名|建议职责|职责|是否采用|建议采用|采用|可见文字原文|可见文字|像素尺寸|媒介与笔触|底色|主体|可指认局部|具体道具|构图结构|视觉|参考|说明|备注)$/;
    const visualNouns = nouns.filter((token) => !STRUCTURAL_TOKENS.test(String(token).trim()));
    const refLines = references.map((item, index) => {
        const imageIndex = Number(item.refId.slice(1));
        const name = labels[imageIndex] || `图${imageIndex}`;
        const extras = lookBlockBody(blocks[imageIndex] || '').slice(0, 80);
        return `@${index + 1} ${item.use === 'style' ? '视觉' : item.use === 'character' ? '主体' : '参考'}：${name}${extras ? ` ${extras}` : ''}`;
    });
    const format = pairs.find((item) => /构图|设计图|三视图|立绘/.test(item.question))?.answer || '';
    const likeness = pairs.find((item) => /形象|参考图/.test(item.question))?.answer || '';
    const background = pairs.find((item) => /背景/.test(item.question))?.answer || '';
    const outputKind = pairs.find((item) => /哪种图/.test(item.question))?.answer || '';
    const variantCount = Math.max(1, Math.floor(Number(input.variantCount) || 1));
    const variantIndex = Math.max(0, Math.floor(Number(input.variantIndex) || 0));
    const suitePages = resolveAgentSuitePages(input.userText, feedback);
    const page = suitePages[variantIndex];
    const styleContract = buildAgentStyleContract({
        userText: input.userText,
        feedback,
        pageName: page ? `${page.name}（${page.label}）` : '',
        pixelFacts: facts,
        variantCount,
    });
    // 变体提示：多张时说明本张是哪一张以及该往哪个方向变。
    // 之前这里写死了「不要和其他几张构图重复，但风格、角色和媒介保持一致」——
    // 这句话对每一张都一样，模型没法据此判断「我这张该和上一张差在哪」。
    const variantHint = variantCount > 1
        ? `这是第 ${variantIndex + 1}/${variantCount} 张独立成品。${FAST_VARIANT_HINTS[variantIndex % FAST_VARIANT_HINTS.length]}。`
            + '同批各张必须共享风格契约里锁住的轴，只在放开的轴上不同。'
        : '';
    const lookedEnough = facts.length >= 40;

    // 参考行：每条一个 section，不再拼成连读。
    const describeRefSection = (item?: { refId: string; use: string }, label = '参考'): string => {
        if (!item) return '';
        const imageIndex = Number(item.refId.slice(1));
        const name = labels[imageIndex] || `图${imageIndex}`;
        const body = lookBlockBody(blocks[imageIndex] || '');
        const role = item.use === 'style' ? '视觉' : item.use === 'character' ? '主体' : label;
        return `【${role}】取自${name}${body ? `：${body}` : ''}`;
    };

    /**
     * 提示词是一份**设计简报**，不是用户原话加一串数据。
     *
     * 三处修正（都是实测出来的）：
     *  1. `.join('')` -> `.join('\n')`。空串连接会把所有段落粘成一坨：
     *     「…然后文案在图四视觉取自百日宴邀请函：像素尺寸：1080×1920 媒介与笔触：…」
     *     段与段之间没有任何分隔，模型读起来是一句话。
     *  2. 不再把 `compactUserGoal(userText)` 顶在开头。那是**逐字回显用户原话**
     *     （「设计一张海报。帮我给一和图二的人物，参考图三的样式…」）——
     *     模型很自然地把它当成一句"我要什么"的转述，而不是设计指令。
     *     换成从看图事实派生的目标句。
     *  3. 每段带【】标签，让模型能分辨哪句是目标、哪句是参考、哪句是约束。
     */
    const goalParts = [
        outputKind || kindLabel,
        visualNouns.length ? `主体元素：${visualNouns.join('、')}` : '',
        page ? `本张职责：${page.name}` : '',
    ].filter(Boolean);

    const sections = [
        `【目标】一张${goalParts.join('；')}。`,
        describeRefSection(styleRef, '视觉'),
        describeRefSection(characterRef, '主体'),
        ...references
            .filter((item) => item !== styleRef && item !== characterRef)
            .map((item) => describeRefSection(item)),
        title ? `【画面文字】${title}。` : '',
        extras ? `【附属信息】${extras}。` : '',
        format ? `【构图】${format}。` : '',
        likeness ? `【形象】${likeness}。` : '',
        background ? `【背景】${background}。` : '',
        styleContract,
        variantHint,
        refLines.length ? `【参考槽位】\n${refLines.join('\n')}` : '',
    ].filter(Boolean);

    const prompt = lookedEnough ? sections.join('\n') : '';
    return {
        prompt,
        references,
        ratio: resolveAgentGenerationRatio({
            prefsRatio: input.prefsRatio,
            userText: input.userText,
            askFeedback: feedback,
            pixelFacts: facts,
            sourceSize: input.sourceSize,
            modelId: input.modelId,
            geminiImageFormat: input.geminiImageFormat,
            requireDefault: true,
        }).ratio,
    };
}
