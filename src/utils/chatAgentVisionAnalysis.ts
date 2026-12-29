/**
 * Chat Agent 视觉分析合同：按任务分流，而不是永远打分对比。
 * 出图前看参考 → 自由描述可见特征；选正稿/对比候选 → 才用评分表。
 */

export const SCORED_COMPARISON_MODES = [
    'same_subject_consistency',
    'candidate_quality',
    'style_consistency',
    'reference_adherence',
] as const;

export type ScoredComparisonMode = (typeof SCORED_COMPARISON_MODES)[number];

const RANKING_INTENT_RE =
    /哪张更好|选一张当|选正稿|定稿|对比一下|比较一下|打分|排名|候选|canonical_reference|which (?:one )?is (?:better|best)|rank(?:ing)? these/i;

export const PIXEL_GROUNDED_STYLE_RULE = [
    'payload.prompt 必须先点名图上真实存在的物件、文字和媒介，再落到用户任务。没看见原图的人也应能从句子里知道图里有什么。',
    '质量看点名：构图结构、媒介笔触、可见文字原文、具体道具——仅写像素里真有的。',
    '不要用职责空槽代替看见的东西，也不要把系统禁令写进绘画提示词。',
    '适合小尺寸、高级感、适合包装这类要求只转成轮廓、字重、留白和对比，不要把口号写进 prompt。',
    '比例和分辨率在节点设置里，不要写进 prompt。',
].join('');

export const REFERENCE_PROMPT_SYNTHESIS_RULE = [
    '先判断用户要的是复刻、创作还是设计。谁提供主体、谁提供视觉语言、谁只提供文字或构图，由用户原话和像素共同决定，与编号无关。',
    '素材身份使用 R1、R2… 对应本轮附件；gen_image.references 是当前成品实际采用的有序列表。prompt 中 @1、@2… 只对应此列表的本地槽位，例如 [R1,R4] 的 @2 是第四张附件。未采用素材不分配槽位。',
    'prompt 第一段必须直接定义目标成品与最终场景，例如“设计一张……海报/插画”。随后只从每张参考提取会进入成片的事实：主体参考只写身份、局部、动作与道具；视觉参考只写底色、轮廓、媒介、印刷质感、版式和标题摆法。不要先写两份完整的参考图分析，再在结尾说“请把第二张重新设计成第一张”。',
    '明确写出合成后的姿态、空间关系和文字层级；用户要求替换文字时，同时写准确的新文字、位置/行数/颜色/可读性，并排除参考中被替换的旧文字。只排除当前任务真正会混入的旧元素，不附加库存负面词。',
    '每个参考整段只用一次 @N，@N 后面紧跟本任务实际采用的可见名词。主体参考必须写成「主体：@N …」，不能只写外貌不挂图；风格参考写成「视觉风格：@N …」。不要把 @1 @2 并排放在同一个「中的××」前面。',
    '禁止用空槽填空代替物件：那种××语言来设计画面、明亮纯色底、块面排版、头部轮廓、脸部五官、身体比例、服饰颜色、手里的道具。',
].join('');

const AGENT_PRODUCT_LEAK_RE = /tap\s*now/gi;

/** 去掉会漏进提问/提示词的产品文件名残渣。 */
export function stripAgentProductLeak(text: string): string {
    return String(text || '')
        .replace(AGENT_PRODUCT_LEAK_RE, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .trim();
}

const GENERIC_REFERENCE_NAME_RE =
    /^(?:imagee?s?|img|imgs|photo|photos|pic|pics|picture|pictures|screenshot|screenshots|download|untitled|file|files|attachment|reference|ref|scan|dcim|图片|照片|相片|图像|参考图?|附件|未命名)$/iu;
const GENERIC_CAMERA_NAME_RE =
    /^(?:IMG|DSC|DCIM|PXL|Screenshot|Screen Shot|WeChat Image|微信图片|photo|image)[-_\s.]?\d+/i;

/** 文件名/相机默认名，不能当参考语义标题。 */
export function isGenericReferenceName(name: string | undefined): boolean {
    const cleaned = stripAgentProductLeak(String(name || ''))
        .replace(/\.(png|jpe?g|webp|gif|bmp|svg|heic|avif)$/i, '')
        .replace(/[_-]+/g, ' ')
        .trim();
    if (!cleaned || /^\d+$/.test(cleaned) || cleaned.length < 2) return true;
    const compact = cleaned.replace(/\s+/g, '');
    return GENERIC_REFERENCE_NAME_RE.test(compact) || GENERIC_CAMERA_NAME_RE.test(cleaned) || GENERIC_CAMERA_NAME_RE.test(compact);
}

export function agentSafeDisplayName(name: string | undefined, fallback: string): string {
    const cleaned = stripAgentProductLeak(String(name || ''))
        .replace(/\.(png|jpe?g|webp|gif|bmp|svg)$/i, '')
        .replace(/[_-]+/g, ' ')
        .trim();
    if (isGenericReferenceName(cleaned)) return fallback;
    return cleaned;
}

/** 出图前单独一轮：只读像素，不写生成节点。 */
export function buildPixelLookaheadSystemPrompt(): string {
    return [
        '你现在只做视觉读取，不要调用工具，不要写生成节点的 payload.prompt。',
        '按图1、图2…分别读取；每张图必须以“图N名称：短名称”开头，短名称用2到8个中文字符概括真实主体或用途（例如“冒险少年”“企鹅法师”“复古海报”“抽象画面”），不要只写“参考图”“图片”或抄 image.png / IMG_ 文件名。',
        '忽略文件名、界面水印和产品品牌字，短名称不要抄文件名。',
        '每张图紧接着写“建议职责：主要-主体 / 主要-视觉 / 次要-主体 / 次要-视觉 / 次要-补充 / 共同”与“是否采用：是/否”；必须根据用户任务和真实像素判断，不按编号猜测。主体提供人物/物件身份，视觉提供画风/版式，补充提供背景/道具，共同表示整张都要参考。',
        '主要=决定成品是谁、做什么；次要=只提供风格、氛围、文案或补充，不能改品类或主体。',
        '随后列出看得见的：媒介/笔触、底色、可见文字原文、主体是谁、可指认的局部、手里或身旁的具体道具、构图结构、画幅（竖版/横版/方形）。',
        '若能判断像素尺寸，写「像素尺寸：宽×高」。',
        '读完每张图后必须另起一段写主次标签，给后续轮次回看：',
        '主要任务：用户要交付的成品（品类+主体+用途），必须来自用户原话或已有主次标签，不要用附件里碰巧看到的标题另起项目。',
        '主要参考：图N=主体/角色 或 图N=视觉/版式',
        '次要参考：图N=风格/氛围/文案/补充；没有就写「无」',
        '主要任务沿用：是/否。已有主要任务且用户没改口时必须写「是」。',
        '只写像素里有的名词。不要套空槽，不要写系统禁令。',
    ].join('');
}

export function buildPixelLookaheadUserPrompt(
    imageCount: number,
    userText = '',
    standingBrief = '',
): string {
    const count = Math.max(1, Math.floor(imageCount) || 1);
    const labels = Array.from({ length: count }, (_, index) => `图${index + 1}`).join('、');
    return [
        `本条消息里按出现顺序是 ${labels}。只做视觉读取，不要写生成提示词。`,
        standingBrief.trim() ? stripAgentProductLeak(standingBrief).slice(0, 600) : '',
        userText.trim() ? `本轮用户原话（只用来决定看什么和增量，不能覆盖已有主要任务）：${stripAgentProductLeak(userText).slice(0, 400)}` : '',
        '每张先写“图N名称：短名称”“建议职责：主要-主体/主要-视觉/次要-主体/次要-视觉/次要-补充/共同”“是否采用：是/否”，再写媒介与笔触、底色、可见文字原文、主体、可指认局部、具体道具、构图结构、画幅；能判断时写「像素尺寸：宽×高」。',
        '最后必须写：主要任务、主要参考、次要参考、主要任务沿用。',
    ]
        .filter(Boolean)
        .join('\n');
}

function cleanReferenceSemanticLabel(value: string): string {
    const cleaned = String(value || '')
        .replace(/^[\s【\[（(]+|[\s】\]）)]+$/g, '')
        .replace(/^(?:参考图|附件图|图片|图像)\s*/i, '')
        .replace(/[：:，,。；;｜|/\\\n\r].*$/s, '')
        .replace(/[^\u4e00-\u9fffA-Za-z0-9·_-]/g, '')
        .slice(0, 12);
    return isGenericReferenceName(cleaned) ? '' : cleaned;
}

/** 从视觉预读文本提取每张附件的像素语义短名称。 */
export function extractReferenceSemanticLabels(pixelFacts: string, imageCount: number): Record<number, string> {
    const routing = extractReferenceVisualRouting(pixelFacts, imageCount);
    const result: Record<number, string> = {};
    for (const [index, item] of Object.entries(routing)) {
        if (item.semanticLabel) result[Number(index)] = item.semanticLabel;
    }
    return result;
}

export type ReferenceVisualRouting = {
    semanticLabel?: string;
    role?: 'style' | 'character' | 'primary' | 'supplementary';
    rank?: 'primary' | 'secondary';
    use?: boolean;
};

/** 视觉模型对附件的采用决策与职责；缺字段时保持 undefined，由执行层走安全兜底。 */
export function extractReferenceVisualRouting(pixelFacts: string, imageCount: number): Record<number, ReferenceVisualRouting> {
    const result: Record<number, ReferenceVisualRouting> = {};
    const max = Math.max(0, Math.floor(imageCount) || 0);
    const text = String(pixelFacts || '');
    const headings = [...text.matchAll(/图\s*(\d+)\s*(?:名称|命名|短名)\s*[：:]\s*([^\n\r]+)/g)];
    headings.forEach((match, offset) => {
        const index = Number(match[1]);
        if (!Number.isInteger(index) || index < 1 || index > max || result[index]) return;
        const start = match.index ?? 0;
        const end = offset + 1 < headings.length ? (headings[offset + 1].index ?? text.length) : text.length;
        const block = text.slice(start, end);
        const semanticLabel = cleanReferenceSemanticLabel(match[2]);
        const roleText = /建议职责\s*[：:]\s*([^\n\r，,。；;]+)/.exec(block)?.[1] || '';
        const rank = /次要/.test(roleText) ? 'secondary' as const : /主要/.test(roleText) ? 'primary' as const : undefined;
        const role = /视觉|风格|版式|构图/.test(roleText)
            ? 'style'
            : /主体|角色|人物|物件身份/.test(roleText)
                ? 'character'
                : /补充|背景|材质|道具/.test(roleText)
                    ? 'supplementary'
                    : /共同|主参考|整体/.test(roleText)
                        ? 'primary'
                        : undefined;
        const useText = /(?:是否采用|建议采用|采用)\s*[：:]\s*([^\n\r，,。；;]+)/.exec(block)?.[1] || '';
        const use = /^(?:否|不采用|不用|忽略)/.test(useText.trim())
            ? false
            : /^(?:是|采用|使用|保留)/.test(useText.trim())
                ? true
                : undefined;
        result[index] = {
            semanticLabel: semanticLabel.length >= 2 ? semanticLabel : undefined,
            role,
            ...(rank ? { rank } : {}),
            use,
        };
    });
    return result;
}

/**
 * 将视觉模型的“采用/不采用”决策应用到附件编号。
 * 缺失决策保持原附件；只有明确的 false 才会移除，并允许全部明确拒绝时返回空集。
 */
export function selectVisuallyAdoptedReferenceIndexes(
    imageIndexes: number[],
    routing: Record<number, ReferenceVisualRouting>,
): number[] {
    const indexes = imageIndexes.filter((value) => Number.isInteger(value) && value > 0);
    const selected = indexes.filter((imageIndex) => routing[imageIndex]?.use !== false);
    const allExplicitlyRejected =
        indexes.length > 0 && indexes.every((imageIndex) => routing[imageIndex]?.use === false);
    if (allExplicitlyRejected || (selected.length > 0 && selected.length < indexes.length)) {
        return selected;
    }
    return indexes;
}

export function buildPixelFactsInjectionMessage(
    pixelFacts: string,
    standingBrief = '',
    skillBound = false,
): string {
    const facts = stripAgentProductLeak(pixelFacts);
    if (skillBound) {
        return [
            standingBrief.trim() ? stripAgentProductLeak(standingBrief) : '',
            '【像素事实｜仅供 Skill 取用，禁止原样写入 prompt】',
            facts,
            '像素已读完。禁止再调用 analyze_canvas_images，禁止把本段逐图分析、主次标签或「图N名称/建议职责」原文写进对话正文或 payload.prompt。',
            '选定方向后按 Skill 正文和用户所选方向另写目标画面；只摘会进入成片的物件名词，不要套默认「主体：/视觉风格：」模板，除非 Skill 正文要求。',
        ].filter(Boolean).join('\n');
    }
    return [
        standingBrief.trim() ? stripAgentProductLeak(standingBrief) : '',
        '【像素事实｜必须写进 payload.prompt】',
        facts,
        '像素已读完。禁止再调用 analyze_canvas_images，禁止把本段逐图分析原样写进对话正文或 prompt。',
        '先按主次标签理解用户要做什么，再把这些事实压缩成创意定义，写目标优先的成片 brief。只选会进入最终画面的事实，不要改写成空槽填空句。选定方向后只调用 gen_image。',
    ].filter(Boolean).join('\n');
}

/** 看图预读或方向已定后，不要再强迫多一轮 analyze。 */
export function shouldAllowAnotherReferenceLook(input: {
    successfulAnalyzeCount: number;
    hasPixelFacts: boolean;
    directionResolved?: boolean;
    directionGateActive?: boolean;
}): boolean {
    if (input.directionGateActive || input.directionResolved || input.hasPixelFacts) return false;
    return input.successfulAnalyzeCount < 1;
}

export function buildDirectionResolvedExecuteNudge(
    label?: string,
    skill?: { name?: string; content?: string } | null,
): string {
    const name = String(label || '').trim();
    const who = name ? `（${name}）` : '';
    const skillName = String(skill?.name || '').trim();
    const body = String(skill?.content || '').trim().slice(0, 1800);
    if (!body) {
        return `方向已选定${who}。立刻按该方向只调用 gen_image。禁止再调用 analyze_canvas_images 或 report_memory_usage，禁止把像素分析写进对话正文，不要连线。`;
    }
    return [
        `方向已选定${who}。按 Skill${skillName ? `「${skillName}」` : ''} 正文写 payload.prompt，然后只调用 gen_image。`,
        '【必须落实的 Skill 正文】',
        body,
        '【正文结束】',
        'prompt 必须覆盖正文里的构图、文案层级、色彩和必须保留/排除项；禁止改写成与 Skill 无关的通用海报。',
        '禁止把上一轮逐图分析、主次标签或「图N名称/建议职责」原文贴进 payload.prompt。按 Skill 正文和该方向另写目标画面。',
        '禁止再调用 analyze_canvas_images 或 report_memory_usage，禁止把像素分析写进对话正文，不要连线。',
    ].join('\n');
}

/** 放在带图的 user 消息里，提醒执行轮复用刚看见的物件名词。 */
export function buildAttachedReferenceLookPrompt(imageCount: number): string {
    const count = Math.max(1, Math.floor(imageCount) || 1);
    const labels = Array.from({ length: count }, (_, index) => `图${index + 1}`).join('、');
    return [
        `【看图写 brief】本条消息里按出现顺序是 ${labels}，prompt 里的 @1…@${count} 与之一一对应。附件默认只作为视觉上下文，不会自动生成画布节点；先看像素并决定采用哪些正向参考。`,
        '只有实际参与正向生成的附件才显式创建 input-image，并用“参考图N-像素短名称”命名；仅用于理解、对比、负例或不采用的附件不要放上画布。',
        '生成 prompt 要先写目标成品，再把主体参考的身份事实和视觉参考的媒介/版式事实嵌入目标场景；不要输出“图1完整分析 + 图2完整分析 + 请重新设计”的三段式说明。',
        '每个参考只用一次 @N。@ 后面必须是本任务采用的具体物件、文字或媒介，而不是空槽。',
        '不要把比例写进 prompt。',
    ].join('');
}

const VISUAL_GROUNDING_STOPWORDS = new Set([
    '参考', '图片', '画面', '角色', '风格', '背景', '构图', '整体', '保留', '设计', '海报',
    '卡通', '颜色', '文字', '用户', '可见', '主体', '媒介', '语言', '标题', '装饰', '热闹',
    '商业', '促销', '任务', '提示', '生成', '节点', '附件', '根据', '分别', '写出', '不要',
    '只要', '可以', '进行', '作为', '以及', '或者', '这个', '那个', '一个', '一张', '本条',
    '消息', '出现', '顺序', '像素', '事实', '成片', '画师',
]);

export function extractVisualGroundingTokens(text: string): string[] {
    const tokens = new Set<string>();
    const addCjk = (raw: string) => {
        const token = raw.trim();
        if (token.length < 2 || token.length > 8) return;
        if (VISUAL_GROUNDING_STOPWORDS.has(token)) return;
        tokens.add(token);
    };
    for (const part of String(text || '').split(/[，。；、,.!?\n：:（）()【】\[\]\s]+/)) {
        if (!part) continue;
        for (const match of part.matchAll(/[A-Za-z][A-Za-z0-9]{1,24}/g)) {
            tokens.add(match[0]);
        }
        const cjk = part.replace(/[^\u4e00-\u9fff]/g, '');
        if (cjk.length >= 2 && cjk.length <= 6) {
            addCjk(cjk);
            continue;
        }
        if (cjk.length > 6) {
            addCjk(cjk.slice(0, 4));
            addCjk(cjk.slice(-4));
            addCjk(cjk.slice(-3));
            addCjk(cjk.slice(-2));
        }
    }
    return [...tokens];
}

/** 有像素事实时，生成提示词必须复用其中的物件/文字名词。 */
export function generationPromptReusesPixelFacts(prompt: string, pixelFacts: string): boolean {
    const tokens = extractVisualGroundingTokens(pixelFacts);
    if (tokens.length < 3) return true;
    const text = String(prompt || '');
    const hits = tokens.filter((token) => text.includes(token));
    return hits.length >= Math.min(3, Math.max(2, Math.ceil(tokens.length * 0.12)));
}

/**
 * 识别“引用槽位 + 通用占位词 + 库存负面尾巴”式提示词。
 * 这类文本看似完整，实际上没有把像素内容翻译成可生成的视觉事实。
 */
export function isReferencePromptTemplateBoilerplate(prompt: string): boolean {
    const text = String(prompt || '').replace(/\s+/g, ' ').trim();
    if (!text) return false;
    if (/(?:不要做|避免|禁止).{0,16}电影感.{0,32}(?:粒子|雾气|数字厚涂)/i.test(text)) {
        return true;
    }
    const emptyIdentitySlots = [
        /头部轮廓/i,
        /脸部五官|脸部特征/i,
        /(?:短小)?身体比例/i,
        /服饰颜色|服装配色|服装结构/i,
        /姿态.{0,8}活泼有号召力/i,
        /旁边\/手里的道具|手里的道具/i,
    ].reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
    if (emptyIdentitySlots >= 3) return true;
    const metaPatterns = [
        /(?:使用|以)\s*@(?:图片)?\d+\s*的.{0,24}(?:为|作为)(?:画面)?模板/i,
        /(?:把|将)\s*@(?:图片)?\d+\s*(?:中|里的?).{0,40}(?:重新)?设计成\s*@(?:图片)?\d+/i,
        /(?:把|将)\s*@(?:图片)?\d+\s*(?:中|里的?).{0,32}(?:外观识别特征|服装配色|姿态气质|关键轮廓)/i,
        /(?:形成|保持).{0,36}(?:类似|同一).{0,24}@(?:图片)?\d+\s*的?(?:画面关系|画面风格)/i,
        /(?:外观识别特征|服装配色|姿态气质|关键轮廓).{0,20}(?:外观识别特征|服装配色|姿态气质|关键轮廓)/i,
        /(?:头部轮廓|发型|脸部比例).{0,16}(?:发型|脸部比例|服装结构).{0,16}(?:服装结构|服装配色|鞋子)/i,
        /角色保留\s*@(?:图片)?\d+\s*可见的/i,
        /(?:平面卡通感|简洁平涂卡通|简洁构图|明确轮廓线|清晰黑色轮廓线|干净(?:的大)?色块).{0,36}(?:平面卡通感|简洁平涂卡通|明确轮廓线|清晰黑色轮廓线|干净(?:的大)?色块|留白充足)/i,
        /竖版\s*\d+\s*[:：]\s*\d+\s*成品插画/i,
        /像角色设定海报一样/i,
        /一张.{0,20}成片[：:]/i,
        /中的(?:海报式)?画面构图/i,
        /中的主要形象作为/i,
        /可辨认的外观颜色.{0,12}脸部特征.{0,12}身体比例/i,
        /居中的主视觉区域/i,
        /适合社交媒体传播/i,
        /姿态.{0,8}活泼有号召力/i,
        /用\s*@(?:图片)?\d+\s*那种.{0,40}(?:语言|海报语言)来设计画面/i,
        /平涂卡通促销海报语言|明亮纯色底|简洁块面排版/i,
        /圆滚滚的卡通角色/i,
        /头部轮廓.{0,24}(?:脸部五官|脸部特征|清晰的脸部)/i,
    ];
    const metaMatches = metaPatterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
    const duplicateAtPair = /@(?:图片)?\d+\s+@(?:图片)?\d+[\s\S]{0,80}@(?:图片)?\d+\s+@(?:图片)?\d+/i.test(text);
    const stockNegativeCount = [
        /避免电影感/i,
        /发光粒子/i,
        /深色雾气/i,
        /厚涂质感/i,
        /保持简单、?清晰、?可读/i,
        /不要做电影感/i,
    ].reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
    return (
        metaMatches >= 2 ||
        (metaMatches >= 1 && (duplicateAtPair || stockNegativeCount >= 2 || emptyIdentitySlots >= 2)) ||
        stockNegativeCount >= 4
    );
}

/** Skill 模式下：把看图预读报告当成生成提示词。 */
export function isPixelLookaheadReport(prompt: string): boolean {
    const text = String(prompt || '');
    if (!text.trim()) return false;
    const hits = [
        /图\s*\d+\s*名称\s*[：:]/,
        /建议职责\s*[：:]/,
        /是否采用\s*[：:]/,
        /主要任务\s*[：:]/,
        /主要参考\s*[：:]/,
        /次要参考\s*[：:]/,
        /主要任务沿用\s*[：:]/,
        /【像素事实/,
        /媒介[\/／与]*笔触/,
    ].filter((re) => re.test(text)).length;
    return hits >= 2;
}

/**
 * 识别“先倾倒每张参考的完整分析，最后才补一句设计任务”的提示词。
 * 这类文本虽然有像素名词，但目标场景出现得太晚，图像模型容易同时复刻两张原图而不是完成真正的合成。
 */
export function isReferencePromptAnalysisDump(prompt: string): boolean {
    const text = String(prompt || '').replace(/\s+/g, ' ').trim();
    if (!text) return false;
    if (/^(?:设计|创作|绘制|制作|生成|create\b|design\b)/i.test(text)) return false;
    const startsWithFirstReference = /^(?:参考图\s*[一1]|图\s*[一1]|@(?:图片)?1)/i.test(text);
    const hasSecondReference = /(?:参考图\s*[二2]|图\s*[二2]|@(?:图片)?2)/i.test(text);
    const delayedSynthesis = /(?:请|然后|再)?\s*(?:把|将).{0,100}(?:重新设计|设计成|改成|改为|替换为|合成|整合|放入|套用)/i.test(text);
    return startsWithFirstReference && hasSecondReference && delayedSynthesis;
}

export type AnalyzeCanvasImagesVisionInput = {
    comparisonMode?: string;
    userIntentText?: string;
    requestedInstruction?: string;
    selectionLabel: string;
    assetLabels: string[];
};

export function normalizeAnalyzeComparisonMode(raw: unknown): string {
    const mode = String(raw || '').trim();
    if (mode === 'auto' || (SCORED_COMPARISON_MODES as readonly string[]).includes(mode)) {
        return mode;
    }
    return 'auto';
}

export function shouldUseScoredComparisonAnalysis(input: {
    comparisonMode?: string;
    userIntentText?: string;
    requestedInstruction?: string;
}): boolean {
    const mode = normalizeAnalyzeComparisonMode(input.comparisonMode);
    if ((SCORED_COMPARISON_MODES as readonly string[]).includes(mode)) return true;
    const text = `${input.userIntentText || ''}\n${input.requestedInstruction || ''}`.trim();
    return RANKING_INTENT_RE.test(text);
}

function scoredModeGuidance(comparisonMode: string): string {
    switch (comparisonMode) {
        case 'same_subject_consistency':
            return '量表：同一主体一致性（身份、五官/体态、服装、比例、可辨识细节）。';
        case 'candidate_quality':
            return '量表：候选质量（构图、可读性、解剖、完成度、可投产性、整体吸引力）。';
        case 'style_consistency':
            return '量表：风格一致性（配色、渲染语言、线条、光影、材质、视觉系统）。';
        case 'reference_adherence':
            return '量表：参考还原度（是否忠实保留用户给出的参考意图与约束）。';
        default:
            return '先判断是不是同一主体。主体不同时不要硬打「同一主体一致性」分，改比候选质量。';
    }
}

function resolveAnalysisInstruction(userIntentText: string, requestedInstruction: string): string {
    if (requestedInstruction && userIntentText && requestedInstruction !== userIntentText) {
        return requestedInstruction;
    }
    return (
        requestedInstruction ||
        '读取每张图里实际可见的内容，服务上面的用户任务：主体、构图、色彩、笔触/材质、光影、文字和空间关系。把能写进生成提示词的具体特征写清楚。'
    );
}

/** 给 analyze_canvas_images 下一轮多模态 user 消息用的分析合同 */
export function buildAnalyzeCanvasImagesVisionPrompt(input: AnalyzeCanvasImagesVisionInput): string {
    const userIntentText = String(input.userIntentText || '').trim();
    const requestedInstruction = String(input.requestedInstruction || '').trim();
    const comparisonMode = normalizeAnalyzeComparisonMode(input.comparisonMode);
    const assetLine = input.assetLabels.filter(Boolean).join('；');
    const instruction = resolveAnalysisInstruction(userIntentText, requestedInstruction);
    const header = [
        input.selectionLabel,
        assetLine,
        userIntentText ? `【用户原话｜最高优先级】\n${userIntentText.slice(0, 800)}` : '',
        `【分析指令】\n${instruction.slice(0, 800)}`,
        '用户原话与分析指令冲突时，以用户原话为准。不要用外部标签覆盖你看见的内容。',
    ]
        .filter(Boolean)
        .join('\n');

    if (shouldUseScoredComparisonAnalysis({ comparisonMode, userIntentText, requestedInstruction })) {
        return [
            header,
            scoredModeGuidance(comparisonMode),
            '这是候选对比/选正稿任务。对适用维度给出 0–10 分、每条分数的像素证据、confidence、排序和建议。',
            '若使用权重和加权总分：权重之和必须为 100%，总分必须由分项当场重算，排名不得和分项矛盾。',
            '推荐不等于正稿；未经用户单独确认，不得把候选称为 canonical_reference。',
        ].join('\n');
    }

    return [
        header,
        '这是看参考、服务用户任务的视觉分析。先读取像素事实，再决定每张图在当前任务中的职责。',
        PIXEL_GROUNDED_STYLE_RULE,
        '请按图提取可直接用于生成的事实：',
        '- 每张图分别写清媒介与笔触、背景和配色、主体的可辨认局部、动作与道具、构图关系、可见文字。',
        '- 判断每张图对当前任务的职责；附件顺序、节点名称和系统预填标签均可被像素证据推翻。',
        '- 后续 payload.prompt 必须由你根据这些事实写成一段目标成片，不能退回“把某图角色重新设计成某图风格/保留头部轮廓与服装结构”的规格清单。',
        '- 不要输出 0–10 评分表、权重或排名。',
        '先按图说出看见的事实，最后给出一段可直接作为 payload.prompt 的自然段落。',
    ].join('\n');
}
