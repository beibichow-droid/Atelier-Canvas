import { getKlingOfficialModel, normalizeKlingOfficialBaseUrl, resolveKlingOfficialMode } from '../../config/klingOfficial';

export type KlingOfficialRequestParams = {
    modelId: string; baseUrl: string; prompt: string; ratio: string; resolution: string;
    settings: Record<string, unknown>; images: string[]; videos?: string[]; audios?: string[];
    startFrame?: string; endFrame?: string; videoDurations?: number[]; referenceTags?: string[];
};
export function klingOfficialIds(value: unknown): string[] {
    return [...new Set((Array.isArray(value) ? value.map(String) : String(value || '').split(/[\s,，]+/)).map(v => v.trim()).filter(Boolean))];
}

/** Native Kling API payloads; the canvas owns authentication, polling, history and media persistence. */
export function buildKlingOfficialRequest(p: KlingOfficialRequestParams) {
    const model = getKlingOfficialModel(p.modelId);
    if (!model) throw new Error('未知的可灵官渠模型');
    const s = p.settings;
    const v4 = model.modelName.startsWith('kling-4.');
    const flash = model.modelName.endsWith('-flash');
    const elements = klingOfficialIds(s.klingOfficialElementIds);
    const voices = klingOfficialIds(s.klingOfficialVoiceIds);
    const videos = p.videos || [];
    if (p.audios?.length) throw new Error('可灵官渠不接收音频文件参考，请使用官方音色 ID');
    let prompt = p.prompt.replace(/@(?:图片|视频|音频|img)?(\d+)/gi, (full, n: string) =>
        p.referenceTags?.[Number(n) - 1] || (/视频/.test(full) ? `@video_${n}` : `@image_${n}`));
    const duration = Number(String(s.duration || (v4 ? '10s' : '5s')).replace(/s$/, ''));
    let resolution = model.resolutions!.find(r => r.toLowerCase() === p.resolution.toLowerCase())?.toLowerCase()
        || (v4 && !flash ? '1080p' : model.resolutions![0].toLowerCase());
    const ratio = model.ratios!.includes(p.ratio) && p.ratio !== 'Auto' ? p.ratio : undefined;
    const audio = s.customVideoAudio === true;
    const contents: Array<Record<string, unknown>> = [];
    const image = (type: string, url: string, index: number) => ({ type, url: url.replace(/^data:image\/[^;]+;base64,/, ''), ...(model.klingKind === 'omni' ? { id: `image_${index + 1}` } : {}) });
    const base = normalizeKlingOfficialBaseUrl(p.baseUrl);
    const mode = resolveKlingOfficialMode(p.modelId, s);
    const prefix = model.pathPrefix || '';
    let path = model.customProtocol!.path.slice(prefix.length);
    const settings: Record<string, unknown> = { resolution };
    const options = { watermark_info: { enabled: false } };

    if (model.multiShot && mode !== 'edit' && !videos.length && s.klingV3MultiShot && s.klingV3ShotType === 'customize') {
        const shots = s.klingV3MultiPrompt as Array<{ prompt: string; duration: string }> | undefined;
        if (!shots?.length || shots.length > 6 || shots.some(shot => !shot.prompt?.trim() || shot.prompt.length > 512 || !Number.isInteger(Number(shot.duration)) || Number(shot.duration) < 1)
            || shots.reduce((n, shot) => n + Number(shot.duration), 0) !== duration) throw new Error('自定义分镜需 1–6 段，每段至少 1 秒，时长总和须等于生成时长');
        prompt = shots.map((shot, i) => `shot ${i + 1}, ${shot.duration}, ${shot.prompt};`).join('\n');
    }
    if (!prompt.trim()) throw new Error('请输入提示词');
    const chars = [...prompt];
    const english = chars.filter(c => c.charCodeAt(0) < 128).length;
    if (v4 ? english / 26000 + (chars.length - english) / 11000 > 1 : chars.length > (model.modelName.startsWith('kling-3.') && model.klingKind !== 'motion' && !(model.modelName === 'kling-3.0-turbo' && (p.images.length || p.startFrame || p.endFrame)) ? 3072 : 2500)) {
        throw new Error('提示词超过该可灵官方模型的长度限制');
    }

    if (model.type === 'Image') {
        if (videos.length) throw new Error('可灵图像模型不支持参考视频');
        if (voices.length) throw new Error('可灵图像模型不支持音色参考');
        const omni = model.klingKind === 'imageOmni';
        if (model.modelName === 'kling-v2-1' && elements.length) throw new Error('Kling Image 2.1 不支持主体 ID，请使用 Image 3.0 或 Omni');
        if (p.images.length > (omni ? 10 : 1) || p.images.length + elements.length > 10) throw new Error(omni ? '参考图片与主体合计最多 10 个' : '该图像模型最多 1 张参考图，多图请使用 Image Omni');
        return { endpoint: `${base}${prefix}${path}`, useMultipart: false, payload: {
            model_name: model.modelName, prompt: prompt.replace(/@图片(\d+)|@image_(\d+)/g, (_, a, b) => `<<<image_${a || b}>>>`), resolution, n: 1,
            aspect_ratio: ratio || (omni ? 'auto' : '16:9'), watermark_info: { enabled: false },
            ...(elements.length ? { element_list: elements.map(element_id => ({ element_id })) } : {}),
            ...(omni ? { ...(p.images.length ? { image_list: p.images.map(url => ({ image: url.replace(/^data:image\/[^;]+;base64,/, '') })) } : {}),
                ...(model.modelName === 'kling-v3-omni' ? { result_type: 'single' } : {}) }
                : p.images.length ? { image: p.images[0].replace(/^data:image\/[^;]+;base64,/, ''), ...(model.modelName === 'kling-v2-1' ? { image_reference: 'subject' } : {}) } : {}),
        } };
    }

    const motion = model.klingKind === 'motion';
    if (!motion && !(mode === 'edit' && !v4) && !model.durations!.includes(`${duration}s`)) throw new Error(`该模型支持的时长：${model.durations!.join('、')}`);
    if (flash && p.endFrame) throw new Error('Kling 4.0 Flash 不支持尾帧');
    const fallbackImages = p.images.filter(url => url !== p.startFrame && url !== p.endFrame);
    const start = mode === 'frames' ? p.startFrame || fallbackImages[0] : undefined;
    const end = mode === 'frames' ? p.endFrame || fallbackImages[p.startFrame ? 0 : 1] : undefined;
    const allImages = mode === 'frames'
        ? [start, end].filter((v): v is string => !!v) : p.images;
    if (mode === 'frames' && !start && (!v4 || !end)) throw new Error('首尾帧模式需要首帧');
    if (mode === 'frames' && p.images.some(url => !allImages.includes(url))) throw new Error('首尾帧模式最多接收首帧和尾帧，请移除额外参考图');
    if (videos.some(url => !/^https?:\/\//i.test(url))) throw new Error('参考视频需要可访问的 HTTP 地址');
    if (voices.length && !(model.modelName === 'kling-4.0' || model.modelName === 'kling-2.6' && !motion)) throw new Error('该官渠模型不支持指定音色');
    if (voices.length > (v4 ? 3 : 2)) throw new Error('音色数量超过官方限制');
    const maxVideoDuration = motion ? s.characterOrientation === 'image' && !elements.length ? 10 : 30 : v4 ? flash ? 20 : 30 : 10;
    if (p.videoDurations?.some(d => !Number.isFinite(d) || d < 3 || d > maxVideoDuration)
        || v4 && (p.videoDurations || []).reduce((a, b) => a + b, 0) > maxVideoDuration) throw new Error(`参考视频时长须为 3–${maxVideoDuration} 秒，4.0 系列总时长也不能超过上限`);

    if (motion) {
        if (allImages.length !== 1 || videos.length !== 1) throw new Error('动作控制需要 1 张人物图和 1 段动作视频');
        if (elements.length > (model.modelName === 'kling-3.0' ? 1 : 0)) throw new Error('该动作控制模型的主体数量超过限制');
        contents.push(image('image', allImages[0], 0), { type: 'video', url: videos[0] });
        settings.character_orientation = elements.length ? 'video' : s.characterOrientation === 'image' ? 'image' : 'video';
        settings.audio = s.customVideoAudio === false ? 'off' : 'original';
    } else if (model.klingKind === 'omni') {
        if (allImages.length > (v4 ? 10 : videos.length ? 4 : 7) || videos.length > (v4 ? 5 : 1)) throw new Error('参考图片或视频数量超过该可灵官方模型的限制');
        if (elements.length > 7 || (v4 ? allImages.length + videos.length + elements.length + voices.length > 15 : allImages.length + elements.length > (videos.length ? 4 : 7))) throw new Error('参考素材与主体合计超过官方限制');
        if (mode === 'edit' && !videos.length) throw new Error('视频编辑需要连接源视频');
        if (!v4 && end && videos.length) throw new Error('该模型有参考视频时不支持尾帧');
        if (model.modelName === 'kling-o1' && end && elements.length) throw new Error('Kling O1 首尾帧不支持主体参考');
        if (!v4 && mode === 'frames' && elements.length > 3) throw new Error('首尾帧最多使用 3 个主体');
        const keyframes = mode === 'frames' || (mode === 't2v' && allImages.length === 1 && !videos.length && !elements.length);
        if (mode === 'frames' && videos.length) throw new Error('首尾帧模式不能同时输入参考视频，请切换参考生视频');
        if (keyframes) {
            contents.push(...allImages.map((url, i) => image(mode === 'frames' && url === end ? 'last_frame' : i === 0 ? 'first_frame' : 'last_frame', url, i)));
            if (v4 && !elements.length && !voices.length) path = `/image-to-video/${model.modelName}`;
        } else contents.push(...allImages.map((url, i) => image('refer_image', url, i)));
        contents.push(...videos.map((url, i) => ({ type: mode === 'edit' && i === 0 ? 'base_video' : 'feature_video', url, id: `video_${i + 1}` })));
        if (!allImages.length && !videos.length && !elements.length && !voices.length && v4) path = `/text-to-video/${model.modelName}`;
        if (!path.startsWith('/image-to-video/') && !(mode === 'edit' && !v4)) settings.aspect_ratio = ratio || (v4 && path.startsWith('/omni-video/') ? 'adaptive' : '16:9');
        if (!(mode === 'edit' && !v4)) settings.duration = duration;
        if (!v4) settings.audio = videos.length ? mode === 'edit' && s.klingVideoKeepSound !== 'no' ? 'original' : 'off' : model.nativeAudio && audio ? 'native' : 'off';
    } else {
        if (videos.length) throw new Error('该模型不支持参考视频，请选择 Omni 或动作控制');
        if (allImages.length > (mode === 'frames' ? 2 : 1)) throw new Error('常规图生视频只接收 1 张图；首尾帧请切换生成方式，多图参考请选择 Omni');
        if (elements.length && (model.modelName !== 'kling-3.0' || !allImages.length || elements.length > 3)) throw new Error('主体参考需要 Kling 3.0 图生视频，最多 3 个主体');
        path = `/${allImages.length ? 'image-to-video' : 'text-to-video'}/${model.modelName}`;
        contents.push(...allImages.map((url, i) => image(mode === 'frames' && url === end ? 'last_frame' : i === 0 ? 'first_frame' : 'last_frame', url, i)));
        if (!allImages.length) settings.aspect_ratio = ratio || '16:9';
        settings.duration = duration;
        if (model.nativeAudio) settings.audio = audio ? 'native' : 'off';
        if (voices.length && (!allImages.length || !audio)) throw new Error('指定音色需要图生视频并开启原生音频');
        if (model.modelName === 'kling-2.6' && (mode === 'frames' || audio)) settings.resolution = resolution = '1080p';
    }
    if (model.multiShot) settings.multi_shot = videos.length ? mode !== 'edit' : s.klingV3MultiShot !== false;
    contents.push(...elements.map((element_id, i) => ({ type: 'element', element_id, id: `element_${i + 1}` })),
        ...voices.map((voice_id, i) => ({ type: 'voice', voice_id, id: `voice_${i + 1}` })));
    prompt = prompt.replace(/<<<(image|video|element|voice)_(\d+)>>>/g, '@$1_$2')
        .replace(/@图片(\d+)/g, '@image_$1').replace(/@视频(\d+)/g, '@video_$1');
    return { endpoint: `${base}${prefix}${path}`, useMultipart: false, payload: {
        ...(path.startsWith('/text-to-video/') ? { prompt } : { contents: [{ type: 'prompt', text: prompt }, ...contents] }), settings, options,
    } };
}
