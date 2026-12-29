/**
 * 标记编辑底栏
 * 对齐智能扩图底部胶囊工具栏视觉；逻辑仍为标记三层级 + 智能分析
 */

import React, { useState, useMemo, useEffect } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import type { ImageMarker, MarkerLevel } from '../../types';
import { ChatModelDropdown, type ChatModelDropdownActive } from './ChatModelDropdown';
import { apiConfigManager } from '../../config';
import { PlatformGroupPicker } from './PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { isRemoteHttpUrl } from '../../utils/canvasStorageMode';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const LEVEL_OPTIONS: { id: MarkerLevel; label: string }[] = [
    { id: 'main', label: '整体' },
    { id: 'part', label: '部件' },
    { id: 'detail', label: '细节' },
];

/** 本地回环 / *.localhost：远端 Chat API 无法拉取（private IP not allowed） */
function isLoopbackHttpUrl(url: string): boolean {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '[::1]' ||
            host === '::1' ||
            host.endsWith('.localhost')
        );
    } catch {
        return false;
    }
}

/** 本地大图转 Chat 用 data URL：先压到 maxDim，避免整图 base64 顶满 JS 堆 */
async function blobToDownscaledDataUrl(blob: Blob, maxDim = 1280): Promise<string> {
    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(blob);
        const w = bitmap.width || 1;
        const h = bitmap.height || 1;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const outW = Math.max(1, Math.round(w * scale));
        const outH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas context 为空');
        ctx.drawImage(bitmap, 0, 0, outW, outH);
        bitmap.close();
        bitmap = null;
        const mime =
            blob.type && blob.type.startsWith('image/') && blob.type !== 'image/svg+xml'
                ? blob.type
                : 'image/jpeg';
        const quality = mime === 'image/jpeg' || mime === 'image/webp' ? 0.85 : undefined;
        const dataUrl = canvas.toDataURL(mime, quality);
        canvas.width = 0;
        canvas.height = 0;
        return dataUrl;
    } finally {
        if (bitmap) {
            try {
                bitmap.close();
            } catch {
                /* ignore */
            }
        }
    }
}

/**
 * 多模态 image_url：仅真正公网 URL 透传；
 * asset.localhost / 回环 / blob 等本地地址先物化为 data URL（远端无法拉 private IP）。
 */
async function resolveMarkerAnalyzeImageUrl(imageUrl: string, imageAsBase64 = false): Promise<string> {
    const source = String(imageUrl || '').trim();
    if (!source) throw new Error('图片内容为空');
    if (imageAsBase64 && !source.startsWith('data:')) {
        const { resolveAgentImageUrlForApi } = await import('../../utils/agentAliyunOssMedia');
        return resolveAgentImageUrlForApi(source, {
            imageAsBase64: true,
            purpose: 'chat',
            useOss: false,
        });
    }
    if (source.startsWith('data:')) return source;

    if (isRemoteHttpUrl(source) && !isLoopbackHttpUrl(source)) {
        return source;
    }

    try {
        const response = await fetch(source, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (!blob.size) throw new Error('本地图片内容为空');
        return await blobToDownscaledDataUrl(blob, 1280);
    } catch (error) {
        throw new Error(
            `读取本地图片失败: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
}

function formatMarkerAnalyzeError(error: unknown): string {
    const raw = error instanceof Error ? error.message : String(error || '未知错误');
    if (/private IP|localhost|convert_request_failed|get file data from/i.test(raw)) {
        return '本地图片无法被远端直接下载，请重试分析；若仍失败可开启 OSS 后再试。';
    }
    try {
        const parsed = JSON.parse(raw) as { error?: { message?: string }; message?: string };
        const nested = parsed?.error?.message || parsed?.message;
        if (nested && typeof nested === 'string') {
            if (/private IP|localhost|convert_request_failed|get file data from/i.test(nested)) {
                return '本地图片无法被远端直接下载，请重试分析；若仍失败可开启 OSS 后再试。';
            }
            return nested.length > 180 ? `${nested.slice(0, 180)}…` : nested;
        }
    } catch {
        /* not json */
    }
    return raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
}

/** 对齐智能扩图 / 绘画底栏描边胶囊 */
function markerDropdownBtnClass(isDark: boolean, open = false): string {
    return `node-dropdown-button flex items-center gap-1.5 h-7 px-2.5 rounded-[9px] text-[11px] font-medium border whitespace-nowrap transition-colors ${
        open
            ? isDark
                ? 'bg-white/12 text-white border-white/45'
                : 'bg-black/10 text-zinc-950 border-zinc-400'
            : isDark
              ? 'bg-transparent hover:bg-white/5 text-white border-white/30 hover:border-white/45'
              : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;
}

interface ApiConfig {
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
    savedApiKeyId?: string;
}

interface MarkerEditPanelProps {
    marker: ImageMarker;
    markers: ImageMarker[];
    isDark: boolean;
    onClose: () => void;
    onSave: (marker: ImageMarker) => void;
    onRadiusChange?: (radius: number) => void; // 实时更新范围
    onLevelChange?: (level: MarkerLevel) => void; // 实时切换层级
    imageWidth?: number; // 【新增】图片宽度，用于生成蒙版预览
    imageHeight?: number; // 【新增】图片高度，用于生成蒙版预览
    imageUrl?: string; // 【新增】图片 URL，用于 AI 分析
    apiConfigs?: ApiConfig[]; // 【新增】API 配置列表
    globalApiKey?: string; // 【新增】全局 API Key
    nodeId?: string;
    platformGroup?: string;
    onPlatformGroupChange?: (group: string) => void;
    /** 点击「保存」并写回标记后回调（据此每次新建下游绘画节点）；传入含本次输入的最新标记列表 */
    onSaveCommit?: (markers: ImageMarker[]) => void;
    /** 点击关闭 X：退出标记模式（不仅关面板） */
    onExitMode?: () => void;
}

export const MarkerEditPanel: React.FC<MarkerEditPanelProps> = ({
    marker,
    markers,
    isDark,
    onClose,
    onSave,
    onRadiusChange,
    onLevelChange,
    imageWidth,
    imageHeight,
    imageUrl,
    apiConfigs = [],
    globalApiKey = '',
    nodeId,
    platformGroup: platformGroupProp = '',
    onPlatformGroupChange,
    onSaveCommit,
    onExitMode,
}) => {
    useUiLanguage();
    const [activeLevel, setActiveLevel] = useState<MarkerLevel>(marker.activeLevel || 'detail');
    const [radius, setRadius] = useState(marker.radius || 0.05);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [selectedModelId, setSelectedModelId] = useState<string>('');
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    
    // 【新增】为三个输入框添加本地state，避免输入法组合时多次更新
    const [mainLabelInput, setMainLabelInput] = useState(marker.mainLabel || '');
    const [partLabelInput, setPartLabelInput] = useState(marker.partLabel || '');
    const [detailLabelInput, setDetailLabelInput] = useState(marker.detailLabel || '');
    /** IME 组合输入时：只更新本地输入框，不写回 marker；组合结束/失焦时强制刷新 */
    const composingRef = React.useRef(false);
    const commitDebounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    
    // 【新增】当marker更新时，同步本地state
    React.useEffect(() => {
        setMainLabelInput(marker.mainLabel || '');
        setPartLabelInput(marker.partLabel || '');
        setDetailLabelInput(marker.detailLabel || '');
    }, [marker.mainLabel, marker.partLabel, marker.detailLabel]);
    
    // 【新增】当 marker prop 更新时，同步更新 state
    React.useEffect(() => {
        setActiveLevel(marker.activeLevel || 'detail');
        setRadius(marker.radius || 0.05);
    }, [marker.activeLevel, marker.radius]);
    
    // 与视觉反推节点一致：Chat 模型列表 + provider 显示名
    const chatModels = useMemo(
        () => apiConfigs.filter((config) => config.type === 'Chat'),
        [apiConfigs],
    );
    const [platformGroup, setPlatformGroup] = useState(platformGroupProp || PLATFORM_GROUP_AUTO);
    const [imageAsBase64, setImageAsBase64] = useState(() => {
        try {
            return localStorage.getItem('qiaodoumayi_marker_analyze_b64') === '1';
        } catch {
            return false;
        }
    });
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const selectedChatConfig = useMemo(
        () => chatModels.find((c) => c.id === selectedModelId),
        [chatModels, selectedModelId],
    );
    const showMarkerPlatformGroupPicker = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);

    useEffect(() => {
        setPlatformGroup(platformGroupProp || PLATFORM_GROUP_AUTO);
    }, [platformGroupProp]);

    useEffect(() => {
        if (chatModels.length === 0) return;
        if (!selectedModelId || !chatModels.some((c) => c.id === selectedModelId)) {
            const nextId = chatModels[0].id;
            setSelectedModelId(nextId);
            const mem = getModelSettings(nextId);
            const nextGroup = mem?.platformGroup || PLATFORM_GROUP_AUTO;
            setPlatformGroup(nextGroup);
            onPlatformGroupChange?.(nextGroup);
        }
    }, [chatModels, selectedModelId, onPlatformGroupChange]);

    
    // 【新增】手动触发 AI 分析
    const handleAnalyze = async () => {
        if (!imageUrl) {
            alert(tUi("无法分析：图片 URL 未提供"));
            return;
        }
        
        if (!selectedModelId) {
            alert(tUi("请选择一个 Chat 模型"));
            return;
        }
        
        const selectedConfig = chatModels.find(c => c.id === selectedModelId);
        if (!selectedConfig) {
            alert(tUi("未找到选中的模型配置"));
            return;
        }
        
        setIsAnalyzing(true);
        
        try {
            // 构建分析提示词
            const prompt = `请分析图片中坐标 (${marker.x.toFixed(1)}%, ${marker.y.toFixed(1)}%) 位置的内容。

请按照以下三个层级进行描述：
1. 整体层级：这张图片的主题是什么？（例如：平衡车、汽车、建筑物等）
2. 部件层级：标记点所在的部件是什么？（例如：座椅、车轮、窗户等）
3. 细节层级：标记点的具体细节是什么？（例如：红色锚点图案、金属螺丝、玻璃反光等）

请以 JSON 格式返回，格式如下：
{
  "main": "整体描述",
  "part": "部件描述",
  "detail": "细节描述"
}`;

            // 使用和 chat 一样的方式调用 API
            const baseUrl = (selectedConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
            const apiKey = resolveNodeApiKey(selectedConfig.key, globalApiKey, undefined, {
                platformGroup,
                modelId: selectedConfig.id,
                modelName: selectedConfig.modelName || selectedConfig.id,
                baseUrl,
                modelSavedApiKeyId: selectedConfig.savedApiKeyId,
            });
            
            if (!apiKey) {
                throw new Error('请先配置 API Key');
            }
            
            console.log('[MarkerEditPanel] 发送分析请求:', {
                modelId: selectedModelId,
                baseUrl: baseUrl,
                modelName: selectedConfig.modelName,
                prompt: prompt.substring(0, 100) + '...'
            });
            
            // OSS / 公网 URL：直接传远程地址；本地 asset.localhost / 回环 / blob 先转 data URL
            // （远端 Chat 拉不到 private IP，否则 500 convert_request_failed）
            const imageData = await resolveMarkerAnalyzeImageUrl(imageUrl, imageAsBase64);
            
            // 构建消息内容
            const messageContent = [
                {
                    type: 'image_url',
                    image_url: { url: imageData }
                },
                {
                    type: 'text',
                    text: prompt
                }
            ];
            
            // 发送请求
            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: selectedConfig.modelName || 'gemini-3-pro-preview',
                    messages: [
                        {
                            role: 'user',
                            content: messageContent
                        }
                    ],
                    stream: false
                })
            });
            
            if (!response.ok) {
                const errText = await response.text();
                console.error('[MarkerEditPanel] API 错误响应:', response.status, errText);
                throw new Error(errText || `API 错误: ${response.status}`);
            }
            
            const data = await response.json();
            console.log('[MarkerEditPanel] 收到分析结果:', data);
            
            // 提取 AI 回复内容
            let content = null;
            if (data.choices && data.choices.length > 0) {
                content = data.choices[0]?.message?.content;
            } else if (data.content) {
                content = data.content;
            } else if (data.data?.choices?.[0]?.message?.content) {
                content = data.data.choices[0].message.content;
            }
            
            if (!content) {
                throw new Error('API 返回空内容');
            }
            
            console.log('[MarkerEditPanel] 提取的内容:', content);
            
            // 解析 JSON 响应
            let result: { main: string; part: string; detail: string };
            try {
                // 尝试从响应中提取 JSON
                const jsonMatch = content.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    result = JSON.parse(jsonMatch[0]);
                } else {
                    throw new Error('响应中未找到 JSON 格式');
                }
            } catch (parseError) {
                console.warn('[MarkerEditPanel] JSON 解析失败，使用默认值:', parseError);
                // 如果解析失败，使用响应文本作为细节描述
                result = {
                    main: marker.mainLabel || '图片',
                    part: '部件',
                    detail: content.substring(0, 50)
                };
            }
            
            // 【关键修改】更新标记点，但不关闭面板
            const updatedMarker: ImageMarker = {
                ...marker,
                mainLabel: result.main,
                partLabel: result.part,
                detailLabel: result.detail,
                label: activeLevel === 'main' ? result.main : 
                       activeLevel === 'part' ? result.part : 
                       result.detail,
                isAnalyzing: false
            };

            // 立即同步本地输入框，避免乐观更新回退或 debounce 覆盖分析结果
            if (commitDebounceTimerRef.current) {
                clearTimeout(commitDebounceTimerRef.current);
                commitDebounceTimerRef.current = null;
            }
            setMainLabelInput(result.main || '');
            setPartLabelInput(result.part || '');
            setDetailLabelInput(result.detail || '');
            
            // 保存更新后的标记（分析成功不关面板、不建下游；仅「保存」才提交）
            onSave(updatedMarker);
            
            // 【重要】不关闭面板，让用户可以继续编辑
            // setIsMarkerEditOpen(false); // 删除这行
            
        } catch (error) {
            console.error('[MarkerEditPanel] AI 分析失败:', error);
            alert(tUi("AI 分析失败：{0}", formatMarkerAnalyzeError(error)));
        } finally {
            setIsAnalyzing(false);
        }
    };

    const handleSave = () => {
        if (commitDebounceTimerRef.current) {
            clearTimeout(commitDebounceTimerRef.current);
            commitDebounceTimerRef.current = null;
        }
        const resolvedMain = mainLabelInput || marker.mainLabel || '图片';
        const resolvedPart = partLabelInput || marker.partLabel || '部件';
        const resolvedDetail = detailLabelInput || marker.detailLabel || '细节';
        const resolvedLabel =
            activeLevel === 'main' ? resolvedMain : activeLevel === 'part' ? resolvedPart : resolvedDetail;

        // 保存时强制把输入框本地 state 同步到 marker，避免微信输入法“最后一段不提交”导致丢字
        const saved: ImageMarker = {
            ...marker,
            activeLevel,
            radius,
            mainLabel: mainLabelInput,
            partLabel: partLabelInput,
            detailLabel: detailLabelInput,
            label: resolvedLabel,
        };
        const nextMarkers = markers.some((m) => m.id === saved.id)
            ? markers.map((m) => (m.id === saved.id ? saved : m))
            : [...markers, saved];
        onSave(saved);
        // 点击保存：关面板并通知父级每次新建下游（不退出标记模式，便于连续发送）
        onClose();
        onSaveCommit?.(nextMarkers);
    };

    const handleExitMode = () => {
        onExitMode?.();
        if (!onExitMode) onClose();
    };
    
    // 【新增】处理层级切换
    const handleLevelChange = (level: MarkerLevel) => {
        setActiveLevel(level);

        // 切换层级时也要把本地输入框值刷新到 marker，避免 IME 组合未结束导致切换后显示旧值
        const resolvedMain = mainLabelInput || marker.mainLabel || '图片';
        const resolvedPart = partLabelInput || marker.partLabel || '部件';
        const resolvedDetail = detailLabelInput || marker.detailLabel || '细节';

        const resolvedLabel =
            level === 'main' ? resolvedMain : level === 'part' ? resolvedPart : resolvedDetail;

        onSave({
            ...marker,
            activeLevel: level,
            radius,
            mainLabel: mainLabelInput,
            partLabel: partLabelInput,
            detailLabel: detailLabelInput,
            label: resolvedLabel,
        });
    };

    const commitFieldToMarker = (field: MarkerLevel, value: string) => {
        // 只提交当前编辑的那一层；label 是否更新取决于当前 activeLevel
        if (field === 'main') {
            onSave({
                ...marker,
                mainLabel: value,
                ...(activeLevel === 'main' ? { label: value } : {}),
            });
        } else if (field === 'part') {
            onSave({
                ...marker,
                partLabel: value,
                ...(activeLevel === 'part' ? { label: value } : {}),
            });
        } else {
            onSave({
                ...marker,
                detailLabel: value,
                ...(activeLevel === 'detail' ? { label: value } : {}),
            });
        }
    };

    const scheduleCommitFieldToMarker = (field: MarkerLevel, value: string) => {
        if (commitDebounceTimerRef.current) clearTimeout(commitDebounceTimerRef.current);
        commitDebounceTimerRef.current = setTimeout(() => {
            commitFieldToMarker(field, value);
            commitDebounceTimerRef.current = null;
        }, 80);
    };

    const markerIndex = markers.findIndex((m) => m.id === marker.id) + 1;
    const activeLabelValue =
        activeLevel === 'main'
            ? mainLabelInput
            : activeLevel === 'part'
              ? partLabelInput
              : detailLabelInput;
    const activePlaceholder =
        activeLevel === 'main'
            ? '整体层级…'
            : activeLevel === 'part'
              ? '部件层级…'
              : '细节层级…';

    const setActiveLabelValue = (newValue: string) => {
        if (activeLevel === 'main') setMainLabelInput(newValue);
        else if (activeLevel === 'part') setPartLabelInput(newValue);
        else setDetailLabelInput(newValue);

        if (composingRef.current) {
            scheduleCommitFieldToMarker(activeLevel, newValue);
            return;
        }
        commitFieldToMarker(activeLevel, newValue);
    };

    const dividerClass = `mx-0.5 h-6 w-px shrink-0 ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`;

    return (
        <div
            data-marker-toolbar
            data-marker-edit-panel
            data-model-select-area
            className={`pointer-events-auto flex max-w-[calc(100vw-32px)] flex-col overflow-visible rounded-2xl border shadow-2xl backdrop-blur-xl ${
                isDark
                    ? 'border-white/10 bg-[#171717]/95 text-zinc-100'
                    : 'border-zinc-200/80 bg-white/95 text-zinc-900'
            }`}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <div
                className="marker-toolbar-row flex flex-nowrap items-center justify-start shrink-0 relative min-h-[28px] w-full min-w-0 overflow-visible px-2.5 py-2 gap-1.5"
                data-model-select-area
            >
                <button
                    type="button"
                    onClick={handleExitMode}
                    aria-label={tUi("退出标记模式")}
                    title={tUi("退出标记模式")}
                    className={`h-8 w-8 inline-flex shrink-0 items-center justify-center rounded-lg ${
                        isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-black/5 text-zinc-700'
                    }`}
                >
                    <X size={16} />
                </button>
                <div className={dividerClass} />

                <span
                    className={`inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-bold ${
                        isDark ? 'bg-white/12 text-white' : 'bg-zinc-900 text-white'
                    }`}
                    title={tUi("标记 #{0}", markerIndex || 1)}
                >
                    {markerIndex > 0 ? markerIndex : 1}
                </span>

                <div
                    className={`inline-flex h-7 shrink-0 items-center gap-0.5 rounded-[9px] border p-0.5 ${
                        isDark ? 'border-white/30' : 'border-gray-300'
                    }`}
                    role="tablist"
                    aria-label={tUi("标记层级")}
                >
                    {LEVEL_OPTIONS.map((opt) => {
                        const selected = activeLevel === opt.id;
                        return (
                            <button
                                key={opt.id}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                disabled={marker.isAnalyzing}
                                onClick={() => handleLevelChange(opt.id)}
                                className={`h-6 rounded-md px-2 text-[11px] font-medium transition-colors ${
                                    selected
                                        ? isDark
                                            ? 'bg-white/15 text-white'
                                            : 'bg-zinc-900 text-white'
                                        : isDark
                                          ? 'text-zinc-400 hover:text-zinc-200'
                                          : 'text-zinc-500 hover:text-zinc-800'
                                } ${marker.isAnalyzing ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                                {tUi(opt.label)}
                            </button>
                        );
                    })}
                </div>

                <span
                    className={`hidden max-w-28 truncate px-1 text-[10px] sm:block ${
                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                    }`}
                >
                    {isAnalyzing || marker.isAnalyzing ? tUi("分析中…") : tUi("编辑当前层级标签")}
                </span>
                <div className={dividerClass} />

                <div className="relative shrink-0 overflow-visible max-w-[9.5rem]" data-model-select-area>
                    <ChatModelDropdown
                        scopeId={`marker-edit-${marker.id}`}
                        dropdownType="marker-edit-chat-model"
                        value={selectedModelId}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(modelId) => {
                            setSelectedModelId(modelId);
                            const mem = getModelSettings(modelId);
                            const nextGroup = mem?.platformGroup || PLATFORM_GROUP_AUTO;
                            setPlatformGroup(nextGroup);
                            onPlatformGroupChange?.(nextGroup);
                        }}
                        disabled={isAnalyzing}
                        menuPlacement="above"
                        showChannelBar
                        menuMaxHeight={360}
                        buttonVariant="transparent"
                        className="!flex-none min-w-0 w-auto max-w-[9.5rem]"
                        leadingIcon={<Sparkles size={13} className="shrink-0" aria-hidden />}
                    />
                </div>

                {showMarkerPlatformGroupPicker ? (
                    <div className="shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                        <PlatformGroupPicker
                            nodeId={nodeId}
                            platformGroup={platformGroup}
                            modelName={selectedChatConfig?.modelName || selectedModelId}
                            modelId={selectedModelId}
                            modelConfigId={selectedChatConfig?.id}
                            isDark={isDark}
                            onGroupChange={(group) => {
                                setPlatformGroup(group);
                                onPlatformGroupChange?.(group);
                            }}
                            compact
                            buttonVariant="square"
                            menuPlacement="above"
                            className="shrink-0"
                        />
                    </div>
                ) : null}

                <label
                    className={`sketch-chat-web-chip shrink-0${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                    title={tUi("分析时图片改用 Base64 发送，不再把 OSS 链接交给接口")}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <input
                        type="checkbox"
                        checked={imageAsBase64}
                        disabled={isAnalyzing}
                        onChange={(e) => {
                            const next = e.target.checked;
                            setImageAsBase64(next);
                            try {
                                localStorage.setItem('qiaodoumayi_marker_analyze_b64', next ? '1' : '0');
                            } catch {
                                /* ignore */
                            }
                        }}
                        className="h-3 w-3 cursor-pointer"
                    />
                    <span className="whitespace-nowrap">B64</span>
                </label>

                <button
                    type="button"
                    onClick={handleAnalyze}
                    disabled={isAnalyzing || !selectedModelId || !imageUrl}
                    title={tUi("智能分析")}
                    aria-label={tUi("开始分析")}
                    className={`${markerDropdownBtnClass(isDark)} shrink-0 ${
                        isAnalyzing || !selectedModelId || !imageUrl
                            ? 'opacity-40 cursor-not-allowed'
                            : ''
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {isAnalyzing ? (
                        <Loader2 size={13} className="animate-spin shrink-0" />
                    ) : null}
                    <span>{isAnalyzing ? tUi("分析中") : tUi("分析")}</span>
                </button>

                <div className={dividerClass} />

                <input
                    type="text"
                    value={activeLabelValue}
                    onChange={(e) => setActiveLabelValue(e.target.value)}
                    onCompositionStart={() => {
                        composingRef.current = true;
                    }}
                    onCompositionUpdate={(e) => {
                        scheduleCommitFieldToMarker(activeLevel, e.currentTarget.value);
                    }}
                    onCompositionEnd={(e) => {
                        composingRef.current = false;
                        if (commitDebounceTimerRef.current) clearTimeout(commitDebounceTimerRef.current);
                        commitFieldToMarker(activeLevel, e.currentTarget.value);
                    }}
                    onBlur={(e) => {
                        if (!composingRef.current) return;
                        composingRef.current = false;
                        if (commitDebounceTimerRef.current) clearTimeout(commitDebounceTimerRef.current);
                        commitFieldToMarker(activeLevel, e.currentTarget.value);
                    }}
                    onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSave();
                        }
                    }}
                    placeholder={tUi(activePlaceholder)}
                    aria-label={tUi(activePlaceholder)}
                    className={`h-8 w-40 shrink-0 rounded-full border px-3 text-[9px] leading-none outline-none ${
                        isDark
                            ? 'border-white/15 bg-white/5 text-zinc-500 placeholder:text-zinc-600 focus:border-white/30'
                            : 'border-gray-300 bg-white text-zinc-500 placeholder:text-zinc-400'
                    }`}
                />

                <button
                    type="button"
                    onClick={handleSave}
                    aria-label={tUi("保存标记")}
                    title={tUi("保存")}
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform hover:scale-105 ${
                        isDark
                            ? 'bg-white text-black hover:bg-zinc-200'
                            : 'bg-zinc-900 text-white hover:bg-black'
                    }`}
                >
                    <Check size={16} strokeWidth={2.4} />
                </button>
            </div>
        </div>
    );
};
