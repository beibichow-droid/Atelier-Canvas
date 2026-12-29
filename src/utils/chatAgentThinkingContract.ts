/**
 * Agent 思考合同：一条消息拆原子需求，视频只走最浅够用的深度。
 * 不绑定 Skill，不加阶段门禁。
 */

export type ChatAgentDemandAtom = 'inquire' | 'modify' | 'approve' | 'proceed';
export type ChatAgentVideoDepth = 'none' | 'understand' | 'clip' | 'film' | 'reverse';

const MODIFY_RE = /帮我改|请改|修改|改成|改为|换成|放大|缩小|去掉|把.{1,20}改/;
const SUGGEST_Q_RE = /会不会更好|是不是更好|要不要(?:改|换)|能不能(?:改|换)|好不好/;
const INQUIRE_RE = /为什么|怎么看|怎么样|什么意思|讲的什么|哪张更好|分析|看看|讲讲|解读|什么镜头/;
const APPROVE_ONLY_RE = /^(?:这版|当前|现在)?(?:满意|可以|不错|就这样|挺好|没问题)[了啊呀吧。.!！]*$/;
const PROCEED_RE = /继续生成|开始生成|直接生成|确认生成|按这个做|做成|生成|出图|设计|做一|做张|做个|画一|动起来|出一条|做一条|帮我做/;
const EXPLICIT_VIDEO_RE = /视频|动起来|animate|\bvideo\b|图生视频|文生视频/i;
const REVERSE_RE = /反解|拉片|复刻这|完整复刻|复刻\s*prompt|复刻这个视频/i;
const FILM_RE = /\bTVC\b|广告片|故事短片|电影感短片|按流程.{0,12}(?:成片|视频)|从大纲.{0,8}(?:视频|成片)|分镜到成片|成片流程/i;
const UNDERSTAND_RE = /视频.{0,12}(?:讲|什么|分析|看懂|镜头|为什么)|分析.{0,8}视频|什么镜头|看看.{0,8}视频|视频.{0,8}看看/;
const CLIP_RE = /动起来|图生视频|文生视频|一段视频|做个视频|做一条视频|生成视频|\d+\s*秒.{0,10}视频/i;
const IMAGE_CRAFT_RE = /海报|封面|出图|设计一张|做张|主视觉|\bKV\b/;
const VIDEO_GENERATE_RE = /生成|做个|做一条|做个视频|动起来|图生视频|文生视频/;

export function splitChatAgentDemandAtoms(userText: string): ChatAgentDemandAtom[] {
    const text = String(userText || '').trim();
    if (!text) return [];
    if (APPROVE_ONLY_RE.test(text)) return ['approve'];

    const atoms: ChatAgentDemandAtom[] = [];
    const suggestOnly = SUGGEST_Q_RE.test(text) && !/帮我|请|直接/.test(text);
    if (MODIFY_RE.test(text) && !suggestOnly) atoms.push('modify');
    if (PROCEED_RE.test(text) && !suggestOnly) atoms.push('proceed');
    if (INQUIRE_RE.test(text) || SUGGEST_Q_RE.test(text) || /[？?]$/.test(text)) atoms.push('inquire');
    if (!atoms.length && /^(?:满意|可以|不错|就这样|挺好)$/.test(text)) atoms.push('approve');
    return atoms;
}

export function resolveChatAgentVideoDepth(userText: string): ChatAgentVideoDepth {
    const text = String(userText || '').trim();
    if (!text) return 'none';
    if (REVERSE_RE.test(text)) return 'reverse';
    if (FILM_RE.test(text)) return 'film';
    if (UNDERSTAND_RE.test(text) && !CLIP_RE.test(text) && !VIDEO_GENERATE_RE.test(text)) return 'understand';
    if (CLIP_RE.test(text) || (EXPLICIT_VIDEO_RE.test(text) && VIDEO_GENERATE_RE.test(text))) return 'clip';
    if (EXPLICIT_VIDEO_RE.test(text) && !IMAGE_CRAFT_RE.test(text) && !UNDERSTAND_RE.test(text)) return 'clip';
    if (/成片|镜头|分镜/.test(text) && !IMAGE_CRAFT_RE.test(text) && VIDEO_GENERATE_RE.test(text)) return 'clip';
    return 'none';
}

export function isInquireOnlyDemand(atoms: ChatAgentDemandAtom[]): boolean {
    return atoms.includes('inquire') && !atoms.includes('modify') && !atoms.includes('proceed');
}

export function isApproveOnlyDemand(atoms: ChatAgentDemandAtom[]): boolean {
    return atoms.length === 1 && atoms[0] === 'approve';
}

export function formatThinkingContractBlock(input: {
    atoms: ChatAgentDemandAtom[];
    videoDepth: ChatAgentVideoDepth;
}): string {
    const atoms = input.atoms.length ? input.atoms.join(' + ') : '按原话判断';
    const depthLabel = {
        none: '无（图像或其他）',
        understand: '看懂 · 只读不生成',
        clip: '一段 · 一次提交 gen-video',
        film: '成片 · 用户点名才展开，不从大纲走完',
        reverse: '反解 · 只读/拆镜，不倒长 Prompt，不生成',
    }[input.videoDepth];
    return [
        '【本轮思考】先拆原子需求，再规划最浅够用的路。程序分类可推翻。',
        `- 原子需求：${atoms}。询问只答；明确修改直接改；认可当前版不等于授权下一阶段；推进才提交。`,
        `- 视频深度：${depthLabel}。没点名成片/反解就按一段做。`,
        '- 能从原话推断的不问。满意/可以只停，不要自动加戏。',
    ].join('\n');
}

export const VIDEO_CLIP_GUIDE = [
    '【视频执行】默认一次提交 gen-video，对标图像的 gen_image。不要先写大纲、素材清单或分镜表。',
    'prompt 只写看见的：主体、一个动作、场景、一个运镜、光影、已确认音效。一个时间片只写一个运镜。情绪写成身体变化，不写心碎/紧张。',
    '没听到、用户没给的对白和音效不要编。比例和时长写在节点设置，不写进 prompt。',
    '参考图默认当角色/场景/风格，不要默认当首帧；只有用户说「当首帧 / 让原图动起来 / 保持构图」才锁首帧。',
    '成片/TVC/按流程才用 story_to_video；认可结果不自动进下一阶段。反解和看懂不要创建 gen-video。',
].join('\n');
