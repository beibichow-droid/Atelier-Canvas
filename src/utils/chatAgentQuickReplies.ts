/**
 * 从 Agent 助手正文解析可点击快捷回复（A/B/C、Level 1-5、确认等）
 */
export type ChatAgentQuickReply = {
    id: string;
    label: string;
    sendText: string;
    hint?: string;
};

function uniqueById(items: ChatAgentQuickReply[]): ChatAgentQuickReply[] {
    const seen = new Set<string>();
    return items.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
    });
}

/** 已汇总选定项、只等最终确认时，不再把正文里的「A｜…」当成待选方案 */
function isRecordedChoiceSummary(content: string): boolean {
    return /已记录.{0,12}选择|已选定|你已选择|当前选定/i.test(content);
}

/** 解析 A/B/C/D 方案行：A | 标题 / **A｜标题** / 方案 A — / 方向A： */
function parseLetterOptions(content: string): ChatAgentQuickReply[] {
    if (isRecordedChoiceSummary(content)) return [];

    const replies: ChatAgentQuickReply[] = [];
    const patterns = [
        /(?:^|\n)\s*(?:#{1,4}\s*)?(?:[-*•]\s*)?(?:\*\*)?(?:方向|方案|选项)?\s*([A-D])\s*(?:[.．、]|[｜|:：\-—])\s*([^\n*]+)/g,
        /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*\*)?([A-D])\s*[｜|:：]\s*([^\n*]+)/g,
    ];
    for (const lineRe of patterns) {
        let match: RegExpExecArray | null;
        while ((match = lineRe.exec(content)) !== null) {
            const letter = match[1].toUpperCase();
            const title = match[2].replace(/\*\*/g, '').trim().slice(0, 36);
            replies.push({
                id: `letter-${letter}`,
                label: title ? `${letter} · ${title}` : letter,
                sendText: `选择${letter}`,
                hint: title || undefined,
            });
        }
    }
    return replies;
}

/** Level 1–5 破坏程度等 */
function parseLevelOptions(content: string): ChatAgentQuickReply[] {
    if (!/Level\s*[1-5]|等级\s*[1-5]|破坏程度|图像破坏/i.test(content)) return [];
    const replies: ChatAgentQuickReply[] = [];
    for (let i = 1; i <= 5; i += 1) {
        const lineRe = new RegExp(
            `(?:^|\\n)\\s*(?:#{1,4}\\s*)?(?:\\*\\*)?Level\\s*${i}[^\\n]*`,
            'i',
        );
        const lineMatch = content.match(lineRe);
        const hint = lineMatch?.[0]
            ?.replace(/^[\s#*]+/, '')
            .replace(/\*\*/g, '')
            .trim()
            .slice(0, 48);
        replies.push({
            id: `level-${i}`,
            label: `Level ${i}`,
            sendText: `选择 Level ${i}`,
            hint: hint && hint !== `Level ${i}` ? hint : undefined,
        });
    }
    return replies;
}

function parseConfirmOptions(content: string): ChatAgentQuickReply[] {
    const replies: ChatAgentQuickReply[] = [];
    const recorded = isRecordedChoiceSummary(content);
    const asksConfirm =
        recorded ||
        /请确认|是否确认|你是否.{0,6}确认|确认本次|确认.*程度/i.test(content);
    const asksGenerate =
        /是否.{0,12}生成|确认生成|执行指令|直接.{0,4}生产|帮我.{0,4}生产|生成最终/i.test(content);

    if (asksConfirm || asksGenerate) {
        replies.push(
            { id: 'confirm-generate', label: '确认生成', sendText: '确认生成' },
            { id: 'go-proceed', label: '开始执行', sendText: '开始执行' },
        );
        if (recorded) {
            replies.push({ id: 'confirm-adjust', label: '继续调整', sendText: '继续调整' });
        }
        replies.push({ id: 'confirm-cancel', label: '取消', sendText: '取消' });
    }
    if (/继续|下一步/i.test(content) && replies.length === 0) {
        replies.push({ id: 'continue', label: '继续', sendText: '继续' });
    }
    return replies;
}

/**
 * 从助手正文提取快捷回复；优先字母选项，其次 Level，最后确认类。
 */
/**
 * 从正文 A/B/C 方案提取可交给 ask_user_choice / 点选卡片的选项。
 * 模型把方向写在 markdown 里、没成功调用工具时，用这个把文字变成可点选。
 */
export function extractLetterAskChoices(content: string): {
    question: string;
    choices: Array<{ id: string; label: string; hint?: string }>;
} | null {
    const replies = uniqueById(parseLetterOptions(content));
    if (replies.length < 2) return null;
    const questionMatch = content.match(
        /[^\n]*(?:请选择|请主人|哪个方向|请从以下|告诉我您最喜欢|选一个)[^\n]*/i,
    );
    return {
        question: (questionMatch?.[0] || '请选择一个方向').replace(/\*\*/g, '').trim().slice(0, 160),
        choices: replies.map((item) => {
            const letter = item.id.replace(/^letter-/i, '');
            return {
                id: letter,
                label: item.label,
                ...(item.hint ? { hint: item.hint } : {}),
            };
        }),
    };
}

export function parseChatAgentQuickReplies(content: string): ChatAgentQuickReply[] {
    const text = content.trim();
    if (!text) return [];

    const letters = parseLetterOptions(text);
    if (letters.length >= 2) return uniqueById(letters).slice(0, 6);

    const levels = parseLevelOptions(text);
    if (levels.length >= 2) return levels;

    const confirms = parseConfirmOptions(text);
    if (confirms.length > 0) return uniqueById(confirms).slice(0, 6);

    return [];
}

export function messageNeedsAgentQuickReply(content: string): boolean {
    return parseChatAgentQuickReplies(content).length > 0;
}

/** 本轮已实际提交画布生成时，不再展示「直接生成/开始执行」类快捷按钮 */
export function messageHasSubmittedAgentGeneration(
    toolSteps?: Array<{ ok?: boolean; tool?: string; action?: string; submittedNodeIds?: string[] }>,
    content?: string,
): boolean {
    const body = String(content || '');
    if (/(已在画布提交生成|已提交.{0,8}生成|提交生成|生成已完成)/i.test(body)) {
        return true;
    }
    if (!toolSteps?.length) return false;
    return toolSteps.some(
        (step) =>
            step.ok &&
            step.tool === 'execute_canvas_action' &&
            (step.action === 'run_generation' ||
                step.action === 'create_image_series' ||
                (step.action === 'batch_actions' && (step.submittedNodeIds?.length ?? 0) > 0)),
    );
}

export function shouldShowAgentQuickReplies(args: {
    content: string;
    agentStatus?: string;
    agentQuickRepliesDismissed?: boolean;
    toolSteps?: Array<{ ok?: boolean; tool?: string; action?: string; submittedNodeIds?: string[] }>;
    hasPendingChoice?: boolean;
}): boolean {
    if (args.agentQuickRepliesDismissed) return false;
    if (args.hasPendingChoice) return true;
    if (messageHasSubmittedAgentGeneration(args.toolSteps, args.content)) return false;
    return messageNeedsAgentQuickReply(args.content);
}

/** 助手正文像在等用户点选，但模型可能未调用 ask_user_choice */
export function messageLooksLikePendingUserInquiry(content: string): boolean {
    const text = content.trim();
    if (!text) return false;
    if (messageHasSubmittedAgentGeneration(undefined, text)) return false;

    if (isRecordedChoiceSummary(text)) {
        return messageHasPendingAgentConfirmation(text);
    }

    if (/请选择|你选|选一个|哪个方向|偏好|请从以下|Pick one|choose/i.test(text)) {
        return true;
    }

    if (parseLetterOptions(text).length >= 2) return true;
    if (parseLevelOptions(text).length >= 2) return true;

    return messageHasPendingAgentConfirmation(text);
}

export type AgentInquiryChoiceHint = 'design_direction' | 'destruction_level' | 'confirm_action' | 'other';

/** 供 Agent 循环 nudge：推断应使用的 ask_user_choice.choiceType */
export function inferAgentInquiryChoiceType(content: string): AgentInquiryChoiceHint {
    const text = content.trim();
    if (isRecordedChoiceSummary(text) || messageHasPendingAgentConfirmation(text)) {
        return 'confirm_action';
    }
    if (parseLevelOptions(text).length >= 2) return 'destruction_level';
    if (parseLetterOptions(text).length >= 2) return 'design_direction';
    return 'other';
}

/** 用户仅确认/选方案/继续执行，无新附件 — Agent 应复用画布与上一轮参考图 */
export function isChatAgentContinuationText(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (/^选择\s*[A-Da-d](?:\s*[·｜|:：\-—].*)?$/i.test(trimmed)) return true;
    if (/^选择\s*Level\s*[1-5]$/i.test(trimmed)) return true;
    if (/^(确认|确定|确认生成|取消|直接生成|开始执行|继续|继续调整)$/i.test(trimmed)) return true;
    return /^继续当前生产任务/.test(trimmed);
}

/** 正文仍在等待用户确认生成/执行，不应显示「已完成」 */
export function messageHasPendingAgentConfirmation(content: string): boolean {
    const text = content.trim();
    if (!text) return false;
    return /(是否确认|你是否.{0,6}确认|请确认|确认生成|执行指令|是否.{0,12}生成|生成最终)/i.test(text);
}
