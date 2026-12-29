import { useEffect, useState } from 'react';
import { ArrowUp, Clock, FileText, Plus, SlidersHorizontal, Square, Upload } from 'lucide-react';
import { ScriptSkillPicker } from './ScriptSkillPicker';
import { ScriptChatModelBar } from './ScriptChatModelBar';
import type { ScriptWriterPanelProps } from '../../components/panels/ScriptWriterPanel';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = Pick<ScriptWriterPanelProps, 'isDark' | 'project' | 'chatModels' | 'scriptModel' | 'onSetOutline' | 'onImportTxt' | 'onSetScriptModel' | 'onSetScriptPromptCustom' | 'onSetScriptSkillId' | 'onSetEpisodeCount' | 'onSmartSplit' | 'onSmartSplitByDuration' | 'onAddEpisode' | 'onDirectEpisode' | 'onCancelGeneration' | 'splitProgress' | 'scriptEffort' | 'onSetScriptEffort' | 'scriptPlatformGroup' | 'onSetScriptPlatformGroup'> & { busy: boolean };

export function ScriptWriterComposer(p: Props) {
    useUiLanguage();
    const [mode, setMode] = useState<'episodes' | 'duration' | 'direct'>('episodes');
    const [total, setTotal] = useState(60);
    const [segment, setSegment] = useState(20);
    const [custom, setCustom] = useState(false);
    useEffect(() => {
        setMode(p.project.splitMode || 'episodes');
        setTotal(p.project.totalDurationSeconds || 60);
        setSegment(p.project.segmentDurationSeconds || 20);
    }, [p.project.id]);
    const submit = () => mode === 'direct' ? p.onDirectEpisode?.() : mode === 'episodes' ? p.onSmartSplit(p.project.episodeCount) : p.onSmartSplitByDuration(total, segment);
    return <div className="sw-composer-wrap">
        {p.splitProgress && <div className="sw-progress" role="status">{p.splitProgress}</div>}
        <div className="sw-composer">
            <textarea aria-label={tUi("故事大纲")} placeholder={tUi("写下故事大纲，或导入小说原文，让灵感成为剧本…")} value={p.project.outline} onChange={e => p.onSetOutline(e.target.value)} />
            {custom && <textarea className="sw-custom-prompt" aria-label={tUi("创作要求")} placeholder={tUi("创作要求：叙事节奏、风格、需要保留的设定…")} value={p.project.scriptPromptCustom || ''} onChange={e => p.onSetScriptPromptCustom?.(e.target.value)} />}
            <div className="sw-composer-bar">
                <button title={tUi("导入 TXT")} aria-label={tUi("导入 TXT")} onClick={p.onImportTxt} disabled={p.busy}><Upload size={16} /></button>
                <button title={tUi("手动新增一集")} aria-label={tUi("手动新增一集")} onClick={p.onAddEpisode} disabled={p.busy}><Plus size={17} /></button>
                <ScriptChatModelBar scopeId="script-writer" modelId={p.scriptModel} models={p.chatModels} isDark={p.isDark} disabled={p.busy} onModel={p.onSetScriptModel} effort={p.scriptEffort} onEffort={p.onSetScriptEffort} platformGroup={p.scriptPlatformGroup(p.scriptModel)} onPlatformGroup={group => p.onSetScriptPlatformGroup(p.scriptModel, group)} buttonTitle="选择剧本模型" />
                <button title={tUi("创作要求")} aria-label={tUi("创作要求")} aria-expanded={custom} onClick={() => setCustom(!custom)}><SlidersHorizontal size={15} /></button>
                <span className="sw-spacer" /><small>{p.project.outline.length.toLocaleString()}{tUi(" 字")}</small>
                <button className="sw-primary sw-submit" aria-label={p.busy ? tUi("停止生成") : mode === 'direct' ? tUi("保存为新的一集") : tUi("开始创作")} disabled={!p.busy && (!p.project.outline.trim() || (mode !== 'direct' && !p.chatModels.length) || (mode === 'duration' && (total <= 0 || segment <= 0)))} onClick={p.busy ? p.onCancelGeneration : submit}>
                    {p.busy ? <Square size={15} /> : <ArrowUp size={19} />}
                </button>
            </div>
        </div>
        <div className="sw-parameters">
            <div className="sw-mode" aria-label={tUi("拆分方式")}>
                {p.onDirectEpisode && <button aria-pressed={mode === 'direct'} disabled={p.busy} onClick={() => setMode('direct')}>{tUi("单集直通")}</button>}
                <button aria-pressed={mode === 'episodes'} onClick={() => setMode('episodes')}><FileText size={13} />{tUi("智能分集")}</button>
                <button aria-pressed={mode === 'duration'} onClick={() => setMode('duration')}><Clock size={13} />{tUi("大致时长")}</button>
            </div>
            {mode === 'episodes' ? <label>{tUi("集数")}<input aria-label={tUi("目标集数")} type="number" min={1} max={100} value={p.project.episodeCount} onChange={e => p.onSetEpisodeCount(Number(e.target.value) || 1)} /></label>
                : mode === 'direct' ? <small>{tUi("原文保存为新的一集，不拆分、不调用 AI")}</small> : <><label>{tUi("总时长")}<input aria-label={tUi("总时长（秒）")} type="number" min={1} value={total} onChange={e => setTotal(Math.max(0, Number(e.target.value)))} />{tUi("秒")}</label>
                    <label>{tUi("每段")}<input aria-label={tUi("每段时长（秒）")} type="number" min={5} max={600} value={segment} onChange={e => setSegment(Math.max(5, Math.min(600, Number(e.target.value) || 5)))} />{tUi("秒")}</label>
                    <small>{tUi("约 ")}{Math.ceil(total / segment)}{tUi(" 段")}</small></>}
            <span className="sw-spacer" />
            <ScriptSkillPicker isDark={p.isDark} value={p.project.scriptSkillId} onChange={id => p.onSetScriptSkillId?.(id)} disabled={p.busy} />
        </div>
    </div>;
}
