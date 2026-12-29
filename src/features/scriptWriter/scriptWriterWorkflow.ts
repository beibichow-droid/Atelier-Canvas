import type { Episode, SceneShot } from '../../hooks/useScriptWriter';

export type EpisodeTask = 'story' | 'script' | 'shots';
export interface ScriptShot {
    shot_no: number;
    shot_type: string;
    scene: string;
    drama_action: string;
    dialogue: string;
    camera: string;
    duration: number;
    visual_prompt: string;
    ratio: string;
    description?: string;
}

export function decodeScriptText(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
}

/** 梗概只作无正文时的输入后备，不将旧项目正文迁移或覆盖。 */
export function episodeSource(episode: Episode): string {
    return episode.content.trim() || episode.outline?.trim() || '';
}

export function reorderEpisodes(episodes: Episode[], id: string, direction: -1 | 1): Episode[] {
    const index = episodes.findIndex(ep => ep.id === id);
    if (index < 0) return episodes;
    let target = index + direction;
    while (target >= 0 && target < episodes.length && Boolean(episodes[target].segmentDetail) !== Boolean(episodes[index].segmentDetail)) target += direction;
    if (target < 0 || target >= episodes.length) return episodes;
    const next = [...episodes];
    [next[index], next[target]] = [next[target], next[index]];
    let episodeIndex = 0, segmentIndex = 0;
    return next.map(ep => ({ ...ep, index: ep.segmentDetail ? ++segmentIndex : ++episodeIndex }));
}

const MENTION = /@([^\s@#"'“”（）()，。、；：!?]+)/g;

/** 内容分镜硬闸：镜头语言、@花名册真名、引号只用于台词。缺表演括号只作提示，不拦截。 */
export function shotContentIssues(text: string, roster: string[] = []): string[] {
    const raw = String(text || '').trim();
    if (!raw) return ['内容分镜为空。例：中景平视固定机位, ARRI Alexa 65, 50mm — 焦点从前景拉到后颈\n@角色（表演）"台词"'];
    const issues: string[] = [];
    const mentions = [...raw.matchAll(MENTION)].map(match => match[1]);
    const names = [...new Set(roster.map(name => name.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
    if (names.length) {
        const masked = [...raw];
        for (const match of raw.matchAll(MENTION)) {
            for (let i = match.index ?? 0; i < (match.index ?? 0) + match[0].length; i++) masked[i] = '\0';
        }
        let hay = masked.join('');
        for (const name of names) {
            if (!hay.includes(name)) continue;
            issues.push(`「${name}」未加 @。人物名必须 @花名册真实名，禁止裸写`);
            hay = hay.split(name).join('\0'.repeat(name.length));
        }
        for (const name of mentions) if (!names.includes(name)) issues.push(`@${name} 不在角色花名册中`);
    }
    if (/["“”]/.test(raw) && mentions.length === 0) issues.push('出现引号但没有 @角色。台词用双引号包裹，引号只用于台词');
    if (!/(\d+\s*mm|T\d(?:\.\d)?|ARRI|固定机位|手持|平视|俯拍|仰拍|大远景|远景|全景|中景|中近景|近景|特写)/.test(raw)) {
        issues.push('没有镜头语言。例：中景平视固定机位, ARRI Alexa 65, 50mm — 焦点从前景拉到后颈');
    }
    return issues;
}

export function parseScriptShots(text: string, previous: ScriptShot[] = [], roster: string[] = []): ScriptShot[] {
    const start = text.indexOf('['), end = text.lastIndexOf(']');
    if (start < 0 || end <= start) throw new Error('模型未返回有效分镜表，原有内容已保留');
    const raw: unknown = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(raw) || !raw.length) throw new Error('分镜表为空，原有内容已保留');
    const offset = previous.reduce((max, shot) => Math.max(max, shot.shot_no), 0);
    const shots = raw.map((item, index): ScriptShot => {
        const fields = ['shot_type', 'scene', 'drama_action', 'dialogue', 'camera', 'visual_prompt', 'ratio'] as const;
        if (!item || fields.some(key => typeof item[key] !== 'string') ||
            !(item.drama_action.trim() || item.dialogue.trim()) ||
            typeof item.duration !== 'number' || !Number.isFinite(item.duration) || item.duration <= 0) {
            throw new Error(`第 ${index + 1} 镜头字段不完整，原有内容已保留`);
        }
        const description = typeof item.description === 'string' ? item.description : '';
        const issues = shotContentIssues(description, roster);
        if (issues.length) throw new Error(`第 ${index + 1} 镜头内容分镜未通过：${issues[0]}`);
        return { shot_no: offset + index + 1, shot_type: item.shot_type, scene: item.scene,
            drama_action: item.drama_action, dialogue: item.dialogue, camera: item.camera,
            duration: item.duration, visual_prompt: item.visual_prompt, ratio: item.ratio, description };
    });
    return [...previous, ...shots];
}

/** 同时支持现有 SCENE 和导入剧本常见的中文场次标题。 */
export function parseScriptScenes(text: string): SceneShot[] {
    const scenes: SceneShot[] = [];
    const pattern = /^(?:[━─]+\s*\n)?\s*(?:SCENE\s+(\d+)|【场次\s*(\d+)】)[^\n]*\n(?:[━─]+\s*\n)?([\s\S]*?)(?=^(?:[━─]+\s*\n)?\s*(?:SCENE\s+\d+|【场次\s*\d+】)|$(?![\s\S]))/gim;
    for (const match of text.matchAll(pattern)) {
        const content = match[3].trim();
        scenes.push({ sceneNumber: Number(match[1] || match[2]), content,
            shotSize: content.match(/【景别】\s*([^\n]*)/)?.[1]?.trim() || '',
            location: content.match(/【场景】\s*([^\n]*)/)?.[1]?.trim() || '',
            characters: content.match(/【人物】\s*([^\n]*)/)?.[1]?.trim() || '' });
    }
    return scenes;
}

export function sceneContentBody(content: string): string {
    return content.split('\n').filter(line => !/^\s*【/.test(line)).join('\n').trim();
}

/** 模型生成的场次正文要过内容分镜闸。手动粘贴不走这里。 */
export function assertSceneStoryboards(text: string, roster: string[] = []): void {
    const scenes = parseScriptScenes(text);
    if (!scenes.length) throw new Error('未解析出场次，原有内容已保留');
    for (const scene of scenes) {
        const issues = shotContentIssues(sceneContentBody(scene.content), roster);
        if (issues.length) throw new Error(`场次 ${scene.sceneNumber} 内容分镜未通过：${issues[0]}`);
    }
}

/** 两个编辑入口写回同一份场次剧本，避免发送旧场次。 */
export function applyEpisodeUpdate(episode: Episode, updates: Partial<Episode>): Episode {
    if (updates.expandedScript !== undefined && updates.scenes === undefined) {
        const scenes = parseScriptScenes(updates.expandedScript).map(scene => {
            const old = episode.scenes?.find(item => item.sceneNumber === scene.sceneNumber && item.content === scene.content);
            return old ? { ...old, ...scene } : scene;
        });
        return { ...episode, ...updates, scenes };
    }
    if (updates.scenes !== undefined && updates.expandedScript === undefined &&
        (updates.scenes.length !== episode.scenes?.length || updates.scenes.some((scene, index) =>
            scene.sceneNumber !== episode.scenes?.[index]?.sceneNumber || scene.content !== episode.scenes?.[index]?.content))) {
        return { ...episode, ...updates, expandedScript: updates.scenes.map(scene => `SCENE ${scene.sceneNumber}\n${scene.content}`).join('\n\n') };
    }
    return { ...episode, ...updates };
}

/** 写剧本和写生图提示词时约束模型，对齐场次、肖像、空镜、静物的顺序。 */
export const LAPER_PROMPT_RULES = `写剧本时：动作必须是摄影机能看到或听到的，不写内心。对白前写角色名。画外音只说明念法，不能变成新角色。同一地点全剧只用一个场景名。道具在动作里写成 #名字。不要新增原文没有的人物、地点、道具。
写提示词时每条只许一句，由你来写：角色是单人肖像，以「角色肖像，16:9，单人」开头，写姓名、年龄感、性别、身份、外形、服装，以「不要文字，不要多视角拼图」结尾。场景是空镜且归地点，以「场景空镜，16:9」开头，只写空间、材质、光线，以「不要人物，不要文字」结尾。道具是单件静物，以「道具静物」开头，写名称、材质、形状，以「不要文字」结尾。不要写成多视角设定图、四宫格或三视图。分镜图排在场景和道具之后，按上一镜、场景、角色、道具沿用这些外形。`;

export function episodeTaskPrompt(task: EpisodeTask, outline: string, episode: Episode, options: { count?: number; append?: boolean; style?: string; roster?: string[] } = {}): string {
    const context = `【项目大纲】\n${outline}\n\n【第 ${episode.index} 集：${episode.title}】\n【本集梗概】\n${episode.outline || episode.content}${task === 'story' && episode.outline && episode.content ? `\n【已有故事，保留其中人物与台词】\n${episode.content}` : ''}`;
    if (task === 'story') return `${context}\n\n请扩写为完整的本集故事正文，包含具体动作、场景与人物对话，保持原作人称、人物关系、剧情顺序和本集结尾。已有台词逐字保留。不提前写后续集数，不强加原作没有的题材或反转。直接输出正文。\n${LAPER_PROMPT_RULES}`;
    const roster = [...new Set((options.roster || []).map(name => name.trim()).filter(Boolean))];
    const rosterText = roster.length ? `【角色花名册】${roster.join('、')}。人物只能写成 @这些名字。` : '';
    if (task === 'script') return `${context}\n\n【本集故事原文】\n${episodeSource(episode)}\n\n${rosterText}\n转换为场次剧本：原文台词逐字保留，不新增人物、不改剧情顺序，仅拆分场次并补充必要的可拍摄动作。每场用 SCENE 1、SCENE 2 递增编号并独立成行，其下依次写【景别】【场景】【人物】，然后另起两行写内容分镜。只输出场次剧本。\n内容分镜例：\n中景平视固定机位, ARRI Alexa 65, 50mm — 焦点从门缝拉到她的手\n@小满（推门走进来，在门槛停住）"我会回来。"\n人物名必须 @花名册真实名，禁止裸写。引号只用于台词。\n${LAPER_PROMPT_RULES}`;
    const previous = options.append ? episode.shots || [] : [];
    const start = previous.reduce((max, shot) => Math.max(max, shot.shot_no), 0) + 1;
    const example = JSON.stringify([{ shot_no: start, shot_type: '中景', scene: '灯塔内 夜', drama_action: '推门走进来，在门槛停住', dialogue: '小满：我会回来。', camera: '固定', duration: 3, visual_prompt: '灯塔内，夜，焦点在她的手上', ratio: '16:9', description: '中景平视固定机位, ARRI Alexa 65, 50mm — 焦点从门缝拉到她的手\n@小满（推门走进来，在门槛停住）"我会回来。"' }]);
    return `${context}\n\n【待拆解剧本】\n${episode.expandedScript?.trim() || episodeSource(episode)}\n\n【视觉基调】${options.style || '遵循原作'}\n${roster.length ? `【角色花名册】${roster.join('、')}。description 里的人物只能用这些真实名。\n` : ''}${previous.length ? `【已有分镜，不要重复】\n${JSON.stringify(previous)}\n继续拆解尚未覆盖的后续内容，若原文已全部覆盖，返回 []，不要编造后续剧情。` : ''}\n请输出 ${options.count || 8} 个分镜，只返回 JSON 数组，从 ${start} 编号。格式示例：\n${example}\ndescription 必须是两行：第一行镜头语言「中景平视固定机位, ARRI Alexa 65, 50mm — 焦点从前景缓慢拉到后颈」，第二行「@角色（表演）"台词"」。镜头语言全部写进 description。人物名必须 @花名册真实名，禁止裸写。台词用双引号包裹，引号只用于台词。shot_type 只写景别，camera 只写运动，并与 description 第一行一致。drama_action 写可拍动作，台词逐字提取，不改写、不虚构剧情。严格遵循原作顺序。一镜一个动作，duration 为正数秒。血腥、暴力、色情内容无法生成分镜图，不要往那个方向写。\n${LAPER_PROMPT_RULES}`;
}
