import { RoundedSelect } from '../UI/RoundedSelect';
/**
 * RH ComfyUI 工作流节点
 * 输入 workflowId 和 RH API Key，获取工作流并运行 ComfyUI 任务
 * 支持：获取工作流、编辑参数、运行、取消、轮询结果
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn
 */

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
    Workflow,
    Key,
    Hash,
    Loader2,
    CheckCircle,
    AlertCircle,
    ExternalLink,
    Play,
    Square,
    Image as ImageIcon,
    Clock,
    ChevronDown,
    ChevronRight,
    Upload,
    Music,
    Video,
    Cloud,
    Paintbrush,
    Move3d,
    RotateCcw,
} from 'lucide-react';
import { Modal } from '../UI/Modal';
import { AudioPlayer } from '../UI';
import { ComfyMaskEditor } from '../UI/ComfyMaskEditor';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import {
    getWorkflowJson,
    createComfyTask,
    cancelComfyTask,
    uploadFile,
    uploadFileWithPreview,
    pollTaskUntilComplete,
    RH_COMFY_EMPTY_OUTPUT_MESSAGE,
} from '../../services/runningHub.service';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { createNode } from '../../utils/nodeFactory';
import { STORAGE_KEYS } from '../../config/nodeDefaults';
import { QwenMultiangleScene3D } from './QwenMultiangleScene3D';
import {
    buildQwenMultianglePromptSnippet,
    horizontalAngleToLabel,
    verticalAngleToLabel,
    zoomToDistanceLabel,
    HORIZONTAL_PRESET_OPTIONS,
    VERTICAL_PRESET_OPTIONS,
    ZOOM_PRESET_OPTIONS,
} from '../../utils/qwenMultiangleCamera';
import { isMinimaxH3RhWorkflowId } from '../../config/minimaxH3RunningHub';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 从 workflow JSON 解析出的可编辑参数 */
interface ComfyEditableParam {
    nodeId: string;
    fieldName: string;
    fieldValue: string;
    fieldType: 'STRING' | 'NUMBER' | 'IMAGE' | 'AUDIO' | 'VIDEO';
    description: string;
    /** Comfy class_type，用于识别 Qwen Multiangle Camera 等自定义节点 */
    sourceClassType?: string;
}

/** Qwen Multiangle Camera 等与画布「多角度」一致的数值字段 */
const RH_COMFY_MULTIANGLE_NUM_FIELDS = new Set(['horizontal_angle', 'vertical_angle', 'zoom']);

function isRhComfyMultiangleNumericParam(p: ComfyEditableParam): boolean {
    return p.fieldType === 'NUMBER' && RH_COMFY_MULTIANGLE_NUM_FIELDS.has(p.fieldName);
}

function groupRhComfyMultiangleBlocks(params: ComfyEditableParam[]): {
    blocks: Array<{ nodeId: string; title: string; ordered: ComfyEditableParam[] }>;
    skipKeys: Set<string>;
} {
    const byNode = new Map<string, ComfyEditableParam[]>();
    for (const p of params) {
        if (!byNode.has(p.nodeId)) byNode.set(p.nodeId, []);
        byNode.get(p.nodeId)!.push(p);
    }
    const blocks: Array<{ nodeId: string; title: string; ordered: ComfyEditableParam[] }> = [];
    const skipKeys = new Set<string>();
    const order = ['horizontal_angle', 'vertical_angle', 'zoom'] as const;

    for (const [nodeId, list] of byNode) {
        const multi = list.filter(isRhComfyMultiangleNumericParam);
        if (multi.length < 2) continue;
        const classHint = list.some(
            (x) =>
                x.sourceClassType &&
                /multiangle|multi[-_\s]?angle|qwen.*multi|multangle/i.test(x.sourceClassType)
        );
        const names = new Set(multi.map((m) => m.fieldName));
        const hasHV = names.has('horizontal_angle') && names.has('vertical_angle');
        const hasHZ = names.has('horizontal_angle') && names.has('zoom');
        const hasVZ = names.has('vertical_angle') && names.has('zoom');
        if (!hasHV && !hasHZ && !hasVZ && !classHint) continue;

        const desc0 = multi[0]?.description || '';
        const cut = desc0.lastIndexOf(' - ');
        const title =
            cut > 0 ? desc0.slice(0, cut) : list.find((x) => x.sourceClassType)?.sourceClassType || '多角度机位 (Comfy)';

        const ordered: ComfyEditableParam[] = [];
        for (const name of order) {
            const found = multi.find((m) => m.fieldName === name);
            if (found) ordered.push(found);
        }
        for (const m of multi) {
            if (!ordered.includes(m)) ordered.push(m);
        }
        blocks.push({ nodeId, title, ordered });
        multi.forEach((m) => skipKeys.add(`${m.nodeId}:${m.fieldName}`));
    }
    return { blocks, skipKeys };
}

function rhComfyMultiangleFieldUi(fieldName: string): { label: string; min: number; max: number; step: number; suffix: string } {
    switch (fieldName) {
        case 'horizontal_angle':
            return { label: '水平角度 (H)', min: 0, max: 360, step: 1, suffix: '°' };
        case 'vertical_angle':
            return { label: '垂直角度 (V)', min: -30, max: 60, step: 1, suffix: '°' };
        case 'zoom':
            return { label: '缩放 (Z)', min: 0, max: 10, step: 0.1, suffix: '' };
        default:
            return { label: fieldName, min: 0, max: 100, step: 1, suffix: '' };
    }
}

interface RhComfyNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    connections?: Connection[];
    nodes?: CanvasNode[];
    getConnectedInputImages?: (nodeId: string) => string[];
    dataVersion?: number;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    generateId?: () => string;
    onSaveWorkflowToLibrary?: (data: {
        workflowId: string;
        customName: string;
        comfyEditableParams: ComfyEditableParam[];
        rhComfyParamValues: Record<string, string>;
        comfyRawWorkflowJson: string;
        rhUseOverseas: boolean;
        rhComfyUploadPreviews?: Record<string, string>;
        covers?: Array<{ thumbnailUri?: string; url?: string }>;
    }) => void;
}

// 从工作流链接解析 workflowId
function parseWorkflowIdFromUrl(input: string): string {
    const trimmed = input.trim();
    if (/^\d+$/.test(trimmed)) return trimmed;
    const match = trimmed.match(/workflow\/(\d+)/) || trimmed.match(/(\d{15,})/);
    return match ? match[1] : trimmed;
}

// 判断是否为连接引用（如 ["4", 0]）
function isConnectionRef(val: unknown): boolean {
    return Array.isArray(val) && val.length >= 2 && typeof val[0] === 'string' && typeof val[1] === 'number';
}

/** 节点 settings 里 comfyRawWorkflowJson 可能是 string 或历史 object */
export function rhComfyWorkflowJsonToString(raw: unknown): string {
    if (raw == null) return '';
    if (typeof raw === 'string') return raw;
    try {
        return JSON.stringify(raw);
    } catch {
        return '';
    }
}

/** 是否为 API 提交用的 prompt 图结构：{ "12": { class_type, inputs } } */
function isApiPromptNodeMap(workflow: Record<string, unknown>): boolean {
    for (const v of Object.values(workflow)) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const o = v as Record<string, unknown>;
        if (
            typeof o.class_type === 'string' &&
            o.inputs !== undefined &&
            typeof o.inputs === 'object' &&
            o.inputs !== null &&
            !Array.isArray(o.inputs)
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Comfy 画布导出 / 部分 RH 返回的 { nodes: [...] } 转为 API prompt 字典，便于解析可编辑参数
 */
function convertComfyWorkflowNodesToPromptMap(root: Record<string, unknown>): Record<string, unknown> | null {
    const nodes = root.nodes;
    if (!Array.isArray(nodes) || nodes.length === 0) return null;
    const out: Record<string, unknown> = {};
    for (const raw of nodes) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const n = raw as Record<string, unknown>;
        const id = n.id;
        if (id == null) continue;
        const nodeId = String(id);
        const class_type = String(n.type ?? n.class_type ?? '').trim();
        if (!class_type) continue;

        let inputs: Record<string, unknown> = {};
        if (n.inputs && typeof n.inputs === 'object' && !Array.isArray(n.inputs)) {
            inputs = { ...(n.inputs as Record<string, unknown>) };
        }

        const wv = n.widgets_values;
        if (class_type === 'LoadImage' && !('image' in inputs) && !('filename' in inputs) && Array.isArray(wv)) {
            const first = wv.find((x) => typeof x === 'string') ?? wv[0];
            if (typeof first === 'string') inputs.image = first;
        }
        if (class_type === 'CLIPTextEncode' && !('text' in inputs) && Array.isArray(wv)) {
            const t = wv.find((x) => typeof x === 'string');
            if (t !== undefined) inputs.text = t;
        }
        if (class_type === 'KSampler') {
            if (!('seed' in inputs) && Array.isArray(wv) && wv.length >= 1 && typeof wv[0] === 'number')
                inputs.seed = wv[0];
            if (!('steps' in inputs) && Array.isArray(wv) && wv.length >= 2 && typeof wv[1] === 'number')
                inputs.steps = wv[1];
        }

        const title = typeof n.title === 'string' ? n.title : class_type;
        out[nodeId] = {
            class_type,
            inputs,
            _meta: { title },
        };
    }
    return Object.keys(out).length > 0 ? out : null;
}

// 从 workflow JSON 解析可编辑参数（支持图片、音频、视频、步数、时长等）
function parseWorkflowToEditableParams(promptJson: string | Record<string, unknown>): ComfyEditableParam[] {
    const params: ComfyEditableParam[] = [];
    const seen = new Set<string>();

    try {
        let parsed: Record<string, unknown>;
        if (typeof promptJson === 'string') {
            const s = promptJson.trim();
            if (!s) return params;
            parsed = JSON.parse(s) as Record<string, unknown>;
        } else {
            parsed = promptJson;
        }
        if (typeof parsed !== 'object' || parsed === null) return params;

        let workflow: Record<string, unknown> =
            typeof parsed.prompt === 'object' && parsed.prompt !== null && !Array.isArray(parsed.prompt)
                ? (parsed.prompt as Record<string, unknown>)
                : (parsed as Record<string, unknown>);

        if (!isApiPromptNodeMap(workflow)) {
            let converted = convertComfyWorkflowNodesToPromptMap(parsed);
            if (!converted && workflow !== parsed) {
                converted = convertComfyWorkflowNodesToPromptMap(workflow);
            }
            if (converted) workflow = converted;
        }

        for (const [nodeId, nodeData] of Object.entries(workflow)) {
            if (!nodeData || typeof nodeData !== 'object' || Array.isArray(nodeData)) continue;
            const node = nodeData as Record<string, unknown>;
            const classType = (node.class_type as string) || '';
            const addParam = (partial: Omit<ComfyEditableParam, 'sourceClassType'>) => {
                const key = `${partial.nodeId}:${partial.fieldName}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    params.push({ ...partial, sourceClassType: classType });
                }
            };
            const inputs = (node.inputs as Record<string, unknown>) || {};
            const meta = (node._meta as Record<string, unknown>) || {};
            const title = (meta.title as string) || classType;

            // CLIPTextEncode - 提示词
            if (classType === 'CLIPTextEncode' && 'text' in inputs) {
                addParam({
                    nodeId,
                    fieldName: 'text',
                    fieldValue: String(inputs.text ?? ''),
                    fieldType: 'STRING',
                    description: `${title} - 提示词`,
                });
            }
            // KSampler - 种子、步数、CFG、denoise
            else if (classType === 'KSampler') {
                if ('seed' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'seed',
                        fieldValue: String(inputs.seed ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - 种子`,
                    });
                }
                if ('steps' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'steps',
                        fieldValue: String(inputs.steps ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - 步数`,
                    });
                }
                if ('cfg' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'cfg',
                        fieldValue: String(inputs.cfg ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - CFG`,
                    });
                }
                if ('denoise' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'denoise',
                        fieldValue: String(inputs.denoise ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - 去噪强度`,
                    });
                }
            }
            // LoadImage / LG_LoadImage / Comfyui_LG_Tools.LG_LoadImage 等图片加载节点 - 显示上传入口而非纯文本
            else if (
                (classType === 'LoadImage' ||
                    classType === 'LoadImageFromUrl' ||
                    classType === 'LG_LoadImage' ||
                    classType.endsWith('LG_LoadImage') ||
                    classType.includes('LoadImage') ||
                    (typeof title === 'string' && title.includes('LoadImage'))) &&
                ('image' in inputs || 'filename' in inputs)
            ) {
                const fieldName = 'image' in inputs ? 'image' : 'filename';
                const existingVal = inputs[fieldName];
                let strVal = '';
                if (typeof existingVal === 'string') strVal = existingVal;
                else if (Array.isArray(existingVal) && existingVal.length > 0) strVal = String(existingVal[0]);
                else if (typeof existingVal === 'object' && existingVal !== null) {
                    const obj = existingVal as Record<string, unknown>;
                    strVal = String(obj.__value__ ?? obj.value ?? '');
                }
                addParam({
                    nodeId,
                    fieldName,
                    fieldValue: strVal,
                    fieldType: 'IMAGE',
                    description: `${title} - 参考图`,
                });
            }
            // LoadAudio - 音频（含 VHS_LoadAudio、VHS_LoadAudioUpload 等）
            else if (
                (classType === 'LoadAudio' || classType === 'LoadAudioStandalone' || classType === 'VHS_LoadAudio' || classType === 'VHS_LoadAudioUpload' || classType === 'LoadVHSAudio') &&
                ('audio' in inputs || 'audio_file' in inputs)
            ) {
                const fieldName = 'audio' in inputs ? 'audio' : 'audio_file';
                addParam({
                    nodeId,
                    fieldName,
                    fieldValue: '',
                    fieldType: 'AUDIO',
                    description: `${title} - 音频`,
                });
            }
            // LoadVideo - 视频
            else if ((classType === 'LoadVideo' || classType === 'LoadVideoFromUrl') && ('video' in inputs || 'video_path' in inputs)) {
                const fieldName = 'video' in inputs ? 'video' : 'video_path';
                addParam({
                    nodeId,
                    fieldName,
                    fieldValue: '',
                    fieldType: 'VIDEO',
                    description: `${title} - 视频`,
                });
            }
            // EmptyLatentImage - 宽高、批次
            else if (classType === 'EmptyLatentImage') {
                if ('width' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'width',
                        fieldValue: String(inputs.width ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - 宽度`,
                    });
                }
                if ('height' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'height',
                        fieldValue: String(inputs.height ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - 高度`,
                    });
                }
                if ('batch_size' in inputs) {
                    addParam({
                        nodeId,
                        fieldName: 'batch_size',
                        fieldValue: String(inputs.batch_size ?? ''),
                        fieldType: 'NUMBER',
                        description: `${title} - 批次`,
                    });
                }
            }
            // 通用：遍历所有 inputs，添加未识别的原始值（字符串、数字）
            else {
                for (const [fieldName, fieldVal] of Object.entries(inputs)) {
                    if (isConnectionRef(fieldVal)) continue;
                    if (fieldName === 'clip' || fieldName === 'model' || fieldName === 'vae' || fieldName === 'latent_image' || fieldName === 'samples') continue;
                    // image/filename 字段：即使 classType 未匹配到 LoadImage，也按 IMAGE 处理（兼容 LG_LoadImage、Comfyui_LG_Tools 等自定义节点）
                    const isImageField = (fieldName === 'image' || fieldName === 'filename') && (
                        typeof fieldVal === 'string' ||
                        (Array.isArray(fieldVal) && fieldVal.length > 0) ||
                        (typeof fieldVal === 'object' && fieldVal !== null && ('__value__' in (fieldVal as object) || 'value' in (fieldVal as object)))
                    );
                    if (isImageField) {
                        let strVal = '';
                        if (typeof fieldVal === 'string') strVal = fieldVal;
                        else if (Array.isArray(fieldVal)) strVal = String(fieldVal[0] ?? '');
                        else if (typeof fieldVal === 'object' && fieldVal !== null) {
                            const obj = fieldVal as Record<string, unknown>;
                            strVal = String(obj.__value__ ?? obj.value ?? '');
                        }
                        addParam({
                            nodeId,
                            fieldName,
                            fieldValue: strVal,
                            fieldType: 'IMAGE',
                            description: `${title} - ${fieldName === 'image' ? '参考图' : fieldName}`,
                        });
                    } else if (typeof fieldVal === 'string' && fieldVal.length > 0 && fieldVal.length < 500) {
                        addParam({
                            nodeId,
                            fieldName,
                            fieldValue: fieldVal,
                            fieldType: 'STRING',
                            description: `${title} - ${fieldName}`,
                        });
                    } else if (typeof fieldVal === 'number') {
                        addParam({
                            nodeId,
                            fieldName,
                            fieldValue: String(fieldVal),
                            fieldType: 'NUMBER',
                            description: `${title} - ${fieldName}`,
                        });
                    }
                }
            }
        }
    } catch {
        // ignore parse error
    }
    return params;
}

// 判断是否为 prompt 相关字段
function isPromptParam(p: ComfyEditableParam): boolean {
    const name = (p.fieldName || '').toLowerCase();
    return name === 'text' || name.includes('prompt');
}

/** 从工作流 JSON 中找出 crop 为字符串 "0" 的节点，返回需追加的 nodeInfo 覆盖（crop 改为数字 0，避免 value_not_in_list） */
function getCropOverridesFromWorkflow(promptRaw: unknown): Array<{ nodeId: string; fieldName: string; fieldValue: number }> {
    const overrides: Array<{ nodeId: string; fieldName: string; fieldValue: number }> = [];
    const promptJson = rhComfyWorkflowJsonToString(promptRaw).trim();
    if (!promptJson) return overrides;
    try {
        const parsed = JSON.parse(promptJson) as Record<string, unknown>;
        let workflow: Record<string, unknown> =
            typeof parsed.prompt === 'object' && parsed.prompt !== null && !Array.isArray(parsed.prompt)
                ? (parsed.prompt as Record<string, unknown>)
                : parsed;
        if (!isApiPromptNodeMap(workflow)) {
            let converted = convertComfyWorkflowNodesToPromptMap(parsed);
            if (!converted && workflow !== parsed) {
                converted = convertComfyWorkflowNodesToPromptMap(workflow);
            }
            if (converted) workflow = converted;
        }
        for (const [nodeId, nodeData] of Object.entries(workflow)) {
            if (!nodeData || typeof nodeData !== 'object' || Array.isArray(nodeData)) continue;
            const node = nodeData as Record<string, unknown>;
            const inputs = (node.inputs as Record<string, unknown>) || {};
            const crop = inputs.crop;
            if (crop === '0' || (typeof crop === 'string' && crop.trim() === '0')) {
                overrides.push({ nodeId, fieldName: 'crop', fieldValue: 0 });
            }
        }
    } catch {
        // ignore
    }
    return overrides;
}

// 根据 URL 判断是否为视频（ComfyUI 回传视频时写入历史需用 type: 'video'）
function isVideoOutputUrl(url: string): boolean {
    if (!url) return false;
    const path = url.split('?')[0].toLowerCase();
    return /\.(mp4|webm|mov|avi|mkv)(\?|$)/i.test(path);
}

// 根据 URL 判断是否为音频（ComfyUI 回传音频时写入历史需用 type: 'audio'，画布用 previewType: 'audio'）
function isAudioOutputUrl(url: string): boolean {
    if (!url) return false;
    const path = url.split('?')[0].toLowerCase();
    return /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test(path);
}

// 根据 URL 判断是否为图片（参考图只应显示真正连接了图片时；图片输入节点可能上传图/音/视频，需按格式区分）
function isImageOutputUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('canvas-node:')) return true;
    if (isVideoOutputUrl(url) || isAudioOutputUrl(url)) return false;
    if (url.startsWith('data:image/')) return true;
    if (url.startsWith('data:video/') || url.startsWith('data:audio/')) return false;
    const path = url.split('?')[0].toLowerCase();
    return /\.(jpg|jpeg|png|gif|webp|bmp|svg|ico)(\?|$)/i.test(path);
}

// 仅当 URL 明确为音频/视频时排除（blob 等无法从 URL 判断的视为可能为图片，由上层按节点 mediaType 等再过滤）
function isNonImageUrl(url: string): boolean {
    if (!url) return true;
    if (url.startsWith('data:audio/') || url.startsWith('data:video/')) return true;
    if (isAudioOutputUrl(url) || isVideoOutputUrl(url)) return true;
    return false;
}

export const RhComfyNodeInline: React.FC<RhComfyNodeInlineProps> = ({
    node,
    isDark,
    updateNode,
    connections = [],
    nodes = [],
    getConnectedInputImages,
    dataVersion = 0,
    setHistory,
    setNodes,
    setConnections,
    generateId,
    onSaveWorkflowToLibrary,
}) => {
    useUiLanguage();
    const [isLoading, setIsLoading] = useState(false);
    const [isRunning, setIsRunning] = useState(false);
    const [runStatus, setRunStatus] = useState<'idle' | 'queued' | 'running' | 'done'>('idle');
    const [error, setError] = useState<string | null>(null);
    const [workflowJsonExpanded, setWorkflowJsonExpanded] = useState(false);
    const [maskEditorParamKey, setMaskEditorParamKey] = useState<string | null>(null);
    const abortControllerRef = useRef<AbortController | null>(null);
    const currentTaskIdRef = useRef<string | null>(null);
    const rhComfyFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

    const apiKey = (node.settings?.rhApiKey as string) || (typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.RH_API_KEY) || '' : '');
    const workflowId = (node.settings?.workflowId as string) || '';
    const useOverseas = (node.settings?.rhUseOverseas as boolean) ?? false;
    const editableParams = (node.settings?.comfyEditableParams as ComfyEditableParam[]) || [];
    const { multiangleBlocks, multiangleSkipKeys } = useMemo(() => {
        const { blocks, skipKeys } = groupRhComfyMultiangleBlocks(editableParams);
        return { multiangleBlocks: blocks, multiangleSkipKeys: skipKeys };
    }, [editableParams]);
    const paramValues = (node.settings?.rhComfyParamValues as Record<string, string>) || {};
    const rawWorkflowJson = rhComfyWorkflowJsonToString(node.settings?.comfyRawWorkflowJson);
    const uploadPreviews = (node.settings?.rhComfyUploadPreviews as Record<string, string>) || {};
    const generatedImages = (node.settings?.generatedImages as Array<{ id: string; fullUrl: string }>) || [];

    // 旧存档或曾以 object 存盘时 comfyEditableParams 为空：有 JSON 则再解析一次，补出可编辑区
    useEffect(() => {
        const rawStr = rawWorkflowJson.trim();
        if (!rawStr) return;
        if (editableParams.length > 0) return;
        const reparsed = parseWorkflowToEditableParams(rawStr);
        if (reparsed.length === 0) return;
        const initialValues: Record<string, string> = {};
        reparsed.forEach((p) => {
            initialValues[`${p.nodeId}:${p.fieldName}`] = p.fieldValue;
        });
        updateNode(node.id, {
            settings: {
                ...node.settings,
                comfyEditableParams: reparsed,
                rhComfyParamValues: { ...paramValues, ...initialValues },
                comfyRawWorkflowJson: rawStr,
            },
        });
    }, [node.id, rawWorkflowJson, editableParams.length, updateNode, node.settings, paramValues]);
    const lastRunDurationMs = node.settings?.rhComfyLastRunDurationMs as number | undefined;

    const parsedWorkflowId = parseWorkflowIdFromUrl(workflowId);

    // 从连接节点获取文本
    const textFromUpstream = useMemo(() => {
        const nodeIdMap = new Map(nodes.map((n) => [n.id, n]));
        const parts: string[] = [];
        connections
            .filter((c) => c.to === node.id && (!c.inputType || c.inputType === 'default'))
            .forEach((conn) => {
                const source = nodeIdMap.get(conn.from);
                if (!source) return;
                if (source.type === 'text-node' || source.type === 'custom-agent') {
                    const text =
                        (source.settings?.text as string) ||
                        source.prompt ||
                        (source.content as string) ||
                        (source.settings?.outputContent as string) ||
                        '';
                    if (text.trim()) parts.push(text.trim());
                }
            });
        return parts.join('\n\n');
    }, [node.id, connections, nodes, dataVersion]);

    // 参考图：只显示「真正连接了图片」的项。按连接源节点类型与素材类型判断，避免把音频/视频当图；blob 等无扩展名的由源节点 mediaType/previewType 决定。
    const connectedImages = useMemo(() => {
        const nodeIdMap = new Map(nodes.map((n) => [n.id, n]));
        const images: string[] = [];
        connections
            .filter((c) => c.to === node.id && (!c.inputType || c.inputType === 'default'))
            .forEach((conn) => {
                const source = nodeIdMap.get(conn.from);
                if (!source) return;
                if (source.type === 'camera-movement' || source.type === 'professional-camera') return;
                if (source.type === 'gen-music') return; // 音频节点，不加入参考图
                const pushIfImage = (url: string | undefined) => {
                    if (!url || typeof url !== 'string') return;
                    if (isNonImageUrl(url)) return;
                    if (!images.includes(url)) images.push(url);
                };
                if (source.type === 'preview') {
                    const pt = (source.previewType as string) || (source.settings?.previewType as string);
                    if (pt === 'audio' || pt === 'video') return;
                    if (source.selectedPreviewImage) pushIfImage(source.selectedPreviewImage as string);
                    else if ((source.previewMjImages as string[])?.[0]) pushIfImage((source.previewMjImages as string[])[0]);
                    else if (source.content) pushIfImage(source.content as string);
                } else if (source.type === 'canvas-node') {
                    if (source.content) images.push(source.content as string);
                    else if (source.settings?.canvasData) images.push(`canvas-node:${source.id}`);
                } else if (source.type === 'rh-app') {
                    const genImages = source.settings?.generatedImages as Array<{ fullUrl: string }> | undefined;
                    if (genImages?.length) genImages.forEach((img) => pushIfImage(img.fullUrl));
                    else if (source.content) pushIfImage(source.content as string);
                } else if (source.type === 'input-image') {
                    const mediaType = source.settings?.mediaType as string | undefined;
                    if (mediaType === 'audio' || mediaType === 'video') return;
                    if (source.content) pushIfImage(source.content as string);
                } else if (source.type === 'rh-comfy') {
                    if (source.content && !isNonImageUrl(source.content as string)) pushIfImage(source.content as string);
                } else if (source.type === 'gen-image' || source.type === 'gen-video' || source.type === 'video-input') {
                    if (source.content && !isNonImageUrl(source.content as string)) pushIfImage(source.content as string);
                } else if (source.content) {
                    pushIfImage(source.content as string);
                }
            });
        return images;
    }, [node.id, connections, nodes, dataVersion]);

    // 从连线获取参考音频（预览、gen-music、rh-comfy/rh-app、input 等带音频的节点连到本节点时）
    // 不按 inputType 过滤，只要 to 指向本节点即视为可能传入音频（兼容从预览等拖到 Load Audio 的连线）
    const connectedAudioUrls = useMemo(() => {
        const nodeIdMap = new Map(nodes.map((n) => [n.id, n]));
        const urls: string[] = [];
        connections
            .filter((c) => c.to === node.id)
            .forEach((conn) => {
                const source = nodeIdMap.get(conn.from);
                if (!source) return;
                let audioUrl = '';
                if (source.type === 'gen-music') {
                    audioUrl = (source.settings?.audioUrl as string) || '';
                } else if (source.type === 'rh-comfy' || source.type === 'rh-app') {
                    const content = (source.content as string) || '';
                    if (content && isAudioOutputUrl(content)) audioUrl = content;
                } else if (source.type === 'preview') {
                    const pt = (source.previewType as string) || (source.settings?.previewType as string);
                    const content = (source.content as string) || '';
                    if (pt === 'audio' && content) {
                        audioUrl = content;
                    } else if (content && isAudioOutputUrl(content)) {
                        audioUrl = content;
                    }
                } else if (source.type === 'input-image') {
                    const content = (source.content as string) || '';
                    if (content && isAudioOutputUrl(content)) audioUrl = content;
                }
                // 兜底：任意节点只要 content 是音频 URL 都视为可连接音频（如预览节点 content 为 blob 或 http）
                if (!audioUrl && source.content && typeof source.content === 'string') {
                    const c = source.content as string;
                    if (isAudioOutputUrl(c) || c.startsWith('data:audio') || (c.startsWith('blob:') && c.length > 10))
                        audioUrl = c;
                }
                if (audioUrl && !urls.includes(audioUrl)) urls.push(audioUrl);
            });
        return urls;
    }, [node.id, connections, nodes, dataVersion]);

    /** 多角度机位示意贴图：优先连线参考图顺序，否则本节点内首个「参考图」上传预览（与 Load Image 一致） */
    const rhComfyMultianglePreviewUrl = useMemo(() => {
        for (const url of connectedImages) {
            if (url && typeof url === 'string' && !url.startsWith('canvas-node:')) return url;
        }
        for (const p of editableParams) {
            if (p.fieldType !== 'IMAGE') continue;
            const k = `${p.nodeId}:${p.fieldName}`;
            const prev = uploadPreviews[k];
            if (prev && typeof prev === 'string' && !prev.startsWith('canvas-node:')) return prev;
        }
        return undefined;
    }, [connectedImages, editableParams, uploadPreviews]);

    const handleFetchWorkflow = useCallback(async () => {
        if (!apiKey.trim()) {
            setError('请输入 RH API Key');
            return;
        }
        if (!parsedWorkflowId) {
            setError('请输入 Workflow ID（或粘贴 RH 工作流链接）');
            return;
        }

        setIsLoading(true);
        setError(null);

        const preferOverseas = useOverseas || isMinimaxH3RhWorkflowId(parsedWorkflowId);
        const fetchOnce = (overseas: boolean) =>
            getWorkflowJson({
                apiKey: apiKey.trim(),
                workflowId: parsedWorkflowId,
                useOverseas: overseas,
            });

        try {
            let overseasUsed = preferOverseas;
            let response;
            try {
                response = await fetchOnce(preferOverseas);
            } catch (firstErr) {
                if (!preferOverseas) {
                    response = await fetchOnce(true);
                    overseasUsed = true;
                } else {
                    throw firstErr;
                }
            }

            if (response.code !== 0 && !preferOverseas) {
                const retry = await fetchOnce(true);
                if (retry.code === 0) {
                    response = retry;
                    overseasUsed = true;
                }
            }

            if (response.code !== 0) {
                throw new Error(response.msg || '获取工作流失败');
            }

            const promptRaw = response.data?.prompt;
            const empty =
                promptRaw == null ||
                (typeof promptRaw === 'string' && !String(promptRaw).trim()) ||
                (typeof promptRaw === 'object' && !Array.isArray(promptRaw) && Object.keys(promptRaw as object).length === 0);
            if (empty) {
                throw new Error('返回数据为空');
            }

            const promptForParse: string | Record<string, unknown> =
                typeof promptRaw === 'string' ? promptRaw : (promptRaw as Record<string, unknown>);
            const rawForStorage =
                typeof promptRaw === 'string' ? promptRaw : JSON.stringify(promptRaw);

            const params = parseWorkflowToEditableParams(promptForParse);
            const initialValues: Record<string, string> = {};
            params.forEach((p) => {
                const key = `${p.nodeId}:${p.fieldName}`;
                initialValues[key] = p.fieldValue;
            });

            const newParamValues = { ...paramValues, ...initialValues };
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    rhApiKey: apiKey.trim(),
                    workflowId: parsedWorkflowId,
                    comfyEditableParams: params,
                    rhComfyParamValues: newParamValues,
                    comfyRawWorkflowJson: rawForStorage,
                    rhUseOverseas: overseasUsed,
                },
            });

            if (typeof localStorage !== 'undefined') {
                try {
                    localStorage.setItem(STORAGE_KEYS.RH_API_KEY, apiKey.trim());
                } catch {
                    // ignore
                }
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : '获取工作流失败';
            const hint = isMinimaxH3RhWorkflowId(parsedWorkflowId)
                ? '（MiniMax H3 工作流需 RunningHub 国际站 runninghub.ai）'
                : '';
            setError(`${msg}${hint}`);
        } finally {
            setIsLoading(false);
        }
    }, [apiKey, parsedWorkflowId, useOverseas, node.id, node.settings, updateNode, paramValues]);

    const autoFetchKeyRef = useRef('');
    useEffect(() => {
        if (!parsedWorkflowId || editableParams.length > 0 || rawWorkflowJson.trim()) return;
        if (!apiKey.trim()) return;
        const key = `${node.id}:${parsedWorkflowId}`;
        if (autoFetchKeyRef.current === key) return;
        autoFetchKeyRef.current = key;
        void handleFetchWorkflow();
    }, [apiKey, parsedWorkflowId, editableParams.length, rawWorkflowJson, node.id, handleFetchWorkflow]);

    const handleParamChange = useCallback(
        (key: string, value: string) => {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    rhComfyParamValues: { ...paramValues, [key]: value },
                },
            });
        },
        [node.id, node.settings, updateNode, paramValues]
    );

    const uploadFileForField = useCallback(
        async (p: ComfyEditableParam, file: File) => {
            const key = `${p.nodeId}:${p.fieldName}`;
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
                    rhComfyUploadPreviews: { ...uploadPreviews, [key]: objectUrl },
                },
            });

            try {
                setError(null);
                const result = await uploadFileWithPreview({
                    apiKey: apiKey.trim(),
                    file,
                    useOverseas,
                });
                // 保留 blob URL 用于预览和蒙版编辑，避免远程 URL 触发 CORS
                updateNode(node.id, {
                    settings: {
                        ...node.settings,
                        rhComfyParamValues: { ...paramValues, [key]: result.fileName },
                        rhComfyUploadPreviews: { ...uploadPreviews, [key]: objectUrl },
                    },
                });
            } catch (err) {
                setError(err instanceof Error ? err.message : '上传失败');
                URL.revokeObjectURL(objectUrl);
                const { [key]: _, ...rest } = uploadPreviews;
                updateNode(node.id, {
                    settings: {
                        ...node.settings,
                        rhComfyUploadPreviews: rest,
                    },
                });
            }
        },
        [apiKey, useOverseas, node.id, node.settings, updateNode, paramValues, uploadPreviews]
    );

    const handleFileSelect = useCallback(
        (p: ComfyEditableParam, e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;
            uploadFileForField(p, file);
            e.target.value = '';
        },
        [uploadFileForField]
    );

    const handlePromptChange = useCallback(
        (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            updateNode(node.id, { prompt: e.target.value });
        },
        [node.id, updateNode]
    );

    const buildNodeInfoList = useCallback(async (): Promise<Array<{ nodeId: string; fieldName: string; fieldValue: unknown }>> => {
        const result: Array<{ nodeId: string; fieldName: string; fieldValue: unknown }> = [];
        let imageIndex = 0;

        for (const p of editableParams) {
            const key = `${p.nodeId}:${p.fieldName}`;
            let value: unknown = paramValues[key] ?? p.fieldValue ?? '';

            if (p.fieldType === 'STRING' && isPromptParam(p)) {
                value = (node.prompt || textFromUpstream || String(value)).trim() || value;
            } else if (p.fieldType === 'IMAGE' && connectedImages.length > 0) {
                const imgUrl = connectedImages[imageIndex];
                if (imgUrl) {
                    try {
                        if (imgUrl.startsWith('canvas-node:')) {
                            setError('画板节点需先导出图片');
                            throw new Error('画板节点需先导出');
                        }
                        const blob = await getBlobFromUrl(imgUrl);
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
            } else if (p.fieldType === 'AUDIO' || p.fieldType === 'VIDEO') {
                // 使用已上传的 fileName（paramValues 中），或保持原值
                const strVal = String(value ?? '');
                value = (strVal.startsWith('api/') || strVal.startsWith('openapi/')) ? strVal : value;
            } else if (p.fieldType === 'NUMBER') {
                const strVal = String(value ?? '').replace(',', '.');
                const isIntParam = ['seed', 'steps', 'width', 'height', 'batch_size', 'horizontal_angle', 'vertical_angle'].includes(p.fieldName);
                const num = isIntParam ? parseInt(strVal, 10) : Number(strVal);
                value = isNaN(num) ? (isIntParam ? 0 : value) : num;
            } else if (p.fieldName === 'crop' && value === '0') {
                // ImageResizeKJ 等节点：crop 有效值为 ['disabled','center',0]，字符串 "0" 会导致 value_not_in_list，统一转为数字 0
                value = 0;
            }

            result.push({ nodeId: p.nodeId, fieldName: p.fieldName, fieldValue: value });
        }

        // 工作流中 crop 可能未出现在可编辑参数中，服务端仍用保存的 "0" 导致 value_not_in_list。显式追加 crop=0 覆盖。
        const cropOverrides = getCropOverridesFromWorkflow(rawWorkflowJson);
        for (const o of cropOverrides) {
            if (!result.some((r) => r.nodeId === o.nodeId && r.fieldName === o.fieldName)) {
                result.push({ nodeId: o.nodeId, fieldName: o.fieldName, fieldValue: o.fieldValue });
            }
        }

        return result;
    }, [editableParams, paramValues, node.prompt, textFromUpstream, connectedImages, apiKey, useOverseas, rawWorkflowJson]);

    const handleRun = useCallback(async () => {
        if (!apiKey.trim() || !parsedWorkflowId) {
            setError('请先获取工作流');
            return;
        }

        setIsRunning(true);
        setError(null);
        setRunStatus('queued');
        updateNode(node.id, { isGenerating: true });

        abortControllerRef.current = new AbortController();
        let taskId: string | null = null;
        let runStartTime: number | null = null;

        try {
            const nodeInfoList = editableParams.length > 0 ? await buildNodeInfoList() : undefined;

            const runResult = await createComfyTask({
                apiKey: apiKey.trim(),
                workflowId: parsedWorkflowId,
                nodeInfoList,
                useOverseas,
            });
            taskId = runResult.taskId;
            currentTaskIdRef.current = taskId;
            updateNode(node.id, { settings: { ...node.settings, rhComfyCurrentTaskId: taskId } });

            if (setHistory && taskId) {
                runStartTime = Date.now();
                const historyItem: HistoryItem = {
                    id: taskId,
                    url: '',
                    type: 'image',
                    prompt: node.prompt || 'ComfyUI 工作流',
                    time: new Date().toLocaleTimeString(),
                    status: 'generating',
                    progress: 0,
                    modelName: 'RH ComfyUI',
                    sourceNodeId: node.id,
                    startTime: runStartTime,
                    rhUseOverseas: useOverseas,
                };
                setHistory((prev) => [historyItem, ...prev]);
            }

            const pollResult = await pollTaskUntilComplete({
                apiKey: apiKey.trim(),
                taskId,
                useOverseas,
                onProgress: (status) => setRunStatus(status === 'queued' ? 'queued' : 'running'),
                signal: abortControllerRef.current?.signal,
            });

            if (!pollResult.success) {
                setError(pollResult.error || '任务失败');
                setHistory?.((prev) =>
                    prev.map((h) => (h.id === taskId ? { ...h, status: 'failed' as const, progress: 0, errorMsg: pollResult.error } : h))
                );
                updateNode(node.id, { isGenerating: false });
                setRunStatus('idle');
                return;
            }

            const fileUrls = (pollResult.fileUrls || []).filter(Boolean);
            if (fileUrls.length === 0) {
                setError(RH_COMFY_EMPTY_OUTPUT_MESSAGE);
                setHistory?.((prev) =>
                    prev.map((h) =>
                        h.id === taskId
                            ? { ...h, status: 'failed' as const, progress: 0, errorMsg: RH_COMFY_EMPTY_OUTPUT_MESSAGE }
                            : h
                    )
                );
                updateNode(node.id, { isGenerating: false });
                setRunStatus('idle');
                return;
            }
            const now = Date.now();
            const primaryUrl = fileUrls[0] || '';
            const isVideo = isVideoOutputUrl(primaryUrl);
            const isAudio = isAudioOutputUrl(primaryUrl);
            const outputType = isVideo ? 'video' : isAudio ? 'audio' : 'image';
            let playbackUrls = fileUrls;
            let videoHistoryPatch: Partial<HistoryItem> | null = null;
            if (isVideo) {
                const material = await import('../../utils/globalOssMaterial');
                const stored: string[] = [];
                let primaryPack: Awaited<ReturnType<typeof material.adoptRemoteVideoResultToGlobalOss>> = null;
                for (let i = 0; i < fileUrls.length; i++) {
                    const source = fileUrls[i];
                    const id = i === 0 ? String(taskId) : `${taskId}_${i}`;
                    const pack = isVideoOutputUrl(source)
                        ? await material.adoptRemoteVideoResultToGlobalOss(source, id)
                        : null;
                    if (i === 0) primaryPack = pack;
                    stored.push(pack ? material.pickGenVideoPlaybackUrl(pack, source, null) || source : source);
                }
                playbackUrls = stored;
                if (primaryPack) videoHistoryPatch = material.historyPatchFromAdoptedVideo(primaryPack, primaryUrl);
            }
            const displayPrimary = playbackUrls[0] || primaryUrl;
            const newGeneratedImages = playbackUrls.map((url, i) => ({
                id: `${taskId}_${i}`,
                thumbUrl: url,
                fullUrl: url,
                createdAt: now,
            }));

            const durationMs = runStartTime != null ? now - runStartTime : undefined;

            updateNode(node.id, {
                content: displayPrimary,
                previewType: outputType === 'audio' ? 'image' : outputType,
                settings: {
                    ...node.settings,
                    generatedImages: [...generatedImages, ...newGeneratedImages] as import('../../types').GeneratedImageResult[],
                    rhComfyLastRunDurationMs: durationMs,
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
                        
                        if (!videoHistoryPatch && assetId && (url.startsWith('http://') || url.startsWith('https://'))) {
                            await assetStore.saveAsset(assetId, url);
                            console.log(`[RhComfy] ✅ 已保存资源到 assetStore: ${assetId}`);
                        }
                    }
                } catch (err) {
                    console.error('[RhComfy] ❌ 保存资源到 assetStore 失败:', err);
                }
            };
            
            // 异步保存，不阻塞UI
            saveToAssetStore();

            if (setHistory && primaryUrl && taskId) {
                const completedTaskId = taskId;
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === completedTaskId
                            ? {
                                  ...h,
                                  type: outputType,
                                  status: 'completed' as const,
                                  progress: 100,
                                  durationMs,
                                  ...(videoHistoryPatch
                                      ? {
                                            ...videoHistoryPatch,
                                            mjImages: playbackUrls.length > 1 ? playbackUrls : undefined,
                                        }
                                      : {
                                            url: primaryUrl,
                                            mjImages: fileUrls.length > 1 ? fileUrls : undefined,
                                            _assetId: completedTaskId,
                                            _mjAssetIds: fileUrls.length > 1 ? fileUrls.map((_, i) => (i === 0 ? completedTaskId : `${completedTaskId}_${i}`)) : undefined,
                                        }),
                              }
                            : h
                    )
                );
            }

            // 自动创建预览节点
            let previewTargetIds = connections
                .filter((c) => c.from === node.id && (!c.inputType || c.inputType === 'default'))
                .map((c) => c.to);

            const nodesMap = new Map(nodes.map((n) => [n.id, n]));
            const hasPreviewConnected = previewTargetIds.some((id) => nodesMap.get(id)?.type === 'preview');

            if (!hasPreviewConnected && setNodes && setConnections && generateId) {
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

            previewTargetIds.forEach((targetId) => {
                updateNode(targetId, {
                    content: displayPrimary,
                    previewType: outputType === 'audio' ? 'image' : outputType,
                    previewMjImages: playbackUrls.length > 1 ? playbackUrls : undefined,
                    selectedPreviewImage: displayPrimary,
                });
            });

            setRunStatus('done');
        } catch (err) {
            setError(err instanceof Error ? err.message : '运行失败');
            setHistory?.((prev) =>
                prev.map((h) =>
                    h.id === taskId ? { ...h, status: 'failed' as const, progress: 0, errorMsg: (err as Error).message } : h
                )
            );
        } finally {
            setIsRunning(false);
            setRunStatus('idle');
            currentTaskIdRef.current = null;
            updateNode(node.id, {
                isGenerating: false,
                settings: { ...node.settings, rhComfyCurrentTaskId: undefined },
            });
            abortControllerRef.current = null;
        }
    }, [
        apiKey,
        parsedWorkflowId,
        useOverseas,
        node.id,
        node.settings,
        node.prompt,
        node.width,
        node.x,
        connections,
        nodes,
        editableParams,
        buildNodeInfoList,
        generatedImages,
        updateNode,
        setHistory,
        setNodes,
        setConnections,
        generateId,
    ]);

    const handleCancel = useCallback(async () => {
        const taskId = currentTaskIdRef.current;
        if (!taskId || !apiKey.trim()) return;

        try {
            await cancelComfyTask({
                apiKey: apiKey.trim(),
                taskId,
                useOverseas,
            });
        } catch {
            // 即使取消请求失败也中断轮询
        }
        abortControllerRef.current?.abort();
    }, [apiKey, useOverseas]);

    const handleApiKeyChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const value = e.target.value;
            updateNode(node.id, { settings: { ...node.settings, rhApiKey: value } });
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(STORAGE_KEYS.RH_API_KEY, value);
                }
            } catch {
                // ignore
            }
            setError(null);
        },
        [node.id, node.settings, updateNode]
    );

    const handleWorkflowIdChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            updateNode(node.id, { settings: { ...node.settings, workflowId: e.target.value } });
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

    const bgClass = isDark ? 'bg-transparent' : 'bg-white';
    const borderClass = isDark ? 'border-white/30' : 'border-zinc-200';
    const inputClass = isDark
        ? 'bg-transparent border-white/30 text-white placeholder-white/50'
        : 'bg-zinc-50 border-zinc-300 text-zinc-900 placeholder-zinc-400';
    const labelClass = isDark ? 'text-white' : 'text-zinc-600';

    const promptValue = node.prompt || textFromUpstream || '';

    return (
        <div className={`flex flex-col h-full ${bgClass} ${borderClass} border rounded-2xl overflow-hidden`}>
            <div className="flex-1 overflow-y-auto p-3 space-y-3 rh-scroll-minimal">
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
                        Workflow ID
                    </label>
                    <input
                        type="text"
                        value={workflowId}
                        onChange={handleWorkflowIdChange}
                        placeholder={tUi("工作流链接末尾数字或完整链接")}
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
                {isMinimaxH3RhWorkflowId(parsedWorkflowId) && (
                    <p className={`text-[10px] leading-snug ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                        {tUi("MiniMax H3 多参视频工作流建议走国际站；国内站多数工作流已不可调用。")}</p>
                )}

                <button
                    onClick={handleFetchWorkflow}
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
                            {tUi("获取工作流")}</>
                    ) : (
                        <>
                            <Workflow size={16} />
                            {tUi("获取工作流")}</>
                    )}
                </button>

                {editableParams.length > 0 && parsedWorkflowId && onSaveWorkflowToLibrary && (
                    <button
                        onClick={() => {
                            const name = window.prompt(tUi("请输入工作流名称（用于在应用库中识别）"), `工作流 ${parsedWorkflowId}`);
                            if (name === null) return;
                            const customName = (name || `工作流 ${parsedWorkflowId}`).trim();
                            const httpOnlyPreviews: Record<string, string> = {};
                            if (uploadPreviews) {
                                for (const [k, v] of Object.entries(uploadPreviews)) {
                                    if (typeof v === 'string' && v.startsWith('http')) {
                                        httpOnlyPreviews[k] = v;
                                    }
                                }
                            }
                            const covers: Array<{ url?: string }> = [];
                            if (generatedImages?.[0]?.fullUrl) {
                                covers.push({ url: generatedImages[0].fullUrl });
                            }
                            onSaveWorkflowToLibrary({
                                workflowId: parsedWorkflowId,
                                customName,
                                comfyEditableParams: editableParams,
                                rhComfyParamValues: paramValues,
                                comfyRawWorkflowJson: rawWorkflowJson,
                                rhUseOverseas: useOverseas,
                                rhComfyUploadPreviews: Object.keys(httpOnlyPreviews).length > 0 ? httpOnlyPreviews : undefined,
                                covers: covers.length > 0 ? covers : undefined,
                            });
                        }}
                        className={`w-full flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors border ${
                            isDark ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                        }`}
                        title={tUi("保存到 RH AI 应用库，下次可快速填充到 Comfy 节点")}
                    >
                        <Cloud size={16} />
                        {tUi("保存到应用库")}</button>
                )}

                {error && (
                    <div className={`flex items-start gap-2 p-2 rounded-md border ${isDark ? 'bg-transparent border-red-500/30 text-red-400' : 'bg-red-50 text-red-600'}`}>
                        <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                        <span className="text-xs">{error}</span>
                    </div>
                )}

                {editableParams.length > 0 && (
                    <div className={`rounded-md p-3 border ${borderClass} ${isDark ? 'bg-transparent' : 'bg-zinc-50'}`}>
                        <div className="flex items-center gap-2 mb-2">
                            <CheckCircle size={16} className="text-green-500" />
                            <span className="font-medium text-sm">{tUi("可编辑参数")}</span>
                        </div>
                        <a
                            href={`https://www.runninghub.cn/workflow/${parsedWorkflowId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs text-blue-500 hover:underline mb-2"
                        >
                            <ExternalLink size={12} />
                            {tUi("在 RH 平台打开")}</a>
                    </div>
                )}

                {multiangleBlocks.length > 0 && (
                    <div className="space-y-3">
                        {multiangleBlocks.map((block) => {
                            const readNum = (param: ComfyEditableParam | undefined, fallback: number) => {
                                if (!param) return fallback;
                                const k = `${param.nodeId}:${param.fieldName}`;
                                const raw = paramValues[k] ?? param.fieldValue ?? '';
                                const n = parseFloat(String(raw).replace(',', '.'));
                                return Number.isFinite(n) ? n : fallback;
                            };
                            const hP = block.ordered.find((x) => x.fieldName === 'horizontal_angle');
                            const vP = block.ordered.find((x) => x.fieldName === 'vertical_angle');
                            const zP = block.ordered.find((x) => x.fieldName === 'zoom');
                            const h = readNum(hP, 0);
                            const v = readNum(vP, 0);
                            const z = readNum(zP, 5);
                            const promptSnippet = buildQwenMultianglePromptSnippet(h, v, z).trim();
                            const promptDisplay = `<sks> ${promptSnippet}`;
                            const accentFor = (fn: string) =>
                                fn === 'horizontal_angle' ? '#ec4899' : fn === 'vertical_angle' ? '#14b8a6' : '#eab308';
                            const selectBase = `w-full text-[11px] rounded-md border px-1.5 py-1 ${
                                isDark ? 'bg-zinc-950/80 border-zinc-600 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                            }`;

                            return (
                                <div
                                    key={block.nodeId}
                                    className={`rounded-2xl border p-3 ${borderClass} ${
                                        isDark ? 'bg-zinc-950/50 ring-1 ring-fuchsia-950/40' : 'bg-gradient-to-br from-fuchsia-50/70 to-teal-50/40'
                                    }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Move3d size={16} className={isDark ? 'text-fuchsia-300' : 'text-fuchsia-600'} />
                                        <span className={`text-xs font-semibold truncate ${labelClass}`}>{block.title}</span>
                                    </div>

                                    <div
                                        className={`mb-2 rounded-lg px-2.5 py-2 font-mono text-[11px] leading-relaxed border ${
                                            isDark
                                                ? 'bg-fuchsia-950/40 border-fuchsia-800/50 text-fuchsia-100/95'
                                                : 'bg-fuchsia-50 border-fuchsia-200/90 text-fuchsia-950'
                                        }`}
                                        title={tUi("与 Qwen 多角度节点生成的英文标签一致；<sks> 为常见触发前缀（与 Comfy 侧一致时可保留）")}
                                    >
                                        {promptDisplay}
                                    </div>

                                    <div className="mb-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        <div>
                                            <label className={`text-[10px] font-medium block mb-0.5 ${labelClass}`}>
                                                <span className="text-pink-500 font-bold mr-1">H</span>{tUi("水平")}</label>
                                            <RoundedSelect isDark={isDark}
                                                className={selectBase}
                                                value={horizontalAngleToLabel(h)}
                                                onValueChange={(selectedValue) => {
                                                    const opt = HORIZONTAL_PRESET_OPTIONS.find((o) => o.label === selectedValue);
                                                    if (opt && hP) handleParamChange(`${hP.nodeId}:horizontal_angle`, String(opt.angle));
                                                }}
                                                onMouseDown={(ev) => ev.stopPropagation()}
                                            >
                                                {HORIZONTAL_PRESET_OPTIONS.map((o) => (
                                                    <option key={o.label} value={o.label}>
                                                        {o.label}
                                                    </option>
                                                ))}
                                            </RoundedSelect>
                                        </div>
                                        <div>
                                            <label className={`text-[10px] font-medium block mb-0.5 ${labelClass}`}>
                                                <span className="text-teal-500 font-bold mr-1">V</span>{tUi("垂直")}</label>
                                            <RoundedSelect isDark={isDark}
                                                className={selectBase}
                                                value={verticalAngleToLabel(v)}
                                                onValueChange={(selectedValue) => {
                                                    const opt = VERTICAL_PRESET_OPTIONS.find((o) => o.label === selectedValue);
                                                    if (opt && vP) handleParamChange(`${vP.nodeId}:vertical_angle`, String(opt.angle));
                                                }}
                                                onMouseDown={(ev) => ev.stopPropagation()}
                                            >
                                                {VERTICAL_PRESET_OPTIONS.map((o) => (
                                                    <option key={o.label} value={o.label}>
                                                        {o.label}
                                                    </option>
                                                ))}
                                            </RoundedSelect>
                                        </div>
                                        <div>
                                            <label className={`text-[10px] font-medium block mb-0.5 ${labelClass}`}>
                                                <span className="text-yellow-500 font-bold mr-1">Z</span>{tUi("景别")}</label>
                                            <RoundedSelect isDark={isDark}
                                                className={selectBase}
                                                value={zoomToDistanceLabel(z)}
                                                onValueChange={(selectedValue) => {
                                                    const opt = ZOOM_PRESET_OPTIONS.find((o) => o.label === selectedValue);
                                                    if (opt && zP) handleParamChange(`${zP.nodeId}:zoom`, String(opt.zoom));
                                                }}
                                                onMouseDown={(ev) => ev.stopPropagation()}
                                            >
                                                {ZOOM_PRESET_OPTIONS.map((o) => (
                                                    <option key={o.label} value={o.label}>
                                                        {o.label}
                                                    </option>
                                                ))}
                                            </RoundedSelect>
                                        </div>
                                    </div>

                                    <div className="flex flex-col lg:flex-row gap-3">
                                        <div className="flex flex-col flex-1 min-w-0 lg:min-w-[280px]">
                                            <span className={`text-[10px] mb-1 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                                {tUi("机位示意（透视网格 · 对齐 ComfyUI-qwenmultiangle）")}</span>
                                            <QwenMultiangleScene3D
                                                horizontalDeg={h}
                                                verticalDeg={v}
                                                zoom={z}
                                                sourceImage={rhComfyMultianglePreviewUrl}
                                                isDark={isDark}
                                                onHorizontalChange={(deg) => {
                                                    if (hP) handleParamChange(`${hP.nodeId}:horizontal_angle`, String(deg));
                                                }}
                                                onVerticalChange={(deg) => {
                                                    if (vP) handleParamChange(`${vP.nodeId}:vertical_angle`, String(deg));
                                                }}
                                                onZoomChange={(zVal) => {
                                                    if (zP) handleParamChange(`${zP.nodeId}:zoom`, String(zVal));
                                                }}
                                            />
                                            {!rhComfyMultianglePreviewUrl && (
                                                <span
                                                    className={`mt-1 text-[9px] leading-tight ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}
                                                >
                                                    {tUi("连接或上传参考图后，中间立幅为预览贴图")}</span>
                                            )}
                                            <div
                                                className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 border ${
                                                    isDark ? 'bg-black/40 border-zinc-700/80' : 'bg-[#1f1f1f]/[0.04] border-zinc-300/90'
                                                }`}
                                            >
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-bold tracking-wide">
                                                    <span style={{ color: '#ec4899' }}>
                                                        HORIZONTAL <span className="tabular-nums font-semibold">{Math.round(h)}°</span>
                                                    </span>
                                                    <span style={{ color: '#14b8a6' }}>
                                                        VERTICAL <span className="tabular-nums font-semibold">{Math.round(v)}°</span>
                                                    </span>
                                                    <span style={{ color: '#eab308' }}>
                                                        ZOOM <span className="tabular-nums font-semibold">{z.toFixed(1)}</span>
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    title="Reset H0° V0° Z5"
                                                    onClick={(ev) => {
                                                        ev.stopPropagation();
                                                        if (hP) handleParamChange(`${hP.nodeId}:horizontal_angle`, '0');
                                                        if (vP) handleParamChange(`${vP.nodeId}:vertical_angle`, '0');
                                                        if (zP) handleParamChange(`${zP.nodeId}:zoom`, '5');
                                                    }}
                                                    onMouseDown={(ev) => ev.stopPropagation()}
                                                    className={`shrink-0 p-1 rounded-md border ${isDark ? 'border-zinc-600 hover:bg-white/10' : 'border-zinc-300 hover:bg-white'}`}
                                                >
                                                    <RotateCcw size={14} className={isDark ? 'text-zinc-300' : 'text-zinc-600'} />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="flex-1 space-y-2.5 min-w-0">
                                            {block.ordered.map((p) => {
                                                const key = `${p.nodeId}:${p.fieldName}`;
                                                const value = paramValues[key] ?? p.fieldValue ?? '';
                                                const meta = rhComfyMultiangleFieldUi(p.fieldName);
                                                const rawNum = parseFloat(String(value).replace(',', '.'));
                                                const safe = Number.isFinite(rawNum)
                                                    ? Math.min(meta.max, Math.max(meta.min, rawNum))
                                                    : meta.min;
                                                const acc = accentFor(p.fieldName);

                                                return (
                                                    <div key={key}>
                                                        <div className="flex items-center justify-between gap-2 mb-1">
                                                            <label className={`text-xs font-medium ${labelClass}`}>
                                                                {meta.label}
                                                            </label>
                                                            <span className="text-xs tabular-nums" style={{ color: acc }}>
                                                                {meta.step < 1 ? safe.toFixed(1) : String(Math.round(safe))}
                                                                {meta.suffix}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="range"
                                                                min={meta.min}
                                                                max={meta.max}
                                                                step={meta.step}
                                                                value={safe}
                                                                onChange={(e) => handleParamChange(key, e.target.value)}
                                                                onMouseDown={(ev) => ev.stopPropagation()}
                                                                className="flex-1 min-w-0 h-2"
                                                                style={{ accentColor: acc }}
                                                            />
                                                            <input
                                                                type="number"
                                                                min={meta.min}
                                                                max={meta.max}
                                                                step={meta.step}
                                                                value={safe}
                                                                onChange={(e) => handleParamChange(key, e.target.value)}
                                                                onMouseDown={(ev) => ev.stopPropagation()}
                                                                className={`w-[4.25rem] shrink-0 px-1 py-1 text-xs rounded-md border text-center ${inputClass}`}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <p
                                        className={`mt-2 text-[10px] leading-relaxed ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}
                                    >
                                        {tUi("数值范围与文案划分与")}{' '}
                                        <a
                                            href="https://github.com/jtydhr88/ComfyUI-qwenmultiangle"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-500 hover:underline"
                                        >
                                            ComfyUI-qwenmultiangle
                                        </a>{' '}
                                        {tUi("一致；滑块 / 下拉 / 数字框均写入同一组参数，运行时会提交至 RH。")}</p>
                                </div>
                            );
                        })}
                    </div>
                )}

                {rawWorkflowJson && (
                    <div className={`rounded-md border ${borderClass} overflow-hidden`}>
                        <button
                            type="button"
                            onClick={() => setWorkflowJsonExpanded((v) => !v)}
                            className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-medium border-t ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'}`}
                        >
                            {workflowJsonExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            {tUi("查看 ComfyUI 工作流结构")}</button>
                        {workflowJsonExpanded && (
                            <pre className={`p-3 text-[10px] overflow-auto max-h-[300px] rh-scroll-minimal ${isDark ? 'bg-[#1f1f1f] text-zinc-400' : 'bg-zinc-50 text-zinc-700'}`}>
                                {(() => {
                                    try {
                                        const parsed = JSON.parse(rawWorkflowJson);
                                        return JSON.stringify(parsed, null, 2);
                                    } catch {
                                        return rawWorkflowJson;
                                    }
                                })()}
                            </pre>
                        )}
                    </div>
                )}

                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {editableParams.map((p) => {
                    const key = `${p.nodeId}:${p.fieldName}`;
                    const value = paramValues[key] ?? p.fieldValue ?? '';

                    if (multiangleSkipKeys.has(key)) {
                        return null;
                    }

                    if (p.fieldType === 'STRING' && isPromptParam(p)) {
                        return (
                            <div key={key} className="flex flex-col flex-1 min-h-[80px] col-span-2">
                                <label className={`block text-xs mb-1.5 ${labelClass}`}>{p.description}</label>
                                <textarea
                                    value={promptValue || value}
                                    onChange={(e) => {
                                        handlePromptChange(e);
                                        handleParamChange(key, e.target.value);
                                    }}
                                    placeholder={tUi("可连接文字节点")}
                                    rows={4}
                                    className={`w-full px-3 py-2 text-sm rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y min-h-[80px]`}
                                />
                                {textFromUpstream && <span className="text-[10px] text-zinc-500 mt-0.5 block">{tUi("已连接文字节点")}</span>}
                            </div>
                        );
                    }

                    if (p.fieldType === 'NUMBER') {
                        return (
                            <div key={key}>
                                <label className={`block text-xs mb-1.5 ${labelClass}`}>{p.description}</label>
                                <input
                                    type="number"
                                    value={value}
                                    onChange={(e) => handleParamChange(key, e.target.value)}
                                    className={`w-full px-3 py-2 text-sm rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500`}
                                />
                            </div>
                        );
                    }

                    if (p.fieldType === 'IMAGE') {
                        const hasConnected = connectedImages.length > 0;
                        const previewUrl = uploadPreviews[key] || (hasConnected ? connectedImages[0] : '');
                        const displayVal = paramValues[key] ?? '';
                        const canEditMask = !!previewUrl && !previewUrl.startsWith('canvas-node:');
                        return (
                            <div key={key} className="col-span-2">
                                <label className={`block text-xs mb-1.5 ${labelClass}`}>{p.description}</label>
                                <div className="flex gap-2 items-center flex-wrap">
                                    {previewUrl && (
                                        <div className={`w-16 h-16 rounded-md overflow-hidden border flex-shrink-0 ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-400/50 bg-zinc-800/50'}`}>
                                            <img src={previewUrl} alt={tUi("预览")} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                                        </div>
                                    )}
                                    <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-1.5">
                                            <label
                                                className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} cursor-pointer ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                <Upload size={14} />
                                                {tUi("上传图片")}<input
                                                    type="file"
                                                    accept="image/*"
                                                    className="hidden"
                                                    onChange={(e) => handleFileSelect(p, e)}
                                                />
                                            </label>
                                            {canEditMask && (
                                                <button
                                                    type="button"
                                                    onClick={() => setMaskEditorParamKey(key)}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                    className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                                    title={tUi("在图片上绘制蒙版（ComfyUI 格式：白=修改区域）")}
                                                >
                                                    <Paintbrush size={14} />
                                                    {tUi("编辑蒙版")}</button>
                                            )}
                                        </div>
                                        <span className="text-xs text-zinc-500">
                                            {hasConnected ? tUi("已连接 {0} 张图", connectedImages.length) : (displayVal.startsWith('api/') || displayVal.startsWith('openapi/')) ? tUi("已上传") : tUi("或连接图片节点")}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        );
                    }

                    if (p.fieldType === 'AUDIO') {
                        const displayVal = paramValues[key] ?? '';
                        const previewUrl = uploadPreviews[key];
                        // 已上传：服务端返回 api/openapi 路径，或本地已有预览 blob（选中文件后即设置）
                        const hasUploaded = !!(displayVal && (displayVal.startsWith('api/') || displayVal.startsWith('openapi/') || displayVal.includes('/'))) || !!previewUrl;
                        const hasConnectedAudio = connectedAudioUrls.length > 0;
                        const connectedAudioUrl = hasConnectedAudio ? connectedAudioUrls[0] : '';
                        return (
                            <div key={key} className="col-span-2">
                                <label className={`block text-xs mb-1.5 ${labelClass}`}>{p.description}</label>
                                <div className="flex gap-2 items-center flex-wrap">
                                    {(hasUploaded || hasConnectedAudio) && (
                                        <div className={`w-10 h-10 rounded-md border flex-shrink-0 flex items-center justify-center ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-400/50 bg-zinc-800/50'}`}>
                                            <Music size={20} className={isDark ? 'text-green-400' : 'text-green-600'} />
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} cursor-pointer ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            rhComfyFileInputRefs.current[key]?.click();
                                        }}
                                    >
                                        <Upload size={14} />
                                        {tUi("上传音频 (mp3/wav/ogg)")}</button>
                                    <input
                                        ref={(el) => { rhComfyFileInputRefs.current[key] = el; }}
                                        type="file"
                                        accept="audio/*,.mp3,.wav,.ogg,.flac"
                                        className="hidden"
                                        onChange={(e) => handleFileSelect(p, e)}
                                    />
                                    {hasUploaded && <span className="text-xs text-green-500">{tUi("已上传")}</span>}
                                    {hasConnectedAudio && !hasUploaded && (
                                        <span className="text-xs text-green-500">{tUi("已连接音频")}</span>
                                    )}
                                </div>
                                {hasUploaded && previewUrl && (
                                    <div className={`mt-2 rounded-md border overflow-hidden ${isDark ? 'border-white/30' : 'border-zinc-300'}`}>
                                        <AudioPlayer
                                            audioUrl={previewUrl}
                                            isDark={isDark}
                                            title={tUi("已上传的音频")}
                                        />
                                    </div>
                                )}
                                {hasConnectedAudio && connectedAudioUrl && !hasUploaded && (
                                    <div className={`mt-2 rounded-md border overflow-hidden ${isDark ? 'border-white/30' : 'border-zinc-300'}`}>
                                        <AudioPlayer
                                            audioUrl={connectedAudioUrl}
                                            isDark={isDark}
                                            title={tUi("连接的音频")}
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    }

                    if (p.fieldType === 'VIDEO') {
                        const displayVal = paramValues[key] ?? '';
                        const hasUploaded = displayVal.startsWith('api/') || displayVal.startsWith('openapi/');
                        return (
                            <div key={key} className="col-span-2">
                                <label className={`block text-xs mb-1.5 ${labelClass}`}>{p.description}</label>
                                <div className="flex gap-2 items-center flex-wrap">
                                    {hasUploaded && (
                                        <div className={`w-10 h-10 rounded-md border flex-shrink-0 flex items-center justify-center ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-400/50 bg-zinc-800/50'}`}>
                                            <Video size={20} className={isDark ? 'text-green-400' : 'text-green-600'} />
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        className={`flex items-center gap-1.5 px-2 py-1.5 text-xs rounded-md border ${borderClass} cursor-pointer ${isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'}`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            rhComfyFileInputRefs.current[key]?.click();
                                        }}
                                    >
                                        <Upload size={14} />
                                        {tUi("上传视频 (mp4/webm)")}</button>
                                    <input
                                        ref={(el) => { rhComfyFileInputRefs.current[key] = el; }}
                                        type="file"
                                        accept="video/*,.mp4,.webm,.mov"
                                        className="hidden"
                                        onChange={(e) => handleFileSelect(p, e)}
                                    />
                                    {hasUploaded && <span className="text-xs text-green-500">{tUi("已上传")}</span>}
                                </div>
                            </div>
                        );
                    }

                    return (
                        <div key={key}>
                            <label className={`block text-xs mb-1.5 ${labelClass}`}>{p.description}</label>
                            <input
                                type="text"
                                value={value}
                                onChange={(e) => handleParamChange(key, e.target.value)}
                                className={`w-full px-3 py-2 text-sm rounded-md border ${inputClass} focus:outline-none focus:ring-1 focus:ring-blue-500`}
                            />
                        </div>
                    );
                })}
                </div>

                {editableParams.length > 0 && (
                    <div className="flex gap-2">
                        <button
                            onClick={handleRun}
                            disabled={isRunning}
                            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors border ${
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
                        {isRunning && (
                            <button
                                onClick={handleCancel}
                                className={`flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-md border ${
                                    isDark ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' : 'bg-red-500 hover:bg-red-600 text-white'
                                }`}
                            >
                                <Square size={16} />
                                {tUi("取消")}</button>
                        )}
                    </div>
                )}

                {editableParams.length === 0 && parsedWorkflowId && (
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
                                {tUi("运行（简易模式）")}</>
                        ) : (
                            <>
                                <Play size={16} />
                                {tUi("运行（简易模式）")}</>
                        )}
                    </button>
                )}

                {generatedImages.length > 0 && (
                    <div className="space-y-2">
                        <div className={`flex items-center justify-between gap-2 text-xs font-medium ${labelClass}`}>
                            <div className="flex items-center gap-1.5">
                                {(node.settings?.previewType as string) === 'audio' ? <Music size={14} /> : <ImageIcon size={14} />}
                                {tUi("生成结果")}</div>
                            {lastRunDurationMs != null && (
                                <span className={`flex items-center gap-1 ${isDark ? 'text-green-400' : 'text-green-600'}`}>
                                    <Clock size={12} />
                                    {lastRunDurationMs < 1000 ? `${lastRunDurationMs}ms` : `${(lastRunDurationMs / 1000).toFixed(1)}s`}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {generatedImages.slice(-6).reverse().map((img) => {
                                const isAudio = isAudioOutputUrl(img.fullUrl);
                                if (isAudio) {
                                    return (
                                        <div
                                            key={img.id}
                                            className={`w-14 h-14 rounded overflow-hidden border flex items-center justify-center ${isDark ? 'border-white/30 bg-transparent' : 'border-zinc-300 bg-zinc-800/50'}`}
                                        >
                                            <audio
                                                src={img.fullUrl}
                                                controls
                                                className="w-full h-full max-h-14 object-contain"
                                                preload="metadata"
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </div>
                                    );
                                }
                                return (
                                    <a
                                        key={img.id}
                                        href={img.fullUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="block w-14 h-14 rounded overflow-hidden border border-zinc-300 hover:border-blue-500 transition-colors"
                                    >
                                        <img src={img.fullUrl} alt="" className="w-full h-full object-cover" />
                                    </a>
                                );
                            })}
                        </div>
                    </div>
                )}

                {maskEditorParamKey && (() => {
                    const maskParam = editableParams.find((ep) => `${ep.nodeId}:${ep.fieldName}` === maskEditorParamKey);
                    let maskImageUrl = uploadPreviews[maskEditorParamKey];
                    if (!maskImageUrl && connectedImages.length > 0) {
                        const imageParams = editableParams.filter((ep) => ep.fieldType === 'IMAGE');
                        const imgIdx = imageParams.findIndex((ep) => `${ep.nodeId}:${ep.fieldName}` === maskEditorParamKey);
                        maskImageUrl = imgIdx >= 0 ? connectedImages[imgIdx] ?? connectedImages[0] : connectedImages[0];
                    }
                    if (!maskParam || !maskImageUrl) return null;
                    return (
                        <Modal
                            isOpen
                            onClose={() => setMaskEditorParamKey(null)}
                            title={tUi("编辑蒙版（ComfyUI 格式）")}
                            theme={isDark ? 'dark' : 'light'}
                        >
                            <ComfyMaskEditor
                                imageUrl={maskImageUrl}
                                isDark={isDark}
                                onClose={() => setMaskEditorParamKey(null)}
                                onSave={async (blob) => {
                                    const file = new File([blob], 'masked.png', { type: 'image/png' });
                                    await uploadFileForField(maskParam, file);
                                    setMaskEditorParamKey(null);
                                }}
                            />
                        </Modal>
                    );
                })()}
            </div>
        </div>
    );
};
