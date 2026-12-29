import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, FilePen, FileText, Folder, ImageIcon, ListChecks, Package, Search, Terminal } from 'lucide-react';
import { ChatThinkingDotsIcon } from './ChatThinkingMotion';
import {
    CHAT_THINKING_ELAPSED_THRESHOLD,
    formatChatThinkingElapsed,
} from '../../utils/chatThinkingMotion';
import type { ChatAgentMindTraceItem, ChatAgentReferenceAsset, ChatAgentToolStep } from '../../types';
import type { AtMentionImageAssetItem } from '../nodes/genImageVideo/types/genImageVideoNodeTypes';
import { ChatAgentInlineRefThumb } from './ChatAgentInlineRefThumb';
import { pickAgentReferenceAssetDisplaySrc } from '../../utils/chatAgentReferenceAssets';
import { parseLocalSkillToolCommand } from '../../utils/localSkillChatLinks';
import { stripAskConfirmationCopy } from '../../utils/chatAgentAskEngine';
import { appendLocalDisplayRetryToken } from '../UI/OssDisplayImage';
import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../utils/ossThumbLodUrl';
import {
    isSafeLocalSkillChatDisplayUrl,
    pickLocalSkillOssDisplayUrl,
    resolveLocalSkillImageDisplaySrc,
    type LocalSkillImageDisplayHint,
} from '../../utils/localSkillImageDisplay';
import {
    isAbsoluteLocalPath,
    isLocalSkillImageFile,
} from '../../utils/localSkillWorkspace';
import { requestCanvasNodeFocus } from '../../utils/requestCanvasNodeFocus';
import { ChatAgentQuickReplyBar } from './ChatAgentQuickReplyBar';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type AgentPendingChoice = {
    toolCallId: string;
    question: string;
    choices: Array<{ id: string; label: string; hint?: string }>;
    choiceType?: string;
    questions?: Array<{ id: string; question: string; mode?: 'single' | 'multiple'; options?: Array<{ id: string; label: string }> }>;
    resolvedChoiceId?: string;
    resolvedLabel?: string;
};

type AgentPendingStep = {
    id: string;
    tool?: string;
    action?: string;
    summary: string;
    command?: string;
};

export type ChatAgentMindPanelProps = {
    agentStatus?: 'thinking' | 'executing' | 'waiting_choice' | 'done';
    agentStatusDetail?: string;
    agentReasoning?: string;
    agentMindTrace?: ChatAgentMindTraceItem[];
    agentPendingStep?: AgentPendingStep;
    agentStartedAt?: number;
    agentEndedAt?: number;
    agentPendingChoice?: AgentPendingChoice;
    mindCollapsed?: boolean;
    onMindCollapsedChange?: (collapsed: boolean) => void;
    appliedSkillName?: string;
    referenceAssets?: ChatAgentReferenceAsset[];
    toolSteps?: ChatAgentToolStep[];
    getCanvasAtMentionItems?: () => AtMentionImageAssetItem[];
    isDark: boolean;
    isRunning: boolean;
    isChatSending?: boolean;
    onResolveAgentChoice?: (choiceId: string, choiceLabel?: string) => void;
    renderMarkdown?: (content: string) => string;
    /** Local Skill：工作区根目录，用于时间线点开文件 / 预览图 */
    workspaceRoot?: string;
    onOpenLocalPath?: (relOrAbs: string) => void;
};

type CommandBatch = {
    id: string;
    items: ChatAgentMindTraceItem[];
};

export type AgentStreamSegment =
    | { type: 'skill'; name: string }
    | { type: 'text'; id: string; text: string }
    | { type: 'commands'; id: string; items: ChatAgentMindTraceItem[] }
    | { type: 'thinking'; detail: string };

const COMMAND_KINDS = new Set<ChatAgentMindTraceItem['kind']>(['execute', 'observe', 'ask']);

function isCommandTrace(item: ChatAgentMindTraceItem): boolean {
    return COMMAND_KINDS.has(item.kind);
}

function isInternalPlanItem(item: ChatAgentMindTraceItem): boolean {
    if (item.kind !== 'plan') return false;
    return (
        item.id === 'plan-start' ||
        item.id === 'skill-bound' ||
        item.id.startsWith('intent-') ||
        item.id.startsWith('nudge-')
    );
}

export function buildAgentStreamSegments(
    trace: ChatAgentMindTraceItem[],
    appliedSkillName?: string,
): AgentStreamSegment[] {
    const segments: AgentStreamSegment[] = [];
    if (appliedSkillName?.trim()) {
        segments.push({ type: 'skill', name: appliedSkillName.trim() });
    }

    let currentCommands: ChatAgentMindTraceItem[] = [];
    const flushCommands = () => {
        if (currentCommands.length === 0) return;
        segments.push({ type: 'commands', id: currentCommands[0]!.id, items: [...currentCommands] });
        currentCommands = [];
    };

    for (const item of trace) {
        if (item.id === 'plan-start' && item.status === 'running') continue;
        if (isInternalPlanItem(item)) continue;

        if (item.kind === 'thought') {
            flushCommands();
            const text = item.preview?.trim();
            const visible = text ? stripAskConfirmationCopy(text) : '';
            if (visible) segments.push({ type: 'text', id: item.id, text: visible });
            continue;
        }

        if (item.kind === 'plan') continue;

        if (isCommandTrace(item)) {
            currentCommands.push(item);
        }
    }
    flushCommands();
    return segments;
}

export function computeAgentTailContent(displayContent: string, segments: AgentStreamSegment[]): string {
    const body = displayContent.trim();
    if (!body) return '';

    const thoughtTexts = segments
        .filter((segment): segment is Extract<AgentStreamSegment, { type: 'text' }> => segment.type === 'text')
        .map((segment) => segment.text.trim())
        .filter(Boolean);

    if (thoughtTexts.length === 0) return body;

    const joined = thoughtTexts.join('\n\n');
    if (body === joined) return '';
    if (body.startsWith(joined)) {
        return body.slice(joined.length).replace(/^\s*\n+/, '').trim();
    }

    const lastThought = thoughtTexts[thoughtTexts.length - 1]!;
    if (body === lastThought) return '';
    if (body.endsWith(lastThought) && body.length > lastThought.length) {
        return body.slice(0, body.length - lastThought.length).replace(/\n+$/, '').trim();
    }

    return body;
}

function batchIsRunning(items: ChatAgentMindTraceItem[]): boolean {
    return items.some((item) => item.status === 'running');
}

function commandLineText(item: ChatAgentMindTraceItem): string {
    return item.command?.trim() || item.label?.trim() || 'Run tool';
}

function mergePendingStep(
    grouped: CommandBatch[],
    agentPendingStep?: AgentPendingStep,
): CommandBatch[] {
    if (!agentPendingStep) return grouped;

    const pendingItem: ChatAgentMindTraceItem = {
        id: agentPendingStep.id,
        kind: 'execute',
        label: agentPendingStep.summary,
        command: agentPendingStep.command,
        status: 'running',
    };

    const next = grouped.map((batch) => ({ ...batch, items: [...batch.items] }));
    const last = next[next.length - 1];
    if (last && batchIsRunning(last.items)) {
        const idx = last.items.findIndex((item) => item.id === pendingItem.id);
        if (idx >= 0) {
            const current = last.items[idx];
            last.items[idx] = {
                ...current,
                ...pendingItem,
                startedAt: current.startedAt,
                endedAt: current.endedAt,
            };
        } else last.items.push(pendingItem);
        return next;
    }

    next.push({ id: pendingItem.id, items: [pendingItem] });
    return next;
}

function computeAgentElapsedSeconds(
    startedAt?: number,
    endedAt?: number,
    running?: boolean,
): number {
    if (startedAt == null) return 0;
    const end = running ? Date.now() : endedAt;
    if (end == null) return 0;
    return Math.max(0, Math.round((end - startedAt) / 1000));
}

function buildStreamSummary({
    isRunning,
    agentStatus,
    agentStatusDetail,
    elapsedSeconds,
}: {
    commandBatches: CommandBatch[];
    isRunning: boolean;
    agentStatus?: ChatAgentMindPanelProps['agentStatus'];
    agentStatusDetail?: string;
    elapsedSeconds?: number;
}): string {
    if (isRunning) {
        if (agentStatus === 'waiting_choice') return '等待你的选择…';
        if (agentStatus === 'executing') return '正在执行…';
        return agentStatusDetail?.trim() || '思考中…';
    }

    if (elapsedSeconds != null && elapsedSeconds >= 0) return `处理了 ${formatChatThinkingElapsed(elapsedSeconds)}`;
    return 'Agent 执行过程';
}

function parseAnalyzeCount(text: string): number | undefined {
    const analyze = text.match(/analyze\s+(\d+)\s+canvas\s+image/i);
    if (analyze) return Number(analyze[1]);
    const viewed = text.match(/已查看\s*(\d+)/);
    if (viewed) return Number(viewed[1]);
    return undefined;
}

function unwrapCanvasCommand(command: string): string {
    const t = command.trim();
    const wrapped = t.match(/^execute_canvas_action\(([\s\S]*)\)$/i);
    if (!wrapped) return t.replace(/_/g, ' ');
    let inner = wrapped[1].trim();
    try {
        inner = String(JSON.parse(inner));
    } catch {
        inner = inner.replace(/^['"]|['"]$/g, '');
    }
    return inner.replace(/_/g, ' ');
}

function prettyCommandLabel(command: string): string {
    const t = unwrapCanvasCommand(command).trim();
    if (/^(gen image|gen_image)$/i.test(t) || /execute canvas action\s*[·•]\s*gen image/i.test(t)) return '生成图片';
    if (/^(write text|write_text)$/i.test(t) || /写入文字/.test(t)) return '写入文字';
    if (/^analyze /i.test(t) || /analyze canvas/i.test(t)) return '查看画布';
    if (/^list generation models/i.test(t)) return '查看模型';
    if (/^get canvas (state|overview)/i.test(t)) return '查看画布';
    if (/^run generation/i.test(t)) return '提交生成';
    if (/^create gen-image node/i.test(t)) return '创建图片节点';
    if (/^create gen-video node/i.test(t)) return '创建视频节点';
    if (/^create and generate/i.test(t)) return t.replace(/^create and generate/i, '创建并生成');
    if (/^get workflow hint:?\s*/i.test(t)) return t.replace(/^get workflow hint:?\s*/i, '读取流程 ');
    if (/^find canvas nodes:?\s*/i.test(t)) return t.replace(/^find canvas nodes:?\s*/i, '查找节点 ');
    if (/^ask user choice/i.test(t)) return '询问';
    if (/^describe /i.test(t)) return t.replace(/^describe /i, 'Describe ');
    return t;
}

function isGenerateLikeCommand(command: string): boolean {
    const t = unwrapCanvasCommand(command).trim();
    return /^(run generation|create gen-|create and generate|create image series|gen[_ ]image|生成图片)/i.test(t)
        || /execute canvas action\s*[·•]\s*gen image/i.test(t);
}

function isWriteTextCommand(command: string): boolean {
    const t = unwrapCanvasCommand(command).trim();
    return /^(write[_ ]text|写入文字)/i.test(t);
}

function fileBasename(path: string): string {
    return (
        path
            .replace(/\\/g, '/')
            .split('/')
            .filter(Boolean)
            .pop() || path
    );
}

function shortDisplayName(path: string): string {
    const base = fileBasename(path);
    const hashed = base.match(/^(.*?)(?:_\d{10,}[-_][A-Za-z0-9]+)+(?:-([A-Za-z0-9._-]+))?(\.[A-Za-z0-9]+)$/);
    if (hashed?.[2]) return `${hashed[2]}${hashed[3] || ''}`;
    if (base.length <= 22) return base;
    const dot = base.lastIndexOf('.');
    const ext = dot > 0 ? base.slice(dot) : '';
    return `${base.slice(0, Math.max(8, 18 - ext.length))}…${ext}`;
}

function collectRowDetails(item: ChatAgentMindTraceItem, visual: TimelineVisual): string[] {
    const lines: string[] = [];
    const command = item.command?.trim();
    const meta = item.meta?.trim();
    if (command && command !== visual.title && command !== visual.titleDetail) lines.push(command);
    if (
        meta &&
        meta !== visual.filePath &&
        meta !== command &&
        meta !== visual.titleDetail &&
        !lines.includes(meta)
    ) {
        lines.push(meta);
    }
    if (visual.filePath && visual.filePath !== command && !lines.includes(visual.filePath)) {
        lines.push(visual.filePath);
    }
    return lines;
}

type TimelineVisualKind = 'command' | 'view' | 'read' | 'generate' | 'skill' | 'write';
type TimelinePillTone = 'folder' | 'image' | 'file';

type TimelineVisual = {
    kind: TimelineVisualKind;
    title: string;
    titleDetail?: string;
    imageCount?: number;
    filePath?: string;
};

function localSkillTitle(done: string, runningTitle: string, running: boolean): string {
    return running ? runningTitle : done;
}

function describeLocalSkillItem(item: ChatAgentMindTraceItem, running = false): TimelineVisual | null {
    const raw = commandLineText(item);
    const parsed = parseLocalSkillToolCommand(raw) || parseLocalSkillToolCommand(item.label);
    if (!parsed) return null;
    const path = String(parsed.arg || '').trim();
    const name = path ? fileBasename(path) : '';
    const live = running && item.status === 'running';
    switch (parsed.tool) {
        case 'read_file':
            return {
                kind: 'read',
                title: localSkillTitle(name ? `已读取 ${name}` : '已读取文件', name ? `正在读取 ${name}` : '正在读取文件', live),
                filePath: path,
            };
        case 'view_image':
            return {
                kind: 'view',
                title: localSkillTitle('已查看 1 项内容', '正在查看 1 项内容', live),
                filePath: path,
                imageCount: 1,
            };
        case 'transform_image':
            return {
                kind: 'write',
                title: localSkillTitle(name ? `已调整 ${name}` : '已调整图片', name ? `正在调整 ${name}` : '正在调整图片', live),
                filePath: path,
            };
        case 'write_file':
            return {
                kind: 'write',
                title: localSkillTitle(name ? `已写入 ${name}` : '已写入文件', name ? `正在写入 ${name}` : '正在写入文件', live),
                filePath: path,
            };
        case 'edit_file':
            return {
                kind: 'write',
                title: localSkillTitle(name ? `已编辑 ${name}` : '已编辑文件', name ? `正在编辑 ${name}` : '正在编辑文件', live),
                filePath: path,
            };
        case 'list_dir':
            return {
                kind: 'read',
                title: localSkillTitle('已列出目录', '正在列出目录', live),
                titleDetail: item.meta?.trim() || (path && path !== '.' ? path : undefined),
                filePath: path || undefined,
            };
        case 'glob':
            return {
                kind: 'read',
                title: localSkillTitle('已搜索文件', '正在搜索文件', live),
                titleDetail: item.meta?.trim() || path || undefined,
            };
        case 'grep':
            return {
                kind: 'read',
                title: localSkillTitle('已搜索内容', '正在搜索内容', live),
                titleDetail: item.meta?.trim() || path || undefined,
            };
        case 'ask_user_choice':
            return {
                kind: 'command',
                title: live ? '等待你的选择' : item.ok ? '已完成选择' : '已取消选择',
            };
        default:
            return {
                kind: 'command',
                title: live ? `正在执行命令：${prettyCommandLabel(raw)}` : '已执行 1 条命令',
                titleDetail: live ? undefined : prettyCommandLabel(raw),
            };
    }
}

function describeTraceItem(item: ChatAgentMindTraceItem, running = false): TimelineVisual {
    const local = describeLocalSkillItem(item, running);
    if (local) return local;

    const raw = commandLineText(item);
    const pretty = prettyCommandLabel(raw);
    const live = running && item.status === 'running';
    const analyzeCount = parseAnalyzeCount(raw) ?? parseAnalyzeCount(item.label || '');

    if (analyzeCount != null && analyzeCount > 0) {
        return {
            kind: 'view',
            title: live ? `正在查看 ${analyzeCount} 项内容` : `已查看 ${analyzeCount} 项内容`,
            imageCount: analyzeCount,
        };
    }

    if (/^load skill/i.test(raw)) {
        const name = raw.replace(/^load skill\s*/i, '').trim();
        if (!name) {
            return { kind: 'skill', title: live ? '正在读取技能' : '已读取技能' };
        }
        const isFile = /\.[a-z0-9]+$/i.test(name);
        return {
            kind: isFile ? 'read' : 'skill',
            title: live
                ? isFile
                    ? `正在读取 ${name}`
                    : `正在读取 ${name} 技能`
                : isFile
                  ? `已读取 ${name}`
                  : `已读取 ${name} 技能`,
            filePath: isFile ? name : undefined,
        };
    }

    if (/^get workflow/i.test(raw)) {
        const name = prettyCommandLabel(raw);
        return { kind: 'read', title: live ? `正在读取 ${name}` : `已读取 ${name}` };
    }

    if (isWriteTextCommand(raw)) {
        return {
            kind: 'write',
            title: live ? '正在打出文字' : '已写入文字',
        };
    }

    if (isGenerateLikeCommand(raw)) {
        return {
            kind: 'generate',
            title: live ? '正在生成图片' : '已提交生成',
        };
    }

    if (live) {
        return { kind: 'command', title: `正在执行命令：${pretty}` };
    }

    return {
        kind: 'command',
        title: '已执行 1 条命令',
        titleDetail: pretty,
    };
}

function TimelineKindIcon({ kind, running }: { kind: TimelineVisualKind; running: boolean }) {
    useUiLanguage();
    const className = running ? 'sketch-chat-tool-icon-live' : undefined;
    if (kind === 'skill') return <Package size={16} strokeWidth={1.8} className={className} aria-hidden />;
    if (kind === 'view' || kind === 'read') return <Search size={16} strokeWidth={1.8} className={className} aria-hidden />;
    if (kind === 'write') return <FilePen size={16} strokeWidth={1.8} className={className} aria-hidden />;
    if (kind === 'generate') return <ImageIcon size={16} strokeWidth={1.8} className={className} aria-hidden />;
    return <Terminal size={16} strokeWidth={1.8} className={className} aria-hidden />;
}

function toDisplayHints(assets: ChatAgentReferenceAsset[]): LocalSkillImageDisplayHint[] {
    return assets.map((asset) => ({
        name: asset.name,
        preview: asset.preview,
        url: asset.url,
        assetId: asset.assetId,
    }));
}

function pickViewedImagePath(item: ChatAgentMindTraceItem): string {
    const meta = String(item.meta || '').trim();
    const parsed = describeLocalSkillItem(item)?.filePath?.trim() || '';
    if (meta && (isAbsoluteLocalPath(meta) || isOssPublicHttpUrl(meta))) return meta;
    return parsed || meta;
}

type TimelineCanvasNode = {
    id: string;
    name: string;
    thumb?: string;
    assetId?: string;
};

function nodeIdsFromStep(step?: ChatAgentToolStep): string[] {
    if (!step) return [];
    const ids: string[] = [];
    const add = (value?: string) => {
        const id = String(value || '').trim();
        if (id && !ids.includes(id)) ids.push(id);
    };
    add(step.targetNodeId);
    for (const id of step.submittedNodeIds || []) add(id);
    for (const id of step.analyzedNodeIds || []) add(id);
    for (const receipt of step.generations || []) add(receipt.nodeId);
    if (step.generation) add(step.generation.nodeId);
    return ids;
}

function canvasNodesFromMentionItems(items: AtMentionImageAssetItem[] | undefined): Map<string, TimelineCanvasNode> {
    const map = new Map<string, TimelineCanvasNode>();
    for (const item of items || []) {
        const id = String(item.sourceCanvasNodeId || '').trim();
        if (!id || map.has(id)) continue;
        map.set(id, {
            id,
            name: item.name,
            thumb: item.thumbnailUrl || item.canvasImageUrl,
            assetId: item.canvasAssetId,
        });
    }
    return map;
}

function resolveNodePills(
    ids: string[],
    step: ChatAgentToolStep | undefined,
    canvasById: Map<string, TimelineCanvasNode>,
): TimelineCanvasNode[] {
    return ids.map((id) => {
        const canvas = canvasById.get(id);
        const receipt =
            step?.generations?.find((item) => item.nodeId === id) ||
            (step?.generation?.nodeId === id ? step.generation : undefined);
        return {
            id,
            name: canvas?.name || receipt?.title || id.slice(0, 8),
            thumb: canvas?.thumb,
            assetId: canvas?.assetId,
        };
    });
}

function itemElapsedLabel(item: ChatAgentMindTraceItem): string | null {
    if (item.startedAt == null) return null;
    const end = item.endedAt ?? (item.status === 'running' ? Date.now() : undefined);
    if (end == null) return null;
    const seconds = Math.max(0, Math.round((end - item.startedAt) / 1000));
    if (seconds <= 0) return null;
    if (item.status === 'running' && seconds < CHAT_THINKING_ELAPSED_THRESHOLD) return null;
    return formatChatThinkingElapsed(seconds);
}

const LOCAL_SKILL_THUMB_MAX_RETRIES = 2;

function LocalSkillThumb({
    root,
    relPath,
    hints,
}: {
    root: string;
    relPath: string;
    hints?: LocalSkillImageDisplayHint[];
}) {
    useUiLanguage();
    const [src, setSrc] = useState<string | null>(null);
    const [retryToken, setRetryToken] = useState(0);
    const [failed, setFailed] = useState(false);
    const retryTokenRef = useRef(0);

    useEffect(() => {
        retryTokenRef.current = 0;
        setRetryToken(0);
        setFailed(false);
        setSrc(null);
    }, [root, relPath, hints]);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        setSrc(null);
        const immediateOss = pickLocalSkillOssDisplayUrl(relPath, hints);
        if (immediateOss && isSafeLocalSkillChatDisplayUrl(immediateOss)) {
            setSrc(immediateOss);
            return undefined;
        }
        void resolveLocalSkillImageDisplaySrc(root, relPath, { hints }).then((url) => {
            if (cancelled) return;
            if (!url || !isSafeLocalSkillChatDisplayUrl(url)) {
                setFailed(true);
                return;
            }
            setSrc(url);
        });
        return () => {
            cancelled = true;
        };
    }, [root, relPath, retryToken, hints]);

    if (!src || failed) {
        return (
            <span className="sketch-chat-local-skill-thumb-fallback" aria-hidden>
                <ImageIcon size={12} strokeWidth={1.75} />
            </span>
        );
    }
    const isOss = isOssPublicHttpUrl(src);
    const renderSrc = isOss
        ? resolveCompactUiThumbnailUrl(src)
        : appendLocalDisplayRetryToken(src, retryToken) || src;
    return (
        <img
            src={renderSrc}
            alt=""
            className="sketch-chat-local-skill-thumb"
            loading="lazy"
            decoding="async"
            onError={(event) => {
                if (isOss && recoverCompactUiThumbnailImage(event.currentTarget)) return;
                setSrc(null);
                if (retryTokenRef.current < LOCAL_SKILL_THUMB_MAX_RETRIES) {
                    const next = retryTokenRef.current + 1;
                    retryTokenRef.current = next;
                    setRetryToken(next);
                    return;
                }
                setFailed(true);
            }}
        />
    );
}

function guessPillTone(label: string, hasImage: boolean): TimelinePillTone {
    if (hasImage || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(label)) return 'image';
    if (!label.includes('.') || /\.(md|txt|json|ya?ml)$/i.test(label)) return 'folder';
    return 'file';
}

function TimelineNodePill({
    label,
    tone,
    isDark,
    thumb,
    title,
    clickable,
    onClick,
}: {
    label: string;
    tone: TimelinePillTone;
    isDark: boolean;
    thumb?: React.ReactNode;
    title?: string;
    clickable?: boolean;
    onClick?: () => void;
}) {
    useUiLanguage();
    const className = `sketch-chat-agent-timeline-pill sketch-chat-agent-timeline-pill--${tone} ${
        isDark ? 'is-dark' : ''
    } ${clickable ? 'is-clickable' : ''}`;
    const inner = (
        <>
            <span className="sketch-chat-agent-timeline-pill-thumb" aria-hidden>
                {thumb ||
                    (tone === 'folder' ? (
                        <Folder size={12} strokeWidth={1.8} />
                    ) : tone === 'image' ? (
                        <ImageIcon size={12} strokeWidth={1.8} />
                    ) : (
                        <FileText size={12} strokeWidth={1.8} />
                    ))}
            </span>
            <span className="sketch-chat-agent-timeline-pill-text">{label}</span>
        </>
    );
    if (!clickable) {
        return (
            <span className={className} title={title || label}>
                {inner}
            </span>
        );
    }
    return (
        <button
            type="button"
            className={className}
            title={title || label}
            onClick={(e) => {
                e.stopPropagation();
                onClick?.();
            }}
        >
            {inner}
        </button>
    );
}

function TimelineImagePills({
    assets,
    count,
    isDark,
}: {
    assets: ChatAgentReferenceAsset[];
    count: number;
    isDark: boolean;
}) {
    useUiLanguage();
    const items = assets.slice(0, Math.max(count, 0));
    if (items.length === 0) return null;
    return (
        <div className="sketch-chat-agent-timeline-pills">
            {items.map((asset) => {
                const src = pickAgentReferenceAssetDisplaySrc(asset);
                const label = shortDisplayName(asset.name?.trim() || `图${asset.index}`);
                return (
                    <TimelineNodePill
                        key={`${asset.index}-${asset.name}`}
                        label={label}
                        tone={guessPillTone(label, Boolean(src))}
                        isDark={isDark}
                        title={label}
                        thumb={src ? <ChatAgentInlineRefThumb src={src} assetId={asset.assetId} /> : undefined}
                    />
                );
            })}
        </div>
    );
}

function TimelinePathPills({
    paths,
    isDark,
    workspaceRoot,
    hints,
    onOpenLocalPath,
}: {
    paths: string[];
    isDark: boolean;
    workspaceRoot?: string;
    hints?: LocalSkillImageDisplayHint[];
    onOpenLocalPath?: (relOrAbs: string) => void;
}) {
    useUiLanguage();
    if (paths.length === 0) return null;
    return (
        <div className="sketch-chat-agent-timeline-pills">
            {paths.map((path) => {
                const ossDisplay = pickLocalSkillOssDisplayUrl(path, hints);
                const showThumb = Boolean(
                    ossDisplay ||
                        isOssPublicHttpUrl(path) ||
                        (isLocalSkillImageFile(path) && (workspaceRoot || isAbsoluteLocalPath(path))),
                );
                const label = shortDisplayName(path);
                return (
                    <TimelineNodePill
                        key={path}
                        label={label}
                        tone={guessPillTone(label, showThumb)}
                        isDark={isDark}
                        title={path}
                        clickable={Boolean(onOpenLocalPath)}
                        onClick={() => onOpenLocalPath?.(path)}
                        thumb={
                            showThumb ? (
                                <LocalSkillThumb root={workspaceRoot || ''} relPath={path} hints={hints} />
                            ) : undefined
                        }
                    />
                );
            })}
        </div>
    );
}

function TimelineCanvasPills({
    nodes,
    isDark,
}: {
    nodes: TimelineCanvasNode[];
    isDark: boolean;
}) {
    useUiLanguage();
    if (nodes.length === 0) return null;
    return (
        <div className="sketch-chat-agent-timeline-pills">
            {nodes.map((node) => {
                const label = shortDisplayName(node.name || node.id);
                return (
                    <TimelineNodePill
                        key={node.id}
                        label={label}
                        tone={guessPillTone(label, Boolean(node.thumb))}
                        isDark={isDark}
                        title={tUi("{0} · 定位到画布", node.name || node.id)}
                        clickable
                        onClick={() => requestCanvasNodeFocus(node.id)}
                        thumb={
                            node.thumb ? (
                                <ChatAgentInlineRefThumb src={node.thumb} assetId={node.assetId} />
                            ) : undefined
                        }
                    />
                );
            })}
        </div>
    );
}

function TimelineCommandLog({ lines }: { lines: string[] }) {
    useUiLanguage();
    if (lines.length === 0) return null;
    const scrollable = lines.length > 10 || lines.some((line) => line.length > 180);
    return (
        <div className={`sketch-chat-agent-timeline-log ${scrollable ? 'is-scrollable' : ''}`}>
            {lines.map((line, index) => (
                <div key={`${index}-${line.slice(0, 24)}`} className="sketch-chat-agent-timeline-detail">
                    {line}
                </div>
            ))}
        </div>
    );
}

function TimelineElapsed({ item }: { item: ChatAgentMindTraceItem }) {
    useUiLanguage();
    const label = itemElapsedLabel(item);
    if (!label) return null;
    return <span className="sketch-chat-agent-timeline-elapsed"> · {label}</span>;
}

function TimelineRow({
    item,
    assets,
    isDark,
    isRunning = false,
    workspaceRoot,
    hints,
    onOpenLocalPath,
    step,
    canvasById,
    suppressError = false,
}: {
    item: ChatAgentMindTraceItem;
    assets: ChatAgentReferenceAsset[];
    isDark: boolean;
    isRunning?: boolean;
    workspaceRoot?: string;
    hints?: LocalSkillImageDisplayHint[];
    onOpenLocalPath?: (relOrAbs: string) => void;
    step?: ChatAgentToolStep;
    canvasById: Map<string, TimelineCanvasNode>;
    suppressError?: boolean;
}) {
    useUiLanguage();
    const visual = describeTraceItem(item, isRunning);
    const running = Boolean(isRunning && item.status === 'running');
    const title =
        visual.title === '等待你的选择' && !running
            ? item.ok
                ? '已完成选择'
                : '已取消选择'
            : visual.title;
    const errored =
        !suppressError &&
        title !== '已取消选择' &&
        visual.kind !== 'view' &&
        (item.status === 'error' || item.ok === false);
    const details = collectRowDetails(item, visual);
    const [open, setOpen] = useState(false);
    const canExpand = details.length > 0;
    const clickableRead = Boolean(visual.kind === 'read' && visual.filePath && onOpenLocalPath);
    const nodePills = resolveNodePills(nodeIdsFromStep(step), step, canvasById);
    const showNodePills =
        nodePills.length > 0 &&
        (visual.kind === 'view' || visual.kind === 'generate' || visual.kind === 'command');
    const showAssetPills =
        visual.kind === 'view' && Boolean(visual.imageCount) && !visual.filePath && nodePills.length === 0;

    return (
        <div
            className={`sketch-chat-agent-timeline-row ${running ? 'is-running' : ''} ${
                errored ? 'is-error' : ''
            }`}
        >
            <span className="sketch-chat-agent-timeline-icon">
                <TimelineKindIcon kind={visual.kind} running={running} />
            </span>
            <div className="sketch-chat-agent-timeline-content">
                <button
                    type="button"
                    className={`sketch-chat-agent-timeline-line ${canExpand ? 'is-expandable' : ''}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (clickableRead && visual.filePath && !canExpand) {
                            onOpenLocalPath?.(visual.filePath);
                            return;
                        }
                        if (canExpand) setOpen((value) => !value);
                    }}
                    title={visual.filePath || details[0] || title}
                >
                    <span className={`sketch-chat-agent-timeline-title ${clickableRead ? 'is-file' : ''}`}>
                        <span className={running ? 'sketch-chat-agent-cursor-summary--live' : undefined}>{title}</span>
                        {visual.titleDetail ? (
                            <span className="sketch-chat-agent-timeline-title-detail"> · {visual.titleDetail}</span>
                        ) : null}
                        <TimelineElapsed item={item} />
                    </span>
                    {canExpand ? (
                        <ChevronRight
                            size={16}
                            strokeWidth={1.8}
                            className={`sketch-chat-agent-cursor-chevron ${open ? 'is-expanded' : ''}`}
                            aria-hidden
                        />
                    ) : null}
                </button>
                {visual.kind === 'view' && visual.filePath ? (
                    <TimelinePathPills
                        paths={[visual.filePath]}
                        isDark={isDark}
                        workspaceRoot={workspaceRoot}
                        hints={hints}
                        onOpenLocalPath={onOpenLocalPath}
                    />
                ) : null}
                {showNodePills ? <TimelineCanvasPills nodes={nodePills} isDark={isDark} /> : null}
                {showAssetPills ? (
                    <TimelineImagePills assets={assets} count={visual.imageCount || 0} isDark={isDark} />
                ) : null}
                {open ? <TimelineCommandLog lines={details} /> : null}
            </div>
        </div>
    );
}

function TimelineImageGroupRow({
    items,
    isDark,
    isRunning = false,
    workspaceRoot,
    hints,
    onOpenLocalPath,
    assets,
    stepsById,
    canvasById,
}: {
    items: ChatAgentMindTraceItem[];
    isDark: boolean;
    isRunning?: boolean;
    workspaceRoot?: string;
    hints?: LocalSkillImageDisplayHint[];
    onOpenLocalPath?: (relOrAbs: string) => void;
    assets: ChatAgentReferenceAsset[];
    stepsById: Map<string, ChatAgentToolStep>;
    canvasById: Map<string, TimelineCanvasNode>;
}) {
    useUiLanguage();
    const running = Boolean(isRunning && items.some((item) => item.status === 'running'));
    const errored = items.every((item) => item.status === 'error' || item.ok === false);
    const paths = items.map((item) => pickViewedImagePath(item)).filter(Boolean);
    const nodePills = items.flatMap((item) => {
        const step = stepsById.get(item.id);
        return resolveNodePills(nodeIdsFromStep(step), step, canvasById);
    }).filter((node, index, list) => list.findIndex((item) => item.id === node.id) === index);
    const imageCount = items.reduce((sum, item) => {
        const visual = describeTraceItem(item);
        return sum + (visual.imageCount || 1);
    }, 0);
    const [open, setOpen] = useState(false);
    const details = items
        .map((item) => item.command?.trim() || pickViewedImagePath(item))
        .filter(Boolean);
    return (
        <div
            className={`sketch-chat-agent-timeline-row ${running ? 'is-running' : ''} ${
                errored ? 'is-error' : ''
            }`}
        >
            <span className="sketch-chat-agent-timeline-icon">
                <TimelineKindIcon kind="view" running={running} />
            </span>
            <div className="sketch-chat-agent-timeline-content">
                <button
                    type="button"
                    className="sketch-chat-agent-timeline-line is-expandable"
                    onClick={(e) => {
                        e.stopPropagation();
                        setOpen((value) => !value);
                    }}
                >
                    <span className="sketch-chat-agent-timeline-title">
                        <span className={running ? 'sketch-chat-agent-cursor-summary--live' : undefined}>
                            {running ? tUi("正在查看 {0} 项内容", imageCount) : tUi("已查看 {0} 项内容", imageCount)}
                        </span>
                    </span>
                    <ChevronRight
                        size={16}
                        strokeWidth={1.8}
                        className={`sketch-chat-agent-cursor-chevron ${open ? 'is-expanded' : ''}`}
                        aria-hidden
                    />
                </button>
                {paths.length > 0 ? (
                    <TimelinePathPills
                        paths={paths}
                        isDark={isDark}
                        workspaceRoot={workspaceRoot}
                        hints={hints}
                        onOpenLocalPath={onOpenLocalPath}
                    />
                ) : nodePills.length > 0 ? (
                    <TimelineCanvasPills nodes={nodePills} isDark={isDark} />
                ) : (
                    <TimelineImagePills assets={assets} count={imageCount} isDark={isDark} />
                )}
                {open ? <TimelineCommandLog lines={details} /> : null}
            </div>
        </div>
    );
}

function kindGroupTitle(kind: TimelineVisualKind, count: number): string {
    if (kind === 'read' || kind === 'skill') return `已读取 ${count} 个文件`;
    if (kind === 'view') return `已查看 ${count} 项内容`;
    if (kind === 'write') return `已写入 ${count} 项`;
    if (kind === 'generate') return `已提交 ${count} 张图片`;
    if (kind === 'command') return `已执行 ${count} 条命令`;
    return `已完成 ${count} 个操作`;
}

function TimelineKindGroupRow({
    kind,
    items,
    assets,
    isDark,
    isRunning = false,
    workspaceRoot,
    hints,
    onOpenLocalPath,
    stepsById,
    canvasById,
}: {
    kind: TimelineVisualKind;
    items: ChatAgentMindTraceItem[];
    assets: ChatAgentReferenceAsset[];
    isDark: boolean;
    isRunning?: boolean;
    workspaceRoot?: string;
    hints?: LocalSkillImageDisplayHint[];
    onOpenLocalPath?: (relOrAbs: string) => void;
    stepsById: Map<string, ChatAgentToolStep>;
    canvasById: Map<string, TimelineCanvasNode>;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(true);
    return (
        <div className="sketch-chat-agent-timeline-group">
            <div className="sketch-chat-agent-timeline-row">
                <span className="sketch-chat-agent-timeline-icon">
                    <TimelineKindIcon kind={kind} running={false} />
                </span>
                <div className="sketch-chat-agent-timeline-content">
                    <button
                        type="button"
                        className="sketch-chat-agent-timeline-line is-expandable"
                        onClick={(e) => {
                            e.stopPropagation();
                            setOpen((value) => !value);
                        }}
                    >
                        <span className="sketch-chat-agent-timeline-title">
                            {kindGroupTitle(kind, items.length)}
                        </span>
                        <ChevronRight
                            size={16}
                            strokeWidth={1.8}
                            className={`sketch-chat-agent-cursor-chevron ${open ? 'is-expanded' : ''}`}
                            aria-hidden
                        />
                    </button>
                </div>
            </div>
            {open
                ? items.map((item) => (
                      <TimelineRow
                          key={item.id}
                          item={item}
                          assets={assets}
                          isDark={isDark}
                          isRunning={isRunning}
                          workspaceRoot={workspaceRoot}
                          hints={hints}
                          onOpenLocalPath={onOpenLocalPath}
                          step={stepsById.get(item.id)}
                          canvasById={canvasById}
                      />
                  ))
                : null}
        </div>
    );
}

type TimelineCluster =
    | { key: string; kind: 'item'; item: ChatAgentMindTraceItem }
    | { key: string; kind: 'images'; items: ChatAgentMindTraceItem[] }
    | { key: string; kind: 'group'; groupKind: TimelineVisualKind; items: ChatAgentMindTraceItem[] };

function isCreateInputImageTrace(item: ChatAgentMindTraceItem): boolean {
    const command = `${item.command || ''} ${item.label || ''}`;
    return /create input-image|create_node\s*\(\s*input-image|创建\s*input-image/i.test(command);
}

/** 后面已经成功建了同一类参考图时，前面那次失败不再标红。 */
function supersededFailedCreateInputIds(items: ChatAgentMindTraceItem[]): Set<string> {
    const ids = new Set<string>();
    let laterOk = false;
    for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (!item || !isCreateInputImageTrace(item)) continue;
        if (item.ok !== false && item.status !== 'error') {
            laterOk = true;
            continue;
        }
        if (laterOk) ids.add(item.id);
    }
    return ids;
}

function clusterKind(kind: TimelineVisualKind): 'images' | TimelineVisualKind {
    return kind === 'view' ? 'images' : kind;
}

function clusterTimelineItems(
    items: ChatAgentMindTraceItem[],
    groupSameKind = true,
): TimelineCluster[] {
    const out: TimelineCluster[] = [];
    let buf: ChatAgentMindTraceItem[] = [];
    let bufKind: 'images' | TimelineVisualKind | null = null;
    const flush = () => {
        if (buf.length === 0 || bufKind == null) return;
        if (bufKind === 'images') {
            if (buf.length === 1) out.push({ key: buf[0]!.id, kind: 'item', item: buf[0]! });
            else out.push({ key: `img-${buf[0]!.id}`, kind: 'images', items: buf });
        } else if (groupSameKind && buf.length > 1 && !buf.some((item) => item.status === 'running')) {
            out.push({ key: `grp-${buf[0]!.id}`, kind: 'group', groupKind: bufKind, items: buf });
        } else {
            for (const item of buf) out.push({ key: item.id, kind: 'item', item });
        }
        buf = [];
        bufKind = null;
    };
    for (const item of items) {
        const nextKind = clusterKind(describeTraceItem(item).kind);
        if (bufKind != null && bufKind !== nextKind) flush();
        bufKind = nextKind;
        buf.push(item);
    }
    flush();
    return out;
}

function CommandTimeline({
    items,
    assets,
    isDark,
    skillName,
    isRunning = false,
    workspaceRoot,
    onOpenLocalPath,
    toolSteps,
    getCanvasAtMentionItems,
    groupSameKind = true,
}: {
    items: ChatAgentMindTraceItem[];
    assets: ChatAgentReferenceAsset[];
    isDark: boolean;
    skillName?: string;
    isRunning?: boolean;
    workspaceRoot?: string;
    onOpenLocalPath?: (relOrAbs: string) => void;
    toolSteps?: ChatAgentToolStep[];
    getCanvasAtMentionItems?: () => AtMentionImageAssetItem[];
    groupSameKind?: boolean;
}) {
    useUiLanguage();
    const clusters = clusterTimelineItems(items, groupSameKind);
    const supersededCreateInputIds = supersededFailedCreateInputIds(items);
    const hints = useMemo(() => toDisplayHints(assets), [assets]);
    const stepsById = useMemo(
        () => new Map((toolSteps || []).map((step) => [step.id, step])),
        [toolSteps],
    );
    const canvasById = canvasNodesFromMentionItems(getCanvasAtMentionItems?.());
    const hasSkillTrace = items.some((item) => /^load skill/i.test(commandLineText(item)));
    const showSkill = Boolean(skillName && !workspaceRoot && !hasSkillTrace);
    if (clusters.length === 0 && !showSkill) return null;
    return (
        <div className="sketch-chat-agent-timeline">
            {showSkill ? (
                <div className="sketch-chat-agent-timeline-row">
                    <span className="sketch-chat-agent-timeline-icon">
                        <Package size={16} strokeWidth={1.8} aria-hidden />
                    </span>
                    <div className="sketch-chat-agent-timeline-content">
                        <div className="sketch-chat-agent-timeline-title">{tUi("已读取 ")}{skillName}{tUi(" 技能")}</div>
                    </div>
                </div>
            ) : null}
            {clusters.map((cluster) =>
                cluster.kind === 'images' ? (
                    <TimelineImageGroupRow
                        key={cluster.key}
                        items={cluster.items}
                        isDark={isDark}
                        isRunning={isRunning}
                        workspaceRoot={workspaceRoot}
                        hints={hints}
                        onOpenLocalPath={onOpenLocalPath}
                        assets={assets}
                        stepsById={stepsById}
                        canvasById={canvasById}
                    />
                ) : cluster.kind === 'group' ? (
                    <TimelineKindGroupRow
                        key={cluster.key}
                        kind={cluster.groupKind}
                        items={cluster.items}
                        assets={assets}
                        isDark={isDark}
                        isRunning={isRunning}
                        workspaceRoot={workspaceRoot}
                        hints={hints}
                        onOpenLocalPath={onOpenLocalPath}
                        stepsById={stepsById}
                        canvasById={canvasById}
                    />
                ) : (
                    <TimelineRow
                        key={cluster.key}
                        item={cluster.item}
                        assets={assets}
                        isDark={isDark}
                        isRunning={isRunning}
                        workspaceRoot={workspaceRoot}
                        hints={hints}
                        onOpenLocalPath={onOpenLocalPath}
                        step={stepsById.get(cluster.item.id)}
                        canvasById={canvasById}
                        suppressError={supersededCreateInputIds.has(cluster.item.id)}
                    />
                ),
            )}
        </div>
    );
}

export function ChatAgentMindPanel({
    agentStatusDetail,
    agentMindTrace = [],
    agentPendingStep,
    mindCollapsed,
    onMindCollapsedChange,
    appliedSkillName,
    referenceAssets,
    toolSteps,
    getCanvasAtMentionItems,
    isDark,
    isRunning,
    agentStatus,
    agentStartedAt,
    agentEndedAt,
    agentPendingChoice,
    onResolveAgentChoice,
    renderMarkdown,
    workspaceRoot,
    onOpenLocalPath,
}: ChatAgentMindPanelProps) {
    useUiLanguage();
    const askChoiceOpen = Boolean(
        agentPendingChoice
        && !agentPendingChoice.resolvedChoiceId
        && onResolveAgentChoice
        && agentStatus !== 'done'
        && ((agentPendingChoice.choices?.length ?? 0) > 0 || (agentPendingChoice.questions?.length ?? 0) > 0),
    );
    const [internalMasterFolded, setInternalMasterFolded] = useState(() => !isRunning);
    const masterFolded = askChoiceOpen ? false : (mindCollapsed ?? internalMasterFolded);
    const [opsOpen, setOpsOpen] = useState(true);

    const setMasterFolded = useCallback(
        (next: boolean) => {
            if (onMindCollapsedChange) onMindCollapsedChange(next);
            else setInternalMasterFolded(next);
        },
        [onMindCollapsedChange],
    );

    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const lastStartedAtRef = useRef<number | undefined>(undefined);

    const streamSegments = useMemo(
        () => buildAgentStreamSegments(agentMindTrace, appliedSkillName),
        [agentMindTrace, appliedSkillName],
    );

    const commandBatches = useMemo(() => {
        const batches = streamSegments
            .filter((segment): segment is Extract<AgentStreamSegment, { type: 'commands' }> => segment.type === 'commands')
            .map((segment) => ({ id: segment.id, items: segment.items }));
        return isRunning ? mergePendingStep(batches, agentPendingStep) : batches;
    }, [streamSegments, agentPendingStep, isRunning]);

    const commandBatchMap = useMemo(
        () => new Map(commandBatches.map((batch) => [batch.id, batch])),
        [commandBatches],
    );

    const assets = referenceAssets || [];

    useEffect(() => {
        if (agentStartedAt == null || agentStartedAt === lastStartedAtRef.current) return;
        lastStartedAtRef.current = agentStartedAt;
        setOpsOpen(true);
        if (mindCollapsed === undefined) setInternalMasterFolded(!isRunning);
    }, [agentStartedAt, mindCollapsed, isRunning]);

    const wasRunningRef = useRef(isRunning);
    const didInitFoldRef = useRef(false);
    useEffect(() => {
        const wasRunning = wasRunningRef.current;
        wasRunningRef.current = isRunning;
        if (isRunning) {
            didInitFoldRef.current = true;
            return;
        }
        const finishedNow = wasRunning;
        const openedCompleted = !didInitFoldRef.current;
        didInitFoldRef.current = true;
        if (finishedNow || openedCompleted) setMasterFolded(true);
    }, [isRunning, setMasterFolded]);

    useEffect(() => {
        if (!agentStartedAt) {
            setElapsedSeconds(0);
            return;
        }
        const update = () =>
            setElapsedSeconds(computeAgentElapsedSeconds(agentStartedAt, agentEndedAt, isRunning));
        if (!isRunning) {
            update();
            return;
        }
        const already = computeAgentElapsedSeconds(agentStartedAt, agentEndedAt, true);
        setElapsedSeconds(already >= CHAT_THINKING_ELAPSED_THRESHOLD ? already : 0);
        let timer = 0;
        const startTicking = () => {
            update();
            timer = window.setInterval(update, 1000);
        };
        if (already >= CHAT_THINKING_ELAPSED_THRESHOLD) {
            startTicking();
            return () => window.clearInterval(timer);
        }
        const first = window.setTimeout(startTicking, (CHAT_THINKING_ELAPSED_THRESHOLD - already) * 1000);
        return () => {
            window.clearTimeout(first);
            if (timer) window.clearInterval(timer);
        };
    }, [agentStartedAt, agentEndedAt, isRunning]);

    const handleStreamClick = useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            const el = (e.target as Element | null)?.closest?.('[data-local-skill-path]');
            if (!el || !onOpenLocalPath) return;
            const path = el.getAttribute('data-local-skill-path') || '';
            if (!path) return;
            e.preventDefault();
            e.stopPropagation();
            onOpenLocalPath(path);
        },
        [onOpenLocalPath],
    );

    const toggleMasterFold = useCallback(() => {
        setMasterFolded(!masterFolded);
    }, [masterFolded, setMasterFolded]);

    const streamSummary = useMemo(
        () =>
            buildStreamSummary({
                commandBatches,
                isRunning,
                agentStatus,
                agentStatusDetail,
                elapsedSeconds,
            }),
        [commandBatches, isRunning, agentStatus, agentStatusDetail, elapsedSeconds],
    );
    const liveElapsedText =
        isRunning && elapsedSeconds >= CHAT_THINKING_ELAPSED_THRESHOLD
            ? formatChatThinkingElapsed(elapsedSeconds)
            : '';

    const completedOperationCount = useMemo(() => {
        let count = appliedSkillName && !workspaceRoot ? 1 : 0;
        for (const batch of commandBatches) {
            for (const item of batch.items) {
                if (item.status !== 'running') count += 1;
            }
        }
        return count;
    }, [appliedSkillName, commandBatches, workspaceRoot]);

    const completedOpsTitle = useMemo(() => {
        const kinds = new Set<TimelineVisualKind>();
        if (appliedSkillName && !workspaceRoot) kinds.add('skill');
        for (const batch of commandBatches) {
            for (const item of batch.items) {
                if (item.status === 'running') continue;
                kinds.add(describeTraceItem(item).kind);
            }
        }
        if (completedOperationCount <= 0) return { title: '', mixed: false };
        if (kinds.size <= 1) {
            return {
                title: kindGroupTitle([...kinds][0] || 'command', completedOperationCount),
                mixed: false,
            };
        }
        return { title: `已完成 ${completedOperationCount} 个操作`, mixed: true };
    }, [appliedSkillName, commandBatches, completedOperationCount, workspaceRoot]);

    const showThinking =
        isRunning &&
        streamSegments.filter((segment) => segment.type === 'commands').length === 0 &&
        (agentStatus === 'thinking' || agentStatus === 'waiting_choice');

    if (streamSegments.length === 0 && !showThinking && !askChoiceOpen) {
        return null;
    }

    const summaryIsLive = isRunning;

    const streamBody = (
        <>
            {completedOperationCount > 0 ? (
                <div className="sketch-chat-agent-timeline-row">
                    <span className="sketch-chat-agent-timeline-icon">
                        <ListChecks size={16} strokeWidth={1.8} aria-hidden />
                    </span>
                    <div className="sketch-chat-agent-timeline-content">
                        <button
                            type="button"
                            className="sketch-chat-agent-timeline-line is-expandable"
                            onClick={(e) => {
                                e.stopPropagation();
                                setOpsOpen((value) => !value);
                            }}
                        >
                            <span className="sketch-chat-agent-timeline-title">{completedOpsTitle.title}</span>
                            <ChevronRight
                                size={16}
                                strokeWidth={1.8}
                                className={`sketch-chat-agent-cursor-chevron ${opsOpen ? 'is-expanded' : ''}`}
                                aria-hidden
                            />
                        </button>
                    </div>
                </div>
            ) : null}
            {streamSegments.map((segment) => {
                if (segment.type === 'skill') {
                    if (!opsOpen) return null;
                    const hasLaterCommands = streamSegments.some((item) => item.type === 'commands');
                    if (hasLaterCommands || workspaceRoot) return null;
                    return (
                        <div key={`skill-${segment.name}`} className="sketch-chat-agent-timeline-row">
                            <span className="sketch-chat-agent-timeline-icon">
                                <Package size={16} strokeWidth={1.8} aria-hidden />
                            </span>
                            <div className="sketch-chat-agent-timeline-content">
                                <div className="sketch-chat-agent-timeline-title">{tUi("已读取 ")}{segment.name}{tUi(" 技能")}</div>
                            </div>
                        </div>
                    );
                }

                if (segment.type === 'text') {
                    if (!opsOpen) return null;
                    if (renderMarkdown) {
                        return (
                            <div
                                key={segment.id}
                                className={`sketch-chat-agent-cursor-lead chat-markdown prose prose-sm max-w-none dark:prose-invert ${
                                    isDark ? 'sketch-chat-agent-cursor-dark' : ''
                                }`}
                                dangerouslySetInnerHTML={{ __html: renderMarkdown(segment.text) }}
                            />
                        );
                    }
                    return (
                        <div key={segment.id} className="sketch-chat-agent-cursor-lead">
                            {segment.text}
                        </div>
                    );
                }

                if (segment.type !== 'commands') return null;
                const batch = commandBatchMap.get(segment.id);
                if (!batch) return null;
                const batchItems = opsOpen
                    ? batch.items
                    : batch.items.filter((item) => item.status === 'running');
                if (batchItems.length === 0) return null;
                return (
                    <CommandTimeline
                        key={segment.id}
                        items={batchItems}
                        assets={assets}
                        isDark={isDark}
                        skillName={
                            opsOpen && segment.id === commandBatches[0]?.id ? appliedSkillName : undefined
                        }
                        isRunning={isRunning}
                        workspaceRoot={workspaceRoot}
                        onOpenLocalPath={onOpenLocalPath}
                        toolSteps={toolSteps}
                        getCanvasAtMentionItems={getCanvasAtMentionItems}
                        groupSameKind={completedOpsTitle.mixed}
                    />
                );
            })}

            {askChoiceOpen && agentPendingChoice ? (
                <div className={`sketch-chat-ask-card ${isDark ? 'sketch-chat-ask-card-dark' : ''}`}>
                    <ChatAgentQuickReplyBar
                        content=""
                        isDark={isDark}
                        placement="composer"
                        agentPendingChoice={agentPendingChoice}
                        onResolveChoice={onResolveAgentChoice}
                    />
                </div>
            ) : null}

            {showThinking ? (
                <div className="sketch-chat-agent-timeline-row is-running">
                    <span className="sketch-chat-agent-timeline-icon">
                        <ChatThinkingDotsIcon />
                    </span>
                    <div className="sketch-chat-agent-timeline-content">
                        <div className="sketch-chat-agent-timeline-title">
                            <span className="sketch-chat-agent-cursor-summary--live">
                                {agentStatusDetail ||
                                    (workspaceRoot ? tUi("正在阅读本地 Skill…") : tUi("理解任务意图与画布上下文…"))}
                            </span>
                            {liveElapsedText ? (
                                <span className="sketch-chat-agent-timeline-elapsed" aria-hidden>
                                    {' '}
                                    · {liveElapsedText}
                                </span>
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );

    return (
        <div className={`sketch-chat-agent-cursor ${isDark ? 'sketch-chat-agent-cursor-dark' : ''}`}>
            <button
                type="button"
                className="sketch-chat-agent-cursor-master"
                onClick={toggleMasterFold}
                aria-expanded={!masterFolded}
                title={masterFolded ? tUi("点击展开分析") : tUi("点击收起分析")}
            >
                <span className="sketch-chat-agent-cursor-master-label">
                    <span className={summaryIsLive ? 'sketch-chat-agent-cursor-summary--live' : undefined}>
                        {streamSummary}
                    </span>
                </span>
                {liveElapsedText ? (
                    <span className="sketch-chat-agent-cursor-duration" aria-hidden>
                        · {liveElapsedText}
                    </span>
                ) : null}
                <ChevronRight
                    size={16}
                    strokeWidth={1.8}
                    className={`sketch-chat-agent-cursor-chevron ${masterFolded ? '' : 'is-expanded'}`}
                    aria-hidden
                />
            </button>
            {!masterFolded ? (
                <div className="sketch-chat-agent-cursor-body" onClick={handleStreamClick}>
                    {streamBody}
                </div>
            ) : null}
        </div>
    );
}
