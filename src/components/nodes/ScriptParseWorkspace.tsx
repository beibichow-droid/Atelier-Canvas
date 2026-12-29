import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MoreHorizontal, Plus, Trash2, Upload, X } from 'lucide-react';
import type {
    ScriptParseAssetItem,
    ScriptParseAssetRole,
    ScriptParseConstraints,
    ScriptParsePromptMode,
    ScriptParseResult,
    ScriptParseShotRow,
    ScriptParseStage,
} from '../../utils/scriptParse';
import {
    applyScriptParseGlobalStyle,
    assetRoleLabel,
    buildAssetSheetPrompt,
    emptyAsset,
    emptyShotRow,
    listScriptParseAssets,
    SCRIPT_PARSE_GLOBAL_STYLE_PRESET,
    scriptParseAssetTotal,
    scriptParseMissingArtCounts,
    scriptParsePromptDoneCount,
    scriptParseReadyCount,
    SCRIPT_PARSE_STAGES,
    splitAtMentionSpans,
    splitScriptSceneHighlights,
} from '../../utils/scriptParse';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ScriptParseWorkspaceProps {
    open: boolean;
    isDark: boolean;
    isGenerating: boolean;
    result: ScriptParseResult;
    stage: ScriptParseStage;
    assetGridCount: number;
    onClose: () => void;
    onStage: (stage: ScriptParseStage) => void;
    onResult: (next: ScriptParseResult) => void;
    onCompose: (mode: ScriptParsePromptMode, shotNo?: number) => void;
    onCreateAssets: (assetKey?: string) => void;
    onJumpToNode?: (nodeId: string) => void;
    canvasImages?: Array<{ id: string; name: string; url: string }>;
    generatingAssetKeys?: string[];
    composeModelBar?: React.ReactNode;
    constraints?: ScriptParseConstraints;
    onToast?: (message: string, kind: 'success' | 'error') => void;
    onBackdropClose?: () => void;
}

const COLS = ['镜号', '时长', '画面描述', '景别', '光影/氛围', '对白·旁白', '音效', '运镜', '最终提示词', '操作'] as const;
const ASSET_GROUPS = [
    ['characters', '角色', 'character'],
    ['scenes', '场景', 'scene'],
    ['props', '道具', 'prop'],
] as const;

function ConstrainedText({ text, result }: { text: string; result: ScriptParseResult }) {
    useUiLanguage();
    const spans = splitScriptSceneHighlights(text, result);
    return (
        <>
            {spans.map((span, i) =>
                span.kind === 'text' ? (
                    <span key={i}>{span.text}</span>
                ) : (
                    <span key={i} className="text-[#5ec8e8]">
                        {span.text}
                    </span>
                ),
            )}
        </>
    );
}

function MentionText({
    value,
    result,
    placeholder,
    onChange,
    onMention,
}: {
    value: string;
    result: ScriptParseResult;
    placeholder?: string;
    onChange: (value: string) => void;
    onMention?: (item: ScriptParseAssetItem) => void;
}) {
    useUiLanguage();
    const [editing, setEditing] = useState(false);
    const assets = useMemo(() => listScriptParseAssets(result), [result]);
    const spans = splitAtMentionSpans(value, result);
    if (editing) {
        return (
            <textarea
                autoFocus
                value={value}
                rows={8}
                onChange={(e) => onChange(e.target.value)}
                onBlur={() => setEditing(false)}
                onMouseDown={(e) => e.stopPropagation()}
                className="w-full min-h-[140px] px-2 py-1.5 rounded-md border border-white/10 bg-transparent outline-none text-[12px] leading-5 resize-none custom-scrollbar"
            />
        );
    }
    return (
        <div
            className="w-full min-h-[140px] px-2 py-1.5 rounded-md border border-white/10 text-left text-[12px] leading-6 whitespace-pre-wrap cursor-text"
            onClick={() => setEditing(true)}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {value ? (
                spans.map((span, i) => {
                    if (span.kind !== 'mention') return <span key={i}>{span.text}</span>;
                    const asset = assets.find((item) => item.name === span.name);
                    return (
                        <span
                            key={i}
                            className="text-[#5ec8e8] bg-[#5ec8e8]/10 rounded px-0.5 cursor-pointer"
                            onClick={(e) => {
                                e.stopPropagation();
                                if (asset) onMention?.(asset);
                            }}
                        >
                            {span.text}
                        </span>
                    );
                })
            ) : (
                <span className="text-zinc-500">{placeholder || tUi("点击编辑")}</span>
            )}
        </div>
    );
}

function CellInput({
    value,
    onChange,
    multiline,
    placeholder,
    className,
}: {
    value: string;
    onChange: (value: string) => void;
    multiline?: boolean;
    placeholder?: string;
    className?: string;
}) {
    useUiLanguage();
    const cls = `w-full bg-transparent outline-none text-[12px] leading-5 ${className || ''}`;
    if (multiline) {
        return (
            <textarea
                value={value}
                placeholder={placeholder}
                rows={3}
                onChange={(e) => onChange(e.target.value)}
                onMouseDown={(e) => e.stopPropagation()}
                className={`${cls} resize-none min-h-[56px] custom-scrollbar`}
            />
        );
    }
    return (
        <input
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            className={cls}
        />
    );
}

function GlobalStyleBar({
    result,
    onResult,
}: {
    result: ScriptParseResult;
    onResult: (next: ScriptParseResult) => void;
}) {
    useUiLanguage();
    return (
        <div className="flex items-start gap-2 px-5 pt-4 pb-1">
            <span className="shrink-0 mt-[1px] h-5 px-2 rounded bg-[#3b82f6] text-white text-[11px] leading-5">{tUi("全局风格")}</span>
            <textarea
                value={result.globalStyle}
                rows={2}
                placeholder={tUi(SCRIPT_PARSE_GLOBAL_STYLE_PRESET)}
                onChange={(e) => onResult(applyScriptParseGlobalStyle(result, e.target.value))}
                onMouseDown={(e) => e.stopPropagation()}
                className="flex-1 min-h-[40px] bg-transparent outline-none resize-none text-[13px] leading-5 custom-scrollbar"
            />
        </div>
    );
}

function promptCellLabel(row: ScriptParseShotRow): string {
    if (row.prompt.status === 'done' && row.prompt.imagePrompt) return '查看提示词';
    if (row.prompt.status === 'stale') return '需重新合成';
    return '待生成提示词';
}

export const ScriptParseWorkspace: React.FC<ScriptParseWorkspaceProps> = ({
    open,
    isDark,
    isGenerating,
    result,
    stage,
    assetGridCount,
    onClose,
    onStage,
    onResult,
    onCompose,
    onCreateAssets,
    onJumpToNode,
    canvasImages = [],
    generatingAssetKeys = [],
    composeModelBar,
    constraints,
    onToast,
    onBackdropClose,
}) => {
    useUiLanguage();
    const [editingScene, setEditingScene] = useState<number | null>(null);
    const [editingDialogue, setEditingDialogue] = useState<number | null>(null);
    const [promptShot, setPromptShot] = useState<number | null>(null);
    const [assetKey, setAssetKey] = useState<string | null>(null);
    const [assetMenu, setAssetMenu] = useState<{ key: string; x: number; y: number } | null>(null);
    const [canvasPickKey, setCanvasPickKey] = useState<string | null>(null);
    const readyCount = scriptParseReadyCount(result);
    const promptDone = scriptParsePromptDoneCount(result);
    const assetTotal = scriptParseAssetTotal(result);
    const assetReady = Math.min(assetGridCount, assetTotal);
    const missing = scriptParseMissingArtCounts(result);
    const missingTotal = missing.characters + missing.scenes + missing.props;
    const promptRow = promptShot != null ? result.rows.find((row) => row.shotNo === promptShot) : null;
    const editingAsset = assetKey ? listScriptParseAssets(result).find((item) => item.key === assetKey) : null;
    const viewStage = isGenerating ? 'prompts' : stage;
    const showAssets = viewStage === 'assets';

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (promptShot != null) setPromptShot(null);
            else if (canvasPickKey) setCanvasPickKey(null);
            else if (assetMenu) setAssetMenu(null);
            else if (assetKey) setAssetKey(null);
            else onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose, promptShot, assetKey, assetMenu, canvasPickKey]);

    useEffect(() => {
        if (!assetMenu) return;
        const close = (e: MouseEvent) => {
            const el = e.target as HTMLElement | null;
            if (el?.closest('[data-script-parse-asset-menu]')) return;
            if (el?.closest('[data-script-parse-asset-menu-btn]')) return;
            setAssetMenu(null);
        };
        window.addEventListener('mousedown', close, true);
        return () => window.removeEventListener('mousedown', close, true);
    }, [assetMenu]);

    const patchRow = useCallback(
        (index: number, patch: Partial<ScriptParseShotRow>) => {
            const rows = result.rows.map((row, i) => {
                if (i !== index) return row;
                const next = { ...row, ...patch };
                if (!patch.prompt) next.prompt = { ...row.prompt, status: row.prompt.status === 'done' ? 'stale' : row.prompt.status };
                return next;
            });
            onResult({ ...result, rows, shotCount: rows.length });
        },
        [onResult, result],
    );

    const moveShot = useCallback(
        (from: number, to: number) => {
            if (from === to || from < 0 || to < 0 || from >= result.rows.length || to >= result.rows.length) return;
            const rows = [...result.rows];
            const [row] = rows.splice(from, 1);
            rows.splice(to, 0, row);
            onResult({ ...result, rows: rows.map((item, i) => ({ ...item, shotNo: i + 1 })), shotCount: rows.length });
        },
        [onResult, result],
    );

    const patchAsset = useCallback(
        (key: string, patch: Partial<ScriptParseAssetItem>) => {
            const mapList = (items: ScriptParseAssetItem[]) =>
                items.map((item) => {
                    if (item.key !== key) return item;
                    const next = { ...item, ...patch };
                    if (patch.prompt === undefined && (patch.name || patch.desc || patch.outfit || patch.traits || patch.spec)) {
                        next.prompt = buildAssetSheetPrompt(next, result.globalStyle);
                    }
                    return next;
                });
            onResult({
                ...result,
                assets: {
                    characters: mapList(result.assets.characters),
                    scenes: mapList(result.assets.scenes),
                    props: mapList(result.assets.props),
                },
            });
        },
        [onResult, result],
    );

    const openAssetMenu = (key: string, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setAssetMenu((cur) => (cur?.key === key ? null : { key, x: e.clientX, y: e.clientY }));
    };

    const menuAsset = assetMenu ? listScriptParseAssets(result).find((item) => item.key === assetMenu.key) : null;

    const addAsset = (role: ScriptParseAssetRole) => {
        const bucket = role === 'character' ? 'characters' : role === 'scene' ? 'scenes' : 'props';
        const created = emptyAsset(role, result.assets[bucket].length, result.globalStyle, constraints);
        onResult({ ...result, assets: { ...result.assets, [bucket]: [...result.assets[bucket], created] } });
        setAssetKey(created.key);
    };

    const removeAsset = (key: string) => {
        onResult({
            ...result,
            assets: {
                characters: result.assets.characters.filter((item) => item.key !== key),
                scenes: result.assets.scenes.filter((item) => item.key !== key),
                props: result.assets.props.filter((item) => item.key !== key),
            },
        });
        if (assetKey === key) setAssetKey(null);
    };

    if (!open || typeof document === 'undefined') return null;

    const shell = isDark ? 'bg-[#141416] text-zinc-200' : 'bg-zinc-50 text-zinc-800';
    const line = isDark ? 'border-white/10' : 'border-zinc-200';
    const muted = isDark ? 'text-zinc-500' : 'text-zinc-400';
    const rowHover = isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-zinc-100';
    const headerBg = isDark ? 'bg-[#1a1a1c]' : 'bg-zinc-100';
    const btnGhost = `h-8 px-3 rounded-md text-[12px] border ${line} ${muted}`;
    const btnWhite = 'h-9 px-4 rounded-lg text-[13px] font-medium bg-white text-zinc-900 hover:bg-zinc-100';
    const stageIndex = SCRIPT_PARSE_STAGES.findIndex((item) => item.key === stage);

    return createPortal(
        <div
            className="fixed inset-0 z-[10040] flex flex-col bg-black/55 script-parse-workspace"
            onMouseDown={(e) => {
                e.stopPropagation();
                if (assetMenu) {
                    setAssetMenu(null);
                    return;
                }
                if (e.target === e.currentTarget) (onBackdropClose || onClose)();
            }}
            onPointerDown={(e) => e.stopPropagation()}
        >
            <div className={`m-5 flex-1 min-h-0 flex flex-col rounded-xl border overflow-hidden custom-scrollbar ${shell} ${line}`}>
                <div className={`flex items-center gap-6 px-5 py-3 border-b ${line}`}>
                    {SCRIPT_PARSE_STAGES.map((item, index) => {
                        const on = item.key === viewStage;
                        const done = index < stageIndex || (item.key === 'confirm' && readyCount > 0 && stage !== 'confirm');
                        const locked = item.key !== 'confirm' && readyCount === 0;
                        return (
                            <button
                                key={item.key}
                                type="button"
                                disabled={locked}
                                onClick={() => onStage(item.key)}
                                className="flex items-center gap-2 min-w-0"
                            >
                                <span
                                    className={`h-6 w-6 rounded-full border flex items-center justify-center text-[11px] ${
                                        on || done
                                            ? isDark
                                                ? 'bg-white text-zinc-900 border-white'
                                                : 'bg-zinc-900 text-white border-zinc-900'
                                            : line
                                    }`}
                                >
                                    {done && !on ? <Check size={12} /> : index + 1}
                                </span>
                                <span className="text-left">
                                    <span className={`block text-[13px] ${on ? '' : muted}`}>{tUi(item.label)}</span>
                                    <span className={`block text-[11px] ${muted}`}>
                                        {item.key === 'confirm'
                                            ? tUi("{0}个镜头已就绪", readyCount)
                                            : item.key === 'assets'
                                              ? tUi("{0}/{1} 已生成，还剩 {2} 个", assetReady, assetTotal || result.rows.length, Math.max(0, (assetTotal || result.rows.length) - assetReady))
                                              : tUi("{0}/{1} 已合成", promptDone, result.rows.length)}
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                    <div className={`ml-auto text-[11px] ${muted}`}>{stageIndex + 1}{tUi("/3 完成后可批量生成视频")}</div>
                    <button type="button" onClick={onClose} className={`h-8 w-8 rounded-md flex items-center justify-center ${muted}`}>
                        <X size={16} />
                    </button>
                </div>

                <div className="flex-1 min-h-0 flex overflow-hidden">
                    <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
                        <GlobalStyleBar result={result} onResult={onResult} />
                        {showAssets ? (
                            <div
                                className="p-5 flex flex-col gap-6"
                                onMouseDown={(e) => {
                                    const el = e.target as HTMLElement;
                                    if (el.closest('[data-asset-card]') || el.closest('textarea') || el.closest('input') || el.closest('button')) return;
                                    setAssetMenu(null);
                                    setAssetKey(null);
                                }}
                            >
                                {ASSET_GROUPS.map(([bucket, label, role]) => (
                                    <div key={bucket}>
                                        <div className={`text-[13px] mb-2 ${muted}`}>
                                            {label} {result.assets[bucket].length ? `(${result.assets[bucket].length})` : ''}
                                        </div>
                                        <div className="flex gap-3 overflow-x-auto py-2 custom-scrollbar">
                                            <button
                                                type="button"
                                                onClick={() => addAsset(role)}
                                                className={`w-[148px] shrink-0 rounded-xl border border-dashed min-h-[196px] flex flex-col items-center justify-center ${line} ${muted}`}
                                            >
                                                <Plus size={18} />
                                                <span className="mt-1 text-[12px]">{tUi("新增")}</span>
                                            </button>
                                            {result.assets[bucket].map((item) => {
                                                const generating = generatingAssetKeys.includes(item.key);
                                                return (
                                                    <div
                                                        key={item.key}
                                                        data-asset-card
                                                        className={`w-[148px] shrink-0 ${assetKey === item.key ? 'rounded-xl ring-2 ring-inset ring-[#4ea8ff]' : ''}`}
                                                        onContextMenu={(e) => openAssetMenu(item.key, e)}
                                                    >
                                                        <div
                                                            className={`relative w-full rounded-xl border overflow-hidden ${line} ${isDark ? 'bg-white/[0.04]' : 'bg-zinc-100'} ${item.imageUrl ? '' : 'min-h-[148px] flex items-center justify-center'}`}
                                                            onClick={() => setAssetKey(item.key)}
                                                        >
                                                            {item.imageUrl ? (
                                                                <img
                                                                    src={item.imageUrl}
                                                                    alt=""
                                                                    className="block w-full h-auto max-h-[220px] object-contain"
                                                                />
                                                            ) : (
                                                                <span className={`py-16 text-center text-[11px] ${muted}`}>
                                                                    {generating ? tUi("生成中…") : tUi("待创建")}
                                                                </span>
                                                            )}
                                                            <button
                                                                type="button"
                                                                data-script-parse-asset-menu-btn
                                                                className={`absolute top-1.5 right-1.5 h-6 w-6 rounded-md flex items-center justify-center ${isDark ? 'bg-black/50 text-zinc-200' : 'bg-white/80 text-zinc-600'}`}
                                                                onClick={(e) => openAssetMenu(item.key, e)}
                                                            >
                                                                <MoreHorizontal size={14} />
                                                            </button>
                                                        </div>
                                                        <div className="mt-1.5 text-[12px] font-medium truncate">{item.name}</div>
                                                        <div className={`text-[11px] leading-4 line-clamp-2 ${muted}`}>
                                                            {tUi("名称：")}{item.name}{item.desc ? `，${item.desc}` : ''}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <table className="w-full text-left border-collapse">
                                <thead className={`sticky top-0 z-10 ${headerBg}`}>
                                    <tr className={`text-[11px] ${muted}`}>
                                        {COLS.map((col) => (
                                            <th key={col} className={`font-normal px-3 py-2 border-b ${line} whitespace-nowrap`}>
                                                {col}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.rows.map((row, index) => (
                                        <tr
                                            key={`${row.shotNo}-${index}`}
                                            className={`align-top ${rowHover}`}
                                            onDragOver={(e) => {
                                                e.preventDefault();
                                                e.dataTransfer.dropEffect = 'move';
                                            }}
                                            onDrop={(e) => {
                                                e.preventDefault();
                                                const from = Number(e.dataTransfer.getData('text/plain'));
                                                if (Number.isFinite(from)) moveShot(from, index);
                                            }}
                                        >
                                            <td
                                                draggable
                                                title={tUi("按住拖动调整顺序")}
                                                onDragStart={(e) => {
                                                    e.dataTransfer.effectAllowed = 'move';
                                                    e.dataTransfer.setData('text/plain', String(index));
                                                }}
                                                className={`px-3 py-2 tabular-nums text-[12px] w-12 border-b cursor-grab active:cursor-grabbing ${line}`}
                                            >
                                                {row.shotNo}
                                            </td>
                                            <td className={`px-3 py-2 w-16 border-b ${line}`}>
                                                <CellInput
                                                    value={`${row.durationSec}`}
                                                    onChange={(value) => patchRow(index, { durationSec: Math.max(1, Number(value) || 8) })}
                                                />
                                                <span className={`text-[10px] ${muted}`}>s</span>
                                            </td>
                                            <td className={`px-3 py-2 min-w-[220px] border-b ${line}`}>
                                                {editingScene === index ? (
                                                    <CellInput
                                                        multiline
                                                        value={row.scene}
                                                        onChange={(value) => patchRow(index, { scene: value })}
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        className="text-left w-full text-[12px] leading-5"
                                                        onClick={() => setEditingScene(index)}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                    >
                                                        {row.scene ? <ConstrainedText text={row.scene} result={result} /> : <span className={muted}>{tUi("画面描述")}</span>}
                                                    </button>
                                                )}
                                            </td>
                                            <td className={`px-3 py-2 w-20 border-b ${line}`}>
                                                <CellInput value={row.shotSize} onChange={(value) => patchRow(index, { shotSize: value })} />
                                            </td>
                                            <td className={`px-3 py-2 min-w-[140px] border-b ${line}`}>
                                                <CellInput multiline value={row.lighting} onChange={(value) => patchRow(index, { lighting: value })} />
                                            </td>
                                            <td className={`px-3 py-2 min-w-[140px] border-b ${line}`}>
                                                {editingDialogue === index ? (
                                                    <CellInput
                                                        multiline
                                                        value={row.dialogue}
                                                        placeholder={tUi("点击编辑对白旁白")}
                                                        onChange={(value) => patchRow(index, { dialogue: value })}
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        className="text-left w-full text-[12px] leading-5"
                                                        onClick={() => setEditingDialogue(index)}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                    >
                                                        {row.dialogue ? (
                                                            <ConstrainedText text={row.dialogue} result={result} />
                                                        ) : (
                                                            <span className={muted}>{tUi("点击编辑对白旁白")}</span>
                                                        )}
                                                    </button>
                                                )}
                                            </td>
                                            <td className={`px-3 py-2 min-w-[120px] border-b ${line}`}>
                                                <CellInput multiline value={row.sfx} onChange={(value) => patchRow(index, { sfx: value })} />
                                            </td>
                                            <td className={`px-3 py-2 min-w-[120px] border-b ${line}`}>
                                                <CellInput multiline value={row.cameraMove} onChange={(value) => patchRow(index, { cameraMove: value })} />
                                            </td>
                                            <td className={`px-3 py-2 w-36 border-b ${line}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => setPromptShot(row.shotNo)}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                    className={`text-[12px] ${row.prompt.status === 'done' ? '' : muted}`}
                                                >
                                                    {promptCellLabel(row)}
                                                </button>
                                            </td>
                                            <td className={`px-3 py-2 w-12 border-b ${line}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const rows = result.rows.filter((_, i) => i !== index).map((item, i) => ({ ...item, shotNo: i + 1 }));
                                                        onResult({ ...result, rows, shotCount: rows.length });
                                                    }}
                                                    className={muted}
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {showAssets && editingAsset ? (
                        <aside className={`w-[360px] shrink-0 border-l overflow-auto custom-scrollbar ${line}`}>
                            <div className={`flex items-center justify-between px-4 py-3 border-b ${line}`}>
                                <div className="text-[14px]">{tUi("编辑")}{assetRoleLabel(editingAsset.role)}</div>
                                <button type="button" className={muted} onClick={() => setAssetKey(null)}>
                                    <X size={15} />
                                </button>
                            </div>
                            <div className="p-4 flex flex-col gap-3">
                                <button
                                    type="button"
                                    className={`relative w-full aspect-[16/10] rounded-lg border flex flex-col items-center justify-center overflow-hidden ${line} ${isDark ? 'bg-white/[0.04]' : 'bg-zinc-100'}`}
                                    onClick={() => setCanvasPickKey(editingAsset.key)}
                                >
                                    {editingAsset.imageUrl ? (
                                        <img src={editingAsset.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
                                    ) : (
                                        <>
                                            <Upload size={22} className={muted} />
                                            <span className={`mt-1 text-[12px] ${muted}`}>{tUi("生成或上传")}{assetRoleLabel(editingAsset.role)}{tUi("图")}</span>
                                        </>
                                    )}
                                </button>
                                <div className="text-[16px] font-medium leading-6">{editingAsset.name || tUi("未命名{0}", assetRoleLabel(editingAsset.role))}</div>
                                <label className="block">
                                    <div className={`text-[11px] mb-1 ${muted}`}>{assetRoleLabel(editingAsset.role)}{tUi("名称")}</div>
                                    <input
                                        value={editingAsset.name}
                                        onChange={(e) => patchAsset(editingAsset.key, { name: e.target.value })}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className={`h-9 w-full px-2 rounded-md border bg-transparent outline-none text-[13px] ${line}`}
                                    />
                                </label>
                                <label className="block">
                                    <div className={`text-[11px] mb-1 ${muted}`}>{tUi("描述")}</div>
                                    <textarea
                                        value={editingAsset.desc}
                                        rows={3}
                                        onChange={(e) => patchAsset(editingAsset.key, { desc: e.target.value })}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className={`w-full px-2 py-1.5 rounded-md border bg-transparent outline-none text-[12px] leading-5 resize-none custom-scrollbar ${line}`}
                                    />
                                </label>
                                {editingAsset.role === 'character' ? (
                                    <label className="block">
                                        <div className={`text-[11px] mb-1 ${muted}`}>{tUi("服装")}</div>
                                        <input
                                            value={editingAsset.outfit || ''}
                                            onChange={(e) => patchAsset(editingAsset.key, { outfit: e.target.value })}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            className={`h-9 w-full px-2 rounded-md border bg-transparent outline-none text-[13px] ${line}`}
                                        />
                                    </label>
                                ) : null}
                                <label className="block">
                                    <div className={`text-[11px] mb-1 ${muted}`}>{tUi("特征")}</div>
                                    <input
                                        value={editingAsset.traits || ''}
                                        onChange={(e) => patchAsset(editingAsset.key, { traits: e.target.value })}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className={`h-9 w-full px-2 rounded-md border bg-transparent outline-none text-[13px] ${line}`}
                                    />
                                </label>
                                <label className="block">
                                    <div className={`text-[11px] mb-1 ${muted}`}>{assetRoleLabel(editingAsset.role)}{tUi("描述")}</div>
                                    <textarea
                                        value={editingAsset.prompt || ''}
                                        rows={10}
                                        onChange={(e) => patchAsset(editingAsset.key, { prompt: e.target.value })}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className={`w-full px-2 py-1.5 rounded-md border bg-transparent outline-none text-[12px] leading-5 resize-none custom-scrollbar ${line} ${isDark ? 'bg-white/[0.03]' : 'bg-zinc-100'}`}
                                    />
                                </label>
                            </div>
                        </aside>
                    ) : null}
                </div>

                <div className={`flex items-center gap-2 px-5 py-3 border-t ${line}`}>
                    {showAssets ? (
                        <>
                            {missingTotal > 0 ? (
                                <div className="text-[12px] text-amber-400/90">
                                    {tUi("检测到有 ")}{missing.characters}{tUi(" 个人物、")}{missing.scenes}{tUi(" 个场景和 ")}{missing.props}{tUi(" 个道具没有设定图。可从画布选择或使用 AI 生成。")}</div>
                            ) : (
                                <div className={`text-[12px] ${muted}`}>{tUi("设定图已齐")}</div>
                            )}
                            <button type="button" onClick={() => onCreateAssets()} className={`${btnWhite} ml-auto`}>
                                {tUi("一键生成所有资产")}</button>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={() => {
                                const rows = [...result.rows, emptyShotRow(result.rows.length + 1)];
                                onResult({ ...result, rows, shotCount: rows.length });
                            }}
                            className={`${btnGhost} flex items-center gap-1`}
                        >
                            <Plus size={13} />
                            {tUi("添加镜头")}</button>
                    )}
                    {!showAssets ? (
                        <div className="ml-auto flex items-center gap-2">
                            {composeModelBar}
                            <button
                                type="button"
                                disabled={isGenerating}
                                title={tUi("由 AI 模型基于剧本 / 分镜 / 资产等信息生成结构化的完整提示词，效果更自然。")}
                                onClick={() => {
                                    onStage('prompts');
                                    onCompose('smart');
                                }}
                                className={btnWhite}
                            >
                                {isGenerating ? tUi("合成中…") : tUi("一键合成全部提示词")}
                            </button>
                        </div>
                    ) : null}
                </div>
            </div>

            {assetMenu && menuAsset
                ? createPortal(
                      <div
                          data-script-parse-asset-menu
                          className={`fixed z-[10050] min-w-[168px] rounded-lg border py-1 text-[12px] shadow-xl ${shell} ${line}`}
                          style={{ left: assetMenu.x, top: assetMenu.y }}
                          onMouseDown={(e) => e.stopPropagation()}
                      >
                          {(
                              [
                                  ['select', '选择图片'],
                                  ['generate', `AI 生${assetRoleLabel(menuAsset.role)}`],
                                  ['jump', '跳转至节点'],
                                  ['clear', '清除图片'],
                              ] as const
                          ).map(([id, label]) => (
                              <button
                                  key={id}
                                  type="button"
                                  className={`w-full px-3 py-1.5 text-left hover:bg-white/10 ${id === 'jump' && !menuAsset.nodeId ? 'opacity-40' : ''}`}
                                  onClick={() => {
                                      setAssetMenu(null);
                                      if (id === 'select') {
                                          setCanvasPickKey(menuAsset.key);
                                      } else if (id === 'generate') {
                                          onCreateAssets(menuAsset.key);
                                      } else if (id === 'jump') {
                                          if (!menuAsset.nodeId) onToast?.('资产未关联画布节点', 'error');
                                          else onJumpToNode?.(menuAsset.nodeId);
                                      } else if (id === 'clear') {
                                          patchAsset(menuAsset.key, { imageUrl: '', nodeId: undefined });
                                      }
                                  }}
                              >
                                  {label}
                              </button>
                          ))}
                          <div className={`my-1 border-t ${line}`} />
                          <button
                              type="button"
                              className="w-full px-3 py-1.5 text-left text-red-400 hover:bg-white/10"
                              onClick={() => {
                                  setAssetMenu(null);
                                  removeAsset(menuAsset.key);
                              }}
                          >
                              {tUi("删除")}</button>
                      </div>,
                      document.body,
                  )
                : null}

            {canvasPickKey
                ? createPortal(
                      <div
                          className="fixed inset-0 z-[10055] flex items-center justify-center bg-black/50"
                          onMouseDown={(e) => {
                              e.stopPropagation();
                              if (e.target === e.currentTarget) setCanvasPickKey(null);
                          }}
                      >
                          <div className={`w-[min(520px,92vw)] max-h-[76vh] overflow-auto rounded-xl border p-4 custom-scrollbar ${shell} ${line}`}>
                              <div className="flex items-center mb-3">
                                  <div className="text-[14px]">{tUi("从画布选择图片")}</div>
                                  <button type="button" className={`ml-auto ${muted}`} onClick={() => setCanvasPickKey(null)}>
                                      <X size={15} />
                                  </button>
                              </div>
                              {canvasImages.length ? (
                                  <div className="grid grid-cols-3 gap-2">
                                      {canvasImages.map((item) => (
                                          <button
                                              key={item.id}
                                              type="button"
                                              className={`rounded-lg border overflow-hidden text-left ${line}`}
                                              onClick={() => {
                                                  patchAsset(canvasPickKey, { imageUrl: item.url });
                                                  setCanvasPickKey(null);
                                              }}
                                          >
                                              <img src={item.url} alt="" className="w-full aspect-[16/10] object-cover" />
                                              <div className={`px-2 py-1 text-[11px] truncate ${muted}`}>{item.name}</div>
                                          </button>
                                      ))}
                                  </div>
                              ) : (
                                  <div className={`text-[12px] ${muted}`}>{tUi("画布上还没有可选用的图片节点")}</div>
                              )}
                          </div>
                      </div>,
                      document.body,
                  )
                : null}

            {promptRow ? (
                <div
                    className="absolute inset-0 z-20 flex items-center justify-center bg-black/50"
                    onMouseDown={(e) => {
                        e.stopPropagation();
                        if (e.target === e.currentTarget) setPromptShot(null);
                    }}
                >
                    <div className={`w-[min(820px,94vw)] max-h-[88vh] overflow-auto rounded-xl border p-4 custom-scrollbar ${shell} ${line}`}>
                        <div className="flex items-center mb-3">
                            <div className="text-[14px]">{tUi("第 ")}{promptRow.shotNo}{tUi(" 镜：最终提示词")}</div>
                            <button type="button" className={`ml-auto ${muted}`} onClick={() => setPromptShot(null)}>
                                <X size={15} />
                            </button>
                        </div>
                        {(
                            [
                                ['imagePrompt', '分镜提示词'],
                                ['videoMotionPrompt', '视频运动提示词'],
                            ] as const
                        ).map(([field, title]) => (
                                <div key={field} className="mb-4">
                                    <div className="flex items-center gap-2 mb-1.5">
                                        <div className="text-[12px]">{title}</div>
                                    </div>
                                    <MentionText
                                        value={promptRow.prompt[field]}
                                        result={result}
                                        placeholder={tUi("点击下方重新合成提示词后生成")}
                                        onMention={(item) => {
                                            setPromptShot(null);
                                            onStage('assets');
                                            setAssetKey(item.key);
                                        }}
                                        onChange={(value) => {
                                            const rows = result.rows.map((row) =>
                                                row.shotNo === promptRow.shotNo
                                                    ? { ...row, prompt: { ...row.prompt, [field]: value, status: value ? 'done' as const : row.prompt.status } }
                                                    : row,
                                            );
                                            onResult({ ...result, rows });
                                        }}
                                    />
                                </div>
                        ))}
                        <div className="flex items-center gap-3 mt-2 flex-wrap">
                            <button
                                type="button"
                                disabled={isGenerating}
                                onClick={() => onCompose('smart', promptRow.shotNo)}
                                className={`${btnWhite} ml-auto`}
                            >
                                {isGenerating ? tUi("合成中…") : promptRow.prompt.status === 'done' ? tUi("重新合成提示词") : tUi("合成提示词")}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        document.body,
    );
};
