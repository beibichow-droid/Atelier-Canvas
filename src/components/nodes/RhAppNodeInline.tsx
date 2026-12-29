/**
 * RH 应用节点
 * 输入 webappId 和 RH API Key，获取 RunningHub AI 应用信息并运行
 * 支持可编辑参数、上传回传、从连接节点获取 prompt/参考图
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-335439604.md
 */

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
    Cloud,
    Key,
    Hash,
    Loader2,
    CheckCircle,
    AlertCircle,
    ExternalLink,
    Play,
    Upload,
    Image as ImageIcon,
    Plus,
    Clock,
    Music,
    Video,
} from 'lucide-react';
import { UpstreamConnectionBanner } from '../UI/UpstreamConnectionBanner';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { withWireFingerWorldOffset } from '../../utils/connectingWireFingerOffset';
import {
    getApiCallDemo,
    uploadFile,
    uploadFileWithPreview,
    runAiApp,
    pollTaskUntilComplete,
    type RhNodeInfo,
    type RhCover,
    type RhOutputItem,
} from '../../services/runningHub.service';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { createNode } from '../../utils/nodeFactory';
import { STORAGE_KEYS } from '../../config/nodeDefaults';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';



interface RhAppNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    connections?: Connection[];
    nodes?: CanvasNode[];
    getConnectedInputImages?: (nodeId: string) => string[];
    getConnectedTextForInput?: (nodeId: string, inputType: string) => string | null;
    dataVersion?: number;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    setConnectingTarget?: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType?: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingSource?: React.Dispatch<React.SetStateAction<string | null>>;
    connectingSource?: string | null;
    setMousePos?: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
    canvasRef?: React.RefObject<HTMLDivElement>;
    view?: { x: number; y: number; zoom: number };
    generateId?: () => string;
    onSaveToRhLibrary?: (data: { webappId: string; webappName: string; covers: Array<{ thumbnailUri?: string; url?: string }>; nodeInfoListTemplate: unknown[]; rhParamValues: Record<string, string> }) => void;
}

// 从 RH 详情页链接解析 webappId
function parseWebappIdFromUrl(input: string): string {
    const trimmed = input.trim();
    if (/^\d+$/.test(trimmed)) return trimmed;
    const match = trimmed.match(/ai-detail\/(\d+)/) || trimmed.match(/(\d{15,})/);
    return match ? match[1] : trimmed;
}

// 从对象或值中提取显示用的字符串（避免 [object Object]）
function ensureString(val: unknown): string {
    if (val == null) return '';
    if (typeof val === 'string') return val;
    if (typeof val === 'object') {
        const o = val as Record<string, unknown>;
        const s = String(o.index ?? o.value ?? o.name ?? o.label ?? o.text ?? o.id ?? '');
        if (s && s !== '[object Object]') return s;
    }
    return typeof val === 'object' ? '' : String(val);
}

// 从 fieldData 中提取选项数组（支持嵌套、多种 API 格式）
function extractOptionsArray(raw: unknown): unknown[] {
    if (raw == null) return [];
    if (Array.isArray(raw)) {
        // API 格式：[optionsArray, metadata] 如 [["1k","2k","4k","8k (Official only)"], {"default":"2k"}]
        if (raw.length > 0 && Array.isArray(raw[0])) {
            return raw[0];
        }
        return raw;
    }
    if (typeof raw === 'object') {
        const o = raw as Record<string, unknown>;
        const arr = o.options ?? o.values ?? o.items ?? o.choices ?? o.data ?? o.list;
        if (Array.isArray(arr)) return arr;
        // 键值对格式：{ "1k": "1k", "2k": "2k" }
        const keys = Object.keys(o).filter((k) => !['options', 'values', 'items', 'choices', 'data', 'list', 'selected', 'default'].includes(k));
        if (keys.length > 0) {
            return keys.map((k) => ({ index: k, name: ensureString(o[k]) || k }));
        }
    }
    return [];
}

// 将单个选项项转为 { index, name }
function normalizeOption(item: unknown): { index: string; name: string } {
    if (item == null) return { index: '', name: '' };
    if (typeof item === 'string') return { index: item, name: item };
    if (Array.isArray(item)) {
        const a = String(item[0] ?? '');
        const b = String(item[1] ?? item[0] ?? '');
        return { index: a || b, name: b || a };
    }
    const obj = item as Record<string, unknown>;
    const index = ensureString(obj.index ?? obj.value ?? obj.id ?? obj.text ?? obj.key ?? '');
    const name = ensureString(obj.name ?? obj.label ?? obj.text ?? obj.display ?? obj.index ?? obj.value ?? index);
    return { index: index || name, name: name || index };
}

// 常见分辨率选项（当 API 返回不完整时作为兜底）
const FALLBACK_RESOLUTION_OPTIONS: Array<{ index: string; name: string }> = [
    { index: '1k', name: '1k' },
    { index: '2k', name: '2k' },
    { index: '4k', name: '4k' },
    { index: '8k (Official only)', name: '8k (Official only)' },
];

// Official/Third-party API 类型选项兜底
const FALLBACK_API_TYPE_OPTIONS: Array<{ index: string; name: string }> = [
    { index: 'Third-party', name: 'Third-party' },
    { index: 'Official', name: 'Official' },
];

// 判断是否为分辨率相关字段
function isResolutionField(n: RhNodeInfo): boolean {
    const name = (n.fieldName || '').toLowerCase();
    const desc = (n.description || '').toLowerCase();
    return name.includes('resolution') || desc.includes('分辨率');
}

// 判断是否为 API 类型选择字段（Official/Third-party）
function isApiTypeField(n: RhNodeInfo): boolean {
    const desc = (n.description || '').toLowerCase();
    const name = (n.fieldName || '').toLowerCase();
    return desc.includes('official') || desc.includes('api') || desc.includes('第三方') || name.includes('api') || name.includes('type');
}

// 从 fieldData 提取默认值（格式 [options, {default: "2k"}]）
function extractListDefault(fieldData?: string | unknown): string {
    if (fieldData == null) return '';
    try {
        const parsed = typeof fieldData === 'string' ? JSON.parse(fieldData.trim()) : fieldData;
        if (Array.isArray(parsed) && parsed.length > 1 && parsed[1] && typeof parsed[1] === 'object') {
            const meta = parsed[1] as Record<string, unknown>;
            return ensureString(meta.default ?? meta.selected ?? meta.value ?? '') || '';
        }
    } catch {
        // ignore
    }
    return '';
}

// 解析 LIST 类型的 fieldData（支持多种 API 返回格式）
function parseListFieldData(fieldData?: string | unknown, nodeInfo?: RhNodeInfo): Array<{ index: string; name: string }> {
    if (fieldData == null) return [];
    try {
        let arr: unknown[];
        if (typeof fieldData === 'string') {
            const trimmed = fieldData.trim();
            if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
                const parsed = JSON.parse(trimmed);
                arr = extractOptionsArray(parsed);
                if (arr.length === 0 && Array.isArray(parsed)) arr = parsed;
            } else if (trimmed.includes(',')) {
                arr = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
            } else if (trimmed) {
                arr = [trimmed];
            } else {
                return [];
            }
        } else {
            arr = extractOptionsArray(fieldData);
            if (arr.length === 0 && Array.isArray(fieldData)) arr = fieldData;
        }
        let result = arr.map(normalizeOption).filter((opt) => opt.index !== '' || opt.name !== '');
        // 按 index 去重，避免重复选项
        const seen = new Set<string>();
        result = result.filter((opt) => {
            const k = opt.index.toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        });
        // 分辨率字段兜底：API 返回选项过少时，合并常见分辨率选项
        if (nodeInfo && isResolutionField(nodeInfo) && result.length < 4) {
            const existingIndices = new Set(result.map((o) => o.index.toLowerCase()));
            const merged = [...result];
            for (const fallback of FALLBACK_RESOLUTION_OPTIONS) {
                if (!existingIndices.has(fallback.index.toLowerCase())) {
                    merged.push(fallback);
                    existingIndices.add(fallback.index.toLowerCase());
                }
            }
            result = merged;
        }
        // API 类型字段兜底：Official/Third-party 选项不完整时合并
        if (nodeInfo && isApiTypeField(nodeInfo) && result.length < 2) {
            const existingIndices = new Set(result.map((o) => o.index.toLowerCase()));
            const merged = [...result];
            for (const fallback of FALLBACK_API_TYPE_OPTIONS) {
                if (!existingIndices.has(fallback.index.toLowerCase())) {
                    merged.push(fallback);
                    existingIndices.add(fallback.index.toLowerCase());
                }
            }
            result = merged;
        }
        return result;
    } catch {
        return [];
    }
}

// 判断是否为 prompt 相关字段
function isPromptField(n: RhNodeInfo): boolean {
    const name = (n.fieldName || '').toLowerCase();
    const desc = (n.description || '').toLowerCase();
    return (
        name.includes('prompt') ||
        name.includes('text') ||
        desc.includes('提示') ||
        desc.includes('文本') ||
        desc.includes('输入')
    );
}

// 根据 URL 推断媒体类型（支持音频、视频、图像）
function inferMediaTypeFromUrl(url: string): 'image' | 'video' | 'audio' {
    const lower = url.toLowerCase();
    if (lower.includes('.mp4') || lower.includes('.webm') || lower.includes('.mov') || lower.includes('video')) return 'video';
    if (lower.includes('.mp3') || lower.includes('.wav') || lower.includes('.ogg') || lower.includes('.m4a') || lower.includes('.aac') || lower.includes('.flac') || lower.includes('audio')) return 'audio';
    return 'image';
}

// 判断输出项是否为文本（TXT）
function isTxtOutput(item: RhOutputItem): boolean {
    const ft = (item.fileType || '').toLowerCase();
    const url = (item.fileUrl || '').toLowerCase();
    return ft === 'txt' || url.endsWith('.txt');
}

// 从 TXT 文件 URL 获取文本内容
async function fetchTextFromUrl(url: string): Promise<string> {
    const resp = await fetch(url, { mode: 'cors' });
    if (!resp.ok) throw new Error(`获取文本失败: ${resp.status}`);
    return resp.text();
}

export const RhAppNodeInline: React.FC<RhAppNodeInlineProps> = ({
    node,
    isDark,
    updateNode,
    connections = [],
    nodes = [],
    getConnectedInputImages,
    getConnectedTextForInput,
    dataVersion = 0,
    setHistory,
    setNodes,
    setConnections,
    setConnectingTarget,
    setConnectingInputType,
    setConnectingSource,
    connectingSource,
    setMousePos,
    canvasRef,
    view,
    generateId,
    onSaveToRhLibrary,
}) => {
    useUiLanguage();
    const [isLoading, setIsLoading] = useState(false);
    const [isRunning, setIsRunning] = useState(false);
    const [showUpstreamTextPreview, setShowUpstreamTextPreview] = useState(false);
    const [runStatus, setRunStatus] = useState<'idle' | 'queued' | 'running' | 'done'>('idle');
    const [error, setError] = useState<string | null>(null);
    const [openDropdowns, setOpenDropdowns] = useState<Set<string>>(new Set());
    const [uploadDragKey, setUploadDragKey] = useState<string | null>(null);
    const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (openDropdowns.size > 0) {
                const target = e.target as HTMLElement;
                if (!target.closest('.rh-list-dropdown')) {
                    setOpenDropdowns(new Set());
                }
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [openDropdowns.size]);

    // 优先使用节点设置，其次使用 localStorage 记忆的 key（跨会话持久化）
    const apiKey = (node.settings?.rhApiKey as string) || (typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.RH_API_KEY) || '' : '');
    const webappId = (node.settings?.webappId as string) || '';
    const webappName = (node.settings?.webappName as string) || '';
    const covers = (node.settings?.rhCovers as RhCover[]) || [];
    const nodeInfoListTemplate = (node.settings?.nodeInfoListTemplate as RhNodeInfo[]) || [];
    const useOverseas = (node.settings?.rhUseOverseas as boolean) ?? false;
    const instanceType = (node.settings?.rhInstanceType as 'default' | 'plus') ?? 'default';
    const paramValues = (node.settings?.rhParamValues as Record<string, string>) || {};
    const uploadPreviews = (node.settings?.rhUploadPreviews as Record<string, string>) || {};
    const generatedImages = (node.settings?.generatedImages as Array<{ id: string; fullUrl: string }>) || [];
    const rhLastRunDurationMs = node.settings?.rhLastRunDurationMs as number | undefined;

    const parsedWebappId = parseWebappIdFromUrl(webappId);

    // 每个 STRING 字段在其类型中的索引（用于按字段独立连接：rh_str_0, rh_str_1...）
    const stringFieldIndexMap = useMemo(() => {
        const map = new Map<string, number>();
        let idx = 0;
        for (const n of nodeInfoListTemplate) {
            if ((n.fieldType || '').toUpperCase() === 'STRING') {
                map.set(`${n.nodeId}:${n.fieldName}`, idx++);
            }
        }
        return map;
    }, [nodeInfoListTemplate]);

    // 从连接节点获取参考图（按连接顺序，依次对应各 IMAGE/VIDEO/AUDIO 上传字段）
    const connectedImages = useMemo(() => {
        return getConnectedInputImages ? getConnectedInputImages(node.id) : [];
    }, [getConnectedInputImages, node.id, dataVersion]);

    // 【新增】当图片已连接时，从 default 端口连接的文字节点获取文本（视觉分析场景：图片+文字节点都连到同一节点时，文本自动识别）
    const { textFromDefaultConnectedTextNodes, defaultConnectedTextNodeCount } = useMemo(() => {
        const incomingDefault = connections.filter(c => c.to === node.id && (!c.inputType || c.inputType === 'default'));
        const textNodes: Array<{ node: CanvasNode; text: string }> = [];
        incomingDefault.forEach(conn => {
            const sourceNode = nodes.find(n => n.id === conn.from);
            if (!sourceNode) return;
            if (sourceNode.type === 'text-node' || sourceNode.type === 'custom-agent' || sourceNode.type === 'novel-input') {
                const text = (
                    (sourceNode.settings?.text as string) ||
                    sourceNode.prompt ||
                    (sourceNode.content as string) ||
                    (sourceNode.settings?.outputContent as string) ||
                    (sourceNode.settings?.novelContent as string) ||
                    ''
                ).trim();
                if (text) textNodes.push({ node: sourceNode, text });
            }
        });
        const merged = textNodes.map(t => t.text).filter(Boolean).join('\n\n');
        return {
            textFromDefaultConnectedTextNodes: merged || null,
            defaultConnectedTextNodeCount: textNodes.length,
        };
    }, [connections, nodes, node.id, dataVersion]);

    useEffect(() => {
        if (!textFromDefaultConnectedTextNodes) {
            setShowUpstreamTextPreview(false);
        }
    }, [textFromDefaultConnectedTextNodes]);

    // 每个媒体字段在其类型中的索引（与 buildNodeInfoList 中的 imageIndex 一致）
    const mediaFieldIndexMap = useMemo(() => {
        const map = new Map<string, number>();
        let idx = 0;
        for (const n of nodeInfoListTemplate) {
            const ft = (n.fieldType || '').toUpperCase();
            if (ft === 'IMAGE' || ft === 'AUDIO' || ft === 'VIDEO') {
                map.set(`${n.nodeId}:${n.fieldName}`, idx++);
            }
        }
        return map;
    }, [nodeInfoListTemplate]);

    const handleFetchApp = useCallback(async () => {
        if (!apiKey.trim()) {
            setError('请输入 RH API Key');
            return;
        }
        if (!parsedWebappId) {
            setError('请输入 WebApp ID（或粘贴 RH 应用详情页链接）');
            return;
        }

        setIsLoading(true);
        setError(null);

        try {
            const response = await getApiCallDemo({
                apiKey: apiKey.trim(),
                webappId: parsedWebappId,
                useOverseas,
            });

            if (response.code !== 0) {
                throw new Error(response.msg || '获取应用信息失败');
            }

            const data = response.data;
            if (!data) {
                throw new Error('返回数据为空');
            }

            const template = data.nodeInfoList || [];
            const initialValues: Record<string, string> = {};
            template.forEach((n) => {
                const key = `${n.nodeId}:${n.fieldName}`;
                let val = ensureString(n.fieldValue) || '';
                if ((n.fieldType || '').toUpperCase() === 'LIST' && !val) {
                    val = extractListDefault(n.fieldData) || val;
                }
                initialValues[key] = val;
            });

            const newParamValues = { ...paramValues, ...initialValues };
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    rhApiKey: apiKey.trim(),
                    webappId: parsedWebappId,
                    webappName: data.webappName || '',
                    rhCovers: data.covers || [],
                    nodeInfoListTemplate: template,
                    rhParamValues: newParamValues,
                },
            });
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(STORAGE_KEYS.RH_API_KEY, apiKey.trim());
                }
            } catch {
                // 忽略存储失败
            }
            // 自动保存到 RH 应用库
            onSaveToRhLibrary?.({
                webappId: parsedWebappId,
                webappName: data.webappName || '',
                covers: data.covers || [],
                nodeInfoListTemplate: template,
                rhParamValues: newParamValues,
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : '获取应用信息失败';
            setError(msg);
        } finally {
            setIsLoading(false);
        }
    }, [apiKey, parsedWebappId, useOverseas, node.id, node.settings, updateNode, paramValues, onSaveToRhLibrary]);

    const handleParamChange = useCallback(
        (key: string, value: string) => {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    rhParamValues: { ...paramValues, [key]: value },
                },
            });
        },
        [node.id, node.settings, updateNode, paramValues]
    );

    const uploadFileForField = useCallback(
        async (n: RhNodeInfo, file: File) => {
            const key = `${n.nodeId}:${n.fieldName}`;
            const oldPreview = uploadPreviews[key];
            if (oldPreview?.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(oldPreview);
                } catch {
                    // ignore
                }
            }

            const objectUrl = URL.createObjectURL(file);
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    rhUploadPreviews: { ...uploadPreviews, [key]: objectUrl },
                },
            });

            try {
                setError(null);
                const result = await uploadFileWithPreview({
                    apiKey: apiKey.trim(),
                    file,
                    useOverseas,
                });
                // 保留 blob URL 用于预览，避免远程 URL 触发 CORS
                updateNode(node.id, {
                    settings: {
                        ...node.settings,
                        rhParamValues: { ...paramValues, [key]: result.fileName },
                        rhUploadPreviews: { ...uploadPreviews, [key]: objectUrl },
                    },
                });
            } catch (err) {
                setError(err instanceof Error ? err.message : '上传失败');
                URL.revokeObjectURL(objectUrl);
                const { [key]: _, ...rest } = uploadPreviews;
                updateNode(node.id, {
                    settings: {
                        ...node.settings,
                        rhUploadPreviews: rest,
                    },
                });
            }
            setUploadDragKey(null);
        },
        [apiKey, useOverseas, node.id, node.settings, updateNode, paramValues, uploadPreviews]
    );

    const handleImageFromUrl = useCallback(
        async (n: RhNodeInfo, imageUrl: string) => {
            const key = `${n.nodeId}:${n.fieldName}`;
            const oldPreview = uploadPreviews[key];
            if (oldPreview?.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(oldPreview);
                } catch {
                    // ignore
                }
            }

            let blob: Blob;
            try {
                const response = await fetch(imageUrl, { mode: 'cors' });
                blob = await response.blob();
            } catch (fetchErr) {
                // CORS 或 fetch 失败时，尝试通过 img+canvas 获取（需服务器支持 CORS）
                try {
                    blob = await new Promise<Blob>((resolve, reject) => {
                        const img = new Image();
                        img.crossOrigin = 'anonymous';
                        img.onload = () => {
                            const canvas = document.createElement('canvas');
                            canvas.width = img.naturalWidth;
                            canvas.height = img.naturalHeight;
                            const ctx = canvas.getContext('2d');
                            if (!ctx) {
                                reject(new Error('无法创建画布'));
                                return;
                            }
                            ctx.drawImage(img, 0, 0);
                            canvas.toBlob(
                                (b) => (b ? resolve(b) : reject(new Error('toBlob 失败'))),
                                'image/png'
                            );
                        };
                        img.onerror = () => reject(new Error('图片加载失败，可能受跨域限制'));
                        img.src = imageUrl;
                    });
                } catch (fallbackErr) {
                    setError(fallbackErr instanceof Error ? fallbackErr.message : '获取图片失败');
                    setUploadDragKey(null);
                    return;
                }
            }

            const ext = imageUrl.includes('.png') ? 'png' : imageUrl.includes('.webp') ? 'webp' : 'jpg';
            const file = new File([blob], `upload.${ext}`, { type: blob.type || 'image/jpeg' });

            await uploadFileForField(n, file);
        },
        [uploadFileForField, uploadPreviews]
    );

    const handleFileSelect = useCallback(
        async (n: RhNodeInfo, e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;
            await uploadFileForField(n, file);
            e.target.value = '';
        },
        [uploadFileForField]
    );

    const buildNodeInfoList = useCallback(async (): Promise<Array<{ nodeId: string; fieldName: string; fieldValue: string }>> => {
        const result: Array<{ nodeId: string; fieldName: string; fieldValue: string }> = [];
        let imageIndex = 0;

        for (const n of nodeInfoListTemplate) {
            const key = `${n.nodeId}:${n.fieldName}`;
            let rawValue = paramValues[key] ?? n.fieldValue ?? '';
            let value = ensureString(rawValue);

            const fieldType = (n.fieldType || '').toUpperCase();

            if (fieldType === 'STRING') {
                const strIdx = stringFieldIndexMap.get(key) ?? 0;
                const inputType = `rh_str_${strIdx}`;
                let connectedText = getConnectedTextForInput?.(node.id, inputType);
                // 【新增】视觉分析场景：当图片已连接且无显式文本连接时，使用 default 端口连接的文字节点文本
                if (!connectedText && connectedImages.length > 0 && textFromDefaultConnectedTextNodes) {
                    connectedText = textFromDefaultConnectedTextNodes;
                }
                value = (node.prompt || connectedText || value).trim() || value;
            } else if ((fieldType === 'IMAGE' || fieldType === 'AUDIO' || fieldType === 'VIDEO') && connectedImages.length > 0) {
                const imgUrl = connectedImages[imageIndex];
                if (imgUrl) {
                    try {
                        let blob: Blob;
                        if (imgUrl.startsWith('canvas-node:')) {
                            setError('画板节点需先导出图片');
                            throw new Error('画板节点需先导出');
                        }
                        blob = await getBlobFromUrl(imgUrl);
                        const fileName = await uploadFile({
                            apiKey: apiKey.trim(),
                            file: blob,
                            useOverseas,
                        });
                        value = fileName;
                        imageIndex++;
                    } catch (err) {
                        setError(err instanceof Error ? err.message : '参考图上传失败');
                        throw err;
                    }
                }
            }

            result.push({ nodeId: n.nodeId, fieldName: n.fieldName, fieldValue: value });
        }

        return result;
    }, [nodeInfoListTemplate, paramValues, node.prompt, stringFieldIndexMap, getConnectedTextForInput, node.id, connectedImages, textFromDefaultConnectedTextNodes, apiKey, useOverseas]);

    const handleRun = useCallback(async () => {
        if (!apiKey.trim() || !parsedWebappId) {
            setError('请先获取应用信息');
            return;
        }

        setIsRunning(true);
        setError(null);
        setRunStatus('queued');
        updateNode(node.id, { isGenerating: true });

        let progressIntervalId: ReturnType<typeof setInterval> | null = null;
        let taskId: string | null = null;
        let runStartTime: number | null = null;

        try {
            const nodeInfoList = await buildNodeInfoList();

            const runResult = await runAiApp({
                apiKey: apiKey.trim(),
                webappId: parsedWebappId,
                nodeInfoList,
                useOverseas,
                instanceType: instanceType === 'plus' ? 'plus' : 'default',
            });
            taskId = runResult.taskId;
            const { promptTips } = runResult;

            // 立即添加生成历史（状态：进行中）
            if (setHistory && taskId) {
                runStartTime = Date.now();
                const historyItem: HistoryItem = {
                    id: taskId,
                    url: '',
                    type: 'image',
                    prompt: node.prompt || webappName,
                    time: new Date().toLocaleTimeString(),
                    status: 'generating',
                    progress: 0,
                    modelName: `RH: ${webappName}`,
                    sourceNodeId: node.id,
                    startTime: runStartTime,
                };
                setHistory((prev) => [historyItem, ...prev]);

                // 模拟进度更新（RH API 无进度返回，按时间递增至 95%）
                let simulatedProgress = 0;
                progressIntervalId = setInterval(() => {
                    simulatedProgress = Math.min(95, simulatedProgress + 3);
                    setHistory?.((prev) =>
                        prev.map((h) => (h.id === taskId ? { ...h, progress: simulatedProgress } : h))
                    );
                }, 3000);
            }

            if (promptTips) {
                try {
                    const tips = JSON.parse(promptTips);
                    const nodeErrors = tips?.node_errors;
                    if (nodeErrors && Object.keys(nodeErrors).length > 0) {
                        const formatErr = (err: unknown): string => {
                            if (typeof err === 'string') return err;
                            if (err && typeof err === 'object') {
                                const o = err as Record<string, unknown>;
                                return (o.message ?? o.msg ?? o.error ?? o.detail ?? JSON.stringify(o)) as string;
                            }
                            return String(err);
                        };
                        const msg = Object.entries(nodeErrors)
                            .map(([id, err]) => `节点 ${id}: ${formatErr(err)}`)
                            .join('; ');
                        setError(msg);
                    }
                } catch {
                    // ignore
                }
            }

            const pollResult = await pollTaskUntilComplete({
                apiKey: apiKey.trim(),
                taskId,
                useOverseas,
                onProgress: (status) => setRunStatus(status === 'queued' ? 'queued' : 'running'),
            });

            if (!pollResult.success) {
                setError(pollResult.error || '任务失败');
                if (progressIntervalId) clearInterval(progressIntervalId);
                setHistory?.((prev) =>
                    prev.map((h) => (h.id === taskId ? { ...h, status: 'failed' as const, progress: 0, errorMsg: pollResult.error } : h))
                );
                updateNode(node.id, { isGenerating: false });
                setRunStatus('idle');
                return;
            }

            if (progressIntervalId) clearInterval(progressIntervalId);

            const outputItems = pollResult.outputItems || (pollResult.fileUrls || []).map((url) => ({ fileUrl: url }));
            const mediaUrls = outputItems.filter((it) => !isTxtOutput(it)).map((it) => it.fileUrl);
            const txtItems = outputItems.filter(isTxtOutput);
            const fileUrls = mediaUrls; // 媒体 URL 用于预览、历史、assetStore

            const now = Date.now();
            const primaryUrl = mediaUrls[0] || '';
            const mediaType = primaryUrl ? inferMediaTypeFromUrl(primaryUrl) : 'image';
            const previewType = mediaType === 'video' ? 'video' : 'image';

            const newGeneratedImages = mediaUrls.map((url, i) => ({
                id: `${taskId}_${i}`,
                thumbUrl: url,
                fullUrl: url,
                createdAt: now,
            }));

            const durationMs = runStartTime != null ? now - runStartTime : undefined;

            updateNode(node.id, {
                content: primaryUrl,
                previewType: mediaType, // 正确存储 'audio'|'video'|'image'
                settings: {
                    ...node.settings,
                    generatedImages: [...generatedImages, ...newGeneratedImages] as import('../../types').GeneratedImageResult[],
                    rhLastRunDurationMs: durationMs,
                },
            });

            // 【修复】保存资源到 assetStore，确保刷新后仍可用
            const saveToAssetStore = async () => {
                try {
                    const { assetStore } = await import('../../utils/assetStore');
                    await assetStore.init();
                    
                    // 保存所有生成的文件
                    for (let i = 0; i < fileUrls.length; i++) {
                        const url = fileUrls[i];
                        const assetId = i === 0 ? taskId : `${taskId}_${i}`;
                        
                        if (assetId && (url.startsWith('http://') || url.startsWith('https://'))) {
                            await assetStore.saveAsset(assetId, url);
                            console.log(`[RhApp] ✅ 已保存资源到 assetStore: ${assetId}`);
                        }
                    }
                } catch (err) {
                    console.error('[RhApp] ❌ 保存资源到 assetStore 失败:', err);
                }
            };
            
            // 异步保存，不阻塞UI
            saveToAssetStore();

            // 更新生成历史为完成状态（含 durationMs 计时）
            if (setHistory && primaryUrl && taskId) {
                const completedTaskId = taskId;
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === completedTaskId
                            ? {
                                  ...h,
                                  type: mediaType,
                                  url: primaryUrl,
                                  status: 'completed' as const,
                                  progress: 100,
                                  mjImages: fileUrls.length > 1 ? fileUrls : undefined,
                                  durationMs,
                                  _assetId: completedTaskId,
                                  _mjAssetIds: fileUrls.length > 1 ? fileUrls.map((_, i) => (i === 0 ? completedTaskId : `${completedTaskId}_${i}`)) : undefined,
                              }
                            : h
                    )
                );
            }

            // 获取或自动创建预览节点（仅当有媒体输出时）
            let previewTargetIds = connections
                .filter((c) => c.from === node.id && (!c.inputType || c.inputType === 'default'))
                .map((c) => c.to);

            const nodesMap = new Map(nodes.map((n) => [n.id, n]));
            const hasPreviewConnected = previewTargetIds.some((id) => nodesMap.get(id)?.type === 'preview');

            // 纯文本输出时不自动创建预览，改为在下方创建文本节点
            if (!hasPreviewConnected && mediaUrls.length > 0 && setNodes && setConnections && generateId) {
                const previewNodeId = generateId();
                const newPreviewNode = createNode(previewNodeId, 'preview', node.x + node.width + 80, node.y, undefined, undefined, nodes);
                newPreviewNode.width = 400;
                newPreviewNode.height = 400;
                setNodes((prev) => [...prev, newPreviewNode]);
                setConnections((prev) => [
                    ...prev,
                    { id: generateId(), from: node.id, to: previewNodeId, fromPort: 'output', toPort: 'input' },
                ]);
                previewTargetIds = [previewNodeId];
            }

            // 更新连接的 preview 节点（支持图像、视频、音频；previewType 需正确传递以让预览正确渲染）
            const previewOnlyIds = previewTargetIds.filter((id) => nodesMap.get(id)?.type === 'preview');
            previewOnlyIds.forEach((targetId) => {
                const targetNode = nodesMap.get(targetId);
                const updates: Partial<CanvasNode> = {
                    content: primaryUrl,
                    previewType: mediaType, // 正确传递 'audio'|'video'|'image'，修复 RH 应用音频无法在预览窗口显示
                    previewMjImages: fileUrls.length > 1 && mediaType === 'image' ? fileUrls : undefined,
                    selectedPreviewImage: mediaType === 'image' ? primaryUrl : undefined,
                };
                if (mediaType === 'audio') {
                    updates.settings = { ...(targetNode?.settings || {}), musicTitle: node.prompt || webappName };
                }
                updateNode(targetId, updates);
            });

            // 【新增】若返回 TXT 文本，获取内容并连接/创建文本节点显示
            if (txtItems.length > 0 && setNodes && setConnections && generateId) {
                try {
                    const textParts: string[] = [];
                    for (const it of txtItems) {
                        const t = await fetchTextFromUrl(it.fileUrl);
                        if (t.trim()) textParts.push(t.trim());
                    }
                    const combinedText = textParts.join('\n\n');
                    if (combinedText) {
                        const nodesMap = new Map(nodes.map((n) => [n.id, n]));
                        const textTargetIds = connections
                            .filter((c) => c.from === node.id && (!c.inputType || c.inputType === 'default'))
                            .map((c) => c.to)
                            .filter((id) => nodesMap.get(id)?.type === 'text-node');
                        if (textTargetIds.length > 0) {
                            // 已连接文本节点，直接更新第一个
                            updateNode(textTargetIds[0], { settings: { ...(nodesMap.get(textTargetIds[0])?.settings || {}), text: combinedText } });
                        } else {
                            // 无连接，自动创建文本节点并连接
                            const textNodeId = generateId();
                            const newTextNode = createNode(textNodeId, 'text-node', node.x + node.width + 80, node.y, undefined, undefined, nodes);
                            newTextNode.settings = { ...newTextNode.settings, text: combinedText };
                            setNodes((prev) => [...prev, newTextNode]);
                            setConnections((prev) => [
                                ...prev,
                                { id: generateId(), from: node.id, to: textNodeId, fromPort: 'output', toPort: 'input' },
                            ]);
                        }
                        // 同时保存到当前节点，供下游 text-node 等读取（需合并已有 settings，因 updateNode 是浅合并）
                        updateNode(node.id, {
                            settings: {
                                ...node.settings,
                                generatedImages: [...generatedImages, ...newGeneratedImages] as import('../../types').GeneratedImageResult[],
                                rhLastRunDurationMs: durationMs,
                                rhOutputText: combinedText,
                            },
                        });
                    }
                } catch (err) {
                    console.error('[RhApp] 获取 TXT 文本失败:', err);
                }
            }

            setRunStatus('done');
            updateNode(node.id, { isGenerating: false });
        } catch (err) {
            setError(err instanceof Error ? err.message : '运行失败');
            setRunStatus('idle');
            updateNode(node.id, { isGenerating: false });
            if (progressIntervalId) clearInterval(progressIntervalId);
            // 若有已添加的历史项，更新为失败
            if (setHistory && taskId) {
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === taskId
                            ? { ...h, status: 'failed' as const, progress: 0, errorMsg: (err as Error).message }
                            : h
                    )
                );
            }
        } finally {
            setIsRunning(false);
        }
    }, [
        apiKey,
        parsedWebappId,
        useOverseas,
        instanceType,
        node.id,
        node.settings,
        node.prompt,
        node.width,
        node.x,
        connections,
        nodes,
        updateNode,
        buildNodeInfoList,
        generatedImages,
        setHistory,
        setNodes,
        setConnections,
        generateId,
    ]);

    const handleApiKeyChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const value = e.target.value;
            updateNode(node.id, { settings: { ...node.settings, rhApiKey: value } });
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(STORAGE_KEYS.RH_API_KEY, value);
                }
            } catch {
                // 忽略存储失败（如隐私模式）
            }
            setError(null);
        },
        [node.id, node.settings, updateNode]
    );

    const handleWebappIdChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            updateNode(node.id, { settings: { ...node.settings, webappId: e.target.value } });
            setError(null);
        },
        [node.id, node.settings, updateNode]
    );

    const handleUseOverseasChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            updateNode(node.id, { settings: { ...node.settings, rhUseOverseas: e.target.checked } });
        },
        [node.id, node.settings, updateNode]
    );

    const handleInstanceTypeChange = useCallback(
        (type: 'default' | 'plus') => {
            updateNode(node.id, { settings: { ...node.settings, rhInstanceType: type } });
        },
        [node.id, node.settings, updateNode]
    );

    const handlePromptChange = useCallback(
        (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            updateNode(node.id, { prompt: e.target.value });
        },
        [node.id, updateNode]
    );

    // 文本框独立连接：从输入框拖线到文本节点
    const handleTextInputMouseDown = useCallback(
        (e: React.MouseEvent, inputType: string) => {
            e.stopPropagation();
            e.preventDefault();
            if (canvasRef?.current && view && setMousePos) {
                const rect = canvasRef.current.getBoundingClientRect();
                const worldX = (e.clientX - rect.left - view.x) / view.zoom;
                const worldY = (e.clientY - rect.top - view.y) / view.zoom;
                setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
            }
            setConnectingTarget?.(node.id);
            setConnectingInputType?.(inputType);
        },
        [node.id, canvasRef, view, setMousePos, setConnectingTarget, setConnectingInputType]
    );

    const handleTextInputMouseUp = useCallback(
        (e: React.MouseEvent, inputType: string) => {
            e.stopPropagation();
            if (connectingSource && connectingSource !== node.id && setConnections && generateId) {
                const exists = connections.some(
                    (c) => c.from === connectingSource && c.to === node.id && (c.inputType || 'default') === inputType
                );
                if (!exists) {
                    setConnections((prev) => [
                        ...prev.filter((c) => !(c.to === node.id && (c.inputType || 'default') === inputType)),
                        { id: generateId(), from: connectingSource, to: node.id, inputType: inputType as Connection['inputType'] },
                    ]);
                }
                setConnectingTarget?.(null);
                setConnectingInputType?.(null);
                setConnectingSource?.(null);
            }
        },
        [node.id, connectingSource, connections, setConnections, generateId, setConnectingTarget, setConnectingInputType, setConnectingSource]
    );

    const bgClass = isDark ? 'bg-transparent' : 'bg-white';
    const borderClass = isDark ? 'border-white/30' : 'border-zinc-200';
    const inputClass = isDark
        ? 'bg-transparent border-white/30 text-white placeholder-white/50'
        : 'bg-zinc-50 border-zinc-300 text-zinc-900 placeholder-zinc-400';
    const labelClass = isDark ? 'text-white' : 'text-zinc-600';

    return (
        <div className={`flex flex-col h-full ${bgClass} ${borderClass} border rounded-2xl overflow-hidden`}>
            <div className="flex-1 overflow-y-auto p-3 space-y-3 rh-scroll-minimal">
                {/* API Key & WebApp ID */}
                <div>
                    <label className={`flex items-center gap-1.5 text-xs font-medium mb-1.5 ${labelClass}`}>
                        <Key size={14} />
                        RH API Key
                    </label>
                    <input
                        type="password"
                        value={apiKey}
                        onChange={handleApiKeyChange}
                        placeholder={tUi("在 RH 控制台获取")}
                        className={`w-full px-2.5 py-1.5 text-sm rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500`}
                    />
                </div>

                <div>
                    <label className={`flex items-center gap-1.5 text-xs font-medium mb-1.5 ${labelClass}`}>
                        <Hash size={14} />
                        WebApp ID
                    </label>
                    <input
                        type="text"
                        value={webappId}
                        onChange={handleWebappIdChange}
                        placeholder={tUi("详情页链接末尾数字或完整链接")}
                        className={`w-full px-2.5 py-1.5 text-sm rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500`}
                    />
                </div>

                <label className={`flex items-center gap-2 text-xs cursor-pointer ${labelClass}`}>
                    <input 
                        type="checkbox" 
                        checked={useOverseas} 
                        onChange={handleUseOverseasChange} 
                        className={`rounded ${isDark ? 'border-white/30' : 'border-zinc-500'}`} 
                    />
                    {tUi("使用海外地址 (runninghub.ai)")}</label>

                <button
                    onClick={handleFetchApp}
                    disabled={isLoading}
                    className={`w-full flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors border ${
                        isLoading 
                            ? isDark ? 'bg-transparent border-white/20 text-white/50 cursor-not-allowed' : 'bg-zinc-500/50 text-zinc-400 cursor-not-allowed'
                            : isDark ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' : 'bg-blue-500 hover:bg-blue-600 text-white'
                    }`}
                >
                    {isLoading ? (
                        <>
                            <Loader2 size={16} className="animate-spin" />
                            {tUi("获取中...")}</>
                    ) : (
                        <>
                            <Cloud size={16} />
                            {tUi("获取应用信息")}</>
                    )}
                </button>

                {error && (
                    <div className={`flex items-start gap-2 p-2 rounded-md border ${isDark ? 'bg-transparent border-red-500/30 text-red-400' : 'bg-red-50 text-red-600'}`}>
                        <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                        <span className="text-xs">{error}</span>
                    </div>
                )}

                {/* 应用信息 */}
                {webappName && (
                    <div className={`rounded-md p-3 border ${borderClass} ${isDark ? 'bg-transparent' : 'bg-zinc-50'}`}>
                        <div className="flex items-center gap-2 mb-2">
                            <CheckCircle size={16} className="text-green-500" />
                            <span className="font-medium text-sm">{webappName}</span>
                        </div>
                        {covers.length > 0 && (
                            <div className="flex gap-2 mb-2 overflow-x-auto">
                                {covers.slice(0, 3).map((cover, i) => (
                                    <img key={i} src={cover.thumbnailUri || cover.url} alt="" className="w-16 h-16 object-cover rounded" />
                                ))}
                            </div>
                        )}
                        <a
                            href={`https://www.runninghub.cn/ai-detail/${parsedWebappId || webappId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs text-blue-500 hover:underline mt-2"
                        >
                            <ExternalLink size={12} />
                            {tUi("在 RH 平台打开")}</a>
                    </div>
                )}

                {/* 可编辑参数 - 更宽敞的布局 */}
                {nodeInfoListTemplate.length > 0 && (
                    <div className="space-y-3 min-h-[180px]">
                        <div className={`text-xs font-medium ${labelClass}`}>{tUi("可编辑参数")}</div>
                        {nodeInfoListTemplate.map((n) => {
                            const key = `${n.nodeId}:${n.fieldName}`;
                            const value = paramValues[key] ?? n.fieldValue ?? '';
                            const fieldType = (n.fieldType || '').toUpperCase();
                            const label = n.description || n.fieldName;

                            if (fieldType === 'STRING' && isPromptField(n)) {
                                const strIdx = stringFieldIndexMap.get(key) ?? 0;
                                const textInputType = `rh_str_${strIdx}`;
                                const connectedTextForField = getConnectedTextForInput?.(node.id, textInputType);
                                // 视觉分析场景：图片已连接时，default 端口的文字节点文本可通过眼睛预览
                                const textFromDefault =
                                    connectedImages.length > 0 && showUpstreamTextPreview
                                        ? textFromDefaultConnectedTextNodes
                                        : null;
                                const hasTextFromAnySource = !!(connectedTextForField || textFromDefault);
                                const promptDisplayValue = node.prompt || connectedTextForField || textFromDefault || ensureString(value);
                                return (
                                    <div key={key} className="flex flex-col flex-1 min-h-[80px]">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className={`block text-xs ${labelClass}`}>{label}</label>
                                            <span
                                                data-input-type={textInputType}
                                                onMouseDown={(e) => { e.stopPropagation(); handleTextInputMouseDown(e, textInputType); }}
                                                onMouseUp={(e) => { e.stopPropagation(); handleTextInputMouseUp(e, textInputType); }}
                                                title={tUi("点击后拖到文本节点可单独连接此框")}
                                                className={`cursor-pointer px-1.5 py-0.5 rounded text-[10px] ${hasTextFromAnySource ? (isDark ? 'text-green-400' : 'text-green-600') : (isDark ? 'text-zinc-400 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-600')}`}
                                            >
                                                {hasTextFromAnySource ? tUi("已连接") : tUi("链接")}
                                            </span>
                                        </div>
                                        {connectedImages.length > 0 && defaultConnectedTextNodeCount > 0 ? (
                                            <UpstreamConnectionBanner
                                                isDark={isDark}
                                                textNodeCount={defaultConnectedTextNodeCount}
                                                showPreview={showUpstreamTextPreview}
                                                onTogglePreview={() => setShowUpstreamTextPreview((open) => !open)}
                                                className="mb-1"
                                            />
                                        ) : null}
                                        <div data-input-type={textInputType} onMouseUp={(e) => handleTextInputMouseUp(e, textInputType)}>
                                        <textarea
                                            value={promptDisplayValue}
                                            onChange={(e) => {
                                                handlePromptChange(e);
                                                handleParamChange(key, e.target.value);
                                            }}
                                            placeholder={tUi("可连接文字节点（图片连接后，default 端口的文字节点会自动识别）")}
                                            rows={5}
                                            style={{ minHeight: '100px' }}
                                            className={`w-full px-3 py-2 text-lg rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y min-h-[100px] leading-relaxed`}
                                        />
                                        {hasTextFromAnySource && (
                                            <span className="text-[10px] text-zinc-500 mt-0.5 block">
                                                {connectedTextForField ? tUi("已连接文字节点") : tUi("已识别 default 端口文字节点")}
                                            </span>
                                        )}
                                        </div>
                                    </div>
                                );
                            }

                            if (fieldType === 'LIST') {
                                const options = parseListFieldData(n.fieldData, n);
                                const safeValue = ensureString(value);
                                const defaultVal = extractListDefault(n.fieldData);
                                const displayValue =
                                    safeValue ||
                                    (defaultVal && options.some((o) => o.index === defaultVal) ? defaultVal : '') ||
                                    (options[0]?.index ?? '');
                                const selectValue = String(displayValue ?? '');
                                return (
                                            <div key={key} className="rh-list-dropdown">
                                        <label className={`block text-xs mb-1 ${labelClass}`}>{label}</label>
                                        <div className="relative">
                                            <button
                                                type="button"
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    const currentOpen = openDropdowns.has(key);
                                                    setOpenDropdowns(new Set(currentOpen ? [] : [key]));
                                                }}
                                                className={`w-full px-2.5 py-1.5 text-sm rounded-md border text-left flex items-center justify-between ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500`}
                                            >
                                                <span className="truncate">{selectValue || tUi("请选择")}</span>
                                                <span className="text-xs">▼</span>
                                            </button>
                                            {openDropdowns.has(key) && (
                                                <div
                                                    className={`absolute top-full left-0 right-0 mt-1 border rounded-md shadow-lg z-[9999] max-h-[300px] overflow-y-auto min-w-max rh-scroll-minimal ${isDark ? 'bg-[#1f1f1f] border-zinc-600 text-white' : inputClass}`}
                                                    onMouseDown={(e) => {
                                                        e.stopPropagation();
                                                        e.preventDefault();
                                                    }}
                                                >
                                                    {options.length > 0 ? (
                                                        options.map((opt) => (
                                                            <div
                                                                key={opt.index}
                                                                role="option"
                                                                onMouseDown={(e) => {
                                                                    e.stopPropagation();
                                                                    e.preventDefault();
                                                                    handleParamChange(key, String(opt.index));
                                                                    setOpenDropdowns(new Set());
                                                                }}
                                                                className={`px-2.5 py-1.5 text-sm cursor-pointer hover:bg-blue-500/20 select-none ${
                                                                    selectValue === String(opt.index) ? 'bg-blue-500/30 font-medium' : ''
                                                                }`}
                                                                title={String(opt.name)}
                                                            >
                                                                {String(opt.name)}
                                                            </div>
                                                        ))
                                                    ) : (
                                                        <div className="px-2.5 py-1.5 text-sm text-zinc-500">{tUi("无选项")}</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            }

                            if (fieldType === 'IMAGE' || fieldType === 'AUDIO' || fieldType === 'VIDEO') {
                                const mediaFieldIndex = mediaFieldIndexMap.get(key) ?? 0;
                                const connectedImageForThisField = connectedImages[mediaFieldIndex];
                                const hasConnected = !!connectedImageForThisField;
                                const displayVal = ensureString(value);
                                const previewUrl = uploadPreviews[key];
                                const showThumbnail = fieldType === 'IMAGE' && (previewUrl || connectedImageForThisField);
                                const hasUploaded = displayVal && (displayVal.startsWith('api/') || displayVal.startsWith('openapi/'));
                                const isDraggingOver = uploadDragKey === key;
                                const supportsHistoryDrop = fieldType === 'IMAGE';
                                
                                // 音频类型：显示音频播放器、连接状态和上传状态
                                if (fieldType === 'AUDIO') {
                                    const connectedAudioUrl = connectedImageForThisField;
                                    const showAudioPlayer = previewUrl || connectedAudioUrl;
                                    return (
                                        <div key={key}>
                                            <label className={`block text-xs mb-1 ${labelClass}`}>{label}</label>
                                            <div className="flex gap-2 items-center flex-wrap">
                                                {showAudioPlayer && (
                                                    <div className={`w-full rounded-md border p-2 flex items-center gap-2 ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-300 bg-zinc-50'}`}>
                                                        <Music size={20} className={isDark ? 'text-green-400' : 'text-green-600'} />
                                                        <audio
                                                            src={previewUrl || connectedAudioUrl}
                                                            controls
                                                            className="flex-1 h-8"
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                            onClick={(e) => e.stopPropagation()}
                                                        />
                                                    </div>
                                                )}
                                                {hasUploaded && !showAudioPlayer && (
                                                    <div className={`w-full rounded-md border p-2 flex items-center gap-2 ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-300 bg-zinc-50'}`}>
                                                        <Music size={20} className={isDark ? 'text-green-400' : 'text-green-600'} />
                                                        <span className={`text-xs ${isDark ? 'text-white' : 'text-zinc-600'}`}>{tUi("音频已上传")}</span>
                                                    </div>
                                                )}
                                                <div className="flex gap-2 items-center w-full">
                                                    <input
                                                        ref={(el) => {
                                                            fileInputRefs.current[key] = el;
                                                        }}
                                                        type="file"
                                                        accept="audio/*"
                                                        className="hidden"
                                                        onChange={(e) => handleFileSelect(n, e)}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => fileInputRefs.current[key]?.click()}
                                                        className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                                        title={tUi("上传音频或从画布连接音频节点")}
                                                    >
                                                        <Plus size={14} className="text-blue-500" />
                                                        <Upload size={14} />
                                                        {tUi("上传音频")}</button>
                                                    {hasConnected && (
                                                        <span className={`text-[10px] ${isDark ? 'text-green-400' : 'text-green-600'}`}>{tUi("已连接画布音频")}</span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }
                                
                                // 视频类型：显示视频预览、连接状态和上传状态
                                if (fieldType === 'VIDEO') {
                                    const connectedVideoUrl = connectedImageForThisField;
                                    const showVideoPreview = previewUrl || connectedVideoUrl;
                                    return (
                                        <div key={key}>
                                            <label className={`block text-xs mb-1 ${labelClass}`}>{label}</label>
                                            <div className="flex gap-2 items-center flex-wrap">
                                                {showVideoPreview && (
                                                    <div className={`w-full rounded-md border overflow-hidden ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-300 bg-zinc-50'}`}>
                                                        <video
                                                            src={previewUrl || connectedVideoUrl}
                                                            controls
                                                            className="w-full max-h-32"
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                            onClick={(e) => e.stopPropagation()}
                                                        />
                                                    </div>
                                                )}
                                                {hasUploaded && !showVideoPreview && (
                                                    <div className={`w-16 h-16 rounded-md border flex items-center justify-center flex-shrink-0 ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-400/50 bg-zinc-800/50'}`}>
                                                        <Video size={24} className={isDark ? 'text-green-400' : 'text-green-600'} />
                                                    </div>
                                                )}
                                                <div className="flex gap-2 items-center">
                                                    <input
                                                        ref={(el) => {
                                                            fileInputRefs.current[key] = el;
                                                        }}
                                                        type="file"
                                                        accept="video/*"
                                                        className="hidden"
                                                        onChange={(e) => handleFileSelect(n, e)}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => fileInputRefs.current[key]?.click()}
                                                        className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                                        title={tUi("上传视频或从画布连接视频")}
                                                    >
                                                        <Plus size={14} className="text-blue-500" />
                                                        <Upload size={14} />
                                                        {tUi("上传视频")}</button>
                                                    {hasConnected && (
                                                        <span className={`text-[10px] ${isDark ? 'text-green-400' : 'text-green-600'}`}>{tUi("已连接画布视频")}</span>
                                                    )}
                                                    {hasUploaded && !hasConnected && (
                                                        <span className={`text-[10px] ${isDark ? 'text-white/60' : 'text-zinc-500'}`}>{tUi("已上传")}</span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }
                                
                                // 图片类型：保持原有逻辑
                                return (
                                    <div key={key}>
                                        <label className={`block text-xs mb-1 ${labelClass}`}>{label}</label>
                                        <div className="flex gap-2 items-center flex-wrap">
                                            {showThumbnail && (
                                                <div className={`w-16 h-16 rounded-md overflow-hidden border flex-shrink-0 ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-400/50 bg-zinc-800/50'}`}>
                                                    <img
                                                        src={previewUrl || connectedImageForThisField}
                                                        alt={tUi("上传预览")}
                                                        className="w-full h-full object-cover"
                                                        onError={(e) => {
                                                            (e.target as HTMLImageElement).style.display = 'none';
                                                        }}
                                                    />
                                                </div>
                                            )}
                                            <div
                                                data-rh-upload-zone="true"
                                                className={`flex flex-col gap-1 flex-1 min-w-0 rounded-md border-2 border-dashed transition-colors ${
                                                    isDraggingOver && supportsHistoryDrop
                                                        ? 'border-blue-500 bg-blue-500/10'
                                                        : `${borderClass} ${isDark ? 'hover:border-white/50' : 'hover:border-zinc-300'}`
                                                }`}
                                                onDragEnter={
                                                    supportsHistoryDrop
                                                        ? (e) => {
                                                              e.preventDefault();
                                                              e.stopPropagation();
                                                              e.dataTransfer.dropEffect = 'copy';
                                                              setUploadDragKey(key);
                                                          }
                                                        : undefined
                                                }
                                                onDragOver={
                                                    supportsHistoryDrop
                                                        ? (e) => {
                                                              e.preventDefault();
                                                              e.stopPropagation();
                                                              e.dataTransfer.dropEffect = 'copy';
                                                              setUploadDragKey(key);
                                                          }
                                                        : undefined
                                                }
                                                onDragLeave={
                                                    supportsHistoryDrop
                                                        ? (e) => {
                                                              e.preventDefault();
                                                              if (!e.currentTarget.contains(e.relatedTarget as Node)) setUploadDragKey(null);
                                                          }
                                                        : undefined
                                                }
                                                onDrop={
                                                    supportsHistoryDrop
                                                        ? async (e) => {
                                                              e.preventDefault();
                                                              e.stopPropagation();
                                                              setUploadDragKey(null);
                                                              const jsonData = e.dataTransfer.getData('application/json');
                                                              if (jsonData) {
                                                                  try {
                                                                      const data = JSON.parse(jsonData);
                                                                      if (data.type === 'history-item' && data.item?.url) {
                                                                          let url = data.item.url;
                                                                          if (data.item.mjImages?.length > 0) {
                                                                              const idx = data.item.selectedMjImageIndex ?? 0;
                                                                              url = data.item.mjImages[idx] || url;
                                                                          }
                                                                          if (url) {
                                                                              await handleImageFromUrl(n, url);
                                                                              return;
                                                                          }
                                                                      }
                                                                  } catch {
                                                                      // 非 JSON 或解析失败，继续检查 files
                                                                  }
                                                              }
                                                              const file = e.dataTransfer.files?.[0];
                                                              if (file && (file.type.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp)$/i.test(file.name))) {
                                                                  await uploadFileForField(n, file);
                                                              }
                                                          }
                                                        : undefined
                                                }
                                            >
                                                <div className="flex gap-2 items-center p-2">
                                                    <input
                                                        ref={(el) => {
                                                            fileInputRefs.current[key] = el;
                                                        }}
                                                        type="file"
                                                        accept="image/*"
                                                        className="hidden"
                                                        onChange={(e) => handleFileSelect(n, e)}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => fileInputRefs.current[key]?.click()}
                                                        className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                                        title={tUi("点击上传或从生成历史拖入图片")}
                                                    >
                                                        <Plus size={14} className="text-blue-500" />
                                                        <Upload size={14} />
                                                        {tUi("上传")}</button>
                                                    {hasConnected && (
                                                        <span className={`text-[10px] ${isDark ? 'text-green-400' : 'text-green-600'}`}>{tUi("已连接画布图片")}</span>
                                                    )}
                                                </div>
                                                {isDraggingOver && supportsHistoryDrop && (
                                                    <span className={`text-[10px] ${isDark ? 'text-blue-400' : 'text-blue-500'} px-2 pb-1`}>{tUi("松开即可上传")}</span>
                                                )}
                                                {displayVal && (displayVal.startsWith('api/') || displayVal.startsWith('openapi/')) && (
                                                    <span className={`text-[10px] ${isDark ? 'text-white/60' : 'text-zinc-500'} truncate px-2`}>{tUi("已上传")}</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            }

                            // 普通 STRING 字段：支持按字段独立连接文本节点
                            const strIdx = stringFieldIndexMap.get(key) ?? 0;
                            const textInputType = `rh_str_${strIdx}`;
                            const connectedTextForField = getConnectedTextForInput?.(node.id, textInputType);
                            const strDisplayValue = connectedTextForField || ensureString(value);
                            return (
                                <div key={key}>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className={`block text-xs ${labelClass}`}>{label}</label>
                                        <span
                                            data-input-type={textInputType}
                                            onMouseDown={(e) => { e.stopPropagation(); handleTextInputMouseDown(e, textInputType); }}
                                            onMouseUp={(e) => { e.stopPropagation(); handleTextInputMouseUp(e, textInputType); }}
                                            title={tUi("点击后拖到文本节点可单独连接此框")}
                                            className={`cursor-pointer px-1.5 py-0.5 rounded text-[10px] ${connectedTextForField ? (isDark ? 'text-green-400' : 'text-green-600') : (isDark ? 'text-zinc-400 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-600')}`}
                                        >
                                            {connectedTextForField ? tUi("已连接") : tUi("链接")}
                                        </span>
                                    </div>
                                    <div data-input-type={textInputType} onMouseUp={(e) => handleTextInputMouseUp(e, textInputType)}>
                                    <input
                                        type="text"
                                        value={strDisplayValue}
                                        onChange={(e) => handleParamChange(key, e.target.value)}
                                        placeholder={tUi("可连接文字节点（点「链接」后拖到文本节点）")}
                                        className={`w-full px-3 py-2 text-sm rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500`}
                                    />
                                    {connectedTextForField && (
                                        <span className="text-[10px] text-zinc-500 mt-0.5 block">{tUi("已连接文字节点")}</span>
                                    )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* 显存机器选择：24G / 48G */}
                {webappName && (
                    <div className="space-y-1.5">
                        <div className={`text-xs font-medium ${labelClass}`}>{tUi("显存机器")}</div>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => handleInstanceTypeChange('default')}
                                className={`flex-1 px-3 py-2 text-sm font-medium rounded-md border transition-colors ${
                                    instanceType === 'default'
                                        ? isDark
                                            ? 'bg-zinc-700 border-zinc-600 text-white'
                                            : 'bg-zinc-200 border-zinc-300 text-zinc-900'
                                        : isDark
                                            ? 'bg-transparent border-white/20 text-white/70 hover:bg-white/5'
                                            : 'bg-transparent border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                                }`}
                            >
                                24G
                            </button>
                            <button
                                type="button"
                                onClick={() => handleInstanceTypeChange('plus')}
                                className={`flex-1 px-3 py-2 text-sm font-medium rounded-md border transition-colors ${
                                    instanceType === 'plus'
                                        ? isDark
                                            ? 'bg-zinc-700 border-zinc-600 text-white'
                                            : 'bg-zinc-200 border-zinc-300 text-zinc-900'
                                        : isDark
                                            ? 'bg-transparent border-white/20 text-white/70 hover:bg-white/5'
                                            : 'bg-transparent border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                                }`}
                            >
                                48G
                            </button>
                        </div>
                    </div>
                )}

                {/* 运行按钮 */}
                {webappName && (
                    <button
                        onClick={handleRun}
                        disabled={isRunning}
                        className={`w-full flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors border ${
                            isRunning
                                ? isDark ? 'bg-transparent border-white/20 text-white/50 cursor-not-allowed' : 'bg-zinc-500/50 text-zinc-400 cursor-not-allowed'
                                : isDark
                                ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                : 'bg-green-500 hover:bg-green-600 text-white'
                        }`}
                    >
                        {isRunning ? (
                            <>
                                <Loader2 size={16} className="animate-spin" />
                                {runStatus === 'queued' ? tUi("排队中...") : runStatus === 'running' ? tUi("运行中...") : tUi("运行中...")}
                            </>
                        ) : (
                            <>
                                <Play size={16} />
                                {tUi("运行")}</>
                        )}
                    </button>
                )}

                {/* 生成结果 - 按素材类型正确显示：音频用播放器，图片用缩略图，视频用播放器 */}
                {generatedImages.length > 0 && (
                    <div className="space-y-2">
                        <div className={`flex items-center justify-between gap-2 text-xs font-medium ${labelClass}`}>
                            <div className="flex items-center gap-1.5">
                                <ImageIcon size={14} />
                                {tUi("生成结果")}</div>
                            {rhLastRunDurationMs != null && (
                                <span className={`flex items-center gap-1 ${isDark ? 'text-green-400' : 'text-green-600'}`}>
                                    <Clock size={12} />
                                    {rhLastRunDurationMs < 1000
                                        ? `${rhLastRunDurationMs}ms`
                                        : `${(rhLastRunDurationMs / 1000).toFixed(1)}s`}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {generatedImages.slice(-6).reverse().map((item) => {
                                const mediaType = inferMediaTypeFromUrl(item.fullUrl);
                                if (mediaType === 'audio') {
                                    return (
                                        <div
                                            key={item.id}
                                            className={`flex flex-col gap-1 w-full min-w-[200px] p-2 rounded-lg border ${isDark ? 'border-zinc-600 bg-zinc-800/50' : 'border-zinc-300 bg-zinc-50'}`}
                                        >
                                            <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                                                <Music size={12} />
                                                {tUi("音频")}</div>
                                            <audio
                                                src={item.fullUrl}
                                                controls
                                                className="w-full h-8"
                                                preload="metadata"
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </div>
                                    );
                                }
                                if (mediaType === 'video') {
                                    return (
                                        <div
                                            key={item.id}
                                            className={`block w-14 h-14 rounded overflow-hidden border ${isDark ? 'border-zinc-600' : 'border-zinc-300'} hover:border-blue-500 transition-colors`}
                                        >
                                            <video
                                                src={item.fullUrl}
                                                className="w-full h-full object-cover"
                                                muted
                                                preload="metadata"
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </div>
                                    );
                                }
                                return (
                                    <a
                                        key={item.id}
                                        href={item.fullUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="block w-14 h-14 rounded overflow-hidden border border-zinc-300 hover:border-blue-500 transition-colors"
                                    >
                                        <img src={item.fullUrl} alt="" className="w-full h-full object-cover" />
                                    </a>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
