import type { Episode, ExtractedCharacter, ExtractedProp, ExtractedScene, ExtractionResult, SceneShot, ScriptProject, ConceptGridSize } from '../../hooks/useScriptWriter';
import type { ScriptShot } from './scriptWriterWorkflow';

export type ScriptOutput = { id: string; title: string; category: string; text: string; prompt: string; refs?: string[]; ratio?: string; duration?: string; referenceImage?: string };
export type ScriptSendTarget = 'canvas' | 'generation';
export type ScriptCanvasSender = (outputs: ScriptOutput[]) => void | Promise<void>;

export function episodeOutput(ep: Episode): ScriptOutput {
    const lines = [`# Ep${ep.index} ${ep.title}`];
    if (ep.durationSeconds) lines.push(`时长：${ep.durationSeconds} 秒`);
    if (ep.emotionKeywords?.length) lines.push(`情绪：${ep.emotionKeywords.join(' / ')}`);
    if (ep.segmentDetail) {
        const d = ep.segmentDetail;
        lines.push(`## 主题\n${d.subject}`, `## 环境\n${d.setting}`,
            `## 动作与时间线\n${(d.timeline || []).map(t => `${t.timeRange}：${t.description}`).join('\n')}`,
            `## 镜头\n${d.camera}`, `## 影像风格\n${d.visualStyle}`, `## 声音\n${d.audio}`,
            `## 衔接\n${d.transition}`, `## 旁白\n${d.narration}`);
    }
    if (ep.hookSummary) lines.push(`## 钩子\n${ep.hookSummary}`);
    if (ep.outline?.trim()) lines.push(`## 本集梗概\n${ep.outline.trim()}`);
    if (ep.content?.trim()) lines.push(ep.content.trim());
    if (ep.expandedScript?.trim()) lines.push(`## 完整分镜剧本\n${ep.expandedScript.trim()}`);
    if (ep.shots?.length) lines.push(`## 分镜表\n${ep.shots.map(shot => structuredShotOutput(ep, shot).text).join('\n\n')}`);
    const text = lines.join('\n\n');
    return { id: `episode:${ep.id}`, title: `Ep${ep.index} ${ep.title}`, category: '剧本', text, prompt: text };
}

/** 角色是单人肖像，场景是不含人物的空镜，道具是单件静物。分镜图之后才引用它们。 */
export function settingImagePrompt(item: ExtractedCharacter | ExtractedScene | ExtractedProp, type: 'character' | 'scene' | 'prop', style = ''): string {
    const look = style.trim();
    if (type === 'character') {
        const person = item as ExtractedCharacter;
        return [look, '角色肖像，16:9，单人', `姓名：${person.name}`, person.role ? `身份：${person.role}` : '', `外形与服装：${person.description}`, '自然光，不要文字，不要多视角拼图'].filter(Boolean).join('，');
    }
    if (type === 'scene') return [look, '场景空镜，16:9', `地点：${item.name}`, item.description, '只拍环境结构，不要人物，不要文字'].filter(Boolean).join('，');
    const prop = item as ExtractedProp;
    return [look, '道具静物', `名称：${prop.name}`, prop.owner ? `归属：${prop.owner}` : '', prop.description, '看清形状和材质，不要文字'].filter(Boolean).join('，');
}

export function itemOutput(item: ExtractedCharacter | ExtractedScene | ExtractedProp, type: 'character' | 'scene' | 'prop', style = ''): ScriptOutput {
    const category = { character: '角色', scene: '场景', prop: '道具' }[type];
    const prompt = item.visualPrompt?.trim() || settingImagePrompt(item, type, style);
    const text = [`## ${category}：${item.name}`, item.description, 'role' in item ? item.role : '',
        'owner' in item && item.owner ? `归属：${item.owner}` : '', `## 生图提示词\n${prompt}`].filter(Boolean).join('\n\n');
    return { id: `${type}:${item.id}`, title: item.name, category, text, prompt };
}

function takeNamed<T extends { name: string }>(text: string, items: T[]): T[] {
    const ranked = [...items].filter(item => item.name.trim()).sort((a, b) => b.name.length - a.name.length);
    let rest = text;
    const found: T[] = [];
    for (const item of ranked) {
        const name = item.name.trim();
        if (!rest.includes(name)) continue;
        found.push(item);
        rest = rest.split(name).join(' '.repeat(name.length));
    }
    return found;
}

/** 一场镜头按上一镜 → 场景 → 角色 → 道具挂上设定库。长名字优先，避免「林」吃掉「林夏」。 */
export function bindStoryboard(scene: SceneShot, extraction?: ExtractionResult, previous?: SceneShot) {
    const text = [scene.location, scene.characters, scene.content].filter(Boolean).join('\n');
    const listed = new Set((scene.characters || '').split(/[、,，/]/).map(name => name.trim()).filter(name => name.length >= 2));
    const characters = takeNamed(text, extraction?.characters || []).concat(
        (extraction?.characters || []).filter(item => listed.has(item.name) && !text.includes(item.name)),
    );
    const places = takeNamed([scene.location, scene.content].filter(Boolean).join('\n'), extraction?.scenes || []);
    const place = places[0];
    const props = takeNamed(text, extraction?.props || []);
    const prompt = [
        previous ? `上一镜：S${previous.sceneNumber} ${previous.location || ''} ${previous.content.slice(0, 80)}` : '',
        place ? `场景：${place.name}。${place.description}` : '',
        characters.length ? `角色：${characters.map(item => `${item.name}（${item.role}）${item.description}`).join('；')}` : '',
        props.length ? `道具：${props.map(item => `${item.name}${item.owner ? `（${item.owner}）` : ''}：${item.description}`).join('；')}` : '',
        `本镜：${scene.content}`,
    ].filter(Boolean).join('\n');
    return { place, characters, props, prompt };
}

export function storyboardImagePrompt(scene: SceneShot, extraction: ExtractionResult | undefined, previous: SceneShot | undefined, style = '') {
    const bound = bindStoryboard(scene, extraction, previous);
    if (!bound.place) return { bound, prompt: '', ready: false };
    const prompt = [
        style.trim() ? `美术风格：${style.trim()}` : '',
        `场景：${bound.place.name}`,
        bound.characters.length ? `角色：${bound.characters.map(item => item.name).join('、')}` : '',
        bound.props.length ? `道具：${bound.props.map(item => item.name).join('、')}` : '',
        `本镜：${[scene.shotSize, scene.content].filter(Boolean).join(' ')}`,
    ].filter(Boolean).join('\n');
    return { bound, prompt, ready: true };
}

export function storyboardPack(episodeId: string, scene: SceneShot, extraction?: ExtractionResult, previous?: SceneShot, grid?: ConceptGridSize, style = ''): ScriptOutput[] {
    const image = storyboardImagePrompt(scene, extraction, previous, style);
    if (!image.ready) return [];
    const gridPrompt = grid ? sceneOutput(episodeId, scene, grid)?.prompt : '';
    const prompt = [image.prompt, gridPrompt].filter(Boolean).join('\n\n');
    const refs = [
        previous ? `board:${episodeId}:${previous.sceneNumber}` : '',
        image.bound.place?.name || '',
        ...image.bound.characters.map(item => item.name),
        ...image.bound.props.map(item => item.name),
    ].filter(Boolean);
    const board: ScriptOutput = {
        id: `board:${episodeId}:${scene.sceneNumber}${grid ? `:${grid}` : ''}`,
        title: `S${scene.sceneNumber} ${scene.location || '分镜'}`.trim(),
        category: '分镜图', text: prompt, prompt, refs,
    };
    return [board];
}

export function episodeStoryboards(episode: Episode, extraction?: ExtractionResult, style = ''): ScriptOutput[] {
    const scenes = episode.scenes || [];
    return scenes.flatMap((scene, index) => storyboardPack(episode.id, scene, extraction, scenes[index - 1], undefined, style));
}

export function sceneOutput(episodeId: string, scene: SceneShot, grid: ConceptGridSize = 25): ScriptOutput | null {
    const prompt = ({ 4: scene.conceptPrompt4, 6: scene.conceptPrompt6, 9: scene.conceptPrompt9, 25: scene.conceptPrompt })[grid]?.trim();
    if (!prompt) return null;
    const title = `S${scene.sceneNumber} ${scene.location || ''} · ${grid} 宫格`;
    return { id: `concept:${episodeId}:${scene.sceneNumber}:${grid}`, title, category: '概念图', text: `## ${title}\n\n${prompt}`, prompt };
}

export function shotOutput(episodeId: string, sceneNumber: number, text: string): ScriptOutput {
    return { id: `shot:${episodeId}:${sceneNumber}`, title: `S${sceneNumber} 镜头`, category: '镜头', text: text.trim(), prompt: text.trim() };
}

export function structuredShotOutput(episode: Episode, shot: ScriptShot): ScriptOutput {
    const title = `Ep${episode.index} · 镜头 ${shot.shot_no}`;
    const text = [`## ${title}`, `景别：${shot.shot_type} · 场景：${shot.scene}`, shot.description, shot.drama_action,
        shot.dialogue, `运镜：${shot.camera} · 时长：${shot.duration} 秒 · 画幅：${shot.ratio}`, shot.visual_prompt].filter(Boolean).join('\n');
    return { id: `storyboard:${episode.id}:${shot.shot_no}`, title, category: '分镜表', text, prompt: text };
}

export function videoClipOutputs(episode: Episode, prompt = episode.videoPrompt): ScriptOutput[] {
    if (!prompt) return [];
    return prompt.clips.map(clip => ({
        id: `video:${episode.id}:${clip.title}`,
        title: `Ep${episode.index} · ${clip.title}`,
        category: '视频',
        text: clip.prompt,
        prompt: clip.prompt,
        refs: clip.sceneNumbers.map(scene => `board:${episode.id}:${scene}`),
        ratio: prompt.ratio,
        duration: `${clip.durationSeconds}s`,
    }));
}

export function collectScriptOutputs(project: ScriptProject): ScriptOutput[] {
    const outputs: ScriptOutput[] = [];
    for (const ep of project.episodes) {
        outputs.push(episodeOutput(ep));
        for (const shot of ep.shots || []) outputs.push(structuredShotOutput(ep, shot));
        outputs.push(...videoClipOutputs(ep));
        if (ep.videoPrompt?.musicPrompt) {
            outputs.push({ id: `music:${ep.id}`, title: `Ep${ep.index} 背景音乐`, category: '音乐', text: ep.videoPrompt.musicPrompt, prompt: ep.videoPrompt.musicPrompt });
        }
        for (const scene of ep.scenes || []) {
            if (scene.content?.trim()) outputs.push({ ...shotOutput(ep.id, scene.sceneNumber, scene.content), title: `Ep${ep.index} · S${scene.sceneNumber} ${scene.location || '镜头'}` });
            for (const grid of [4, 6, 9, 25] as const) {
                const output = sceneOutput(ep.id, scene, grid);
                if (output) outputs.push({ ...output, title: `Ep${ep.index} · ${output.title}` });
            }
        }
    }
    for (const item of project.extraction?.characters || []) outputs.push(itemOutput(item, 'character'));
    for (const item of project.extraction?.scenes || []) outputs.push(itemOutput(item, 'scene'));
    for (const item of project.extraction?.props || []) outputs.push(itemOutput(item, 'prop'));
    for (const ep of project.episodes) outputs.push(...episodeStoryboards(ep, project.extraction));
    return outputs;
}

export function scriptGenerationPrompt(outputs: ScriptOutput[]): string {
    return outputs.map(item => outputs.length === 1 ? item.prompt : `【${item.title}】\n${item.prompt}`).filter(Boolean).join('\n\n');
}
