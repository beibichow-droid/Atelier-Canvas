import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import { MediaAdjustPanelChrome } from './mediaAdjust/MediaAdjustPanelChrome';
import { ChatModelDropdown, type ChatModelDropdownActive } from './ChatModelDropdown';
import { NodeParamDropdown } from './NodeParamDropdown';
import { GeminiApiFormatDropdown } from './GeminiApiFormatDropdown';
import { PlatformGroupPicker } from './PlatformGroupPicker';
import { ReasoningEffortDropdown } from './ReasoningEffortDropdown';
import { MoodPad } from './moodPad/MoodPad';
import { MoodFaceSketch } from './moodPad/MoodFaceSketch';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import {
    normalizeMoodAdjustSettings,
    resolveMoodLabel,
    selectedMoodFace,
    type MoodAdjustSettings,
    type MoodFace,
} from '../../utils/moodAdjust';
import { analyzeMoodFaces, mergeAnalyzedMoodFaces, MOOD_ANALYZE_STATUS } from '../../utils/moodFaceAnalyze';
import { isGeminiChatModel, normalizeGeminiApiFormat, type GeminiChatApiFormat } from '../../utils/geminiChatApi';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import {
    normalizeReasoningEffortForModel,
    resolveMergedChatModelSelection,
    supportsReasoningEffortForModel,
    type ReasoningEffort,
} from '../../utils/reasoningEffort';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface MoodAdjustPanelProps {
    settings?: unknown;
    onChange?: (settings: MoodAdjustSettings) => void;
    previewImageUrl?: string;
    onClose?: () => void;
    onGenerate: (settings: MoodAdjustSettings) => void;
    apiConfigs?: ApiConfig[];
    globalApiKey?: string;
    nodeId?: string;
    picking?: boolean;
    onPickingChange?: (picking: boolean) => void;
    onAnalyzingChange?: (analyzing: boolean) => void;
    isDark?: boolean;
}

export const MoodAdjustPanel: React.FC<MoodAdjustPanelProps> = ({
    settings,
    onChange,
    previewImageUrl,
    onClose,
    onGenerate,
    apiConfigs = [],
    globalApiKey = '',
    nodeId = 'mood-adjust',
    picking = false,
    onPickingChange,
    onAnalyzingChange,
    isDark = true,
}) => {
    useUiLanguage();
    const [draft, setDraft] = useState(() => normalizeMoodAdjustSettings(settings));
    const [status, setStatus] = useState('');
    const [analyzing, setAnalyzing] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const abortRef = useRef<AbortController | null>(null);
    const chatModels = useMemo(() => apiConfigs.filter((item) => item.type === 'Chat'), [apiConfigs]);

    const commit = (next: MoodAdjustSettings) => {
        setDraft(next);
        onChange?.(next);
    };

    useEffect(() => {
        setDraft(normalizeMoodAdjustSettings(settings));
    }, [settings]);

    useEffect(() => {
        if (!chatModels[0]) return;
        setDraft((prev) => {
            const analyzeModelId = prev.analyzeModelId || chatModels[0].id;
            const analyzePlatformGroup =
                prev.analyzePlatformGroup || getModelSettings(analyzeModelId)?.platformGroup || '';
            if (prev.analyzeModelId === analyzeModelId && prev.analyzePlatformGroup === analyzePlatformGroup) {
                return prev;
            }
            return { ...prev, analyzeModelId, analyzePlatformGroup };
        });
    }, [chatModels]);

    useEffect(() => () => abortRef.current?.abort(), []);

    useEffect(() => {
        onAnalyzingChange?.(analyzing);
    }, [analyzing]);

    useEffect(() => {
        if (!picking && status === '请在图片上框选人物') setStatus('');
    }, [picking, status]);

    useEffect(() => () => onAnalyzingChange?.(false), []);

    const current = selectedMoodFace(draft);
    const selectedChat = chatModels.find((item) => item.id === draft.analyzeModelId) || chatModels[0];
    useOpenRouterSendPlatform();
    const showKeyPicker = Boolean(
        selectedChat && shouldShowGatewayKeyPicker(selectedChat, apiConfigManager.getGlobalBaseUrl()),
    );
    const showGeminiFormat = isGeminiChatModel(selectedChat?.id, selectedChat?.modelName);
    const analyzeGeminiApiFormat = normalizeGeminiApiFormat(draft.analyzeGeminiApiFormat);
    const showReasoningEffort = supportsReasoningEffortForModel(selectedChat?.id, selectedChat?.modelName);
    const analyzeReasoningEffort = normalizeReasoningEffortForModel(
        selectedChat?.id,
        draft.analyzeReasoningEffort,
        selectedChat?.modelName,
    );
    const roleOptions = draft.faces.length
        ? draft.faces.map((face) => ({ value: face.id, label: face.name }))
        : [{ value: '', label: '未添加角色' }];

    const patchFace = (faceId: string, patch: Partial<MoodFace>) => {
        commit({
            ...draft,
            faces: draft.faces.map((face) => (face.id === faceId ? { ...face, ...patch } : face)),
        });
    };

    const handleAnalyze = async () => {
        if (!previewImageUrl) {
            setStatus('没有可分析的图片');
            return;
        }
        const chatConfig = chatModels.find((item) => item.id === draft.analyzeModelId) || chatModels[0];
        if (!chatConfig) {
            setStatus('请先选择分析模型');
            return;
        }
        abortRef.current?.abort();
        const abort = new AbortController();
        abortRef.current = abort;
        onPickingChange?.(false);
        setAnalyzing(true);
        setStatus('');
        try {
            const result = await analyzeMoodFaces({
                imageUrl: previewImageUrl,
                chatConfig,
                globalApiKey,
                platformGroup: draft.analyzePlatformGroup || getModelSettings(chatConfig.id)?.platformGroup,
                reasoningEffort: analyzeReasoningEffort,
                geminiApiFormat: analyzeGeminiApiFormat,
                signal: abort.signal,
            });
            if (abort.signal.aborted) return;
            if (!result.faces.length) {
                commit({
                    ...draft,
                    analyzeModelId: chatConfig.id,
                    imageWidth: result.imageWidth || draft.imageWidth,
                    imageHeight: result.imageHeight || draft.imageHeight,
                });
                setStatus(MOOD_ANALYZE_STATUS.empty);
                onPickingChange?.(true);
                return;
            }
            const faces = mergeAnalyzedMoodFaces(draft.faces, result.faces);
            commit({
                ...draft,
                analyzeModelId: chatConfig.id,
                imageWidth: result.imageWidth,
                imageHeight: result.imageHeight,
                faces,
                selectedFaceId: faces.some((face) => face.id === draft.selectedFaceId)
                    ? draft.selectedFaceId
                    : faces[0].id,
            });
            setStatus('');
        } catch (error) {
            if (abort.signal.aborted) return;
            setStatus(error instanceof Error && error.message ? error.message : MOOD_ANALYZE_STATUS.error);
        } finally {
            if (abortRef.current === abort) {
                abortRef.current = null;
                setAnalyzing(false);
            }
        }
    };

    const generate = () => {
        if (!draft.faces.length) {
            setStatus('请先添加人物后再进行情绪调节和生成');
            return;
        }
        onGenerate(normalizeMoodAdjustSettings({ ...draft, isActive: true }));
    };

    return (
        <MediaAdjustPanelChrome
            title={tUi("情绪调节")}
            testId="mood-adjust-panel"
            dataAttr="data-mood-adjust-panel"
            isDark={isDark}
            width={700}
            generatePlacement="footer"
            bodyClassName="px-5 pb-2"
            onClose={onClose}
            onGenerate={generate}
            generateTitle="创建下游绘画节点"
            headerExtra={
                <>
                    <ChatModelDropdown
                        scopeId={nodeId}
                        dropdownType="mood-adjust-analyze-model"
                        value={draft.analyzeModelId}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(modelId) => {
                            const merged = resolveMergedChatModelSelection(modelId);
                            const remembered = getModelSettings(merged.id)?.platformGroup || '';
                            commit({
                                ...draft,
                                analyzeModelId: merged.id,
                                analyzePlatformGroup: remembered,
                                ...(merged.effort ? { analyzeReasoningEffort: merged.effort } : {}),
                            });
                        }}
                        disabled={chatModels.length === 0}
                        menuPlacement="below"
                        showChannelBar
                        menuMaxHeight={360}
                        buttonVariant="bare"
                        className="!flex-none w-auto max-w-[8.5rem] overflow-visible"
                    />
                    {showGeminiFormat ? (
                        <GeminiApiFormatDropdown
                            nodeId={nodeId}
                            dropdownType="mood-adjust-gemini-api-format"
                            value={analyzeGeminiApiFormat}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(format: GeminiChatApiFormat) =>
                                commit({ ...draft, analyzeGeminiApiFormat: format })
                            }
                            menuPlacement="below"
                            buttonVariant="bare"
                        />
                    ) : null}
                    {showReasoningEffort ? (
                        <ReasoningEffortDropdown
                            nodeId={nodeId}
                            dropdownType="mood-adjust-reasoning-effort"
                            value={analyzeReasoningEffort}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(effort: ReasoningEffort) => commit({ ...draft, analyzeReasoningEffort: effort })}
                            menuPlacement="below"
                            buttonVariant="bare"
                            modelId={selectedChat?.id}
                            modelName={selectedChat?.modelName || selectedChat?.id}
                        />
                    ) : null}
                    {showKeyPicker ? (
                        <PlatformGroupPicker
                            nodeId={nodeId}
                            platformGroup={draft.analyzePlatformGroup || PLATFORM_GROUP_AUTO}
                            modelName={selectedChat?.modelName || selectedChat?.id}
                            modelId={selectedChat?.id}
                            modelConfigId={selectedChat?.id}
                            isDark={isDark}
                            compact
                            buttonVariant="bare"
                            plainTextButtonLabel
                            truncateHead3
                            menuPlacement="below"
                            showModelKeyOption
                            onGroupChange={(group) => commit({ ...draft, analyzePlatformGroup: group })}
                            className="!max-w-none w-auto shrink-0"
                        />
                    ) : null}
                    <div className={`flex items-center ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                        <UserRound size={14} className="shrink-0" />
                        <NodeParamDropdown
                            scopeId={nodeId}
                            dropdownType="mood-adjust-role"
                            value={draft.selectedFaceId}
                            options={roleOptions}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(faceId) => commit({ ...draft, selectedFaceId: faceId })}
                            menuPlacement="below"
                            maxMenuHeight={240}
                            buttonVariant="bare"
                            className="w-auto"
                        />
                    </div>
                    <button
                        type="button"
                        className={`h-8 px-1 text-[12px] transition-colors disabled:opacity-40 ${
                            isDark
                                ? `text-white/70 hover:text-white ${picking ? 'text-white' : ''}`
                                : `text-zinc-500 hover:text-zinc-900 ${picking ? 'text-zinc-900' : ''}`
                        }`}
                        onClick={() => {
                            const next = !picking;
                            onPickingChange?.(next);
                            setStatus(next ? '请在图片上框选人物' : '');
                        }}
                    >
                        {picking ? tUi("框选中…") : tUi("手动添加")}
                    </button>
                    <button
                        type="button"
                        disabled={analyzing || !previewImageUrl || chatModels.length === 0}
                        className={`h-8 px-1 text-[12px] transition-colors disabled:opacity-40 ${
                            isDark ? 'text-white/70 hover:text-white' : 'text-zinc-500 hover:text-zinc-900'
                        }`}
                        onClick={() => void handleAnalyze()}
                    >
                        {analyzing ? tUi("识别中…") : tUi("分析人像")}
                    </button>
                </>
            }
            footer={
                <div className="min-w-0">
                    <div className={`truncate text-[12px] ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                        {tUi("情绪定位")}<span className={`ml-2 ${isDark ? 'text-white/85' : 'text-zinc-800'}`}>
                            {current ? resolveMoodLabel(current) : tUi("请先添加人物")}
                        </span>
                    </div>
                    {status && status !== MOOD_ANALYZE_STATUS.detecting ? (
                        <div className={`mt-0.5 truncate text-[11px] ${isDark ? 'text-white/40' : 'text-zinc-400'}`}>{status}</div>
                    ) : null}
                </div>
            }
        >
            <div className="flex items-center gap-8 px-1 pt-1">
                <div className={`flex h-[220px] min-w-0 flex-1 items-center justify-center rounded-2xl border ${
                    isDark ? 'border-white/5 bg-[#1d1d1e]' : 'border-black/8 bg-zinc-100'
                }`}>
                    <MoodFaceSketch
                        x={current?.x ?? 0}
                        y={current?.y ?? 0}
                        isDark={isDark}                    />
                </div>
                <MoodPad
                    isDark={isDark}
                    disabled={!current}
                    busy={analyzing}
                    value={
                        current
                            ? { x: current.x, y: current.y, presetName: current.presetName || null }
                            : { x: 0, y: 0, presetName: null }
                    }
                    onChange={(next) => {
                        if (!current) return;
                        patchFace(current.id, {
                            x: next.x,
                            y: next.y,
                            presetName: next.presetName || '',
                        });
                    }}
                />
            </div>
        </MediaAdjustPanelChrome>
    );
};
