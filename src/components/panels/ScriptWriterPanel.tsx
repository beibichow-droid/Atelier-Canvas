import type { ScriptRevision } from '../../features/scriptWriter/scriptWriterRevisions';
/**
 * 工具箱剧本工作区：历史、内容编辑和大纲输入各自独立。
 */

import React, { memo, useState, useRef, useCallback, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import {
    X, FileText, Camera, Settings, Plus, Sparkles,
    Loader2, BookOpen, Trash2,
    Play, ChevronDown, Clock,
    LayoutGrid, Wand2, User, MapPin, Package, Send, Clapperboard,
    Palette, MessageCircle, Pencil, Check, Maximize2, Library, Copy,
    ArrowLeft, ArrowUp, ArrowDown, History,
} from 'lucide-react';
import type { Episode, ScriptProject, ScriptProjectMeta, ExtractedCharacter, ExtractedScene, ExtractedProp, CustomStyleTag, SceneShot, ConceptGridSize } from '../../hooks/useScriptWriter';
import { BUILT_IN_STYLES } from '../../hooks/useScriptWriter';

import { ScriptShotControls, ScriptExtractionControls } from '../../features/scriptWriter/ScriptWriterControls';
import { ScriptWriterComposer } from '../../features/scriptWriter/ScriptWriterComposer';
import { ScriptWriterHistory } from '../../features/scriptWriter/ScriptWriterHistory';
import { ScriptEpisodeEditor, ScriptShotTable } from '../../features/scriptWriter/ScriptEpisodeEditor';
import type { EpisodeTask } from '../../features/scriptWriter/scriptWriterWorkflow';
import { scriptExtractionContext, type SettingSource } from '../../features/scriptWriter/scriptWriterExtraction';
import { bindStoryboard, storyboardImagePrompt } from '../../features/scriptWriter/scriptWriterTransfer';
import { ScriptVideoPane } from '../../features/scriptWriter/ScriptVideoPane';
import type { StoryboardPicture, VideoPromptRequest } from '../../features/scriptWriter/scriptWriterVideoPrompt';
import '../../features/scriptWriter/scriptWriter.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { ReasoningEffort } from '../../utils/reasoningEffort';


// ---------- 子 Tab 类型 ----------
type PanelTab = 'script' | 'shots' | 'settings' | 'boards' | 'video';

// ---------- Props ----------
export interface ScriptWriterPanelProps {
    onChooseOutputs: () => void;
    onOpenRevision: (revision: ScriptRevision) => void;
    isOpen: boolean;
    isDark: boolean;
    project: ScriptProject;
    projectMetas: ScriptProjectMeta[];
    currentProjectId: string;
    selectedEpisodeId: string | null;
    isSplitting: boolean;
    isGeneratingEpisode: string | null;
    splitProgress: string;
    scriptModel: string;
    chatModels: Array<{ id: string; provider?: string; modelName?: string }>;

    onClose: () => void;
    onSetOutline: (text: string) => void;
    onSetEpisodeCount: (count: number) => void;
    onSetProjectName: (name: string) => void;
    onImportTxt: () => void;
    onSmartSplit: (count?: number) => void;
    onSmartSplitByDuration: (totalSeconds: number, segmentSeconds: number) => void;
    onAddEpisode: () => void;
    onRemoveEpisode: (id: string) => void;
    onUpdateEpisode: (id: string, updates: Partial<Episode>) => void;
    onSelectEpisode: (id: string | null) => void;
    onGenerateEpisode: (id: string) => void;
    onGenerateStory?: (id: string) => void;
    onGenerateShots?: (id: string, count: number, append: boolean, style?: string) => void;
    onSendShots?: (episode: Episode) => void;
    onMoveEpisode?: (id: string, direction: -1 | 1) => void;
    onDirectEpisode?: () => void;
    episodeTask?: EpisodeTask | null;
    generationProgress?: string;
    generationThought?: string;
    onCancelGeneration: () => void;
    onSetScriptModel: (id: string) => void;
    scriptEffort: ReasoningEffort;
    onSetScriptEffort: (effort: ReasoningEffort) => void;
    scriptPlatformGroup: (modelId: string) => string;
    onSetScriptPlatformGroup: (modelId: string, group: string) => void;
    /** 自定义剧本风格/体裁 prompt，会注入到智能分集、大致时长、生成完整剧本，例如治愈系慢节奏、不要悬疑 */
    onSetScriptPromptCustom?: (text: string) => void;
    /** 选择 Skill 库提示词（skill:xxx 或 agent:xxx），选中时以 Skill 提示词替代默认分集逻辑 */
    onSetScriptSkillId?: (id: string | null) => void;
    onNewProject: () => void;
    onSwitchProject: (id: string) => void;
    onDeleteProject: (id: string) => void;
    onSendEpisodes?: (episodes: Episode[]) => void;
    onExtract?: (artStyleId?: string) => void;
    /** 手动指定提取：请提取「xxx」这个角色/场景/道具 */
    onExtractManual?: (artStyleId: string | undefined, type: 'character' | 'scene' | 'prop', targetName: string) => void;
    isExtracting?: boolean;
    extractProgress?: string;
    onSendItem?: (item: ExtractedCharacter | ExtractedScene | ExtractedProp, type: 'character' | 'scene' | 'prop') => void;
    // 场次概念图
    onGenerateSceneConcept?: (episodeId: string, sceneNumber: number, artStyleId?: string, gridSize?: ConceptGridSize) => void;
    isGeneratingConcept?: string | null; // "episodeId__sceneNumber__gridSize"
    onSendScene?: (episodeId: string, scene: SceneShot, gridSize?: 4 | 6 | 9 | 25) => void;
    onComposeStoryboards?: (episode: Episode) => void;
    onGenerateVideoPrompt?: (episodeId: string, request: VideoPromptRequest) => void | Promise<void>;
    videoPromptModelId?: string;
    onSetVideoPromptModelId?: (id: string) => void;
    onSendVideo?: (episode: Episode) => void;
    readBoards?: (episodeId: string) => StoryboardPicture[];
    onSendShot?: (episodeId: string, sceneNumber: number, shotText: string) => void;
    // 风格管理
    allStyles?: CustomStyleTag[];
    customStyles?: CustomStyleTag[];
    onAddCustomStyle?: (label: string, prompt: string) => CustomStyleTag;
    onRemoveCustomStyle?: (id: string) => void;
    onUpdateCustomStyle?: (id: string, label: string, prompt: string) => void;
    onGenerateStyleWithAI?: (message: string) => Promise<{ label: string; prompt: string } | null>;
    isGeneratingStyle?: boolean;
    // 提取专用模型 & Skill 身份
    extractionModelId?: string;
    onSetExtractionModelId?: (id: string) => void;
    extractionSkillId?: string;
    onSetExtractionSkillId?: (id: string | null) => void;
}

// ---------- 组件 ----------

const ScriptWriterPanelComponent: React.FC<ScriptWriterPanelProps> = ({
    isOpen,
    isDark,
    project,
    projectMetas,
    currentProjectId,
    selectedEpisodeId,
    isSplitting,
    isGeneratingEpisode,
    splitProgress,
    scriptModel,
    chatModels,
    onClose,
    onChooseOutputs,
    onOpenRevision,
    onSetOutline,
    onSetEpisodeCount,
    onSetProjectName,
    onImportTxt,
    onSmartSplit,
    onSmartSplitByDuration,
    onAddEpisode,
    onRemoveEpisode,
    onUpdateEpisode,
    onSelectEpisode,
    onGenerateEpisode,
    onGenerateStory,
    onGenerateShots,
    onSendShots,
    onMoveEpisode,
    onDirectEpisode,
    episodeTask,
    generationProgress,
    generationThought,
    onCancelGeneration,
    onSetScriptModel,
    scriptEffort,
    onSetScriptEffort,
    scriptPlatformGroup,
    onSetScriptPlatformGroup,
    onSetScriptPromptCustom,
    onSetScriptSkillId,
    onNewProject,
    onSwitchProject,
    onDeleteProject,
    onSendEpisodes,
    onExtract,
    onExtractManual,
    isExtracting,
    extractProgress,
    onSendItem,
    onGenerateSceneConcept,
    isGeneratingConcept,
    onSendScene,
    onComposeStoryboards,
    onGenerateVideoPrompt,
    videoPromptModelId,
    onSetVideoPromptModelId,
    onSendVideo,
    readBoards,
    onSendShot,
    allStyles = [],
    customStyles = [],
    onAddCustomStyle,
    onRemoveCustomStyle,
    onUpdateCustomStyle,
    onGenerateStyleWithAI,
    isGeneratingStyle,
    extractionModelId,
    onSetExtractionModelId,
    extractionSkillId,
    onSetExtractionSkillId,
}) => {
    useUiLanguage();
    const [showHistory, setShowHistory] = useState(false);
    const [activeTab, setActiveTab] = useState<PanelTab>('script');
    const [settingFilter, setSettingFilter] = useState<'all' | 'characters' | 'scenes' | 'props'>('all');
    const longEps = project.episodes.filter(ep => !ep.segmentDetail);
    const focusedEpisode = longEps.find(ep => ep.id === selectedEpisodeId) || longEps[0];
    const busy = isSplitting || Boolean(isGeneratingEpisode) || Boolean(isExtracting) || Boolean(isGeneratingConcept);
    const extractionContext = useMemo(() => scriptExtractionContext(project), [project.episodes, project.outline]);
    const hasSettings = Object.values(project.extraction || {}).some(items => items.length > 0);
    const settingsStale = Boolean(project.extractionSourceFingerprint && project.extractionSourceFingerprint !== extractionContext.fingerprint);
    const [expandedEpisodeId, setExpandedEpisodeId] = useState<string | null>(null);
    const [copiedEpisodeId, setCopiedEpisodeId] = useState<string | null>(null);
    const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
    const titleInputRef = useRef<HTMLInputElement>(null);

    // 展开的提取卡片 ID
    const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
    // 侧边栏单个场次折叠/展开
    const [expandedSceneKey, setExpandedSceneKey] = useState<string | null>(null);
    // 艺术风格选择
    const [selectedArtStyle, setSelectedArtStyle] = useState<string>(project.extractionArtStyle || 'auto');
    // 当切换项目时同步风格选择
    useEffect(() => {
        setSelectedArtStyle(project.extractionArtStyle || 'auto');
    }, [project.id]);

    // 生成完成后自动切换到镜头 Tab（监测 isGeneratingEpisode 从有值变为 null）
    const prevGeneratingRef = useRef<{ id: string; task?: EpisodeTask | null; script?: string } | null>(null);
    useEffect(() => {
        // 当从生成中 → 生成完毕
        if (prevGeneratingRef.current && !isGeneratingEpisode) {
            const finishedEpId = prevGeneratingRef.current.id;
            const finishedEp = project.episodes.find(e => e.id === finishedEpId);
            // 如果是长剧分集且已有扩写内容，自动跳转镜头 Tab 并展开该集
            if (finishedEp && !finishedEp.segmentDetail && finishedEp.expandedScript && prevGeneratingRef.current.task !== 'story' && finishedEp.expandedScript !== prevGeneratingRef.current.script) {
                setActiveTab('shots');
                setExpandedEpisodeId(finishedEpId);
                onSelectEpisode(finishedEpId);
            }
        }
        if (!isGeneratingEpisode) prevGeneratingRef.current = null;
        else if (prevGeneratingRef.current?.id !== isGeneratingEpisode) prevGeneratingRef.current = { id: isGeneratingEpisode, task: episodeTask, script: project.episodes.find(ep => ep.id === isGeneratingEpisode)?.expandedScript };
    }, [isGeneratingEpisode, episodeTask, project.episodes, onSelectEpisode]);

    // 风格管理弹窗状态
    const [showStyleManager, setShowStyleManager] = useState(false);
    // AI 风格对话
    const [showAIStyleChat, setShowAIStyleChat] = useState(false);
    const [aiStyleInput, setAiStyleInput] = useState('');
    const [aiStyleResult, setAiStyleResult] = useState<{ label: string; prompt: string } | null>(null);
    // 编辑中的自定义风格
    const [editingStyleId, setEditingStyleId] = useState<string | null>(null);
    const [editLabel, setEditLabel] = useState('');
    const [editPrompt, setEditPrompt] = useState('');
    // 新增自定义风格
    const [newStyleLabel, setNewStyleLabel] = useState('');
    const [newStylePrompt, setNewStylePrompt] = useState('');

    // 镜头 Tab 的风格相关状态
    const [shotArtStyle, setShotArtStyle] = useState('auto');
    const [shotShowAIStyleChat, setShotShowAIStyleChat] = useState(false);
    const [shotShowStyleManager, setShotShowStyleManager] = useState(false);
    const [shotAiStyleInput, setShotAiStyleInput] = useState('');
    const [shotAiStyleResult, setShotAiStyleResult] = useState<{ label: string; prompt: string } | null>(null);
    const [shotEditingStyleId, setShotEditingStyleId] = useState<string | null>(null);
    const [shotEditLabel, setShotEditLabel] = useState('');
    const [shotEditPrompt, setShotEditPrompt] = useState('');
    const [shotNewStyleLabel, setShotNewStyleLabel] = useState('');
    const [shotNewStylePrompt, setShotNewStylePrompt] = useState('');

    // 展开编辑的模态框
    const [expandedModal, setExpandedModal] = useState<{ type: 'shots' | 'script' | 'settings'; episodeId?: string } | null>(null);

    useEffect(() => {
        if (!isOpen) {
            setExpandedModal(null); setShowStyleManager(false); setShowAIStyleChat(false);
            setShotShowAIStyleChat(false); setShotShowStyleManager(false);
        }
    }, [isOpen]);
    useEffect(() => { setExpandedModal(null); setExpandedEpisodeId(null); }, [project.id]);
    useEffect(() => {
        if (!expandedModal) return;
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpandedModal(null); };
        document.addEventListener('keydown', escape);
        return () => document.removeEventListener('keydown', escape);
    }, [expandedModal]);

    // 场次编辑辅助函数
    const handleUpdateScene = useCallback((episodeId: string, sceneNumber: number, updates: Partial<SceneShot>) => {
        const ep = project.episodes.find(e => e.id === episodeId);
        if (!ep?.scenes) return;
        const newScenes = ep.scenes.map(s => s.sceneNumber === sceneNumber ? { ...s, ...updates } : s);
        onUpdateEpisode(episodeId, { scenes: newScenes });
    }, [project.episodes, onUpdateEpisode]);

    // Tab 配置
    const tabs: { key: PanelTab; icon: React.ReactNode; label: string }[] = [
        { key: 'script', icon: <FileText size={14} />, label: '剧本' },
        { key: 'settings', icon: <Settings size={14} />, label: '设定' },
        { key: 'shots', icon: <Camera size={14} />, label: '镜头' },
        { key: 'boards', icon: <LayoutGrid size={14} />, label: '分镜图' },
        { key: 'video', icon: <Clapperboard size={14} />, label: '视频生成' },
    ];

    // 双击编辑集标题
    const handleEpisodeTitleDoubleClick = useCallback((episodeId: string) => {
        setEditingTitleId(episodeId);
        setTimeout(() => titleInputRef.current?.focus(), 50);
    }, []);

    const handleTitleBlur = useCallback((episodeId: string, newTitle: string) => {
        if (newTitle.trim()) {
            onUpdateEpisode(episodeId, { title: newTitle.trim() });
        }
        setEditingTitleId(null);
    }, [onUpdateEpisode]);

    const buildEpisodeCopyText = useCallback((ep: Episode): string => {
        const lines: string[] = [
            `Ep${ep.index} ${ep.title}`,
            ''
        ];
        if (ep.durationSeconds) lines.push(`时长: ${ep.durationSeconds}秒`, '');
        if (ep.emotionKeywords?.length) lines.push(`情绪关键词: ${ep.emotionKeywords.join(' / ')}`, '');

        if (ep.segmentDetail) {
            lines.push(
                '1. 主题',
                ep.segmentDetail.subject || '（无）',
                '',
                '2. 环境',
                ep.segmentDetail.setting || '（无）',
                '',
                '3. 动作与时间线'
            );
            if (ep.segmentDetail.timeline?.length) {
                ep.segmentDetail.timeline.forEach(t => lines.push(`${t.timeRange} ${t.description}`));
            } else {
                lines.push('（无）');
            }
            lines.push(
                '',
                '4. 镜头',
                ep.segmentDetail.camera || '（无）',
                '',
                '5. 影像风格',
                ep.segmentDetail.visualStyle || '（无）',
                '',
                '6. 声音',
                ep.segmentDetail.audio || '（无）',
                '',
                '7. 衔接',
                ep.segmentDetail.transition || '（无）',
                '',
                '8. 旁白',
                ep.segmentDetail.narration || '（无）',
                ''
            );
        }

        if (ep.hookSummary) lines.push('钩子', ep.hookSummary, '');
        if (ep.outline?.trim()) lines.push('本集梗概', ep.outline.trim(), '');
        if (ep.content?.trim()) lines.push('正文', ep.content.trim());
        if (ep.expandedScript?.trim()) lines.push('场次剧本', ep.expandedScript.trim());
        return lines.join('\n').trim();
    }, []);

    const handleCopyEpisodeText = useCallback(async (ep: Episode) => {
        const text = buildEpisodeCopyText(ep);
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', 'true');
                ta.style.position = 'absolute';
                ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopiedEpisodeId(ep.id);
            setTimeout(() => {
                setCopiedEpisodeId(prev => (prev === ep.id ? null : prev));
            }, 1500);
        } catch {}
    }, [buildEpisodeCopyText]);

    // 渲染单个片段/集 item（复用于两个列表）
    const renderEpisodeItem = (ep: Episode, isExpanded: boolean, isGenerating: boolean) => (
        <div
            key={ep.id}
            className={`sw-episode-card rounded-xl border transition-all ${
                selectedEpisodeId === ep.id
                    ? isDark
                        ? 'border-amber-500/50 bg-amber-500/5'
                        : 'border-amber-400 bg-amber-50'
                    : isDark
                        ? 'border-zinc-800 hover:border-zinc-700 bg-zinc-900/50'
                        : 'border-zinc-200 hover:border-zinc-300 bg-white'
            }`}
        >
            {/* 标题行 */}
            <div
                className="flex items-center gap-1.5 px-2.5 py-2 cursor-pointer"
                onClick={() => onSelectEpisode(selectedEpisodeId === ep.id ? null : ep.id)}
            >
                <button
                    onClick={e => {
                        e.stopPropagation();
                        setExpandedEpisodeId(isExpanded ? null : ep.id);
                    }}
                    className={`shrink-0 transition-transform ${isExpanded ? 'rotate-0' : '-rotate-90'} ${
                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                    }`}
                >
                    <ChevronDown size={13} />
                </button>

                <div className="flex-1 min-w-0">
                    {editingTitleId === ep.id ? (
                        <input
                            ref={titleInputRef}
                            defaultValue={ep.title}
                            onBlur={e => handleTitleBlur(ep.id, e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            onClick={e => e.stopPropagation()}
                            className={`w-full text-xs font-medium px-1 py-0 rounded outline-none ${
                                isDark
                                    ? 'bg-zinc-800 text-zinc-200 border border-amber-500/50'
                                    : 'bg-zinc-50 text-zinc-800 border border-amber-400'
                            }`}
                        />
                    ) : (
                        <span
                            className={`text-xs font-medium truncate block ${
                                isDark ? 'text-zinc-200' : 'text-zinc-800'
                            }`}
                            onDoubleClick={e => {
                                e.stopPropagation();
                                handleEpisodeTitleDoubleClick(ep.id);
                            }}
                        >
                            <span className={`${
                                ep.segmentDetail
                                    ? isDark ? 'text-violet-400' : 'text-violet-600'
                                    : isDark ? 'text-amber-400' : 'text-amber-600'
                            } font-bold mr-1`}>Ep{ep.index}</span>
                            [{ep.title}]
                            {ep.durationSeconds && (
                                <span className={`ml-1 text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                    {ep.durationSeconds}s
                                </span>
                            )}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                    {onMoveEpisode && ([-1, 1] as const).map(direction => <button key={direction} aria-label={tUi(direction < 0 ? '上移 {0}' : '下移 {0}', ep.title)} title={tUi(direction < 0 ? '上移' : '下移')} disabled={busy || (direction < 0 ? project.episodes.filter(item => !!item.segmentDetail === !!ep.segmentDetail)[0]?.id === ep.id : project.episodes.filter(item => !!item.segmentDetail === !!ep.segmentDetail).slice(-1)[0]?.id === ep.id)} onClick={e => { e.stopPropagation(); onMoveEpisode(ep.id, direction); }}>{direction < 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</button>)}
                    <button title={tUi("发送本集")} aria-label={tUi("发送 {0}", ep.title)} onClick={e => { e.stopPropagation(); onSendEpisodes?.([ep]); }}><Send size={14} /></button>
                    <button
                        onClick={e => { e.stopPropagation(); setExpandedModal({ type: 'script', episodeId: ep.id }); }}
                        className={`p-1 rounded transition-colors ${
                            isDark
                                ? 'text-zinc-500 hover:text-violet-400 hover:bg-violet-400/10'
                                : 'text-zinc-400 hover:text-violet-600 hover:bg-violet-50'
                        }`}
                        title={tUi("展开编辑")}
                    >
                        <Maximize2 size={12} />
                    </button>
                    <button
                        onClick={e => {
                            e.stopPropagation();
                            if (isGenerating) onCancelGeneration();
                            else onGenerateEpisode(ep.id);
                        }}
                        className={`p-1 rounded transition-colors ${
                            isGenerating
                                ? 'text-red-400 hover:bg-red-500/10'
                                : isDark
                                    ? 'text-zinc-500 hover:text-amber-400 hover:bg-amber-400/10'
                                    : 'text-zinc-400 hover:text-amber-600 hover:bg-amber-50'
                        }`}
                        title={isGenerating ? tUi("停止生成") : tUi("生成完整剧本")}
                        disabled={busy && !isGenerating}
                    >
                        {isGenerating ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                    </button>
                    <button
                        onClick={e => { e.stopPropagation(); onRemoveEpisode(ep.id); }}
                        className={`p-1 rounded transition-colors ${
                            isDark
                                ? 'text-zinc-600 hover:text-red-400 hover:bg-red-400/10'
                                : 'text-zinc-300 hover:text-red-500 hover:bg-red-50'
                        }`}
                        title={tUi("删除此集")}
                        disabled={busy}
                    >
                        <X size={12} />
                    </button>
                </div>
            </div>

            {!isExpanded && <button className="sw-episode-summary" onClick={() => { onSelectEpisode(ep.id); setExpandedEpisodeId(ep.id); }}>{ep.expandedScript || ep.segmentDetail?.subject || ep.content || ep.outline || tUi("点击编辑本集内容")}</button>}
            {/* 展开内容 */}
            {isExpanded && (
                <div className={`px-2.5 pb-2.5 border-t select-text ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                    <div className="flex items-center justify-end mt-2">
                        <button
                            onClick={e => { e.stopPropagation(); handleCopyEpisodeText(ep); }}
                            className={`px-1.5 py-0.5 rounded text-[9px] transition-colors flex items-center gap-1 ${
                                isDark
                                    ? 'text-zinc-300 bg-zinc-800 hover:bg-zinc-700'
                                    : 'text-zinc-600 bg-zinc-100 hover:bg-zinc-200'
                            }`}
                            title={tUi("复制当前片段文本")}
                        >
                            {copiedEpisodeId === ep.id ? <Check size={10} /> : <Copy size={10} />}
                            {copiedEpisodeId === ep.id ? tUi("已复制") : tUi("复制文本")}
                        </button>
                    </div>
                    {ep.emotionKeywords && ep.emotionKeywords.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2 mb-1.5">
                            {ep.emotionKeywords.map((kw, i) => (
                                <span key={i} className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                                    isDark
                                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}>{kw}</span>
                            ))}
                        </div>
                    )}

                    {/* 8 要素结构化展示（时长模式） */}
                    {ep.segmentDetail ? (
                        <div className="mt-2 space-y-1.5">
                            {ep.segmentDetail.subject && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("1. 主题")}</span>
                                    <div className={`mt-0.5 cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{ep.segmentDetail.subject}</div>
                                </div>
                            )}
                            {ep.segmentDetail.setting && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("2. 环境")}</span>
                                    <div className={`mt-0.5 cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{ep.segmentDetail.setting}</div>
                                </div>
                            )}
                            {ep.segmentDetail.timeline && ep.segmentDetail.timeline.length > 0 && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("3. 动作与时间线")}</span>
                                    <div className="mt-1 space-y-1">
                                        {ep.segmentDetail.timeline.map((t, ti) => (
                                            <div key={ti} className={`flex gap-1.5 p-1.5 rounded-lg ${
                                                isDark ? 'bg-zinc-800/60' : 'bg-zinc-50'
                                            }`}>
                                                <span className={`shrink-0 font-mono text-[9px] font-bold px-1 py-0.5 rounded ${
                                                    isDark ? 'bg-violet-500/20 text-violet-300' : 'bg-violet-100 text-violet-700'
                                                }`}>{t.timeRange}</span>
                                                <span className={`cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{t.description}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {ep.segmentDetail.camera && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("4. 镜头")}</span>
                                    <div className={`mt-0.5 cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{ep.segmentDetail.camera}</div>
                                </div>
                            )}
                            {ep.segmentDetail.visualStyle && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("5. 影像风格")}</span>
                                    <div className={`mt-0.5 cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{ep.segmentDetail.visualStyle}</div>
                                </div>
                            )}
                            {ep.segmentDetail.audio && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("6. 声音")}</span>
                                    <div className={`mt-0.5 cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{ep.segmentDetail.audio}</div>
                                </div>
                            )}
                            {ep.segmentDetail.transition && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("7. 衔接")}</span>
                                    <div className={`mt-0.5 cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{ep.segmentDetail.transition}</div>
                                </div>
                            )}
                            {ep.segmentDetail.narration && (
                                <div className={`text-[10px]`}>
                                    <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("8. 旁白")}</span>
                                    <div className={`mt-0.5 italic cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>"{ep.segmentDetail.narration}"</div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <>
                            {ep.hookSummary && (
                                <div className={`text-[10px] mt-1.5 p-1.5 rounded-lg ${
                                    isDark ? 'bg-zinc-800/50 text-zinc-400' : 'bg-zinc-50 text-zinc-500'
                                }`}>
                                    <span className="mr-1">🪝</span>{ep.hookSummary}
                                </div>
                            )}
                        </>
                    )}
                    {!ep.segmentDetail ? <ScriptEpisodeEditor key={ep.id} episode={ep} busy={busy} onUpdate={onUpdateEpisode} onStory={onGenerateStory} onScript={onGenerateEpisode} /> : <textarea
                        value={ep.content}
                        readOnly={busy}
                        onChange={e => onUpdateEpisode(ep.id, { content: e.target.value })}
                        placeholder={ep.segmentDetail ? tUi("8 要素结构已生成，也可在此编辑原始内容...") : tUi("点击 ▶ 按钮 AI 生成完整剧本，或手动输入...")}
                        className={`w-full mt-2 text-[10px] leading-relaxed p-2 rounded-lg resize-none h-32 outline-none custom-scrollbar transition-colors ${
                            isDark
                                ? 'bg-zinc-900 border border-zinc-700 text-zinc-300 placeholder-zinc-600 focus:border-amber-500/30'
                                : 'bg-zinc-50 border border-zinc-200 text-zinc-700 placeholder-zinc-400 focus:border-amber-400'
                        }`}
                    />}
                </div>
            )}
        </div>
    );

    // ---------- 渲染 ----------

    const renderSettingSources = (item: { sources?: SettingSource[] }) => item.sources?.length ? (
        <details className="sw-setting-sources" onClick={event => event.stopPropagation()}>
            <summary>{tUi('关联原文')} · {item.sources.length}</summary>
            {item.sources.map((ref, index) => {
                const source = extractionContext.sources.find(s => s.id === ref.sourceId);
                const current = source?.text.includes(ref.quote);
                return <div key={`${ref.sourceId}:${index}`}><small>{current ? source?.label : tUi('原文已变化，请更新设定')}</small><blockquote>{ref.quote}</blockquote>
                    {current && source?.episodeId && <button className="sw-secondary" onClick={() => { onSelectEpisode(source.episodeId!); setExpandedModal({ type: 'script', episodeId: source.episodeId }); }}>{tUi('查看本集')}</button>}
                </div>;
            })}
        </details>
    ) : <small className="sw-setting-source-note">{tUi('点击「更新设定」补充剧本出处')}</small>;

    const innerContent = (
        <>
            <div className="sw-tabs" role="tablist" aria-label={tUi("剧本内容")}>
                {tabs.map((tab, index) => <button key={tab.key} role="tab" aria-label={tab.label} aria-selected={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}><span className="sw-step-number">0{index + 1}</span>{tab.icon}{tab.label}<small>{tab.key === 'script' ? tUi("{0} 集", project.episodes.length) : tab.key === 'settings' ? tUi("{0} 项", Object.values(project.extraction || {}).reduce((sum, items) => sum + items.length, 0)) : tab.key === 'video' ? tUi("{0} 条", project.episodes.reduce((sum, ep) => sum + (ep.videoPrompt?.clips.length || 0), 0)) : tUi("{0} 场", project.episodes.reduce((sum, ep) => sum + (ep.scenes?.length || 0), 0))}</small></button>)}
                <span className="sw-spacer" /><button className="sw-send-all" disabled={!project.episodes.length && !project.extraction} onClick={onChooseOutputs}><Send size={14} />{tUi("选择内容发送")}</button>
            </div>
            {/* ===== 剧本 Tab 内容 ===== */}
            {activeTab === 'script' && (
                <div className="flex-1 flex flex-col overflow-hidden">
                    {/* 片段列表（分为时长片段 + 长剧片段两组） */}
                    <div className="sw-results-scroll custom-scrollbar">
                        {project.episodes.length === 0 ? (
                            <div className="sw-empty"><BookOpen size={34} strokeWidth={1.2} /><h2>{tUi("让一个想法，长成一个故事")}</h2><p>{tUi("输入大纲，拆成剧集或按时长组织镜头。")}</p><div><span>{tUi("01 故事与剧本")}</span><span>{tUi("02 角色与场景")}</span><span>{tUi("03 镜头与分场")}</span></div></div>
                        ) : (
                            <>
                                {/* 时长片段列表 */}
                                {(() => {
                                    const durationEps = project.episodes.filter(ep => ep.segmentDetail);
                                    if (durationEps.length === 0) return null;
                                    return (
                                        <>
                                            <div className={`px-3 py-2 flex items-center justify-between ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                                <div className="flex items-center gap-1.5">
                                                    <Clock size={10} className={isDark ? 'text-violet-400' : 'text-violet-500'} />
                                                    <span className={`text-[10px] font-medium ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>
                                                        {tUi("时长片段列表 (")}{durationEps.length})
                                                    </span>
                                                </div>
                                                {onSendEpisodes && (
                                                    <button
                                                        onClick={() => onSendEpisodes(durationEps)}
                                                        className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded transition-colors ${
                                                            isDark
                                                                ? 'text-violet-400 hover:bg-violet-400/10'
                                                                : 'text-violet-600 hover:bg-violet-50'
                                                        }`}
                                                        title={tUi("选择时长片段并发送")}
                                                    >
                                                        <LayoutGrid size={10} />
                                                        {tUi("选择发送")}</button>
                                                )}
                                            </div>
                                        </>
                                    );
                                })()}

                                {/* 时长片段内容 */}
                                {(() => {
                                    const durationEps = project.episodes.filter(ep => ep.segmentDetail);
                                    if (durationEps.length === 0) return null;
                                    return (
                                        <div className="sw-episode-grid">
                                            {durationEps.map(ep => {
                                                const isExpanded = expandedEpisodeId === ep.id || selectedEpisodeId === ep.id;
                                                const isGenerating = isGeneratingEpisode === ep.id;
                                                return renderEpisodeItem(ep, isExpanded, isGenerating);
                                            })}
                                        </div>
                                    );
                                })()}

                                {/* 长剧片段列表 */}
                                {(() => {
                                    const longEps = project.episodes.filter(ep => !ep.segmentDetail);
                                    if (longEps.length === 0) return null;
                                    return (
                                        <>
                                            <div className={`px-3 py-2 flex items-center justify-between ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                                <div className="flex items-center gap-1.5">
                                                    <Sparkles size={10} className={isDark ? 'text-amber-400' : 'text-amber-500'} />
                                                    <span className={`text-[10px] font-medium ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                                                        {tUi("长剧分集列表 (")}{longEps.length})
                                                    </span>
                                                </div>
                                                {onSendEpisodes && (
                                                    <button
                                                        onClick={() => onSendEpisodes(longEps)}
                                                        className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded transition-colors ${
                                                            isDark
                                                                ? 'text-amber-400 hover:bg-amber-400/10'
                                                                : 'text-amber-600 hover:bg-amber-50'
                                                        }`}
                                                        title={tUi("选择长剧分集并发送")}
                                                    >
                                                        <LayoutGrid size={10} />
                                                        {tUi("选择发送")}</button>
                                                )}
                                            </div>
                                        </>
                                    );
                                })()}

                                {/* 长剧分集内容 */}
                                {(() => {
                                    const longEps = project.episodes.filter(ep => !ep.segmentDetail);
                                    if (longEps.length === 0) return null;
                                    return (
                                        <div className="sw-episode-grid">
                                            {longEps.map(ep => {
                                                const isExpanded = expandedEpisodeId === ep.id || selectedEpisodeId === ep.id;
                                                const isGenerating = isGeneratingEpisode === ep.id;
                                                return renderEpisodeItem(ep, isExpanded, isGenerating);
                                            })}
                                        </div>
                                    );
                                })()}

                                {/* 如果只有一种类型，也显示空的另一种提示 */}
                                {project.episodes.every(ep => ep.segmentDetail) && (
                                    <div className={`px-3 py-2 flex items-center gap-1.5 ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                                        <Sparkles size={10} />
                                        <span className="text-[10px]">{tUi("长剧分集列表（空）")}</span>
                                    </div>
                                )}
                                {project.episodes.every(ep => !ep.segmentDetail) && (
                                    <div className={`px-3 py-2 flex items-center gap-1.5 ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                                        <Clock size={10} />
                                        <span className="text-[10px]">{tUi("时长片段列表（空）")}</span>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>
            )}

            {activeTab === 'shots' && (() => {
                // 只显示长剧分集（有 expandedScript 或 scenes 的）
                const epsWithScenes = focusedEpisode && (focusedEpisode.expandedScript || focusedEpisode.scenes?.length) ? [focusedEpisode] : [];

                return (
                    <div className="sw-detail-pane">


                        {/* AI 风格助手弹窗 (镜头Tab) - 通过 Portal 在画布中心弹出 */}
                        {shotShowAIStyleChat && ReactDOM.createPortal(
                            <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/45"
                                onClick={() => { setShotShowAIStyleChat(false); setShotAiStyleResult(null); setShotAiStyleInput(''); }}
                            >
                                <div
                                    className={`w-[360px] max-h-[420px] rounded-2xl border shadow-2xl flex flex-col ${
                                        isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                                    }`}
                                    onClick={e => e.stopPropagation()}
                                >
                                    <div className={`px-5 py-4 border-b flex items-center gap-2 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                        <Sparkles size={16} className="text-violet-500" />
                                        <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{tUi("AI 概念图风格助手")}</span>
                                        <div className="flex-1" />
                                        <button onClick={() => { setShotShowAIStyleChat(false); setShotAiStyleResult(null); setShotAiStyleInput(''); }}
                                            className={`p-1 rounded-lg ${isDark ? 'hover:bg-zinc-800 text-zinc-500' : 'hover:bg-zinc-100 text-zinc-400'}`}>
                                            <X size={14} />
                                        </button>
                                    </div>
                                    <div className="flex-1 p-5 space-y-3 overflow-y-auto minimal-scrollbar">
                                        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                            {tUi("描述你想要的概念图风格，AI 会帮你生成对应的提示词标签。")}</p>
                                        <textarea
                                            value={shotAiStyleInput}
                                            onChange={e => setShotAiStyleInput(e.target.value)}
                                            placeholder={tUi("例如：宫崎骏水彩风、赛博朋克霓虹灯风...")}
                                            rows={3}
                                            className={`w-full text-xs rounded-lg border p-3 resize-none outline-none transition-all ${
                                                isDark
                                                    ? 'bg-zinc-800 border-zinc-700 text-zinc-200 placeholder:text-zinc-600 focus:border-violet-500'
                                                    : 'bg-zinc-50 border-zinc-200 text-zinc-700 placeholder:text-zinc-400 focus:border-violet-500'
                                            }`}
                                        />
                                        <button
                                            onClick={async () => {
                                                if (!shotAiStyleInput.trim() || !onGenerateStyleWithAI) return;
                                                const result = await onGenerateStyleWithAI(shotAiStyleInput);
                                                if (result) setShotAiStyleResult(result);
                                            }}
                                            disabled={isGeneratingStyle || !shotAiStyleInput.trim()}
                                            className={`w-full h-8 flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg transition-all ${
                                                isGeneratingStyle || !shotAiStyleInput.trim()
                                                    ? isDark ? 'bg-zinc-800 text-zinc-600' : 'bg-zinc-100 text-zinc-400'
                                                    : isDark ? 'bg-violet-600 hover:bg-violet-500 text-white' : 'bg-violet-500 hover:bg-violet-600 text-white'
                                            }`}
                                        >
                                            {isGeneratingStyle ? <><Loader2 size={12} className="animate-spin" />{tUi(" 生成中...")}</> : <><Sparkles size={12} />{tUi(" 生成风格")}</>}
                                        </button>
                                        {shotAiStyleResult && (
                                            <div className={`p-3 rounded-lg border space-y-2 ${isDark ? 'bg-zinc-800/50 border-violet-500/30' : 'bg-violet-50 border-violet-200'}`}>
                                                <div className="flex items-center gap-2">
                                                    <span className={`text-xs font-bold px-2 py-0.5 rounded ${isDark ? 'bg-violet-500/20 text-violet-400' : 'bg-violet-100 text-violet-700'}`}>{shotAiStyleResult.label}</span>
                                                </div>
                                                <p className={`text-[10px] leading-relaxed break-all ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{shotAiStyleResult.prompt}</p>
                                                <button
                                                    onClick={() => {
                                                        if (onAddCustomStyle && shotAiStyleResult) {
                                                            const added = onAddCustomStyle(shotAiStyleResult.label, shotAiStyleResult.prompt);
                                                            setShotArtStyle(added.id);
                                                            setShotShowAIStyleChat(false);
                                                            setShotAiStyleResult(null);
                                                            setShotAiStyleInput('');
                                                        }
                                                    }}
                                                    className={`w-full h-7 flex items-center justify-center gap-1.5 text-[10px] font-medium rounded-lg transition-all ${
                                                        isDark ? 'bg-green-600 hover:bg-green-500 text-white' : 'bg-green-500 hover:bg-green-600 text-white'
                                                    }`}
                                                >
                                                    <Plus size={11} />{tUi(" 添加到我的风格")}</button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        , document.body)}

                        {/* 管理风格标签弹窗 (镜头Tab) - 通过 Portal 在画布中心弹出 */}
                        {shotShowStyleManager && ReactDOM.createPortal(
                            <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/45"
                                onClick={() => { setShotShowStyleManager(false); setShotEditingStyleId(null); setShotNewStyleLabel(''); setShotNewStylePrompt(''); }}
                            >
                                <div
                                    className={`w-[400px] max-h-[560px] rounded-2xl border shadow-2xl flex flex-col ${
                                        isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                                    }`}
                                    onClick={e => e.stopPropagation()}
                                >
                                    <div className={`px-5 py-4 border-b flex items-center gap-2 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                        <Palette size={16} className="text-violet-500" />
                                        <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{tUi("管理概念图风格标签")}</span>
                                        <div className="flex-1" />
                                        <button onClick={() => { setShotShowStyleManager(false); setShotEditingStyleId(null); }}
                                            className={`p-1 rounded-lg ${isDark ? 'hover:bg-zinc-800 text-zinc-500' : 'hover:bg-zinc-100 text-zinc-400'}`}>
                                            <X size={14} />
                                        </button>
                                    </div>

                                    <div className={`mx-5 mt-3 px-3 py-2 rounded-lg text-[10px] leading-relaxed ${isDark ? 'bg-violet-500/10 text-violet-400 border border-violet-500/20' : 'bg-violet-50 text-violet-600 border border-violet-200'}`}>
                                        {tUi("您可以自定义概念图风格标签。内置风格不可编辑，自定义风格可编辑和删除。")}</div>

                                    <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2 minimal-scrollbar">
                                        {/* 内置标签 (只读展示) */}
                                        {BUILT_IN_STYLES.map(s => (
                                            <div key={s.id} className={`p-3 rounded-xl border ${isDark ? 'bg-zinc-800/40 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                                                <div className="flex items-center gap-2">
                                                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${isDark ? 'bg-zinc-700 text-zinc-300' : 'bg-zinc-200 text-zinc-700'}`}>{s.label}</span>
                                                    <span className={`text-[9px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("内置")}</span>
                                                </div>
                                                <p className={`mt-1.5 text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{s.prompt}</p>
                                            </div>
                                        ))}

                                        {/* 自定义标签 */}
                                        {customStyles.map(s => (
                                            <div key={s.id} className={`p-3 rounded-xl border ${isDark ? 'bg-zinc-800/60 border-violet-500/20' : 'bg-violet-50/50 border-violet-200'}`}>
                                                {shotEditingStyleId === s.id ? (
                                                    <div className="space-y-2">
                                                        <div>
                                                            <label className={`text-[9px] mb-0.5 block ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("标签名称")}</label>
                                                            <input value={shotEditLabel} onChange={e => setShotEditLabel(e.target.value)}
                                                                className={`w-full h-7 px-2 text-[11px] rounded-lg border outline-none ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-700'}`} />
                                                        </div>
                                                        <div>
                                                            <label className={`text-[9px] mb-0.5 block ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("注入的提示词内容")}</label>
                                                            <textarea value={shotEditPrompt} onChange={e => setShotEditPrompt(e.target.value)} rows={2}
                                                                className={`w-full text-[10px] rounded-lg border p-2 resize-none outline-none minimal-scrollbar ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-700'}`} />
                                                        </div>
                                                        <div className="flex gap-1.5 justify-end">
                                                            <button onClick={() => setShotEditingStyleId(null)}
                                                                className={`px-2.5 py-1 text-[10px] rounded-lg ${isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-500 hover:bg-zinc-100'}`}>
                                                                {tUi("取消")}</button>
                                                            <button
                                                                onClick={() => {
                                                                    if (shotEditLabel.trim() && shotEditPrompt.trim()) {
                                                                        onUpdateCustomStyle?.(s.id, shotEditLabel, shotEditPrompt);
                                                                        setShotEditingStyleId(null);
                                                                    }
                                                                }}
                                                                className={`px-2.5 py-1 text-[10px] rounded-lg font-medium ${isDark ? 'bg-violet-600 text-white' : 'bg-violet-500 text-white'}`}>
                                                                <Check size={10} className="inline mr-0.5" />{tUi(" 保存")}</button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <div className="flex items-center gap-2">
                                                            <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${isDark ? 'bg-violet-500/20 text-violet-400' : 'bg-violet-100 text-violet-700'}`}>{s.label}</span>
                                                            <div className="flex-1" />
                                                            <button
                                                                onClick={() => { setShotEditingStyleId(s.id); setShotEditLabel(s.label); setShotEditPrompt(s.prompt); }}
                                                                className={`p-1 rounded ${isDark ? 'text-zinc-600 hover:text-zinc-300 hover:bg-zinc-700' : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200'}`}
                                                                title={tUi("编辑")}
                                                            >
                                                                <Pencil size={11} />
                                                            </button>
                                                            <button
                                                                onClick={() => onRemoveCustomStyle?.(s.id)}
                                                                className={`p-1 rounded ${isDark ? 'text-zinc-600 hover:text-red-400 hover:bg-red-500/10' : 'text-zinc-400 hover:text-red-500 hover:bg-red-50'}`}
                                                                title={tUi("删除")}
                                                            >
                                                                <Trash2 size={11} />
                                                            </button>
                                                        </div>
                                                        <p className={`mt-1.5 text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{s.prompt}</p>
                                                    </>
                                                )}
                                            </div>
                                        ))}

                                        {/* 新增自定义风格 */}
                                        <div className={`p-3 rounded-xl border-2 border-dashed space-y-2 ${isDark ? 'border-zinc-700' : 'border-zinc-300'}`}>
                                            <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("+ 新增自定义风格")}</span>
                                            <input value={shotNewStyleLabel} onChange={e => setShotNewStyleLabel(e.target.value)} placeholder={tUi("风格名称（中文）")}
                                                className={`w-full h-7 px-2 text-[11px] rounded-lg border outline-none ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 placeholder:text-zinc-600' : 'bg-white border-zinc-200 text-zinc-700 placeholder:text-zinc-400'}`} />
                                            <textarea value={shotNewStylePrompt} onChange={e => setShotNewStylePrompt(e.target.value)} placeholder={tUi("英文风格提示词")} rows={2}
                                                className={`w-full text-[10px] rounded-lg border p-2 resize-none outline-none ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 placeholder:text-zinc-600' : 'bg-white border-zinc-200 text-zinc-700 placeholder:text-zinc-400'}`} />
                                            <button
                                                onClick={() => {
                                                    if (onAddCustomStyle && shotNewStyleLabel.trim() && shotNewStylePrompt.trim()) {
                                                        onAddCustomStyle(shotNewStyleLabel, shotNewStylePrompt);
                                                        setShotNewStyleLabel('');
                                                        setShotNewStylePrompt('');
                                                    }
                                                }}
                                                disabled={!shotNewStyleLabel.trim() || !shotNewStylePrompt.trim()}
                                                className={`w-full h-7 flex items-center justify-center gap-1.5 text-[10px] font-medium rounded-lg transition-all ${
                                                    !shotNewStyleLabel.trim() || !shotNewStylePrompt.trim()
                                                        ? isDark ? 'bg-zinc-800 text-zinc-600' : 'bg-zinc-100 text-zinc-400'
                                                        : isDark ? 'bg-violet-600 hover:bg-violet-500 text-white' : 'bg-violet-500 hover:bg-violet-600 text-white'
                                                }`}
                                            >
                                                <Plus size={10} />{tUi(" 添加自定义风格")}</button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        , document.body)}

                        {/* 场次列表 */}
                        <div className="sw-detail-results flex-1 overflow-y-auto custom-scrollbar">
                            {focusedEpisode && onGenerateShots && <ScriptShotTable key={focusedEpisode.id} episode={focusedEpisode} busy={busy} style={shotArtStyle} onGenerate={onGenerateShots} onUpdate={onUpdateEpisode} onSend={onSendShots} />}
                            {epsWithScenes.length > 0 ? (
                                <div className="p-2 space-y-2">
                                    {epsWithScenes.map(ep => {
                                        const isExpanded = true;
                                        const sceneCount = ep.scenes?.length || 0;

                                        return (
                                            <div key={ep.id}>
                                                <div className="sw-results-heading"><div><h2><span className="sw-episode-number">EP {String(ep.index).padStart(2, '0')}</span> {ep.title}</h2><p>{sceneCount}{tUi(" 个场次 · 展开查看画面描述，生成并审阅概念图提示词。")}</p></div>
                                                    <div className="flex gap-2"><button className="sw-secondary" onClick={() => onComposeStoryboards?.(ep)}>{tUi("组合本集分镜")}</button>
                                                    <button className="sw-secondary" onClick={() => setExpandedModal({ type: 'shots', episodeId: ep.id })}><Maximize2 size={14} />{tUi("编辑全部场次")}</button></div>
                                                </div>

                                                {/* 展开的场次列表 */}
                                                {isExpanded && (
                                                    <div className="sw-scene-grid">
                                                        {ep.scenes && ep.scenes.length > 0 ? (
                                                            ep.scenes.map((scene, si) => {
                                                                const conceptGenKeyPrefix = `${ep.id}__${scene.sceneNumber}`;
                                                                const isConceptGenerating = !!isGeneratingConcept?.startsWith(conceptGenKeyPrefix);
                                                                const hasConceptPrompt = !!scene.conceptPrompt;
                                                                const hasConceptPrompt4 = !!scene.conceptPrompt4;
                                                                const hasConceptPrompt6 = !!scene.conceptPrompt6;
                                                                const hasConceptPrompt9 = !!scene.conceptPrompt9;
                                                                const hasAnyConceptPrompt = hasConceptPrompt || hasConceptPrompt4 || hasConceptPrompt6 || hasConceptPrompt9;

                                                                const sceneKey = `${ep.id}__${scene.sceneNumber}`;
                                                                const isSceneExpanded = expandedSceneKey === sceneKey;

                                                                const bound = bindStoryboard(scene, project.extraction, ep.scenes?.[si - 1]);
                                                                const boundNames = [bound.place?.name, ...bound.characters.map(item => item.name), ...bound.props.map(item => item.name)];
                                                                const conceptGridSizes: Array<4 | 6 | 9 | 25> = [4, 6, 9, 25];
                                                                const getPromptForGrid = (g: 4 | 6 | 9 | 25) => g === 25 ? scene.conceptPrompt : g === 4 ? scene.conceptPrompt4 : g === 6 ? scene.conceptPrompt6 : scene.conceptPrompt9;

                                                                return (
                                                                    <div key={si} className={`sw-scene-card rounded-lg border transition-all ${
                                                                        isDark ? 'bg-zinc-900/60 border-zinc-800' : 'bg-white border-zinc-200'
                                                                    }`}>
                                                                        {/* 场次头部 - 可点击折叠 */}
                                                                        <div
                                                                            className={`flex flex-wrap items-center gap-1.5 px-2.5 py-2 cursor-pointer transition-colors rounded-lg ${
                                                                                isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-zinc-50'
                                                                            }`}
                                                                            onClick={() => setExpandedSceneKey(isSceneExpanded ? null : sceneKey)}
                                                                        >
                                                                            <ChevronDown size={10} className={`transition-transform shrink-0 ${isDark ? 'text-zinc-600' : 'text-zinc-400'} ${isSceneExpanded ? 'rotate-0' : '-rotate-90'}`} />
                                                                            <span className={`text-[10px] font-black px-1.5 py-0.5 rounded shrink-0 ${isDark ? 'bg-violet-500/20 text-violet-400' : 'bg-violet-100 text-violet-700'}`}>
                                                                                S{scene.sceneNumber}
                                                                            </span>
                                                                            {scene.location && (
                                                                                <span className={`text-[9px] truncate min-w-0 max-w-[50%] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                                                                    {scene.location}
                                                                                </span>
                                                                            )}
                                                                            <div className="flex-1 min-w-0" />
                                                                            {/* 生成概念图：4/6/9/25 宫格 */}
                                                                            {conceptGridSizes.map((gridSize) => {
                                                                                const genKey = `${conceptGenKeyPrefix}__${gridSize}`;
                                                                                const isThisGenerating = isGeneratingConcept === genKey;
                                                                                const hasThis = !!getPromptForGrid(gridSize);
                                                                                return (
                                                                                    <button
                                                                                        key={gridSize}
                                                                                        onClick={e => {
                                                                                            e.stopPropagation();
                                                                                            onGenerateSceneConcept?.(ep.id, scene.sceneNumber, shotArtStyle, gridSize);
                                                                                        }}
                                                                                        disabled={busy}
                                                                                        className={`sw-grid-option shrink-0 px-1 py-0.5 rounded text-[8px] font-medium transition-all ${
                                                                                            isThisGenerating ? 'opacity-50 cursor-wait' : isDark ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                                                                                        }`}
                                                                                        title={hasThis ? tUi("重新生成{0}宫格", gridSize) : tUi("生成{0}宫格", gridSize)}
                                                                                    >
                                                                                        {isThisGenerating ? <Loader2 size={8} className="animate-spin" /> : tUi("{0}宫格", gridSize)}
                                                                                    </button>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                        {boundNames.length > 0 && <p className={`px-2.5 pb-1.5 text-[9px] truncate ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{boundNames.join(' · ')}</p>}

                                                                        {/* 展开的场次详情 */}
                                                                        {!isSceneExpanded && <button className="sw-scene-summary" onClick={() => setExpandedSceneKey(sceneKey)}>{scene.content}</button>}
                                                                        {isSceneExpanded && (
                                                                            <div className={`px-2.5 pb-2.5 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                                                                {/* 镜头：整体发送内容 + 文本整体显示 */}
                                                                                {scene.content.trim() && (
                                                                                    <div className={`mt-1.5 pt-1.5 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                                                                        <div className="flex items-center justify-between mb-1">
                                                                                            <span className={`text-[9px] font-medium ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{tUi("视频镜头")}</span>
                                                                                            <button
                                                                                                onClick={e => { e.stopPropagation(); onSendShot?.(ep.id, scene.sceneNumber, scene.content); }}
                                                                                                className={`shrink-0 px-1.5 py-0.5 rounded text-[8px] font-medium flex items-center gap-0.5 ${isDark ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'}`}
                                                                                                title={tUi("将本场次镜头完整发送内容")}
                                                                                            >
                                                                                                <Send size={8} />{tUi(" 镜头整体发送内容")}</button>
                                                                                        </div>
                                                                                        <div className={`text-[10px] leading-relaxed whitespace-pre-wrap p-2 rounded-lg max-h-32 overflow-y-auto minimal-scrollbar ${isDark ? 'bg-zinc-800/40 text-zinc-400' : 'bg-zinc-50 text-zinc-600'}`}>
                                                                                            {scene.content}
                                                                                        </div>
                                                                                    </div>
                                                                                )}
                                                                                {/* 概念图提示词区域：4/6/9/25 宫格切换 */}
                                                                                {hasAnyConceptPrompt && (
                                                                                    <div className={`mt-2 pt-2 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                                                                        <div className="flex items-center justify-between mb-1 flex-wrap gap-1">
                                                                                            <span className={`text-[9px] font-medium ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("📋 概念图提示词")}</span>
                                                                                            <div className="flex items-center gap-0.5">
                                                                                                {conceptGridSizes.map((gridSize) => {
                                                                                                    const prompt = getPromptForGrid(gridSize);
                                                                                                    if (!prompt) return null;
                                                                                                    return (
                                                                                                        <button
                                                                                                            key={gridSize}
                                                                                                            onClick={e => { e.stopPropagation(); onSendScene?.(ep.id, scene, gridSize); }}
                                                                                                            className={`shrink-0 px-1.5 py-0.5 rounded text-[8px] font-medium flex items-center gap-0.5 ${isDark ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'}`}
                                                                                                            title={tUi("{0}宫格发送内容", gridSize)}
                                                                                                        >
                                                                                                            <Send size={8} /> {gridSize}{tUi("宫格")}</button>
                                                                                                    );
                                                                                                })}
                                                                                            </div>
                                                                                        </div>
                                                                                        <div className={`text-[9px] leading-relaxed whitespace-pre-wrap p-2 rounded-lg ${
                                                                                            isDark ? 'bg-violet-500/5 text-zinc-400 border border-violet-500/10' : 'bg-violet-50 text-zinc-600 border border-violet-100'
                                                                                        }`}>
                                                                                            {scene.conceptPrompt?.substring(0, 400) ?? scene.conceptPrompt4 ?? scene.conceptPrompt6 ?? scene.conceptPrompt9 ?? ''}
                                                                                            {(scene.conceptPrompt?.length ?? 0) > 400 && (
                                                                                                <span className={`${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>...</span>
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })
                                                        ) : ep.expandedScript ? (
                                                            /* 有扩写内容但尚未解析出场次（可能正在生成中） */
                                                            <div className={`p-2 rounded-lg border text-[10px] leading-relaxed whitespace-pre-wrap ${
                                                                isDark ? 'bg-zinc-900/60 border-zinc-800 text-zinc-400' : 'bg-white border-zinc-200 text-zinc-600'
                                                            }`}>
                                                                {ep.expandedScript.substring(0, 1000)}
                                                                {ep.expandedScript.length > 1000 && '...'}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="sw-stage-empty"><Camera size={36} /><h2>{focusedEpisode ? tUi("为「{0}」规划镜头", focusedEpisode.title) : tUi("从一个故事开始规划镜头")}</h2>
                                    <p>{focusedEpisode ? tUi("把分集内容扩写为完整分镜，再逐场编辑画面与概念图提示词。") : tUi("先在剧本页输入大纲并分集，也可以手动新增一集。")}</p>
                                </div>
                            )}
                        </div>
                    </div>
                );
            })()}

            {activeTab === 'video' && <div className="sw-detail-pane"><div className="sw-detail-results flex-1 overflow-y-auto custom-scrollbar"><ScriptVideoPane project={project} selectedEpisodeId={selectedEpisodeId} onSelectEpisode={onSelectEpisode} busy={busy} isDark={isDark} chatModels={chatModels} modelId={videoPromptModelId || scriptModel} onModel={id => onSetVideoPromptModelId?.(id)} effort={scriptEffort} onEffort={onSetScriptEffort} platformGroup={scriptPlatformGroup(videoPromptModelId || scriptModel)} onPlatformGroup={group => onSetScriptPlatformGroup(videoPromptModelId || scriptModel, group)} onGenerate={(id, request) => onGenerateVideoPrompt?.(id, request)} onSend={episode => onSendVideo?.(episode)} readBoards={readBoards} /></div></div>}

            {activeTab === 'boards' && (
                <div className="sw-detail-pane">
                    <div className="sw-detail-results flex-1 overflow-y-auto custom-scrollbar">
                        {project.episodes.some(ep => ep.scenes?.length) ? (
                            <div className="p-2 space-y-2">
                                {project.episodes.filter(ep => ep.scenes?.length).map(ep => (
                                    <div key={ep.id}>
                                        <div className="sw-results-heading"><div><h2><span className="sw-episode-number">EP {String(ep.index).padStart(2, '0')}</span> {ep.title}</h2><p>{tUi("先生成场景空镜和道具静物。分镜图按上一镜、场景、角色、道具沿用它们的外形。")}</p></div>
                                            <button className="sw-secondary" onClick={() => onComposeStoryboards?.(ep)}>{tUi("生成本集分镜图")}</button>
                                        </div>
                                        <div className="sw-scene-grid">
                                            {ep.scenes!.map((scene, index) => {
                                                const image = storyboardImagePrompt(scene, project.extraction, ep.scenes![index - 1]);
                                                const names = [image.bound.place?.name, ...image.bound.characters.map(item => item.name), ...image.bound.props.map(item => item.name)].filter(Boolean);
                                                return <div key={scene.sceneNumber} className="sw-board-card">
                                                    <div className="sw-board-head"><span>S{scene.sceneNumber}</span><strong>{scene.location || tUi("未命名场次")}</strong></div>
                                                    {names.length > 0 && <div className="sw-board-tags">{names.map(name => <span key={name}>{name}</span>)}</div>}
                                                    <p>{scene.content}</p>
                                                    <button disabled={!image.ready} onClick={() => onSendScene?.(ep.id, scene)}>{image.ready ? tUi("生成分镜图") : tUi("先补上这一场的场景")}</button>
                                                </div>;
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : <div className="sw-stage-empty"><LayoutGrid size={36} /><h2>{tUi("分镜图排在场景和道具之后")}</h2><p>{tUi("先在设定里整理场景和道具，再回到这里按场次生成。")}</p></div>}
                    </div>
                </div>
            )}

            {/* ===== 设定 Tab - AI 提取角色/场景/道具 ===== */}
            {activeTab === 'settings' && (
                <div className="sw-detail-pane">


                    {/* ===== AI 风格对话弹窗 - 通过 Portal 在画布中心弹出 ===== */}
                    {showAIStyleChat && ReactDOM.createPortal(
                        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/45"
                            onClick={() => { setShowAIStyleChat(false); setAiStyleResult(null); setAiStyleInput(''); }}
                        >
                            <div
                                className={`w-[360px] max-h-[420px] rounded-2xl border shadow-2xl flex flex-col ${
                                    isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                                }`}
                                onClick={e => e.stopPropagation()}
                            >
                                {/* 标题 */}
                                <div className={`px-5 py-4 border-b flex items-center gap-2 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                    <Sparkles size={16} className="text-amber-500" />
                                    <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{tUi("AI 风格助手")}</span>
                                    <div className="flex-1" />
                                    <button onClick={() => { setShowAIStyleChat(false); setAiStyleResult(null); setAiStyleInput(''); }}
                                        className={`p-1 rounded-lg ${isDark ? 'hover:bg-zinc-800 text-zinc-500' : 'hover:bg-zinc-100 text-zinc-400'}`}>
                                        <X size={14} />
                                    </button>
                                </div>
                                {/* 内容 */}
                                <div className="flex-1 p-5 space-y-3 overflow-y-auto minimal-scrollbar">
                                    <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                        {tUi("描述你想要的视觉风格，AI 会帮你生成对应的提示词标签。")}</p>
                                    <textarea
                                        value={aiStyleInput}
                                        onChange={e => setAiStyleInput(e.target.value)}
                                        placeholder={tUi("例如：像宫崎骏动画那种温暖的手绘风格...")}
                                        rows={3}
                                        className={`w-full text-xs rounded-lg border p-3 resize-none outline-none transition-all ${
                                            isDark
                                                ? 'bg-zinc-800 border-zinc-700 text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500'
                                                : 'bg-zinc-50 border-zinc-200 text-zinc-700 placeholder:text-zinc-400 focus:border-amber-500'
                                        }`}
                                    />
                                    <button
                                        onClick={async () => {
                                            if (!aiStyleInput.trim() || !onGenerateStyleWithAI) return;
                                            const result = await onGenerateStyleWithAI(aiStyleInput);
                                            if (result) setAiStyleResult(result);
                                        }}
                                        disabled={isGeneratingStyle || !aiStyleInput.trim()}
                                        className={`w-full h-8 flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg transition-all ${
                                            isGeneratingStyle || !aiStyleInput.trim()
                                                ? isDark ? 'bg-zinc-800 text-zinc-600' : 'bg-zinc-100 text-zinc-400'
                                                : isDark ? 'bg-amber-500 hover:bg-amber-400 text-black' : 'bg-amber-500 hover:bg-amber-600 text-white'
                                        }`}
                                    >
                                        {isGeneratingStyle ? <><Loader2 size={12} className="animate-spin" />{tUi(" 生成中...")}</> : <><Sparkles size={12} />{tUi(" 生成风格")}</>}
                                    </button>

                                    {/* AI 结果 */}
                                    {aiStyleResult && (
                                        <div className={`p-3 rounded-lg border space-y-2 ${isDark ? 'bg-zinc-800/50 border-amber-500/30' : 'bg-amber-50 border-amber-200'}`}>
                                            <div className="flex items-center gap-2">
                                                <span className={`text-xs font-bold px-2 py-0.5 rounded ${isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-700'}`}>{aiStyleResult.label}</span>
                                            </div>
                                            <p className={`text-[10px] leading-relaxed break-all ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{aiStyleResult.prompt}</p>
                                            <button
                                                onClick={() => {
                                                    if (onAddCustomStyle && aiStyleResult) {
                                                        const s = onAddCustomStyle(aiStyleResult.label, aiStyleResult.prompt);
                                                        setSelectedArtStyle(s.id);
                                                        setShowAIStyleChat(false);
                                                        setAiStyleResult(null);
                                                        setAiStyleInput('');
                                                    }
                                                }}
                                                className={`w-full h-7 flex items-center justify-center gap-1.5 text-[10px] font-medium rounded-lg transition-all ${
                                                    isDark ? 'bg-green-600 hover:bg-green-500 text-white' : 'bg-green-500 hover:bg-green-600 text-white'
                                                }`}
                                            >
                                                <Plus size={11} />{tUi(" 添加到我的风格")}</button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    , document.body)}

                    {/* ===== 管理风格标签弹窗 - 通过 Portal 在画布中心弹出 ===== */}
                    {showStyleManager && ReactDOM.createPortal(
                        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/45"
                            onClick={() => { setShowStyleManager(false); setEditingStyleId(null); setNewStyleLabel(''); setNewStylePrompt(''); }}
                        >
                            <div
                                className={`w-[400px] max-h-[560px] rounded-2xl border shadow-2xl flex flex-col ${
                                    isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                                }`}
                                onClick={e => e.stopPropagation()}
                            >
                                {/* 标题 */}
                                <div className={`px-5 py-4 border-b flex items-center gap-2 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                    <Palette size={16} className="text-amber-500" />
                                    <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{tUi("管理风格标签")}</span>
                                    <div className="flex-1" />
                                    <button onClick={() => { setShowStyleManager(false); setEditingStyleId(null); }}
                                        className={`p-1 rounded-lg ${isDark ? 'hover:bg-zinc-800 text-zinc-500' : 'hover:bg-zinc-100 text-zinc-400'}`}>
                                        <X size={14} />
                                    </button>
                                </div>

                                {/* 说明 */}
                                <div className={`mx-5 mt-3 px-3 py-2 rounded-lg text-[10px] leading-relaxed ${isDark ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-blue-50 text-blue-600 border border-blue-200'}`}>
                                    {tUi("您可以自定义风格标签。标签名称将显示在选择器中，提示词内容将在 AI 提取时注入到生成风格中。")}</div>

                                {/* 列表 */}
                                <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2 minimal-scrollbar">
                                    {/* 内置标签 (只读展示) */}
                                    {BUILT_IN_STYLES.map(s => (
                                        <div key={s.id} className={`p-3 rounded-xl border ${isDark ? 'bg-zinc-800/40 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                                            <div className="flex items-center gap-2">
                                                <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${isDark ? 'bg-zinc-700 text-zinc-300' : 'bg-zinc-200 text-zinc-700'}`}>{s.label}</span>
                                                <span className={`text-[9px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("内置")}</span>
                                            </div>
                                            <p className={`mt-1.5 text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{s.prompt}</p>
                                        </div>
                                    ))}

                                    {/* 自定义标签 (可编辑删除) */}
                                    {customStyles.map(s => (
                                        <div key={s.id} className={`p-3 rounded-xl border ${isDark ? 'bg-zinc-800/60 border-amber-500/20' : 'bg-amber-50/50 border-amber-200'}`}>
                                            {editingStyleId === s.id ? (
                                                <div className="space-y-2">
                                                    <div className="flex gap-2">
                                                        <div className="flex-1">
                                                            <label className={`text-[9px] mb-0.5 block ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("标签名称")}</label>
                                                            <input
                                                                value={editLabel}
                                                                onChange={e => setEditLabel(e.target.value)}
                                                                className={`w-full h-7 px-2 text-[11px] rounded-lg border outline-none ${
                                                                    isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-700'
                                                                }`}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <label className={`text-[9px] mb-0.5 block ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("注入的提示词内容")}</label>
                                                        <textarea
                                                            value={editPrompt}
                                                            onChange={e => setEditPrompt(e.target.value)}
                                                            rows={2}
                                                            className={`w-full text-[10px] rounded-lg border p-2 resize-none outline-none minimal-scrollbar ${
                                                                isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-700'
                                                            }`}
                                                        />
                                                    </div>
                                                    <div className="flex gap-1.5 justify-end">
                                                        <button onClick={() => setEditingStyleId(null)}
                                                            className={`px-2.5 py-1 text-[10px] rounded-lg ${isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-500 hover:bg-zinc-100'}`}>
                                                            {tUi("取消")}</button>
                                                        <button
                                                            onClick={() => {
                                                                if (editLabel.trim() && editPrompt.trim()) {
                                                                    onUpdateCustomStyle?.(s.id, editLabel, editPrompt);
                                                                    setEditingStyleId(null);
                                                                }
                                                            }}
                                                            className={`px-2.5 py-1 text-[10px] rounded-lg font-medium ${isDark ? 'bg-amber-500 text-black' : 'bg-amber-500 text-white'}`}>
                                                            <Check size={10} className="inline mr-0.5" />{tUi(" 保存")}</button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="flex items-center gap-2">
                                                        <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${isDark ? 'bg-amber-500/20 text-amber-400' : 'bg-amber-100 text-amber-700'}`}>{s.label}</span>
                                                        <div className="flex-1" />
                                                        <button
                                                            onClick={() => { setEditingStyleId(s.id); setEditLabel(s.label); setEditPrompt(s.prompt); }}
                                                            className={`p-1 rounded ${isDark ? 'text-zinc-600 hover:text-zinc-300 hover:bg-zinc-700' : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200'}`}
                                                            title={tUi("编辑")}
                                                        >
                                                            <Pencil size={11} />
                                                        </button>
                                                        <button
                                                            onClick={() => onRemoveCustomStyle?.(s.id)}
                                                            className={`p-1 rounded ${isDark ? 'text-zinc-600 hover:text-red-400 hover:bg-zinc-700' : 'text-zinc-400 hover:text-red-500 hover:bg-red-50'}`}
                                                            title={tUi("删除")}
                                                        >
                                                            <Trash2 size={11} />
                                                        </button>
                                                    </div>
                                                    <p className={`mt-1.5 text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{s.prompt}</p>
                                                </>
                                            )}
                                        </div>
                                    ))}

                                    {/* 新增自定义风格 */}
                                    <div className={`p-3 rounded-xl border border-dashed ${isDark ? 'border-zinc-700' : 'border-zinc-300'}`}>
                                        <div className="space-y-2">
                                            <div className="flex gap-2">
                                                <div className="w-1/3">
                                                    <label className={`text-[9px] mb-0.5 block ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("标签名称")}</label>
                                                    <input
                                                        value={newStyleLabel}
                                                        onChange={e => setNewStyleLabel(e.target.value)}
                                                        placeholder={tUi("如: 赛博朋克")}
                                                        className={`w-full h-7 px-2 text-[11px] rounded-lg border outline-none ${
                                                            isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 placeholder:text-zinc-600' : 'bg-white border-zinc-200 text-zinc-700 placeholder:text-zinc-400'
                                                        }`}
                                                    />
                                                </div>
                                                <div className="flex-1">
                                                    <label className={`text-[9px] mb-0.5 block ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("注入的提示词内容")}</label>
                                                    <input
                                                        value={newStylePrompt}
                                                        onChange={e => setNewStylePrompt(e.target.value)}
                                                        placeholder="English style prompt..."
                                                        className={`w-full h-7 px-2 text-[11px] rounded-lg border outline-none ${
                                                            isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 placeholder:text-zinc-600' : 'bg-white border-zinc-200 text-zinc-700 placeholder:text-zinc-400'
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => {
                                                    if (newStyleLabel.trim() && newStylePrompt.trim() && onAddCustomStyle) {
                                                        onAddCustomStyle(newStyleLabel, newStylePrompt);
                                                        setNewStyleLabel('');
                                                        setNewStylePrompt('');
                                                    }
                                                }}
                                                disabled={!newStyleLabel.trim() || !newStylePrompt.trim()}
                                                className={`w-full h-7 flex items-center justify-center gap-1 text-[10px] font-medium rounded-lg transition-all ${
                                                    !newStyleLabel.trim() || !newStylePrompt.trim()
                                                        ? isDark ? 'bg-zinc-800 text-zinc-600' : 'bg-zinc-100 text-zinc-400'
                                                        : isDark ? 'bg-amber-500 hover:bg-amber-400 text-black' : 'bg-amber-500 hover:bg-amber-600 text-white'
                                                }`}
                                            >
                                                <Plus size={11} />{tUi(" 添加自定义风格")}</button>
                                        </div>
                                    </div>
                                </div>

                                {/* 底部 */}
                                <div className={`px-5 py-3 border-t flex items-center justify-end gap-2 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                                    <button
                                        onClick={() => { setShowStyleManager(false); setEditingStyleId(null); }}
                                        className={`px-4 py-1.5 text-xs font-medium rounded-lg transition-all ${
                                            isDark ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                                        }`}
                                    >
                                        {tUi("关闭")}</button>
                                </div>
                            </div>
                        </div>
                    , document.body)}

                    {/* 提取结果展示 */}
                    <div className="sw-detail-results flex-1 overflow-y-auto custom-scrollbar">
                        {hasSettings && <>
                        <div className="sw-results-heading"><div><h2>{tUi("视觉设定库")}</h2><p>{tUi("检查设定描述，展开卡片预览提示词，按需发送到言绘或画布。")}</p></div><button className="sw-secondary" onClick={() => setActiveTab('shots')}>{tUi("规划镜头 ")}<Camera size={14} /></button></div>
                        <div className="sw-result-filters" aria-label={tUi("设定分类")}>{([['all', '全部'], ['characters', '角色'], ['scenes', '场景'], ['props', '道具']] as const).map(([key, label]) => <button key={key} aria-pressed={settingFilter === key} onClick={() => setSettingFilter(key)}>{label}<small>{key === 'all' ? Object.values(project.extraction || {}).reduce((sum, items) => sum + items.length, 0) : project.extraction?.[key]?.length || 0}</small></button>)}</div>
                        </>}
                        {hasSettings && project.extraction ? (
                            <div className="sw-settings-collection">
                                {settingFilter !== 'all' && !project.extraction[settingFilter].length && <p className="sw-setting-source-note">{tUi('暂无此类设定，可切换「全部」查看，或在下方补充提取。')}</p>}
                                {/* 展开编辑按钮 */}
                                <button
                                    onClick={() => setExpandedModal({ type: 'settings' })}
                                    className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] font-medium transition-all ${
                                        isDark
                                            ? 'bg-zinc-800/60 border border-zinc-700/50 text-zinc-400 hover:text-violet-400 hover:bg-violet-500/10 hover:border-violet-500/30'
                                            : 'bg-zinc-50 border border-zinc-200 text-zinc-500 hover:text-violet-600 hover:bg-violet-50 hover:border-violet-300'
                                    }`}
                                    title={tUi("展开编辑查看")}
                                >
                                    <Maximize2 size={11} />
                                    {tUi("展开查看全部设定")}</button>
                                {/* 角色列表 */}
                                {(settingFilter === 'all' || settingFilter === 'characters') && project.extraction.characters.length > 0 && (
                                    <div>
                                        <div className={`px-1 py-1.5 flex items-center gap-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                            <User size={11} className={isDark ? 'text-red-400' : 'text-red-500'} />
                                            <span className={`text-[10px] font-medium ${isDark ? 'text-red-400' : 'text-red-600'}`}>
                                                {tUi("角色 (")}{project.extraction.characters.length})
                                            </span>
                                        </div>
                                        <div className="sw-setting-grid">
                                            {project.extraction.characters.map((char) => (
                                                <div
                                                    key={char.id}
                                                    className={`sw-setting-card p-2 rounded-lg border cursor-pointer transition-all group/card ${
                                                        expandedCardId === char.id
                                                            ? isDark ? 'bg-zinc-800/80 border-red-500/40 ring-1 ring-red-500/20' : 'bg-red-50/50 border-red-300 ring-1 ring-red-200'
                                                            : isDark ? 'bg-zinc-900/50 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/50' : 'bg-white border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50'
                                                    }`}
                                                    onClick={() => setExpandedCardId(prev => prev === char.id ? null : char.id)}
                                                >
                                                    <div className="flex items-center gap-1.5 mb-1">
                                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                            char.role === '主角' ? 'bg-red-500' :
                                                            char.role === '反派' ? 'bg-purple-500' :
                                                            char.role === '配角' ? 'bg-blue-500' : 'bg-zinc-400'
                                                        }`} />
                                                        <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                                            {char.name}
                                                        </span>
                                                        <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                                                            char.role === '主角'
                                                                ? isDark ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-red-50 text-red-600 border border-red-200'
                                                                : char.role === '反派'
                                                                    ? isDark ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20' : 'bg-purple-50 text-purple-600 border border-purple-200'
                                                                    : isDark ? 'bg-zinc-800 text-zinc-400 border border-zinc-700' : 'bg-zinc-100 text-zinc-500 border border-zinc-200'
                                                        }`}>{char.role}</span>
                                                        <div className="flex-1" />
                                                        <ChevronDown size={12} className={`transition-transform ${isDark ? 'text-zinc-600' : 'text-zinc-400'} ${expandedCardId === char.id ? 'rotate-180' : ''}`} />
                                                    </div>
                                                    {char.description && (
                                                        <p className={`text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'} ${expandedCardId === char.id ? '' : 'line-clamp-2'}`}>
                                                            {char.description}
                                                        </p>
                                                    )}
                                                    {/* 展开后显示提示词和发送按钮 */}
                                                    {expandedCardId === char.id && (
                                                        <div className="mt-2 space-y-2">
                                                            {renderSettingSources(char)}
                                                            {char.visualPrompt && (
                                                                <div className={`p-2 rounded-md text-[10px] leading-relaxed break-all ${
                                                                    isDark ? 'bg-zinc-950 text-amber-300/80 border border-zinc-800' : 'bg-amber-50 text-amber-800 border border-amber-200'
                                                                }`}>
                                                                    {char.visualPrompt}
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); onSendItem?.(char, 'character'); }}
                                                                className={`w-full h-7 flex items-center justify-center gap-1.5 text-[10px] font-medium rounded-md transition-all ${
                                                                    isDark
                                                                        ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/20'
                                                                        : 'bg-red-50 text-red-600 hover:bg-red-100 border border-red-200'
                                                                }`}
                                                            >
                                                                <Send size={11} />
                                                                {tUi("发送内容")}</button>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* 场景列表 */}
                                {(settingFilter === 'all' || settingFilter === 'scenes') && project.extraction.scenes.length > 0 && (
                                    <div>
                                        <div className={`px-1 py-1.5 flex items-center gap-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                            <MapPin size={11} className={isDark ? 'text-green-400' : 'text-green-500'} />
                                            <span className={`text-[10px] font-medium ${isDark ? 'text-green-400' : 'text-green-600'}`}>
                                                {tUi("场景 (")}{project.extraction.scenes.length})
                                            </span>
                                        </div>
                                        <div className="sw-setting-grid">
                                            {project.extraction.scenes.map((scene) => (
                                                <div
                                                    key={scene.id}
                                                    className={`sw-setting-card p-2 rounded-lg border cursor-pointer transition-all group/card ${
                                                        expandedCardId === scene.id
                                                            ? isDark ? 'bg-zinc-800/80 border-green-500/40 ring-1 ring-green-500/20' : 'bg-green-50/50 border-green-300 ring-1 ring-green-200'
                                                            : isDark ? 'bg-zinc-900/50 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/50' : 'bg-white border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50'
                                                    }`}
                                                    onClick={() => setExpandedCardId(prev => prev === scene.id ? null : scene.id)}
                                                >
                                                    <div className="flex items-center gap-1.5 mb-1">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />
                                                        <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                                            {scene.name}
                                                        </span>
                                                        <div className="flex-1" />
                                                        <ChevronDown size={12} className={`transition-transform ${isDark ? 'text-zinc-600' : 'text-zinc-400'} ${expandedCardId === scene.id ? 'rotate-180' : ''}`} />
                                                    </div>
                                                    {scene.description && (
                                                        <p className={`text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'} ${expandedCardId === scene.id ? '' : 'line-clamp-2'}`}>
                                                            {scene.description}
                                                        </p>
                                                    )}
                                                    {expandedCardId === scene.id && (
                                                        <div className="mt-2 space-y-2">
                                                            {renderSettingSources(scene)}
                                                            {scene.visualPrompt && (
                                                                <div className={`p-2 rounded-md text-[10px] leading-relaxed break-all ${
                                                                    isDark ? 'bg-zinc-950 text-green-300/80 border border-zinc-800' : 'bg-green-50 text-green-800 border border-green-200'
                                                                }`}>
                                                                    {scene.visualPrompt}
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); onSendItem?.(scene, 'scene'); }}
                                                                className={`w-full h-7 flex items-center justify-center gap-1.5 text-[10px] font-medium rounded-md transition-all ${
                                                                    isDark
                                                                        ? 'bg-green-500/20 text-green-400 hover:bg-green-500/30 border border-green-500/20'
                                                                        : 'bg-green-50 text-green-600 hover:bg-green-100 border border-green-200'
                                                                }`}
                                                            >
                                                                <Send size={11} />
                                                                {tUi("发送内容")}</button>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* 道具列表 */}
                                {(settingFilter === 'all' || settingFilter === 'props') && project.extraction.props.length > 0 && (
                                    <div>
                                        <div className={`px-1 py-1.5 flex items-center gap-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                            <Package size={11} className={isDark ? 'text-amber-400' : 'text-amber-500'} />
                                            <span className={`text-[10px] font-medium ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                                                {tUi("道具 (")}{project.extraction.props.length})
                                            </span>
                                        </div>
                                        <div className="sw-setting-grid">
                                            {project.extraction.props.map((prop) => (
                                                <div
                                                    key={prop.id}
                                                    className={`sw-setting-card p-2 rounded-lg border cursor-pointer transition-all group/card ${
                                                        expandedCardId === prop.id
                                                            ? isDark ? 'bg-zinc-800/80 border-amber-500/40 ring-1 ring-amber-500/20' : 'bg-amber-50/50 border-amber-300 ring-1 ring-amber-200'
                                                            : isDark ? 'bg-zinc-900/50 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/50' : 'bg-white border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50'
                                                    }`}
                                                    onClick={() => setExpandedCardId(prev => prev === prop.id ? null : prop.id)}
                                                >
                                                    <div className="flex items-center gap-1.5 mb-1">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                                        <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                                            {prop.name}
                                                        </span>
                                                        {prop.owner && (
                                                            <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                                                                isDark ? 'bg-zinc-800 text-zinc-400 border border-zinc-700' : 'bg-zinc-100 text-zinc-500 border border-zinc-200'
                                                            }`}>
                                                                {tUi("属于: ")}{prop.owner}
                                                            </span>
                                                        )}
                                                        <div className="flex-1" />
                                                        <ChevronDown size={12} className={`transition-transform ${isDark ? 'text-zinc-600' : 'text-zinc-400'} ${expandedCardId === prop.id ? 'rotate-180' : ''}`} />
                                                    </div>
                                                    {prop.description && (
                                                        <p className={`text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-500'} ${expandedCardId === prop.id ? '' : 'line-clamp-2'}`}>
                                                            {prop.description}
                                                        </p>
                                                    )}
                                                    {expandedCardId === prop.id && (
                                                        <div className="mt-2 space-y-2">
                                                            {renderSettingSources(prop)}
                                                            {prop.visualPrompt && (
                                                                <div className={`p-2 rounded-md text-[10px] leading-relaxed break-all ${
                                                                    isDark ? 'bg-zinc-950 text-amber-300/80 border border-zinc-800' : 'bg-amber-50 text-amber-800 border border-amber-200'
                                                                }`}>
                                                                    {prop.visualPrompt}
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); onSendItem?.(prop, 'prop'); }}
                                                                className={`w-full h-7 flex items-center justify-center gap-1.5 text-[10px] font-medium rounded-md transition-all ${
                                                                    isDark
                                                                        ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/20'
                                                                        : 'bg-amber-50 text-amber-600 hover:bg-amber-100 border border-amber-200'
                                                                }`}
                                                            >
                                                                <Send size={11} />
                                                                {tUi("发送内容")}</button>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="sw-stage-empty"><Wand2 size={36} /><h2>{tUi(isExtracting ? '正在从剧本整理设定' : '从剧本中整理角色、场景和道具')}</h2><p>{tUi(extractionContext.sources.length ? '已自动关联剧本，点击下方「分析剧本」即可开始。' : '先在「剧本」页写入内容，设定页会自动关联。')}</p>
                                <button className="sw-secondary" onClick={() => setActiveTab('script')}>{tUi('查看剧本')}</button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ========== 展开编辑的模态框 ========== */}
            {expandedModal && ReactDOM.createPortal(
                <div
                    className="sw-editor-overlay fixed inset-0 z-[9999]"
                    onClick={() => setExpandedModal(null)}
                >
                    <div
                        className={`sw-editor-window absolute rounded-2xl border shadow-2xl flex flex-col overflow-hidden pointer-events-auto ${
                            isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                        }`}
                        onClick={e => e.stopPropagation()}
                    >
                        {/* 模态框头部 */}
                        <div className={`px-6 py-4 border-b flex items-center gap-3 shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                            {expandedModal.type === 'shots' && (() => {
                                const ep = project.episodes.find(e => e.id === expandedModal.episodeId);
                                return (
                                    <>
                                        <Camera size={18} className="text-violet-500" />
                                        <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                            Ep{ep?.index} {ep?.title}
                                        </span>
                                        <span className={`text-xs px-2 py-0.5 rounded-full ${isDark ? 'bg-violet-500/10 text-violet-400 border border-violet-500/20' : 'bg-violet-50 text-violet-600 border border-violet-200'}`}>
                                            {ep?.scenes?.length || 0}{tUi(" 场")}</span>
                                    </>
                                );
                            })()}
                            {expandedModal.type === 'script' && (() => {
                                const ep = project.episodes.find(e => e.id === expandedModal.episodeId);
                                return (
                                    <>
                                        <FileText size={18} className="text-amber-500" />
                                        <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                            Ep{ep?.index} {ep?.title}
                                        </span>
                                        {ep?.durationSeconds && (
                                            <span className={`text-xs px-2 py-0.5 rounded-full ${isDark ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'bg-amber-50 text-amber-600 border border-amber-200'}`}>
                                                {ep.durationSeconds}s
                                            </span>
                                        )}
                                    </>
                                );
                            })()}
                            {expandedModal.type === 'settings' && (
                                <>
                                    <Settings size={18} className="text-violet-500" />
                                    <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                        {tUi("角色 / 场景 / 道具 设定")}</span>
                                </>
                            )}
                            <div className="flex-1" />
                            <button
                                onClick={() => setExpandedModal(null)}
                                className={`p-2 rounded-lg transition-colors ${isDark ? 'hover:bg-zinc-800 text-zinc-400' : 'hover:bg-zinc-100 text-zinc-500'}`}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {/* 模态框内容 - min-w-0 保证 flex 子项可收缩，宽度随模态框自适应 */}
                        <div className="flex-1 min-w-0 overflow-y-auto minimal-scrollbar p-6">

                            {/* ===== 镜头 - 场次展开视图 ===== */}
                            {expandedModal.type === 'shots' && (() => {
                                const ep = project.episodes.find(e => e.id === expandedModal.episodeId);
                                if (!ep?.scenes || ep.scenes.length === 0) return (
                                    <div className={`flex items-center justify-center h-full text-sm ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("暂无场次数据")}</div>
                                );
                                return (
                                    <div className="space-y-4">
                                        {ep.scenes.map((scene, si) => {
                                            const conceptGenKeyPrefix = `${ep.id}__${scene.sceneNumber}`;
                                            const isConceptGenerating = !!isGeneratingConcept?.startsWith(conceptGenKeyPrefix);
                                            const conceptGridSizes: Array<4 | 6 | 9 | 25> = [4, 6, 9, 25];
                                            const getPromptForGrid = (g: 4 | 6 | 9 | 25) => g === 25 ? scene.conceptPrompt : g === 4 ? scene.conceptPrompt4 : g === 6 ? scene.conceptPrompt6 : scene.conceptPrompt9;
                                            const hasAnyConceptPrompt = conceptGridSizes.some(g => !!getPromptForGrid(g));

                                            return (
                                                <div key={si} className={`p-5 rounded-xl border transition-all ${
                                                    isDark ? 'bg-zinc-800/40 border-zinc-700/60' : 'bg-zinc-50 border-zinc-200'
                                                }`}>
                                                    {/* 场次头部 */}
                                                    <div className={`flex flex-wrap items-center gap-2 mb-3 pb-3 border-b ${isDark ? 'border-zinc-700' : 'border-zinc-200'}`}>
                                                        <span className={`text-sm font-black px-2.5 py-1 rounded-lg shrink-0 ${isDark ? 'bg-violet-500/20 text-violet-400' : 'bg-violet-100 text-violet-700'}`}>
                                                            S{scene.sceneNumber}
                                                        </span>
                                                        {scene.location && (
                                                            <span className={`text-xs truncate max-w-[40%] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`} title={scene.location}>
                                                                {scene.location}
                                                            </span>
                                                        )}
                                                        <div className="flex-1 min-w-0" />
                                                        {/* 4/6/9/25 宫格：每组仅一个「X宫格」标签 + 生成 / 发送 */}
                                                        {conceptGridSizes.map((gridSize) => {
                                                            const genKey = `${conceptGenKeyPrefix}__${gridSize}`;
                                                            const isThisGenerating = isGeneratingConcept === genKey;
                                                            const hasPrompt = !!getPromptForGrid(gridSize);
                                                            return (
                                                                <div
                                                                    key={gridSize}
                                                                    className={`flex items-center gap-1 shrink-0 rounded-lg border ${isDark ? 'bg-zinc-800/60 border-zinc-700' : 'bg-zinc-100 border-zinc-200'}`}
                                                                >
                                                                    <span className={`px-2 py-1 text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{gridSize}{tUi("宫格")}</span>
                                                                    <button
                                                                        onClick={() => onGenerateSceneConcept?.(ep.id, scene.sceneNumber, shotArtStyle, gridSize)}
                                                                        disabled={isConceptGenerating}
                                                                        className={`px-1.5 py-1 rounded text-xs font-medium flex items-center gap-0.5 transition-all ${
                                                                            isConceptGenerating ? 'opacity-50 cursor-wait' : isDark ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                                                                        }`}
                                                                        title={hasPrompt ? tUi("重新生成{0}宫格", gridSize) : tUi("生成{0}宫格", gridSize)}
                                                                    >
                                                                        {isThisGenerating ? <Loader2 size={10} className="animate-spin" /> : <Wand2 size={10} />}
                                                                        {tUi("生成")}</button>
                                                                    {hasPrompt && (
                                                                        <button
                                                                            onClick={() => onSendScene?.(ep.id, scene, gridSize)}
                                                                            className={`px-1.5 py-1 rounded text-xs font-medium flex items-center gap-0.5 ${isDark ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'}`}
                                                                            title={tUi("{0}宫格发送内容", gridSize)}
                                                                        >
                                                                            <Send size={10} />{tUi(" 发送")}</button>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>

                                                    {/* 正文内容 - 可编辑 */}
                                                    <div className="mb-3">
                                                        <label className={`text-xs font-medium mb-1.5 block ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("场次内容")}</label>
                                                        <textarea
                                                            value={scene.content}
                                                            readOnly={busy}
                                                            onChange={e => handleUpdateScene(ep.id, scene.sceneNumber, { content: e.target.value })}
                                                            className={`w-full text-sm leading-relaxed p-3 rounded-lg resize-none outline-none transition-colors minimal-scrollbar ${
                                                                isDark
                                                                    ? 'bg-zinc-900 border border-zinc-700 text-zinc-300 placeholder-zinc-600 focus:border-violet-500/50'
                                                                    : 'bg-white border border-zinc-200 text-zinc-700 placeholder-zinc-400 focus:border-violet-400'
                                                            }`}
                                                            rows={Math.min(Math.max(scene.content.split('\n').length + 1, 4), 12)}
                                                        />
                                                    </div>

                                                    {/* 镜头发送内容：整体发送 + 文本整体显示 */}
                                                    {scene.content.trim() && (
                                                        <div className="mb-3">
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <label className={`text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("视频镜头")}</label>
                                                                <button
                                                                    onClick={() => onSendShot?.(ep.id, scene.sceneNumber, scene.content)}
                                                                    className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${isDark ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border border-emerald-200'}`}
                                                                    title={tUi("将本场次镜头完整发送内容")}
                                                                >
                                                                    <Send size={12} />{tUi(" 镜头整体发送内容")}</button>
                                                            </div>
                                                            <div className={`text-sm leading-relaxed whitespace-pre-wrap p-3 rounded-lg max-h-48 overflow-y-auto minimal-scrollbar ${isDark ? 'bg-zinc-900/60 text-zinc-400 border border-zinc-700' : 'bg-white border border-zinc-200 text-zinc-600'}`}>
                                                                {scene.content}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* 概念图提示词 - 4/6/9/25 可编辑 */}
                                                    {([25, 9, 6, 4] as const).map((gridSize) => {
                                                        const prompt = getPromptForGrid(gridSize);
                                                        const field = gridSize === 25 ? 'conceptPrompt' : gridSize === 4 ? 'conceptPrompt4' : gridSize === 6 ? 'conceptPrompt6' : 'conceptPrompt9';
                                                        return (
                                                            <div key={gridSize} className="mb-3">
                                                                <label className={`text-xs font-medium mb-1.5 flex items-center gap-1.5 ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>
                                                                    📋 {gridSize}{tUi("宫格概念图提示词")}</label>
                                                                <textarea
                                                                    value={prompt || ''}
                                                                    readOnly={busy}
                                                            onChange={e => handleUpdateScene(ep.id, scene.sceneNumber, { [field]: e.target.value })}
                                                                    placeholder={prompt ? undefined : tUi("点击上方「{0}宫格」生成", gridSize)}
                                                                    className={`w-full text-sm leading-relaxed p-3 rounded-lg resize-none outline-none transition-colors minimal-scrollbar ${
                                                                        isDark
                                                                            ? 'bg-violet-500/5 border border-violet-500/20 text-zinc-300 focus:border-violet-500/40'
                                                                            : 'bg-violet-50 border border-violet-100 text-zinc-700 focus:border-violet-300'
                                                                    }`}
                                                                    rows={prompt ? Math.min(Math.max(prompt.split('\n').length + 1, 4), 10) : 3}
                                                                />
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })()}

                            {/* ===== 剧本 - 单集展开视图 ===== */}
                            {expandedModal.type === 'script' && (() => {
                                const ep = project.episodes.find(e => e.id === expandedModal.episodeId);
                                if (!ep) return (
                                    <div className={`flex items-center justify-center h-full text-sm ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("未找到该集")}</div>
                                );
                                if (!ep.segmentDetail) return <ScriptEpisodeEditor key={ep.id} episode={ep} busy={busy} onUpdate={onUpdateEpisode} onStory={onGenerateStory} onScript={onGenerateEpisode} />;
                                return (
                                    <div className="space-y-4">
                                        {/* 情绪关键词 */}
                                        {ep.emotionKeywords && ep.emotionKeywords.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                                {ep.emotionKeywords.map((kw, i) => (
                                                    <span key={i} className={`text-xs px-2.5 py-1 rounded-full ${
                                                        isDark
                                                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                                                    }`}>{kw}</span>
                                                ))}
                                            </div>
                                        )}

                                        {/* 8 要素结构化展示（时长模式） */}
                                        {ep.segmentDetail && (
                                            <div className={`grid grid-cols-2 gap-3 p-4 rounded-xl border ${isDark ? 'bg-zinc-800/40 border-zinc-700/60' : 'bg-zinc-50 border-zinc-200'}`}>
                                                {[
                                                    { label: '1. 主题', value: ep.segmentDetail.subject, color: 'violet' },
                                                    { label: '2. 环境', value: ep.segmentDetail.setting, color: 'violet' },
                                                    { label: '4. 镜头', value: ep.segmentDetail.camera, color: 'violet' },
                                                    { label: '5. 影像风格', value: ep.segmentDetail.visualStyle, color: 'violet' },
                                                    { label: '6. 声音', value: ep.segmentDetail.audio, color: 'violet' },
                                                    { label: '7. 衔接', value: ep.segmentDetail.transition, color: 'violet' },
                                                ].filter(item => item.value).map((item, idx) => (
                                                    <div key={idx} className="text-sm">
                                                        <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi(item.label)}</span>
                                                        <div className={`mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{item.value}</div>
                                                    </div>
                                                ))}
                                                {ep.segmentDetail.timeline && ep.segmentDetail.timeline.length > 0 && (
                                                    <div className="col-span-2 text-sm">
                                                        <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("3. 动作与时间线")}</span>
                                                        <div className="mt-2 space-y-1.5">
                                                            {ep.segmentDetail.timeline.map((t, ti) => (
                                                                <div key={ti} className={`flex gap-2 p-2 rounded-lg ${isDark ? 'bg-zinc-800/60' : 'bg-white'}`}>
                                                                    <span className={`shrink-0 font-mono text-xs font-bold px-2 py-0.5 rounded ${isDark ? 'bg-violet-500/20 text-violet-300' : 'bg-violet-100 text-violet-700'}`}>{t.timeRange}</span>
                                                                    <span className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{t.description}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                                {ep.segmentDetail.narration && (
                                                    <div className="col-span-2 text-sm">
                                                        <span className={`font-bold ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("8. 旁白")}</span>
                                                        <div className={`mt-1 italic ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>"{ep.segmentDetail.narration}"</div>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* Hook 概要 */}
                                        {ep.hookSummary && !ep.segmentDetail && (
                                            <div className={`p-3 rounded-xl text-sm ${isDark ? 'bg-zinc-800/50 text-zinc-400' : 'bg-zinc-50 text-zinc-500'}`}>
                                                <span className="mr-1.5">🪝</span>{ep.hookSummary}
                                            </div>
                                        )}

                                        {/* 剧本正文 - 可编辑 */}
                                        <div>
                                            <label className={`text-xs font-medium mb-2 block ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("剧本正文")}</label>
                                            <textarea
                                                value={ep.content}
                                                onChange={e => onUpdateEpisode(ep.id, { content: e.target.value })}
                                                placeholder={ep.segmentDetail ? tUi("8 要素结构已生成，也可在此编辑原始内容...") : tUi("点击 ▶ 按钮 AI 生成完整剧本，或手动输入...")}
                                                className={`w-full text-sm leading-relaxed p-4 rounded-xl resize-none outline-none transition-colors minimal-scrollbar ${
                                                    isDark
                                                        ? 'bg-zinc-900 border border-zinc-700 text-zinc-300 placeholder-zinc-600 focus:border-amber-500/30'
                                                        : 'bg-white border border-zinc-200 text-zinc-700 placeholder-zinc-400 focus:border-amber-400'
                                                }`}
                                                rows={Math.min(Math.max(ep.content.split('\n').length + 2, 8), 24)}
                                            />
                                        </div>

                                        {/* 扩写内容 */}
                                        {ep.expandedScript && (
                                            <div>
                                                <label className={`text-xs font-medium mb-2 block ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>{tUi("扩写分镜剧本")}</label>
                                                <textarea
                                                    value={ep.expandedScript}
                                                    onChange={e => onUpdateEpisode(ep.id, { expandedScript: e.target.value })}
                                                    className={`w-full text-sm leading-relaxed p-4 rounded-xl resize-none outline-none transition-colors minimal-scrollbar ${
                                                        isDark
                                                            ? 'bg-violet-500/5 border border-violet-500/20 text-zinc-300 focus:border-violet-500/40'
                                                            : 'bg-violet-50 border border-violet-100 text-zinc-700 focus:border-violet-300'
                                                    }`}
                                                    rows={Math.min(Math.max(ep.expandedScript.split('\n').length + 2, 8), 24)}
                                                />
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* ===== 设定 - 角色/场景/道具展开视图 ===== */}
                            {expandedModal.type === 'settings' && (() => {
                                if (!project.extraction) return (
                                    <div className={`flex items-center justify-center h-full text-sm ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("暂无提取数据")}</div>
                                );
                                return (
                                    <div className="space-y-6 min-w-0 w-full">
                                        {/* 角色 */}
                                        {project.extraction.characters.length > 0 && (
                                            <div className="min-w-0">
                                                <div className={`flex items-center gap-2 mb-3 ${isDark ? 'text-red-400' : 'text-red-600'}`}>
                                                    <User size={16} />
                                                    <span className="text-sm font-bold">{tUi("角色 (")}{project.extraction.characters.length})</span>
                                                </div>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                                                    {project.extraction.characters.map(char => (
                                                        <div key={char.id} className={`p-4 rounded-xl border transition-all min-w-0 overflow-hidden ${
                                                            isDark ? 'bg-zinc-800/40 border-zinc-700/60' : 'bg-zinc-50 border-zinc-200'
                                                        }`}>
                                                            <div className="flex items-center gap-2 mb-2">
                                                                <span className={`w-2 h-2 rounded-full ${
                                                                    char.role === '主角' ? 'bg-red-500' : char.role === '反派' ? 'bg-purple-500' : char.role === '配角' ? 'bg-blue-500' : 'bg-zinc-400'
                                                                }`} />
                                                                <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{char.name}</span>
                                                                <span className={`text-xs px-2 py-0.5 rounded-full ${
                                                                    char.role === '主角' ? isDark ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-red-50 text-red-600 border border-red-200'
                                                                    : char.role === '反派' ? isDark ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20' : 'bg-purple-50 text-purple-600 border border-purple-200'
                                                                    : isDark ? 'bg-zinc-700 text-zinc-400 border border-zinc-600' : 'bg-zinc-100 text-zinc-500 border border-zinc-200'
                                                                }`}>{char.role}</span>
                                                                <div className="flex-1" />
                                                                <button
                                                                    onClick={() => onSendItem?.(char, 'character')}
                                                                    className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-all ${
                                                                        isDark ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20' : 'bg-red-50 text-red-600 hover:bg-red-100 border border-red-200'
                                                                    }`}
                                                                >
                                                                    <Send size={11} />{tUi(" 发送内容")}</button>
                                                            </div>
                                                            {char.description && (
                                                                <p className={`text-sm leading-relaxed mb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{char.description}</p>
                                                            )}
                                                            {renderSettingSources(char)}
                                                            {char.visualPrompt && (
                                                                <div className={`p-3 rounded-lg text-sm leading-relaxed break-all ${
                                                                    isDark ? 'bg-zinc-900 text-amber-300/80 border border-zinc-800' : 'bg-amber-50 text-amber-800 border border-amber-200'
                                                                }`}>{char.visualPrompt}</div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* 场景 */}
                                        {project.extraction.scenes.length > 0 && (
                                            <div className="min-w-0">
                                                <div className={`flex items-center gap-2 mb-3 ${isDark ? 'text-green-400' : 'text-green-600'}`}>
                                                    <MapPin size={16} />
                                                    <span className="text-sm font-bold">{tUi("场景 (")}{project.extraction.scenes.length})</span>
                                                </div>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                                                    {project.extraction.scenes.map(scene => (
                                                        <div key={scene.id} className={`p-4 rounded-xl border transition-all min-w-0 overflow-hidden ${
                                                            isDark ? 'bg-zinc-800/40 border-zinc-700/60' : 'bg-zinc-50 border-zinc-200'
                                                        }`}>
                                                            <div className="flex items-center gap-2 mb-2">
                                                                <span className="w-2 h-2 rounded-full bg-green-500" />
                                                                <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{scene.name}</span>
                                                                <div className="flex-1" />
                                                                <button
                                                                    onClick={() => onSendItem?.(scene, 'scene')}
                                                                    className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-all ${
                                                                        isDark ? 'bg-green-500/10 text-green-400 hover:bg-green-500/20 border border-green-500/20' : 'bg-green-50 text-green-600 hover:bg-green-100 border border-green-200'
                                                                    }`}
                                                                >
                                                                    <Send size={11} />{tUi(" 发送内容")}</button>
                                                            </div>
                                                            {scene.description && (
                                                                <p className={`text-sm leading-relaxed mb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{scene.description}</p>
                                                            )}
                                                            {renderSettingSources(scene)}
                                                            {scene.visualPrompt && (
                                                                <div className={`p-3 rounded-lg text-sm leading-relaxed break-all ${
                                                                    isDark ? 'bg-zinc-900 text-green-300/80 border border-zinc-800' : 'bg-green-50 text-green-800 border border-green-200'
                                                                }`}>{scene.visualPrompt}</div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* 道具 */}
                                        {project.extraction.props.length > 0 && (
                                            <div className="min-w-0">
                                                <div className={`flex items-center gap-2 mb-3 ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                                                    <Package size={16} />
                                                    <span className="text-sm font-bold">{tUi("道具 (")}{project.extraction.props.length})</span>
                                                </div>
                                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
                                                    {project.extraction.props.map(prop => (
                                                        <div key={prop.id} className={`p-4 rounded-xl border transition-all min-w-0 overflow-hidden ${
                                                            isDark ? 'bg-zinc-800/40 border-zinc-700/60' : 'bg-zinc-50 border-zinc-200'
                                                        }`}>
                                                            <div className="flex items-center gap-2 mb-2">
                                                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                                                <span className={`text-sm font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{prop.name}</span>
                                                                {prop.owner && (
                                                                    <span className={`text-xs px-2 py-0.5 rounded-full ${isDark ? 'bg-zinc-700 text-zinc-400 border border-zinc-600' : 'bg-zinc-100 text-zinc-500 border border-zinc-200'}`}>
                                                                        {tUi("属于: ")}{prop.owner}
                                                                    </span>
                                                                )}
                                                                <div className="flex-1" />
                                                                <button
                                                                    onClick={() => onSendItem?.(prop, 'prop')}
                                                                    className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-all ${
                                                                        isDark ? 'bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 border border-amber-500/20' : 'bg-amber-50 text-amber-600 hover:bg-amber-100 border border-amber-200'
                                                                    }`}
                                                                >
                                                                    <Send size={11} />{tUi(" 发送内容")}</button>
                                                            </div>
                                                            {prop.description && (
                                                                <p className={`text-sm leading-relaxed mb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{prop.description}</p>
                                                            )}
                                                            {renderSettingSources(prop)}
                                                            {prop.visualPrompt && (
                                                                <div className={`p-3 rounded-lg text-sm leading-relaxed break-all ${
                                                                    isDark ? 'bg-zinc-900 text-amber-300/80 border border-zinc-800' : 'bg-amber-50 text-amber-800 border border-amber-200'
                                                                }`}>{prop.visualPrompt}</div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                </div>
            , document.body)}
        </>
    );

    if (!isOpen) return null;
    const closeLibrary = () => setShowHistory(false);
    return <div className={`sw-workspace${isDark ? '' : ' is-light'}${showHistory ? ' is-library' : ''}`}>
        {showHistory ? <ScriptWriterHistory revisions={project.revisions || []} onOpenRevision={revision => { onOpenRevision(revision); closeLibrary(); }} projects={projectMetas} currentId={currentProjectId} busy={busy} onNew={() => { onNewProject(); closeLibrary(); }} onSwitch={id => { onSwitchProject(id); closeLibrary(); }} onDelete={onDeleteProject} onBack={onClose} /> : null}
        {showHistory ? null : <main className="sw-main">
            <header className="sw-header"><button aria-label={tUi("返回工具箱")} title={tUi("返回工具箱")} onClick={onClose}><ArrowLeft size={18} /></button><div><span>{tUi("工具箱 / 剧本创作")}</span><input aria-label={tUi("剧本名称")} value={project.name} onChange={e => onSetProjectName(e.target.value)} /></div><span className="sw-spacer" /><small>{busy ? tUi("创作进行中") : tUi("自动保存")}</small>{busy && <button aria-label={tUi("停止生成")} title={tUi("停止生成")} onClick={onCancelGeneration}><X size={16} /></button>}<button type="button" className="sw-library-btn" aria-label={tUi("创作历史")} title={tUi("创作历史")} onClick={() => setShowHistory(true)}><History size={17} /><span>{tUi("创作历史")}</span></button></header>
            <div className="sw-content">{innerContent}</div>
            {(() => { const lines = (generationThought || '').split(/[\n。！？；]/).map(item => item.trim()).filter(Boolean); const line = lines.at(-1) || (generationProgress ? tUi(generationProgress) : ''); return line ? <div className="sw-generation-progress" role="status"><span key={lines.length || line} className="sw-generation-line">{line}</span></div> : null; })()}
            {activeTab === 'script' && <ScriptWriterComposer isDark={isDark} project={project} chatModels={chatModels} scriptModel={scriptModel} scriptEffort={scriptEffort} onSetScriptEffort={onSetScriptEffort} scriptPlatformGroup={scriptPlatformGroup} onSetScriptPlatformGroup={onSetScriptPlatformGroup} onSetOutline={onSetOutline} onImportTxt={onImportTxt} onSetScriptModel={onSetScriptModel} onSetScriptPromptCustom={onSetScriptPromptCustom} onSetScriptSkillId={onSetScriptSkillId} onSetEpisodeCount={onSetEpisodeCount} onSmartSplit={onSmartSplit} onSmartSplitByDuration={onSmartSplitByDuration} onAddEpisode={onAddEpisode} onDirectEpisode={onDirectEpisode} onCancelGeneration={onCancelGeneration} splitProgress={splitProgress} busy={busy} />}
            {activeTab === 'shots' && <ScriptShotControls key={project.id} isDark={isDark} episodes={longEps} selectedId={focusedEpisode?.id} onSelect={id => { onSelectEpisode(id); setExpandedEpisodeId(id); setExpandedSceneKey(null); }}
                            onWrite={() => setActiveTab('script')} onUpdateEpisode={onUpdateEpisode} onGenerateEpisode={onGenerateEpisode} onCancelGeneration={onCancelGeneration} chatModels={chatModels} scriptModel={scriptModel} onSetScriptModel={onSetScriptModel} scriptEffort={scriptEffort} onSetScriptEffort={onSetScriptEffort} scriptPlatformGroup={scriptPlatformGroup} onSetScriptPlatformGroup={onSetScriptPlatformGroup}
                            style={shotArtStyle} onStyle={setShotArtStyle} styles={allStyles} busy={busy}
                            onStyleAssistant={() => setShotShowAIStyleChat(true)} onManageStyles={() => setShotShowStyleManager(true)} />}
            {activeTab === 'settings' && <ScriptExtractionControls key={project.id} isDark={isDark} chatModels={chatModels} scriptModel={scriptModel} scriptEffort={scriptEffort} onSetScriptEffort={onSetScriptEffort} scriptPlatformGroup={scriptPlatformGroup} onSetScriptPlatformGroup={onSetScriptPlatformGroup} extractionModelId={extractionModelId} onSetExtractionModelId={onSetExtractionModelId}
                        extractionSkillId={extractionSkillId} onSetExtractionSkillId={onSetExtractionSkillId} context={extractionContext} hasSettings={hasSettings} stale={settingsStale} onWrite={() => setActiveTab('script')} onCancelGeneration={onCancelGeneration}
                        onExtract={onExtract} onExtractManual={onExtractManual} extractProgress={extractProgress} busy={busy}
                        style={selectedArtStyle} onStyle={setSelectedArtStyle} styles={allStyles} onStyleAssistant={() => setShowAIStyleChat(true)} onManageStyles={() => setShowStyleManager(true)} />}
        </main>}
    </div>;
};

export const ScriptWriterPanel = memo(ScriptWriterPanelComponent);
export default ScriptWriterPanel;
