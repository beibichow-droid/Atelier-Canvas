/** Agent 创意意图：决定复用旧方案还是按用户新描述重新设计 */

import { AGENT_GEN_ROW_CAPACITY } from './canvasAgentTaskShape';

export type ChatAgentCreativeIntent = 'redesign' | 'continuation' | 'default';

export function isAgentUserSelectionText(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (/^选择\s*[A-Da-d](?:\s*[·｜|:：\-—].*)?$/i.test(trimmed)) return true;
    if (/^选择\s*Level\s*[1-5]$/i.test(trimmed)) return true;
    return /^(确认|确定|确认生成|取消|直接生成|开始执行|继续|继续调整|继续生成)$/i.test(trimmed);
}

/** 用户已点选方向 / 确认执行，可进入画布生成 */
export function isRedesignExecutionApproved(userText: string): boolean {
    const trimmed = userText.trim();
    if (!trimmed) return false;
    if (/^选择\s*[A-Da-d]/i.test(trimmed)) return true;
    return /^(直接生成|开始执行|确认|确定|确认生成|继续生成)$/i.test(trimmed);
}

/** 用户明确跳过征询、要求马上出图 */
/** 用户只说了观感不好，还没点明改哪一层。问询里必须对照画布出可点选诊断。 */
export function isVagueQualityFeedback(userText: string): boolean {
    const text = String(userText || '').trim();
    if (!text || isSkipDesignInquiryIntent(text)) return false;
    return /没有质感|没质感|不够真|不够质感|像插画|不像实拍|太假|不好看|差点意思|没有高级|不够高级|太空洞|太素|太乱|光影不对|材质不对|没有逼格|不够逼格/.test(text);
}

/** 用户要换风格但没点名具体方向，问询里再给风格选项。 */
export function isOpenStyleChangeRequest(userText: string): boolean {
    const text = String(userText || '').trim();
    if (!text || isSkipDesignInquiryIntent(text)) return false;
    if (!/(?:换|再|另|新).{0,10}风格|再设计一套|在设计一套|设计一套风格|设计一套.{0,16}那种/.test(text)) return false;
    return !/(?:蜡笔小新|赛博|水彩|写实|动漫|扁平|国潮|油画|像素)[^。\n]{0,12}风格的?$/.test(text);
}

export function isSkipDesignInquiryIntent(userText: string): boolean {
    const text = userText.trim();
    if (!text) return false;
    return /^(直接生成|立即生成|马上生成|不用问|别问了|直接做|按这个生成|就用这个|按我说的生成)/i.test(text)
        || /不用(?:再)?问|别(?:再)?问了|跳过(?:征询|确认|选项)|直接(?:出图|生成|做)/i.test(text);
}

/**
 * 海报 / 封面 / 主题设计等创意首轮：应先 ask_user_choice 再生成。
 * 不含「重新设计」（由 isRedesignIntent 覆盖）。
 */
export function isCreativeDesignBriefIntent(userText: string): boolean {
    const text = userText.trim();
    if (!text) return false;
    if (isAgentUserSelectionText(text)) return false;
    if (isRedesignExecutionApproved(text)) return false;
    if (isSkipDesignInquiryIntent(text)) return false;
    if (isStyleContinuationIntent(text)) return false;
    if (isSimilarVariationIntent(text)) return false;
    if (isRedesignIntent(text)) return false;
    // 纯分析问答：不强制征询
    if (/^(分析|看看|描述一下|这是什么|讲讲|解读)/.test(text) && !/设计|海报|封面|生成|做一/.test(text)) {
        return false;
    }
    return /设计|海报|封面|主视觉|KV|做一[张版个]|帮我做|帮我设计|出一[张版]|来一[张版]|做个|做张|主题海报|主题封面|宣传图|买量图/i.test(
        text,
    );
}

/** 一套资产类任务需要“风格基准 → 计划 → 分批确认”，不强制套用海报 A/B/C 门禁。 */
export function isCreativeProjectBriefIntent(userText: string): boolean {
    const text = userText.trim();
    if (!text || isAgentUserSelectionText(text) || isSkipDesignInquiryIntent(text)) return false;
    if (parseDeliverableSuites(text).length >= 2) return true;
    return /(?:制作|做|生成|设计).*(?:一套|一组|一批).*(?:素材|资产|角色|场景|道具|武器|装备|UI|图标|海报|落地页|封面|详情页|电商)|(?:一套|一组|一批).*(?:素材|资产|角色|场景|道具|武器|装备|UI|图标|海报|落地页|封面|详情页|电商)/i.test(text);
}

/** 成套/多张/详情落地：先由模型按产品规划，再写一组提示词，不要套固定页模板。 */
export function needsAgentSetPlanning(userText: string): boolean {
    const text = String(userText || '').trim();
    if (!text) return false;
    if (parseGenerationQuantity(text) >= 2) return true;
    if (/(?:[二三四五六七八九十两]|\d+)\s*种(?:类似)?(?:风格|方案|版式|版本|邀请函)/.test(text)) return true;
    if (isCreativeProjectBriefIntent(text)) return true;
    if (parseDeliverableSuites(text).length >= 1) return true;
    return /一套|一组|一批|详情页|落地页|电商详情|产品页|系列/.test(text);
}

export type AgentDeliverableSuite = {
    id: string;
    kind: 'poster' | 'landing' | 'ui' | 'asset' | 'detail';
    title: string;
    quantity: number;
};

/**
 * qiaodomayi 式成套交付：一套海报 + 一套落地页 要拆成多条生成任务，而不是挤成一张图。
 * 套系未写张数时各记 1；落地页写「几屏」时用该数字。
 */
export function parseDeliverableSuites(userText: string): AgentDeliverableSuite[] {
    const text = String(userText || '').trim();
    if (!text) return [];
    const suites: AgentDeliverableSuite[] = [];
    const seen = new Set<string>();
    const push = (suite: AgentDeliverableSuite) => {
        if (seen.has(suite.id)) return;
        seen.add(suite.id);
        suites.push(suite);
    };
    const qtyNear = (index: number, fallback: number): number => {
        const window = text.slice(Math.max(0, index - 8), Math.min(text.length, index + 16));
        const num = window.match(/([一二三四五六七八九十两]|\d+)\s*(?:张|套|屏|个|页)/);
        const map: Record<string, number> = {
            一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
        };
        const raw = num?.[1] || '';
        if (/^\d+$/.test(raw)) {
            const n = parseInt(raw, 10);
            return Number.isFinite(n) && n > 0 ? n : fallback;
        }
        return map[raw] ?? fallback;
    };
    const rules: Array<{ re: RegExp; kind: AgentDeliverableSuite['kind']; id: string; title: string }> = [
        { re: /海报|封面|主视觉|KV/i, kind: 'poster', id: 'poster-suite', title: '海报 / 主视觉' },
        { re: /落地页|landing\s*page|下载页|投放页/i, kind: 'landing', id: 'landing-suite', title: '落地页' },
        { re: /详情页|电商详情|产品详情|产品页/i, kind: 'detail', id: 'detail-suite', title: '电商详情页' },
        { re: /(?:UI|界面|图标)\s*(?:套|组|一批)?/i, kind: 'ui', id: 'ui-suite', title: 'UI / 界面' },
        { re: /角色|场景|道具|武器|装备|素材|资产/i, kind: 'asset', id: 'asset-suite', title: '资产套系' },
    ];
    const wantsDetailSet = /详情页|电商详情|产品详情|产品页/i.test(text);
    const multiCue = /一套|一组|一批|和一套|再做一套|另外一套/i.test(text) || wantsDetailSet;
    if (!multiCue) return [];
    for (const rule of rules) {
        const match = rule.re.exec(text);
        if (!match) continue;
        const nearby = qtyNear(match.index, rule.kind === 'detail' ? AGENT_GEN_ROW_CAPACITY : 1);
        const quantity = rule.kind === 'detail' && !isHardPinnedGenerationQuantity(text)
            ? Math.max(nearby, AGENT_GEN_ROW_CAPACITY)
            : nearby;
        push({
            id: rule.id,
            kind: rule.kind,
            title: rule.title,
            quantity,
        });
    }
    return suites;
}

/**
 * 方向是否可能不清楚（启发式提示，不再作为画布硬门禁）。
 * 海报/封面等已有主题的设计简报不再锁生成；仅「换风格且未给出新方向」仍返回 true，
 * 供系统提示提醒模型看图后按需询问，而不是强制 A/B/C。
 */
export function requiresRedesignDirectionGate(userText: string): boolean {
    if (isRedesignExecutionApproved(userText) || isAgentUserSelectionText(userText)) return false;
    if (isSkipDesignInquiryIntent(userText)) return false;
    if (isStyleContinuationIntent(userText)) return false;
    if (isSimilarVariationIntent(userText)) return false;
    if (isCreativeDesignBriefIntent(userText) && !isRedesignIntent(userText)) return false;
    return isRedesignIntent(userText);
}

/**
 * 参考 UI 的同时明确要求原创避让，但没有指定新的信息架构时，不能让模型
 * 一边说“不要太像”一边仍照抄参考图布局。仅拦截这一类真实的关键歧义；
 * 用户已经给出布局、已选择方向或要求直接生成时都不打断。
 */
export function requiresOriginalUiLayoutChoice(userText: string): boolean {
    const text = String(userText || '').trim();
    if (!text) return false;
    if (isAgentUserSelectionText(text) || isRedesignExecutionApproved(text) || isSkipDesignInquiryIntent(text)) {
        return false;
    }
    const isUiCreation = /(?:UI|界面)/i.test(text) && /设计|生成|出图|做一|做张|做个|重做|改成/i.test(text);
    const asksForOriginalDistance = /避免(?:版权|侵权|照搬)|不要太像|不能太像|别太像|神似|原创|差异化|不(?:要)?照搬|不要复制|别复制/i.test(text);
    const hasConcreteLayoutDirection = /模块(?:化|卡片)|卡片式|环形(?:仪表|菜单|布局)|横向档案|档案式|左右分栏|上下分栏|双栏|三栏|分屏|网格布局|九宫格|瀑布流|中心放射|径向菜单|竖向菜单|底部导航|顶部导航/i.test(text);
    return isUiCreation && asksForOriginalDistance && !hasConcreteLayoutDirection;
}

/** @alias 语义更清晰：设计方向门禁（含首轮海报/封面） */
export function requiresDesignDirectionGate(userText: string): boolean {
    return requiresRedesignDirectionGate(userText);
}

/**
 * 已有参考图，要求再出几张类似画面：走图生图执行，不要当成海报方向征询或资产计划。
 */
export function isSimilarVariationIntent(userText: string): boolean {
    const text = userText.trim();
    if (!text || isAgentUserSelectionText(text) || isSkipDesignInquiryIntent(text)) return false;
    if (/重新设计|换一个?风格|换风格|全新设计|全新方案/.test(text)) return false;
    return /类似的?画面|类似的?图|相似的?画面|几个类似|几张类似|再来几[张个]类似|照这个再|仿照这[张个]|这个风格再|类似.{0,16}(画面|海报|风格|构图)|[三四五六七八九十两\d]+\s*个类似|[三四五六七八九十两\d]+\s*张类似|同风格变体|风格变体/i.test(
        text,
    );
}

/**
 * 「参考图一的画面，给图二做类似图一的变体」：风格参考 + 主体参考应同时连到同一 gen-image。
 * 与「每张附件各自出一张」的 1 对 1 批量区分。
 */
export function detectStyleSubjectMultiRefIntent(userText: string, chatImageCount = 0): boolean {
    const text = String(userText || '').trim();
    if (!text || chatImageCount < 2) return false;
    const mentionsTwoFigs = (/图\s*[一二12]/.test(text) && /图\s*[一二12]/.test(text.replace(/图\s*[一二12]/, '')))
        || (/图一/.test(text) && /图二/.test(text));
    const styleOntoSubject =
        /参考图[一二12].{0,24}(给|把|帮).{0,12}图[一二12]/.test(text) ||
        /把图[一二12].{0,16}(改成|做成|画成|变成).{0,16}图[一二12]/.test(text) ||
        /用图[一二12].{0,12}(风格|画面|画风).{0,16}图[一二12]/.test(text) ||
        /图[一二12]的(这个)?(画面|风格|画风).{0,24}图[一二12]/.test(text) ||
        /类似图[一二12]/.test(text);
    return mentionsTwoFigs && (styleOntoSubject || isSimilarVariationIntent(text));
}

/**
 * 用户已经用附件明确指定了设计依据（例如“图一的 UI + 图二的角色”）。
 * 这类请求的方向已经足够具体，应直接执行，不再用 A/B/C 方向征询打断上下文。
 */
export function isReferenceDirectedCreationIntent(userText: string, chatImageCount = 0): boolean {
    const text = String(userText || '').trim();
    if (!text) return false;
    const creates = /设计|生成|出图|做一|做张|做个|画一|改成|做成|重做|调整/i.test(text);
    const pointsToReference =
        /参考图|参考这|根据.{0,12}(参考|之前|上[一轮次]|刚才)|图\s*[一二三四五六七八九十\d]+.{0,16}(UI|界面|风格|画风|布局|角色|人物|主体)|(?:UI|界面|风格|画风|布局|角色|人物|主体).{0,16}图\s*[一二三四五六七八九十\d]+/i.test(text);
    return creates && pointsToReference && (chatImageCount > 0 || /之前|上[一轮次]|刚才/.test(text));
}

/**
 * 用户把张数说死了才当硬上限：只要两张、一张就行、先出一张样稿看看。
 * 「一套详情页」里顺口出现的「2 张」不是硬上限，交给画布一排。
 */
export function isHardPinnedGenerationQuantity(userText: string): boolean {
    const text = String(userText || '');
    if (/(?:只|仅|只要|只需).{0,12}(?:[一二三四五六七八九十两]|\d+)\s*[张个幅组屏件]/u.test(text)) return true;
    if (/(?:[一二三四五六七八九十两]|\d+)\s*[张个幅组屏件].{0,6}(?:就行|就好|即可|就够)/u.test(text)) return true;
    if (/先(?:做|出|生成|来)\s*(?:[一二三四五六七八九十两]|\d+)\s*[张个幅屏件].{0,8}(?:样稿|样张|确认|看看)/u.test(text)) return true;
    return false;
}

export function parseGenerationQuantity(userText: string): number {
    const text = String(userText || '').trim();
    if (!text) return 0;
    const map: Record<string, number> = {
        一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
    };
    const parseToken = (raw: string): number => {
        if (/^\d+$/.test(raw)) {
            const n = parseInt(raw, 10);
            return Number.isFinite(n) && n > 0 ? n : 0;
        }
        return map[raw] ?? 0;
    };
    const re = /([一二三四五六七八九十两]|\d+)\s*[张个幅组屏件]/g;
    let best: { value: number; score: number; index: number } | null = null;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
        const value = parseToken(match[1] || '');
        if (value <= 0) continue;
        const start = Math.max(0, match.index - 16);
        const end = Math.min(text.length, match.index + match[0].length + 10);
        const ctx = text.slice(start, end);
        const before = text.slice(start, match.index);
        const after = text.slice(match.index + match[0].length, end);
        const attachmentOnly =
            /附件|参考|上传/.test(ctx) &&
            !/(做|制作|生成|出|画|来|设计|只要|只需)/.test(before + after);
        if (attachmentOnly) continue;
        // 画面内部的人物/道具数量、附件数量不是成品张数。
        if ((/[个组]/.test(match[0]) && /^\s*(?:角色|人物|精灵|产品|主体|道具)/.test(after)
                || /^\s*(?:参考图|附件)/.test(after))
            && !/(?:各|每|分别)/.test(before)) continue;
        if (/(?:参考|上传|选中)(?:这|了|的)?$/.test(before) && /^\s*(?:图|素材)/.test(after)) continue;
        let score = 1;
        if (/(做|生成|出|画|来|设计|需要|想要|希望|要)/.test(before)) score += 5;
        // “设计一个类似海报”不能盖过后面的“需要三张”。张/幅直接描述出图数量。
        if (/[张幅件]/.test(match[0])) score += 8;
        if (/先(?:做|生成|出|画)\s*$/.test(before) && /样稿|样张|确认|看看/.test(after)) score += 20;
        // 「就行」只加分给「张/幅」，避免「这三个角色来就行」抢过「三张图」
        if (/(只|仅|只要|只需)/.test(before) || (/就行|就好|即可|就够/.test(after) && /[张幅件]/.test(match[0]))) {
            score += 10;
        }
        if (!best || score > best.score || (score === best.score && match.index > best.index)) {
            best = { value, score, index: match.index };
        }
    }
    return best?.value ?? 0;
}

const ANALYZED_COUNT_TOKEN: Record<string, number> = {
    一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

function tokenToCount(raw: string): number {
    if (/^\d+$/.test(raw)) {
        const n = parseInt(raw, 10);
        return Number.isFinite(n) && n > 0 && n <= 12 ? n : 0;
    }
    return ANALYZED_COUNT_TOKEN[raw] || 0;
}

/**
 * 问询卡 / 助手正文里已经敲定的张数。
 * 「5张：KV → …」这种选项，parseGenerationQuantity 认不出来（后面不是独立的「张」语境），
 * 但用户点了它就必须按 5 张提交，不能继续用原话「一套」的默认 1。
 */
export function parseConfirmedGenerationCount(text: string): number {
    const source = String(text || '').trim();
    if (!source) return 0;
    const patterns = [
        /(?:[A-E][\.．、]?\s*)?([一二三四五六七八九十两]|\d+)\s*[张屏页件][：:]/u,
        /(?:提交|一共|共|需要|只要|只需|先出|先做|清单|模块).{0,16}([一二三四五六七八九十两]|\d+)\s*[张屏页件]/u,
        /^([一二三四五六七八九十两]|\d+)\s*[张屏页件]/u,
        /[（(]\s*([一二三四五六七八九十两]|\d+)\s*件\s*[)）]/u,
        /([一二三四五六七八九十两]|\d+)\s*件(?:\s|$|[。．、，,）)])/u,
    ];
    for (const re of patterns) {
        const match = source.match(re);
        const n = tokenToCount(match?.[1] || '');
        if (n >= 1) return n;
    }
    return parseGenerationQuantity(source);
}

/**
 * 本轮口语件数：只认「再来四种 / 再来一个 / 再出 3 张」这种跟住对话的说法，
 * 不把首轮「三种类似风格」预写成 3。
 */
export function parseFollowUpSpokenCount(userText: string): number {
    const text = String(userText || '').trim();
    if (!text) return 0;
    const again = text.match(/再(?:来|做|出|帮我来)?\s*([一二三四五六七八九十两]|\d+)\s*(?:种|张|个|套|版)/);
    if (again) return tokenToCount(again[1] || '');
    if (/再(?:来|做|出|帮我来)\s*(?:一[张个]|一张)|来一个(?![\d一二三四五六七八九十两])/.test(text)) {
        return 1;
    }
    return 0;
}

export type CanvasAgentTurnDemand = {
    isFollowUp: boolean;
    reuseCopy: boolean;
    reuseSubject: boolean;
    reuseStyle: boolean;
    newStyleCue: string;
    spokenCount: number;
    shouldSkipInquire: boolean;
    brief: string;
};

/** 跟住对话：沿用什么、本轮新要什么、本轮几件。 */
export function readCanvasAgentTurnDemand(userText: string): CanvasAgentTurnDemand {
    const text = String(userText || '').trim();
    const isFollowUp = /再来|然后再|然后帮我|之前说的|我之前|沿用|还是用|还是刚才|还是这种|还是这个|角色还是|主体还是|人物还是|刚才的|刚才那个|这种风格|这个风格|同样文案|文字是|风格就是|帮我再|重新严格|按参考/.test(text);
    const reuseCopy = /文案|文字是|之前说的|沿用.{0,8}文案|同样文案/.test(text);
    const reuseSubject = /宝宝|人物|照片|角色|主体|厨师|图[一二12]|主角|刚才的那[个只张]|还是刚才/.test(text);
    const reuseStyle = /风格就是|还是这个风格|还是这种风格|同样风格|这种风格|这个风格|该风格|中式百日宴这种/.test(text);
    const styleMatch = text.match(/(?:蜡笔小新|彩绘|中式百日宴|那种[^，。]{1,12}风格)/);
    const newStyleCue = !reuseStyle && styleMatch ? styleMatch[0] : '';
    const spokenCount = parseFollowUpSpokenCount(text) || parseGenerationQuantity(text);
    const shouldSkipInquire = Boolean(
        isFollowUp
        && (spokenCount >= 1 || reuseCopy || reuseStyle || newStyleCue)
        && !isVagueQualityFeedback(text)
        && !isOpenStyleChangeRequest(text),
    );
    const bits = [
        isFollowUp ? '这是对话延续' : '',
        reuseCopy ? '文案沿用上文' : '',
        reuseSubject ? '人物/照片沿用上文或指定参考' : '',
        reuseStyle ? '风格按用户指定的已有样式' : '',
        newStyleCue ? `本轮新风格：${newStyleCue}` : '',
        spokenCount >= 1 ? `本轮件数：${spokenCount}` : '件数由分析得出',
    ].filter(Boolean);
    return {
        isFollowUp,
        reuseCopy,
        reuseSubject,
        reuseStyle,
        newStyleCue,
        spokenCount,
        shouldSkipInquire,
        brief: bits.join('；') || '按本轮原话分析需求',
    };
}

export function formatCanvasAgentTurnDemandBlock(userText: string): string {
    const demand = readCanvasAgentTurnDemand(userText);
    return [
        '【读懂本轮需求】先分清三件事，再决定问还是做：',
        `- ${demand.brief}`,
        '- 沿用：上文已经定过的文案、人物、照片、风格，不要丢掉。',
        '- 新要：只改用户这句新点的风格/版式/件数。',
        '- 件数：这句说了「再来一个 / 再来四种 / N张」就按这句；没说就分析原话和参考，不要默认一张。',
    ].join('\n');
}

/**
 * 从模型分析/规划正文回收件数。画布不预写「三种=3」，只认模型看过用户原话和参考之后自己写下的清单。
 */
export function harvestAnalyzedDeliverableCount(text: string): number {
    const source = String(text || '').trim();
    if (!source) return 0;
    const numbered = source
        .split(/(?=^\d+[\.、．]\s*)/m)
        .map((part) => part.trim())
        .filter((part) => part.length >= 12);
    if (numbered.length >= 2) return Math.min(numbered.length, 12);
    const match = source.match(
        /(?:生成|制作|做|出|规划|准备|需要|提交|一共|共)\s*([一二三四五六七八九十两]|\d+)\s*(?:种|张|个|套|屏|件)/u,
    ) || source.match(
        /([一二三四五六七八九十两]|\d+)\s*(?:种|张|个|件)\s*(?:版式|风格|方案|版本|变体|跨页)/u,
    );
    const raw = match?.[1] || '';
    if (/^\d+$/.test(raw)) {
        const n = parseInt(raw, 10);
        return Number.isFinite(n) && n >= 2 && n <= 12 ? n : 0;
    }
    const n = ANALYZED_COUNT_TOKEN[raw] || 0;
    return n >= 2 ? n : 0;
}

export function detectBatchTaskIntent(userText: string, chatImageCount: number): {
    isBatch: boolean;
    minExpected: number;
} {
    const text = String(userText || '').trim();
    const suites = parseDeliverableSuites(text);
    if (suites.length >= 2) {
        const total = suites.reduce((sum, suite) => sum + suite.quantity, 0);
        return { isBatch: true, minExpected: Math.max(2, total) };
    }
    const followUpCount = parseFollowUpSpokenCount(text);
    if (followUpCount >= 1) {
        return { isBatch: followUpCount >= 2, minExpected: followUpCount };
    }
    const requested = parseGenerationQuantity(text);
    const numberedBatch = requested >= 2 && /出图|生成|做|设计|买量|海报|封面|画|类似|同系列|变体|画面/i.test(text);
    const perAttachment =
        /每个|各出|各自出|分别出|分别生成|分别做|每张都|每张图都|每张附件|都[要来出]一张|都生成|逐一/.test(
            text,
        );
    const multiKeywords =
        /每个|各出|分别|多张|批量|几种|多个|都[要来出]|逐一|全部|再来几张|多种|多角色|几个角色|每张|每张图|再出几张|再来几张|几个类似|几张类似|几个画面|几张画面/i.test(
            text,
        ) || numberedBatch;
    const multiImages = chatImageCount >= 2;
    const sharedMultiRef = detectStyleSubjectMultiRefIntent(text, chatImageCount);

    // 用户原话里的张数优先：附件数不能覆盖「做一张就行」。
    if (requested >= 1 && !perAttachment) {
        return { isBatch: requested >= 2, minExpected: requested };
    }
    if (requested >= 1 && perAttachment && multiImages) {
        const minExpected = Math.max(requested, chatImageCount);
        return { isBatch: minExpected >= 2, minExpected };
    }

    // 多个附件默认是“共同参考”，不是“每个附件各生成一张”。只有用户明确说了
    // 批量、分别、每张各出或显式数量，才进入多输出模式。
    const isBatch = multiKeywords || numberedBatch;

    let minExpected = 1;
    if (requested >= 2) {
        minExpected = requested;
    } else if (sharedMultiRef) {
        minExpected = 1;
    } else if (multiImages && (perAttachment || multiKeywords)) {
        minExpected = chatImageCount;
    } else if (multiKeywords) {
        minExpected = 2;
    }

    return { isBatch: isBatch || minExpected >= 2, minExpected };
}

export function isStyleContinuationIntent(userText: string): boolean {
    const text = userText.trim();
    if (!text) return false;
    return /继续|同上|同样|统一风格|类似上面|上面的风格|照着|同款|延续|类似之前|跟上面|像上面|上一个|之前那张|刚才那张|上面的那种|这种风格|这个风格|该风格|还是这种|还是这个风格|角色还是|主体还是|人物还是|还是刚才|刚才的那[个只张]|刚才那个/i.test(
        text,
    ) || isSimilarVariationIntent(text);
}

/** 用户明确要求换方向 / 重做，不得复制旧 prompt 或复用旧 gen-image */
export function isRedesignIntent(userText: string): boolean {
    const text = userText.trim();
    if (!text) return false;
    if (isAgentUserSelectionText(text)) return false;
    if (isStyleContinuationIntent(text)) return false;
    return /重新设计|换一个?风格|换风格|换个风格|换一种|另一套|全新设计|全新方案|不要.{0,8}(之前|上面|沿用|同样|那套)|别用.{0,8}(之前|上面|那套)|重做一?版|重新做一?张|重新做|换个方向|不同风格|另一种风格|改风格|改变风格|不要复制|别复制|重写提示词|换一套/i.test(
        text,
    );
}

export function detectChatAgentCreativeIntent(userText: string): ChatAgentCreativeIntent {
    if (isRedesignIntent(userText)) return 'redesign';
    if (isStyleContinuationIntent(userText)) return 'continuation';
    return 'default';
}
