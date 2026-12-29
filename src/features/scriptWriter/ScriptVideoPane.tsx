import { useEffect, useMemo, useState } from 'react';
import { Clapperboard, Copy, Loader2, Send } from 'lucide-react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import '../../components/UI/modelMenuSwitcher.css';
import type { Episode, ScriptProject } from '../../hooks/useScriptWriter';
import type { ReasoningEffort } from '../../utils/reasoningEffort';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { ScriptChatModelBar } from './ScriptChatModelBar';
import {
    VIDEO_PROMPT_MODELS, VIDEO_RATIOS, clampVideoDuration, packSceneBeats,
    type StoryboardPicture, type VideoPromptModel, type VideoPromptRequest,
} from './scriptWriterVideoPrompt';

export function ScriptVideoPane({ project, selectedEpisodeId, onSelectEpisode, busy, isDark, chatModels, modelId, onModel, effort, onEffort, platformGroup, onPlatformGroup, onGenerate, onSend, readBoards }: {
    project: ScriptProject;
    selectedEpisodeId: string | null;
    onSelectEpisode: (id: string) => void;
    busy: boolean;
    isDark: boolean;
    chatModels: Array<{ id: string; modelName?: string; url?: string }>;
    modelId: string;
    onModel: (id: string) => void;
    effort: ReasoningEffort;
    onEffort: (effort: ReasoningEffort) => void;
    platformGroup: string;
    onPlatformGroup: (group: string) => void;
    onGenerate: (episodeId: string, request: VideoPromptRequest) => void;
    onSend: (episode: Episode) => void;
    readBoards?: (episodeId: string) => StoryboardPicture[];
}) {
    useUiLanguage();
    const episodes = project.episodes.filter(episode => episode.scenes?.length);
    const episode = episodes.find(item => item.id === selectedEpisodeId) || episodes[0];
    const [model, setModel] = useState<VideoPromptModel>(episode?.videoPrompt?.model || 'sd2.5');
    const [duration, setDuration] = useState(episode?.videoPrompt?.durationSeconds || 10);
    const [ratio, setRatio] = useState(episode?.videoPrompt?.ratio || '16:9');
    const [copied, setCopied] = useState('');
    const [menu, setMenu] = useState<NodeDropdownActive>(null);
    useEffect(() => {
        const saved = episode?.videoPrompt;
        setModel(saved?.model || 'sd2.5');
        setDuration(saved?.durationSeconds || 10);
        setRatio(saved?.ratio || '16:9');
    }, [episode?.id]);
    const spec = VIDEO_PROMPT_MODELS[model];
    const seconds = clampVideoDuration(model, duration);
    const pictures = episode ? (readBoards?.(episode.id) || []) : [];
    const preview = useMemo(() => {
        if (!episode?.scenes?.length || !episode.videoPrompt?.beats?.length) return null;
        return packSceneBeats(episode, model, seconds, episode.videoPrompt.beats, project.extraction);
    }, [episode, model, seconds, project.extraction]);
    const saved = episode?.videoPrompt;
    const copy = (id: string, text: string) => {
        void navigator.clipboard?.writeText(text).then(() => {
            setCopied(id);
            window.setTimeout(() => setCopied(current => current === id ? '' : current), 1200);
        });
    };
    if (!episode) {
        return <div className="sw-stage-empty"><Clapperboard size={36} /><h2>{tUi("分镜图完成后写视频")}</h2><p>{tUi("先在分镜图里整理每一场的画面。回到这里选择 SD 2.5、SD 2.0 或 H3，再按剧本和分镜图写提示词。")}</p></div>;
    }
    return <div className="p-2 space-y-4">
        <div className="sw-results-heading"><div><h2><span className="sw-episode-number">EP {String(episode.index).padStart(2, '0')}</span> {episode.title}</h2><p>{tUi("先核对剧本和已经出的分镜图。秒数是单条上限，生成时模型会按画面、道具和节奏估每场时长，再把上下场接好。")}</p></div></div>
        <div className="sw-video-bar">
            {episodes.length > 1 && <NodeParamDropdown scopeId="script-video" dropdownType="episode" ariaLabel={tUi("选择集数")} value={episode.id} options={episodes.map(item => ({ value: item.id, label: tUi("第 {0} 集 {1}", item.index, item.title) }))} onSelect={onSelectEpisode} isDark={isDark} activeDropdown={menu} setActiveDropdown={setMenu} translateLabels={false} menuPlacement="auto" trackAnchorAnimation={false} maxMenuHeight={320} className="sw-video-picker-wrap sw-video-episode-picker" buttonClassName="sw-video-picker" />}
            <div className="sw-video-models" role="group" aria-label={tUi("视频模型")}>
                {(Object.keys(VIDEO_PROMPT_MODELS) as VideoPromptModel[]).map(id => <button key={id} type="button" aria-pressed={model === id} onClick={() => { setModel(id); setDuration(current => clampVideoDuration(id, current)); }}>{VIDEO_PROMPT_MODELS[id].label}</button>)}
            </div>
            <NodeParamDropdown scopeId="script-video" dropdownType="duration" ariaLabel={tUi("视频时长")} translateLabels={false}
                value={String(seconds)} options={Array.from({ length: spec.max - spec.min + 1 }, (_, index) => spec.min + index).map(item => ({ value: String(item), label: `上限 ${item}s` }))}
                isDark={isDark} activeDropdown={menu} setActiveDropdown={setMenu} onSelect={value => setDuration(Number(value))}
                menuPlacement="below" trackAnchorAnimation={false} menuClassName="model-source-popover" maxMenuHeight={320}
                className="sw-video-picker-wrap" buttonClassName="sw-video-picker" />
            <NodeParamDropdown scopeId="script-video" dropdownType="ratio" ariaLabel={tUi("视频比例")} translateLabels={false}
                value={ratio} options={VIDEO_RATIOS.map(item => ({ value: item, label: item }))}
                isDark={isDark} activeDropdown={menu} setActiveDropdown={setMenu} onSelect={setRatio}
                menuPlacement="below" trackAnchorAnimation={false} menuClassName="model-source-popover"
                className="sw-video-picker-wrap" buttonClassName="sw-video-picker" />
            <button className="sw-primary" disabled={busy} onClick={() => onGenerate(episode.id, { model, durationSeconds: seconds, ratio })}>{busy ? <Loader2 size={14} className="animate-spin" /> : null}{busy ? tUi("正在对照剧本…") : tUi("生成视频提示词")}</button>
            <ScriptChatModelBar scopeId="script-video-llm" modelId={modelId} models={chatModels} isDark={isDark} disabled={busy} onModel={onModel} effort={effort} onEffort={onEffort} platformGroup={platformGroup} onPlatformGroup={onPlatformGroup} buttonTitle="选择写提示词的模型" menuPlacement="below" />
        </div>
        <p className="sw-video-note">{model === 'sd2.5' ? tUi("SD 2.5 单条最长 30 秒，同一动作的连续场可以接在一条里。") : model === 'sd2.0' ? tUi("SD 2.0 单条最长 15 秒，一场一条，不能跨场。") : tUi("H3 单条最长 30 秒。一张分镜图作为首帧，多张作为参考。")}{pictures.length ? tUi("已关联 {0} 张成图，生成时会把画面交给模型看。", pictures.length) : tUi("画布上还没有这集的成图，会先按剧本估；出图后再生成就能看到画面。")}{tUi("写好后停在这里，需要时再手动发送到画布。")}</p>
        {(episode.expandedScript?.trim() || episode.content.trim()) && <section className="sw-video-block"><header><strong>{tUi("剧本")}</strong></header><pre className="sw-video-script">{episode.expandedScript?.trim() || episode.content.trim()}</pre></section>}
        {!preview && !!episode.scenes?.length && <h3 className="sw-video-clip-title">{tUi("时长等模型看过画面和剧本后再定")}</h3>}
        <div className={`sw-video-clips${preview ? ' has-titles' : ''}`}>
            {preview ? preview.flatMap(clip => clip.frames.map((frame, index) => <div key={`${clip.index}-${frame.sceneNumber}`} className="sw-video-clip">
                {index === 0 ? <h3 className="sw-video-clip-title">{clip.heading}</h3> : <p className="sw-video-clip-title" aria-hidden="true">&nbsp;</p>}
                <article className="sw-board-card">
                    {pictures.find(item => item.sceneNumber === frame.sceneNumber) ? <img src={pictures.find(item => item.sceneNumber === frame.sceneNumber)?.thumbUrl} alt="" /> : <span className="sw-board-missing">{tUi("还没有成图")}</span>}
                    <div className="sw-board-head"><span>S{frame.sceneNumber}</span><strong>{frame.location}</strong><em>{clip.shotDurations[index]}s</em></div>
                    <div className="sw-board-tags"><span>{model === 'h3' ? frame.h3Tag : frame.imageTag}</span>{frame.lock && <span>{frame.lock}</span>}</div>
                    <p>{frame.content}</p>
                </article>
            </div>)) : episode.scenes?.map(scene => <article key={scene.sceneNumber} className="sw-board-card">{pictures.find(item => item.sceneNumber === scene.sceneNumber) ? <img src={pictures.find(item => item.sceneNumber === scene.sceneNumber)?.thumbUrl} alt="" /> : <span className="sw-board-missing">{tUi("还没有成图")}</span>}<div className="sw-board-head"><span>S{scene.sceneNumber}</span><strong>{scene.location || tUi("未命名场次")}</strong></div><p>{scene.content}</p></article>)}
        </div>
        {saved && <div className="sw-video-result">
            {saved.rhythm && <div className="sw-video-block"><header><strong>{tUi("节奏")}</strong><small>{tUi("单条上限 {0}s", saved.durationSeconds)}</small></header><pre>{saved.rhythm}</pre></div>}
            <div className="sw-video-block"><header><strong>{tUi("审阅")}</strong><small>{VIDEO_PROMPT_MODELS[saved.model].label} · {saved.clips.map(clip => `${clip.durationSeconds}s`).join(' + ')} · {saved.ratio}</small></header><pre>{saved.review}</pre></div>
            {saved.clips.map(clip => <div key={clip.title} className="sw-video-block"><header><strong>{clip.title}</strong><button type="button" onClick={() => copy(clip.title, clip.prompt)}><Copy size={13} />{copied === clip.title ? tUi("已复制") : tUi("复制")}</button></header><pre>{clip.prompt}</pre></div>)}
            <div className="sw-video-block"><header><strong>{tUi("背景音乐")}</strong><button type="button" onClick={() => copy('music', saved.musicPrompt)}><Copy size={13} />{copied === 'music' ? tUi("已复制") : tUi("复制")}</button></header><pre>{saved.musicPrompt}</pre></div>
            <button className="sw-secondary" disabled={busy} onClick={() => onSend(episode)}><Send size={14} />{tUi("发送视频提示词")}</button>
        </div>}
    </div>;
}
