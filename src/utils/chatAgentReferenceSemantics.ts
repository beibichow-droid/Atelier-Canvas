export type ChatAgentReferenceRole = 'style' | 'character' | 'primary' | 'supplementary';

export type ChatAgentCurrentReference = {
    /** 对话附件中的 1-based 图片序号，与 create_node(imageIndex=N) 一致。 */
    imageIndex: number;
    role: ChatAgentReferenceRole;
    note: string;
    /** 视觉预读从真实像素提取的短名称，仅用于画布标签，避免“参考图1/2”混淆。 */
    semanticLabel?: string;
    /** 画布已有参考节点 id；无本轮附件时由 injectCanvasLegacyReferencePlan 填入。 */
    nodeId?: string;
};

export type ChatAgentReferencePlan = {
    current: ChatAgentCurrentReference[];
    needsPreviousCharacter: boolean;
    singleOutputByDefault: boolean;
    reason: string;
};

const REFERENCE_DUTY_BLOCK_RE = /【(?:参考图职责（(?:硬性，不得互换|建议，看图后可修正)）|参考素材集合｜职责由视觉模型决定)】/;

/** 用户可见 prompt 是否仍带有 Agent 注入的「参考图职责」块 */
export function hasChatAgentInternalReferenceBlock(prompt: string): boolean {
    return REFERENCE_DUTY_BLOCK_RE.test(String(prompt || ''));
}

const REASONING_TAG_NAMES = 'think|thinking|analysis|reasoning';

/**
 * 部分兼容网关会把模型的隐式推理混入 content，并以
 * `<think>...</think>` / `<analysis>...</analysis>` 形式返回。
 * 这些文本既不应展示给用户，更不能被写入生成节点的 prompt。
 */
export function stripChatAgentReasoningMarkup(text: string): string {
    let value = String(text || '');
    value = value.replace(
        new RegExp(`<\\s*(${REASONING_TAG_NAMES})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`, 'giu'),
        '',
    );
    // 流式传输中可能暂时只收到开标签：在闭标签到达前也不展示/落 prompt。
    value = value.replace(new RegExp(`<\\s*(?:${REASONING_TAG_NAMES})\\b[^>]*>[\\s\\S]*$`, 'giu'), '');
    value = value.replace(new RegExp(`<\\s*\\/\\s*(?:${REASONING_TAG_NAMES})\\s*>`, 'giu'), '');
    return value.trim();
}

/**
 * Remove Agent-only reference routing instructions from a user-visible prompt.
 * The reference roles are carried by the system context and canvas connections.
 *
 * 只剥 Agent 注入的职责块 / 附件图元数据 / 模型参数尾巴。
 * 禁止用「图N + 不要/不得」去匹配用户自己的创作提示词，否则会把已生成节点的 prompt 整段清掉。
 */
export function stripChatAgentInternalReferenceInstructions(prompt: string): string {
    let value = stripChatAgentReasoningMarkup(prompt);
    value = value.replace(
        /\n*\s*【(?:参考图职责（(?:硬性，不得互换|建议，看图后可修正)）|参考素材集合｜职责由视觉模型决定)】[\s\S]*$/u,
        '',
    ).trim();
    // 仅剥 Agent 注入句（「附件图N：role；…只负责…」），不要匹配「图1不要改变外貌」这类用户提示词。
    value = value.replace(
        /(?:^|[。；;\n])\s*[^。；;\n]{0,80}附件图\s*[一二三四五六七八九十\d]+[^。；;\n]{0,80}只负责[^。；;\n]*(?=[。；;\n]|$)/gu,
        '',
    );
    // 「避免把附件图N中的…带入」是 Agent 的路由/排除元数据；
    // 仅匹配明确的「附件图」前缀，不伤及用户自己的「图1不要改变外貌」。
    value = value.replace(
        /(?:^|[。；;\n])\s*[^。；;\n]{0,80}(?:不得|不要|避免|禁止)[^。；;\n]{0,80}附件图\s*[一二三四五六七八九十\d]+[^。；;\n]*(?=[。；;\n]|$)/gu,
        '',
    );
    value = value.replace(
        /[。；;\s]*(?:模型|model)\s*[：:]\s*[^。；;\n]+[；;,，]\s*比例\s*[：:]?\s*[^。；;\n]+[；;,，]\s*分辨率\s*[：:]?\s*[^。；;\n]+[。；;\s]*$/iu,
        '',
    );
    if (/^(主参考|参考节点|reference(?:\s+asset)?)[=:：]/i.test(value)) {
        value = value.replace(
            /^(?:主参考|参考节点|reference(?:\s+asset)?)[=:：][^。.!?\n]{0,360}[。.!?]\s*/i,
            '',
        );
    }
    value = value.replace(/^[。；;，,\s]+|[；;，,\s]+$/g, '');
    value = stripVisibleReferenceAnchorParagraphs(value);
    value = stripHarvestedStyleGuardInstruction(value);
    return value.trim();
}

/** Agent 误写入生成节点的风格禁令，不是绘画内容。 */
const HARVESTED_STYLE_GUARD_RE =
    /[。．.；;，,]?\s*构图[、,，]?媒介和风格只按参考图里看得见的内容写[，,]?不要改写成电影感厚涂或游戏界面[。．.]?/gu;

function stripHarvestedStyleGuardInstruction(prompt: string): string {
    return String(prompt || '').replace(HARVESTED_STYLE_GUARD_RE, '').trim();
}

function compactChatAgentPromptForCompare(prompt: string): string {
    return rewriteChatAgentPromptReferenceTags(stripChatAgentInternalReferenceInstructions(prompt))
        .replace(/[@\s。．.，,、；;：:！!？?\-—_]/g, '')
        .toLowerCase();
}

/**
 * 生成节点上的 prompt 是否只是用户原话（或原话 + Agent 风格禁令）的透传。
 * 有参考图时这类文本不能当分析后的绘画提示词。
 */
export function isChatAgentPassThroughUserPrompt(prompt: string, userText: string): boolean {
    const promptCompact = compactChatAgentPromptForCompare(prompt);
    const userCompact = compactChatAgentPromptForCompare(userText);
    if (!promptCompact || !userCompact) return false;
    if (promptCompact === userCompact) return true;
    if (promptCompact.startsWith(userCompact) && promptCompact.length - userCompact.length <= 24) {
        return true;
    }
    if (userCompact.startsWith(promptCompact) && userCompact.length - promptCompact.length <= 40) {
        return true;
    }
    return false;
}

const FIGURE_CN: Record<string, number> = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

/**
 * 把「参考图一 / 图2 / 本地图3」改写成节点提示词里的智能 @ 标签（@1 @2）。
 * 画布会把 @N 渲染成带缩略图的 pill，绘画模型按槽位读取参考。
 */
export function rewriteChatAgentPromptReferenceTags(prompt: string): string {
    const existing = new Set(
        [...String(prompt || '').matchAll(/@(?:图片)?(\d+)/g)].map((match) => Number(match[1])),
    );
    return String(prompt || '')
        .replace(
            /(?<!@)(?:参考图|附件图|本地图|图)\s*([一二三四五六七八九十]|[1-9]\d?)/g,
            (_full, token) => {
                const pos = /^\d+$/.test(token) ? Number(token) : FIGURE_CN[token];
                if (!pos) return _full;
                if (existing.has(pos)) return ' ';
                existing.add(pos);
                return ` @${pos} `;
            },
        )
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([，。；、,.!?])/g, '$1')
        .replace(/^ /, '')
        .trim();
}

/** 每个参考槽位只保留第一次 @N，避免聊天卡把同一张图渲染成两颗 pill。 */
export function collapseDuplicateInlineReferenceTags(prompt: string): string {
    const seen = new Set<number>();
    return String(prompt || '')
        .replace(/@(?:图片)?(\d+)/g, (full, num) => {
            const slot = Number(num);
            if (!Number.isInteger(slot) || slot < 1) return full;
            if (seen.has(slot)) return '';
            seen.add(slot);
            return `@${slot}`;
        })
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([，。；、,.!?])/g, '$1')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** 落画布前：剥内部说明，并把参考图口述改成 @1 @2 */
export function finalizeChatAgentGenerationPrompt(
    prompt: string,
    plan?: ChatAgentReferencePlan,
): string {
    const stripped = stripChatAgentInternalReferenceInstructions(prompt);
    const localized = localizeChatAgentSplitPromptReferences(stripped, plan);
    return collapseDuplicateInlineReferenceTags(
        rewriteChatAgentPromptReferenceTags(localized)
            .replace(/[【\[]\s*(@\d+)\s*[|｜][^】\]]*[】\]]/g, '$1'),
    );
}

function stripVisibleReferenceAnchorParagraphs(prompt: string): string {
    return String(prompt || '')
        .replace(
            /\n*\s*(?:画面基准|角色基准|补充基准|参考基准)(?:（第\d+张参考）)?[：:][^\n]*/gu,
            '',
        )
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const UI_WORD = '(?:UI|界面|样式|整体设计|布局|构图|风格|画风|视觉)';
const SUBJECT_WORD = '(?:角色|人物|主体|形象|宠物)';
const MATERIAL_WORD = '(?:背景|材质|质感|渲染|光影|纹理)';

function figureHasRole(text: string, figure: number, rolePattern: string): boolean {
    const cn = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][figure] || '';
    const fig = `图\\s*(?:${figure}${cn ? `|${cn}` : ''})`;
    return new RegExp(`${fig}.{0,20}${rolePattern}|${rolePattern}.{0,20}${fig}`, 'i').test(text);
}

function nearestRoleForFigure(text: string, figure: number): ChatAgentReferenceRole {
    const cn = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][figure] || '';
    const figureMatch = new RegExp(`图\\s*(?:${figure}${cn ? `|${cn}` : ''})`, 'i').exec(text);
    if (!figureMatch) return 'supplementary';
    const figureCenter = figureMatch.index + figureMatch[0].length / 2;
    const candidates: Array<{ role: ChatAgentReferenceRole; distance: number }> = [];
    const collect = (role: ChatAgentReferenceRole, pattern: string) => {
        const regex = new RegExp(pattern, 'gi');
        for (let match = regex.exec(text); match; match = regex.exec(text)) {
            const center = match.index + match[0].length / 2;
            candidates.push({ role, distance: Math.abs(center - figureCenter) });
            if (match[0].length === 0) regex.lastIndex += 1;
        }
    };
    collect('style', UI_WORD);
    collect('character', SUBJECT_WORD);
    collect('supplementary', MATERIAL_WORD);
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates[0]?.role || 'supplementary';
}

/**
 * 把自然语言里的多图职责变为可执行连线计划。
 * 重点避免把“图一 UI + 图二角色”误解成两张输出，也避免追问时丢失上一轮角色。
 */
export function resolveChatAgentReferencePlan(
    userText: string,
    chatImageCount: number,
): ChatAgentReferencePlan {
    const text = String(userText || '').trim();
    const current: ChatAgentCurrentReference[] = [];
    const mentionsPreviousCharacter =
        /(?:之前|上[一轮次]|刚才|前面).{0,16}(?:参考)?(?:角色|人物|主体|形象)|(?:根据|沿用|使用).{0,16}(?:之前|上[一轮次]|刚才|前面).{0,16}(?:角色|人物|主体|形象)/i.test(text);
    const hasUiAndCharacter =
        /(?:UI|界面)/i.test(text) && /(?:角色|人物|主体|形象)/i.test(text);
    const saysTwoOutputs =
        /(?:分别|分开|各自|单独|两个画面|两张(?:图|成品)?|不是一张|一张.{0,100}(?:另一张|再一张))/i.test(text);
    const splitOutputIntent = chatImageCount >= 2 && hasUiAndCharacter && saysTwoOutputs;

    // 明确要求「一张 UI + 一张独立角色」时，参考图需要按成品拆组，不能全部连到每个节点。
    if (splitOutputIntent) {
        for (let index = 1; index <= chatImageCount; index += 1) {
            const explicitlyStyle = figureHasRole(text, index, UI_WORD);
            const explicitlyCharacter = figureHasRole(text, index, SUBJECT_WORD);
            const explicitlyMaterial = figureHasRole(text, index, MATERIAL_WORD);
            // 拆分任务里，用户明确把第 3 张及后续图称为背景/材质时，不能被附近再次
            // 出现的“UI”抢走职责；图 1/图 2 仍优先按其明确的 UI/角色语义判断。
            const role =
                explicitlyMaterial && (index >= 3 || (!explicitlyCharacter && !explicitlyStyle))
                    ? 'supplementary'
                    : explicitlyCharacter && !explicitlyStyle
                      ? 'character'
                      : explicitlyStyle && !explicitlyCharacter
                        ? 'style'
                        : nearestRoleForFigure(text, index);
            if (role === 'style') {
                current.push({ imageIndex: index, role: 'style', note: `图${index}用于独立 UI 成品的布局与视觉语言` });
            } else if (role === 'supplementary') {
                current.push({ imageIndex: index, role: 'supplementary', note: `图${index}用于独立角色成品的背景、材质或渲染质感` });
            } else if (role === 'character') {
                current.push({ imageIndex: index, role: 'character', note: `图${index}用于独立角色成品的身份与外观` });
            } else {
                current.push({ imageIndex: index, role: 'supplementary', note: `图${index}仅连接到与其内容对应的成品` });
            }
        }
        return {
            current,
            needsPreviousCharacter: false,
            singleOutputByDefault: false,
            reason: '用户明确要求 UI 与角色分开输出，参考图按成品拆组连接',
        };
    }

    const fig1Ui = figureHasRole(text, 1, UI_WORD);
    const fig2Ui = figureHasRole(text, 2, UI_WORD);
    const fig1Subject = figureHasRole(text, 1, SUBJECT_WORD);
    const fig2Subject = figureHasRole(text, 2, SUBJECT_WORD);

    // 追问“UI 要和图二一样，角色沿用之前”：图一通常是失败结果/对比图，不能再当正向主体。
    if (mentionsPreviousCharacter) {
        if (chatImageCount >= 2 && fig2Ui) {
            current.push({ imageIndex: 2, role: 'style', note: '当前图二是目标 UI、布局与整体视觉参考' });
        } else if (chatImageCount >= 1 && fig1Ui) {
            current.push({ imageIndex: 1, role: 'style', note: '当前图一是目标 UI、布局与整体视觉参考' });
        } else {
            for (let index = 1; index <= chatImageCount; index += 1) {
                current.push({ imageIndex: index, role: 'style', note: `当前图${index}作为样式比较参考` });
            }
        }
        return {
            current,
            needsPreviousCharacter: true,
            singleOutputByDefault: true,
            reason: '沿用上一轮角色，只从本轮附件提取目标 UI/样式',
        };
    }

    if (chatImageCount >= 2 && ((fig1Ui && fig2Subject) || (fig2Ui && fig1Subject))) {
        const styleIndex = fig1Ui && fig2Subject ? 1 : 2;
        const characterIndex = styleIndex === 1 ? 2 : 1;
        current.push({ imageIndex: styleIndex, role: 'style', note: `图${styleIndex}只负责画面风格、构图和视觉语言` });
        current.push({ imageIndex: characterIndex, role: 'character', note: `图${characterIndex}只负责角色身份与外观` });
        return {
            current,
            needsPreviousCharacter: false,
            singleOutputByDefault: true,
            reason: '同一成品同时使用画面风格参考与角色参考',
        };
    }

    for (let index = 1; index <= chatImageCount; index += 1) {
        current.push({ imageIndex: index, role: 'primary', note: `本轮图${index}作为共同参考` });
    }
    return {
        current,
        needsPreviousCharacter: false,
        singleOutputByDefault: true,
        reason: chatImageCount > 1 ? '多张附件共同服务于同一成品' : '单张附件参考',
    };
}

export function buildChatAgentReferencePlanPrompt(plan: ChatAgentReferencePlan): string {
    if (plan.current.length === 0 && !plan.needsPreviousCharacter) return '';
    return [
        '【参考素材集合｜职责由视觉模型决定】',
        '代码只提供附件槽位，不预先指定哪张是风格、角色或背景。附件顺序、文件名和节点名都不能覆盖实际像素。',
        `可用附件槽位：${plan.current.map((item) => `图${item.imageIndex}`).join('、')}。先逐张看图，再决定采用哪些素材；被采用的素材在 gen_image.references 中明确列出并指定职责。`,
        plan.needsPreviousCharacter
            ? '- 用户要求沿用历史角色时，先从画布事实定位对应角色；不要用本轮失败结果或对比图替代。'
            : '',
        plan.singleOutputByDefault
            ? '- 默认这些素材共同服务一个成品；用户明确要求分别输出时才拆分。单成品时把本轮采用的参考都写入同一个 gen_image.references，顺序与 prompt 里 @1、@2 一致。不要连线。'
            : '- 用户要求多个独立成品；逐个决定其真实参考集合，不要默认每个任务列入全部附件。',
        '- R编号固定对应本轮附件；节点内 @1、@2… 对应本成品 references 顺序。每张成品的参考集合可以不同，不得从成品名或 @槽位反推附件身份。',
        '- references 用本轮附件 R 编号或画布真实 nodeId；禁止 find_canvas_nodes 按名称“参考图N”找历史同名节点代替。',
        '- payload.prompt 由你看图后整段撰写，像给画师的 brief。先定义最终成品；每个 @N 只用一次，主体参考只保留会进入成片的身份、动作和道具，视觉参考只保留会采用的底色、字体、轮廓、媒介和版式。不要写成「图1完整分析 + 图2完整分析 + 请重新设计」。',
    ].filter(Boolean).join('\n');
}

/**
 * @deprecated 不再写入用户可见 prompt。参考约束改由连线 + 句中 @1/@2 承担。
 */
export function buildChatAgentVisibleReferenceAnchors(plan?: ChatAgentReferencePlan): string {
    void plan;
    return '';
}

/**
 * 拆分成品后，画布节点中的参考条会按实际连线重新从 1 编号。
 * 将模型可能写出的全局职责标签转换为节点本地标签，避免 B 节点仅有两张图却仍写“图2/图3”。
 */
export function localizeChatAgentSplitPromptReferences(
    prompt: string,
    plan?: ChatAgentReferencePlan,
): string {
    const value = String(prompt || '').trim();
    if (!value || !plan || plan.singleOutputByDefault) return value;

    // 拆分节点只会连接它实际采用的参考，参考条会按原附件顺序重新编号。
    // 因而不能把某个 role 永久绑定到某个本地槽位；应从这一条成品 prompt
    // 实际提到的全局图号，动态建立 global -> local 映射。
    const naturalReferenceRe = /(?<!@)(?<!本地)(?:参考图|附件图|图)\s*([一二三四五六七八九十]|[1-9]\d?)/gu;
    const available = new Set(plan.current.map((item) => item.imageIndex));
    const mentioned = new Set<number>();
    for (const match of value.matchAll(naturalReferenceRe)) {
        const token = match[1] || '';
        const imageIndex = /^\d+$/.test(token) ? Number(token) : FIGURE_CN[token];
        if (imageIndex && available.has(imageIndex)) mentioned.add(imageIndex);
    }
    if (mentioned.size === 0) return value;

    const globalToLocal = new Map(
        [...mentioned]
            .sort((a, b) => a - b)
            .map((imageIndex, localOffset) => [imageIndex, localOffset + 1] as const),
    );
    return value.replace(naturalReferenceRe, (full, token: string) => {
        const imageIndex = /^\d+$/.test(token) ? Number(token) : FIGURE_CN[token];
        const localIndex = imageIndex ? globalToLocal.get(imageIndex) : undefined;
        return localIndex ? `本地图${localIndex}` : full;
    });
}
