import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, FileText, MessageCircle, Palette, Square } from 'lucide-react';
import { ScriptChatModelBar } from './ScriptChatModelBar';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import type { ScriptWriterPanelProps } from '../../components/panels/ScriptWriterPanel';
import { episodeSource } from './scriptWriterWorkflow';
import type { scriptExtractionContext } from './scriptWriterExtraction';
import { ScriptSkillPicker } from './ScriptSkillPicker';
import { ScriptStylePicker } from './ScriptStylePicker';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Shared = Pick<ScriptWriterPanelProps, 'isDark' | 'chatModels' | 'scriptModel' | 'onCancelGeneration' | 'scriptEffort' | 'onSetScriptEffort' | 'scriptPlatformGroup' | 'onSetScriptPlatformGroup'> & {
    style: string; onStyle: (id: string) => void; styles: NonNullable<ScriptWriterPanelProps['allStyles']>;
    onStyleAssistant: () => void; onManageStyles: () => void; busy: boolean;
};

function StyleActions(p: Pick<Shared, 'onStyleAssistant' | 'onManageStyles'>) {
    useUiLanguage();
    return <><button aria-label={tUi("AI 风格助手")} title={tUi("AI 风格助手")} onClick={p.onStyleAssistant}><MessageCircle size={15} /></button>
        <button aria-label={tUi("管理风格标签")} title={tUi("管理风格标签")} onClick={p.onManageStyles}><Palette size={15} /></button></>;
}

export function ScriptShotControls(p: Shared & Pick<ScriptWriterPanelProps, 'onSetScriptModel' | 'onUpdateEpisode' | 'onGenerateEpisode'> & {
    episodes: ScriptWriterPanelProps['project']['episodes']; selectedId?: string; onSelect: (id: string) => void; onWrite: () => void;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const anchor = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const episode = p.episodes.find(ep => ep.id === p.selectedId);
    useEffect(() => {
        if (!open) return;
        const outside = (e: MouseEvent) => { if (!anchor.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) setOpen(false); };
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); anchor.current?.focus(); } };
        document.addEventListener('mousedown', outside); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
    }, [open]);
    return <div className="sw-composer-wrap" aria-label={tUi("镜头创作栏")}>
        <div className="sw-composer">
            <textarea aria-label={tUi("分集内容")} placeholder={tUi("选择一集，编辑故事内容，再生成本集场次…")} value={episode ? episodeSource(episode) : ''} readOnly={!episode || p.busy} onChange={e => episode && p.onUpdateEpisode(episode.id, { [episode.content || !episode.outline ? 'content' : 'outline']: e.target.value })} />
            <div className="sw-composer-bar">
                <button aria-label={tUi("前往剧本创作")} title={tUi("前往剧本创作")} onClick={p.onWrite}><FileText size={16} /></button>
                <ScriptChatModelBar scopeId="script-shots" modelId={p.scriptModel} models={p.chatModels} isDark={p.isDark} disabled={p.busy} onModel={p.onSetScriptModel} effort={p.scriptEffort} onEffort={p.onSetScriptEffort} platformGroup={p.scriptPlatformGroup(p.scriptModel)} onPlatformGroup={group => p.onSetScriptPlatformGroup(p.scriptModel, group)} buttonTitle="选择镜头模型" />
                <StyleActions {...p} /><span className="sw-spacer" /><small>{episode ? tUi("{0} 字", episodeSource(episode).length.toLocaleString()) : tUi("先在剧本页创建分集")}</small>
                <button className="sw-primary sw-submit" aria-label={p.busy ? tUi("停止生成") : episode ? tUi("生成本集场次") : tUi("前往剧本创作")} title={p.busy ? tUi("停止生成") : episode ? tUi("生成本集场次") : tUi("前往剧本创作")} disabled={!p.busy && !!episode && (!episodeSource(episode) || !p.chatModels.length)} onClick={p.busy ? p.onCancelGeneration : episode ? () => p.onGenerateEpisode(episode.id) : p.onWrite}>{p.busy ? <Square size={15} /> : <ArrowUp size={19} />}</button>
            </div>
        </div>
        <div className="sw-parameters">
            <button ref={anchor} className="sw-episode-select" aria-label={tUi("选择分集")} aria-expanded={open} onClick={() => setOpen(!open)} disabled={!p.episodes.length}><FileText size={13} /><span>{episode ? `EP ${String(episode.index).padStart(2, '0')} · ${episode.title}` : tUi("暂无分集")}</span><ChevronDown size={13} /></button>
            <span className="sw-parameter-note">{episode?.scenes?.length ? tUi("{0} 个场次", episode.scenes.length) : tUi("待生成分镜")}</span>
            <span className="sw-spacer" /><ScriptStylePicker isDark={p.isDark} label={tUi("选择视觉风格")} value={p.style} onChange={p.onStyle} styles={p.styles} disabled={p.busy} />
        </div>
        <FloatingPortalMenu open={open} anchorRef={anchor} isDark={p.isDark} placement="above" minWidth={300} className={`sw-style-menu${p.isDark ? '' : ' is-light'}`} unstyled><nav ref={menu} className="sw-episode-menu" aria-label={tUi("镜头分集")}>{p.episodes.map(ep => <button key={ep.id} aria-current={p.selectedId === ep.id ? 'true' : undefined} onClick={() => { p.onSelect(ep.id); setOpen(false); anchor.current?.focus(); }}><span className="sw-episode-number">{String(ep.index).padStart(2, '0')}</span><span><strong>{ep.title}</strong><small>{ep.scenes?.length ? tUi("{0} 个场次 · 可编辑", ep.scenes.length) : tUi("待生成分镜")}</small></span>{ep.id === p.selectedId && <Check size={14} />}</button>)}</nav></FloatingPortalMenu>
    </div>;
}

export function ScriptExtractionControls(p: Shared & Pick<ScriptWriterPanelProps, 'extractionModelId' | 'onSetExtractionModelId' | 'extractionSkillId' | 'onSetExtractionSkillId' | 'onExtract' | 'onExtractManual' | 'extractProgress'> & {
    context: ReturnType<typeof scriptExtractionContext>; hasSettings: boolean; stale: boolean; onWrite: () => void;
}) {
    useUiLanguage();
    const log = useRef<HTMLDivElement>(null);
    const [name, setName] = useState('');
    const [kind, setKind] = useState<'all' | 'character' | 'scene' | 'prop'>('all');
    const all = kind === 'all';
    const submit = () => all ? p.onExtract?.(p.style) : p.onExtractManual?.(p.style, kind, name.trim());
    const action = p.hasSettings ? '更新设定' : '分析剧本';
    useEffect(() => { const node = log.current; if (node) node.scrollTop = node.scrollHeight; }, [p.extractProgress]);
    return <div className="sw-composer-wrap" aria-label={tUi("设定创作栏")}>
        {p.extractProgress && <div ref={log} className="sw-progress sw-think" role="status">{p.extractProgress}</div>}
        <div className="sw-composer">
            <div className="sw-extraction-context">
                <strong>{p.context.episodeCount ? tUi('已关联 {0} 集剧本', p.context.episodeCount) : p.context.sources.length ? tUi('已关联故事大纲') : tUi('还没有可分析的剧本')}</strong>
                <span>{p.stale ? tUi('剧本已修改，点击「更新设定」同步分析') : p.hasSettings ? tUi('自动读取当前正文和场次，无需重复粘贴') : p.context.sources.length ? tUi('分析角色、场景、道具，并关联原文出处') : tUi('先到剧本页写入正文或大纲，再来分析设定')}</span>
                {p.context.batches.length > 1 && <small>{tUi('内容较长，将分 {0} 段分析并合并结果', p.context.batches.length)}</small>}
            </div>
            {!all && <textarea className="sw-custom-prompt" aria-label={tUi('指定提取名称')} placeholder={tUi('输入剧本中需要补充分析的{0}名称…', kind === 'character' ? '角色' : kind === 'scene' ? '场景' : '道具')} value={name} onChange={e => setName(e.target.value)} readOnly={p.busy} />}
            <div className="sw-composer-bar">
                <button aria-label={tUi('查看关联剧本')} title={tUi('查看关联剧本')} onClick={p.onWrite}><FileText size={16} /></button>
                <ScriptChatModelBar scopeId="script-extraction" modelId={p.extractionModelId || p.scriptModel} models={p.chatModels} isDark={p.isDark} disabled={p.busy} onModel={id => p.onSetExtractionModelId?.(id)} effort={p.scriptEffort} onEffort={p.onSetScriptEffort} platformGroup={p.scriptPlatformGroup(p.extractionModelId || p.scriptModel)} onPlatformGroup={group => p.onSetScriptPlatformGroup(p.extractionModelId || p.scriptModel, group)} buttonTitle="选择提取模型" />
                <StyleActions {...p} /><span className="sw-spacer" /><small>{tUi('{0} 字', p.context.characters.toLocaleString())}</small>
                <button className="sw-primary sw-extraction-submit" disabled={!p.busy && (!p.context.sources.length || !p.chatModels.length || (!all && !name.trim()))} onClick={p.busy ? p.onCancelGeneration : submit}>{p.busy ? <><Square size={15} />{tUi('停止分析')}</> : <>{tUi(all ? action : '补充提取')}<ArrowUp size={16} /></>}</button>
            </div>
        </div>
        <div className="sw-parameters">
            <div className="sw-mode" aria-label={tUi("提取类型")}>{([['all', '全部设定'], ['character', '角色'], ['scene', '场景'], ['prop', '道具']] as const).filter(([value]) => value === 'all' || p.onExtractManual).map(([value, label]) => <button key={value} aria-pressed={kind === value} disabled={p.busy} onClick={() => setKind(value)}>{label}</button>)}</div>
            <ScriptStylePicker isDark={p.isDark} label={tUi("选择视觉风格")} value={p.style} onChange={p.onStyle} styles={p.styles} disabled={p.busy} />
            <span className="sw-spacer" /><ScriptSkillPicker isDark={p.isDark} value={p.extractionSkillId} onChange={id => p.onSetExtractionSkillId?.(id)} disabled={p.busy} />
        </div>
    </div>;
}
