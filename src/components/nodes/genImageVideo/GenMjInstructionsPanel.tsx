import React, { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronUp, RotateCcw, X } from 'lucide-react';
import type { CanvasNode } from '../../../types';
import { apiConfigManager } from '../../../config';
import {
    MJ_IMAGE_PROMPT_MAX,
    MJ_STYLE_REF_MAX,
    MJ_SUBJECT_REF_MAX,
} from '../../../config/api.constants';
import {
    isComflyMjHdVersion,
    readComflyMjUiParams,
    readMjKeyList,
    type MjRefSlotRole,
} from '../../../utils/mjRefSlots';
import {
    SOON_MJ_V9_BLEND_MAX_IMAGES,
    SOON_MJ_V9_GENERATE_MAX_IMAGES,
    SOON_MJ_V9_QUALITIES,
    isSoonStudioMjBaseUrl,
    resolveSoonMjV9Action,
    resolveSoonMjV9Quality,
} from '../../../utils/midjourneyV9Soon';
import {
    MjEnumDropdown,
    MjParamSlider,
    MjSegmentedControl,
    MjTogglePill,
    MjToggleRow,
    mjParamSliderCss,
} from './MjParamControlWidgets';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';

const subscribeApiConfig = (listener: () => void) => apiConfigManager.subscribe(listener);
const getGlobalBaseUrlSnapshot = () => apiConfigManager.getGlobalBaseUrl();


export type MjRefThumb = {
    /** 稳定 key：优先 assetId，否则 URL */
    key: string;
    url: string;
    thumbSrc?: string;
};

export type GenMjInstructionsPanelProps = {
    node: CanvasNode;
    isDark: boolean;
    /** 上游参考图（与顶部 strip 同源） */
    thumbs: MjRefThumb[];
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    /** 悬浮提示词面板：贴底铺满，与卡片下缘一体包裹 */
    edgeToEdge?: boolean;
    /** 显式覆盖是否处于 Soon 网关（未传时自动读取当前模型解析地址） */
    isSoonGateway?: boolean;
};

const DRAG_MIME = 'application/x-comfly-mj-ref-key';

function slotMax(role: MjRefSlotRole, imageMax = MJ_IMAGE_PROMPT_MAX): number {
    if (role === 'image') return imageMax;
    if (role === 'style') return MJ_STYLE_REF_MAX;
    return MJ_SUBJECT_REF_MAX;
}

export function MjV9Controls({ settings, onChange, isDark, layout = 'stacked', isSoonGateway = false }: {
    settings: Record<string, unknown>;
    onChange: (patch: Record<string, unknown>) => void;
    isDark: boolean;
    layout?: 'stacked' | 'compact';
    isSoonGateway?: boolean;
}) {
    const tiles = { off: tUi('关闭'), both: tUi('双向'), x: tUi('横向'), y: tUi('纵向') };
    const tileKey = (settings.mjTile as keyof typeof tiles) || 'off';
    const tile = tiles[tileKey] || tiles.off;
    const mode = (settings.mjV9Mode ?? settings.mjMode) === 'relax' ? 'relax' : 'fast';

    if (isSoonGateway) {
        const soonAction = resolveSoonMjV9Action(settings);
        const soonQuality = resolveSoonMjV9Quality(settings);
        const is4K = soonQuality === '4K';
        const isBlend = soonAction === 'blend';
        const qualityHelp = tUi('1K=4张~1K · 2K=4张~2K · 4K=1张~6K（不支持参考图与 --thinking）');

        if (layout === 'compact') {
            return (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-mj-v9-controls="true" data-soon-mj-v9="true">
                    <MjSegmentedControl
                        label={tUi('模式')}
                        help={tUi('常规生图 / 多图融图（2–5张）')}
                        isDark={isDark}
                        value={soonAction}
                        options={[
                            { value: 'generate', label: tUi('生图') },
                            { value: 'blend', label: tUi('融图') },
                        ]}
                        onChange={(v) => onChange({ mjV9Action: v })}
                    />
                    {!isBlend ? (
                        <>
                            <MjSegmentedControl
                                label={tUi('画质')}
                                help={qualityHelp}
                                isDark={isDark}
                                value={soonQuality}
                                options={SOON_MJ_V9_QUALITIES.map((q) => ({ value: q, label: q }))}
                                onChange={(v) => onChange({ mjV9Quality: v })}
                            />
                            <div
                                className={`hidden sm:block h-4 w-px shrink-0 ${
                                    isDark ? 'bg-white/[0.1]' : 'bg-black/[0.1]'
                                }`}
                                aria-hidden
                            />
                            <div className="flex flex-wrap items-center gap-1.5">
                                <MjTogglePill
                                    label={tUi('思考模式')}
                                    help={is4K ? tUi('4K 模式不支持 --thinking') : '--thinking'}
                                    isDark={isDark}
                                    disabled={is4K}
                                    checked={!is4K && Boolean(settings.mjThinking)}
                                    onChange={(v) => onChange({ mjThinking: v })}
                                />
                                <MjTogglePill
                                    label={tUi('原始模式')}
                                    help="--raw"
                                    isDark={isDark}
                                    checked={Boolean(settings.mjV9Raw ?? settings.mjRaw)}
                                    onChange={(v) => onChange({ mjV9Raw: v })}
                                />
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:ml-auto">
                                <MjEnumDropdown
                                    compact
                                    label={tUi('无缝平铺')}
                                    help="--tile / --tile x / --tile y"
                                    isDark={isDark}
                                    value={tile}
                                    modified={tileKey !== 'off'}
                                    options={Object.values(tiles)}
                                    onChange={(v) =>
                                        onChange({
                                            mjTile: Object.entries(tiles).find(([, label]) => label === v)?.[0],
                                        })
                                    }
                                />
                            </div>
                        </>
                    ) : (
                        <span className={`text-[11px] ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                            {tUi('需 2–5 张公网/图床图片，比例支持 1:1 / 3:2 / 2:3，无需提示词')}
                        </span>
                    )}
                </div>
            );
        }

        return (
            <>
                <MjEnumDropdown
                    label={tUi('模式')}
                    help={tUi('常规生图 / 多图融图（2–5张）')}
                    isDark={isDark}
                    value={isBlend ? tUi('融图') : tUi('生图')}
                    options={[tUi('生图'), tUi('融图')]}
                    onChange={(v) => onChange({ mjV9Action: v === tUi('融图') ? 'blend' : 'generate' })}
                />
                {!isBlend && (
                    <>
                        <MjEnumDropdown
                            label={tUi('画质')}
                            help={qualityHelp}
                            isDark={isDark}
                            value={soonQuality}
                            options={[...SOON_MJ_V9_QUALITIES]}
                            onChange={(v) => onChange({ mjV9Quality: String(v) })}
                        />
                        <MjToggleRow
                            label={tUi('思考模式')}
                            help={is4K ? tUi('4K 模式不支持 --thinking') : '--thinking'}
                            isDark={isDark}
                            disabled={is4K}
                            checked={!is4K && Boolean(settings.mjThinking)}
                            onChange={(v) => onChange({ mjThinking: v })}
                        />
                        <MjToggleRow
                            label={tUi('原始模式')}
                            help="--raw"
                            isDark={isDark}
                            checked={Boolean(settings.mjV9Raw ?? settings.mjRaw)}
                            onChange={(v) => onChange({ mjV9Raw: v })}
                        />
                        <MjEnumDropdown
                            label={tUi('无缝平铺')}
                            help="--tile / --tile x / --tile y"
                            isDark={isDark}
                            value={tile}
                            options={Object.values(tiles)}
                            onChange={(v) => onChange({ mjTile: Object.entries(tiles).find(([, label]) => label === v)?.[0] })}
                        />
                    </>
                )}
            </>
        );
    }

    if (layout === 'compact') {
        return (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-mj-v9-controls="true">
                <div className="flex flex-wrap items-center gap-1.5">
                    <MjTogglePill
                        label={tUi('思考模式')}
                        help="--thinking"
                        isDark={isDark}
                        checked={Boolean(settings.mjThinking)}
                        onChange={(v) => onChange({ mjThinking: v })}
                    />
                    <MjTogglePill
                        label={tUi('原生高清')}
                        help="--hd"
                        isDark={isDark}
                        checked={Boolean(settings.mjV9Hd ?? settings.mjHd)}
                        onChange={(v) => onChange({ mjV9Hd: v })}
                    />
                    <MjTogglePill
                        label={tUi('原始模式')}
                        help="--raw"
                        isDark={isDark}
                        checked={Boolean(settings.mjV9Raw ?? settings.mjRaw)}
                        onChange={(v) => onChange({ mjV9Raw: v })}
                    />
                </div>
                <div
                    className={`hidden sm:block h-4 w-px shrink-0 ${
                        isDark ? 'bg-white/[0.1]' : 'bg-black/[0.1]'
                    }`}
                    aria-hidden
                />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:ml-auto">
                    <MjEnumDropdown
                        compact
                        label={tUi('无缝平铺')}
                        help="--tile / --tile x / --tile y"
                        isDark={isDark}
                        value={tile}
                        modified={tileKey !== 'off'}
                        options={Object.values(tiles)}
                        onChange={(v) =>
                            onChange({
                                mjTile: Object.entries(tiles).find(([, label]) => label === v)?.[0],
                            })
                        }
                    />
                    <MjSegmentedControl
                        label={tUi('生成速度')}
                        help="Fast / Relax"
                        isDark={isDark}
                        value={mode}
                        options={[
                            { value: 'fast', label: 'Fast' },
                            { value: 'relax', label: 'Relax' },
                        ]}
                        onChange={(v) => onChange({ mjV9Mode: v })}
                    />
                </div>
            </div>
        );
    }

    return (
        <>
            <MjToggleRow label={tUi('思考模式')} help="--thinking" isDark={isDark}
                checked={Boolean(settings.mjThinking)} onChange={v => onChange({ mjThinking: v })} />
            <MjToggleRow label={tUi('原生高清')} help="--hd" isDark={isDark}
                checked={Boolean(settings.mjV9Hd ?? settings.mjHd)} onChange={v => onChange({ mjV9Hd: v })} />
            <MjToggleRow label={tUi('原始模式')} help="--raw" isDark={isDark}
                checked={Boolean(settings.mjV9Raw ?? settings.mjRaw)} onChange={v => onChange({ mjV9Raw: v })} />
            <MjEnumDropdown label={tUi('无缝平铺')} help="--tile / --tile x / --tile y" isDark={isDark}
                value={tile} options={Object.values(tiles)}
                onChange={v => onChange({ mjTile: Object.entries(tiles).find(([, label]) => label === v)?.[0] })} />
            <MjEnumDropdown label={tUi('生成速度')} help="Fast / Relax" isDark={isDark}
                value={mode === 'relax' ? 'Relax' : 'Fast'}
                options={['Fast', 'Relax']} onChange={v => onChange({ mjV9Mode: String(v).toLowerCase() })} />
        </>
    );
}

export function GenMjInstructionsPanel({
    node,
    isDark,
    thumbs,
    updateNode,
    edgeToEdge = false,
    isSoonGateway: isSoonGatewayProp,
}: GenMjInstructionsPanelProps) {
    useUiLanguage();
    const globalBaseUrl = useSyncExternalStore(subscribeApiConfig, getGlobalBaseUrlSnapshot, getGlobalBaseUrlSnapshot);
    const st = (node.settings || {}) as Record<string, unknown>;
    const modelId = String(st.model || 'mj-v6');
    const isSoonGateway = isSoonGatewayProp ?? isSoonStudioMjBaseUrl(
        apiConfigManager.getResolvedModelBaseUrl(modelId) || globalBaseUrl,
    );
    const isV9 = st.mjVersion === '--v 9';
    const isSoonV9 = isV9 && isSoonGateway;
    const soonV9Action = isSoonV9 ? resolveSoonMjV9Action(st) : 'generate';
    const soonV9Quality = isSoonV9 ? resolveSoonMjV9Quality(st) : '1K';
    const isSoonV9Blend = isSoonV9 && soonV9Action === 'blend';
    const isSoonV94K = isSoonV9 && !isSoonV9Blend && soonV9Quality === '4K';
    const imageSlotLimit = isSoonV9
        ? (isSoonV9Blend ? SOON_MJ_V9_BLEND_MAX_IMAGES : SOON_MJ_V9_GENERATE_MAX_IMAGES)
        : MJ_IMAGE_PROMPT_MAX;
    const imageKeys = useMemo(
        () => readMjKeyList(st.mjImageKeys, imageSlotLimit),
        [st.mjImageKeys, imageSlotLimit],
    );
    const styleKeys = useMemo(
        () => readMjKeyList(st.mjStyleKeys, MJ_STYLE_REF_MAX),
        [st.mjStyleKeys],
    );
    const subjectKey = String(st.mjSubjectKey || '').trim();
    const uiParams = readComflyMjUiParams(st);
    const showHd = isComflyMjHdVersion(String(st.mjVersion || ''));
    const v9Iw = (() => {
        const n = Number(st.mjV9Iw ?? st.mjIw ?? 1);
        return Number.isFinite(n) ? n : 1;
    })();
    const v9Tile = String(st.mjTile || 'off');
    const v9Mode = (st.mjV9Mode ?? st.mjMode) === 'relax' ? 'relax' : 'fast';

    const hasModifiedParams = isSoonV9
        ? soonV9Action !== 'generate' ||
          soonV9Quality !== '1K' ||
          Boolean(st.mjThinking) ||
          Boolean(st.mjV9Raw ?? st.mjRaw) ||
          v9Tile !== 'off' ||
          uiParams.stylize !== 100 ||
          uiParams.weird !== 0 ||
          uiParams.chaos !== 0 ||
          uiParams.sw !== 100 ||
          Math.abs(v9Iw - 1) > 1e-6
        : isV9
        ? Boolean(st.mjThinking) ||
          Boolean(st.mjV9Hd ?? st.mjHd) ||
          Boolean(st.mjV9Raw ?? st.mjRaw) ||
          v9Tile !== 'off' ||
          v9Mode !== 'fast' ||
          uiParams.stylize !== 100 ||
          uiParams.weird !== 0 ||
          uiParams.chaos !== 0 ||
          uiParams.sw !== 100 ||
          Math.abs(v9Iw - 1) > 1e-6
        : uiParams.quality !== '1' ||
          uiParams.stylize !== 100 ||
          uiParams.weird !== 0 ||
          uiParams.chaos !== 0 ||
          uiParams.raw ||
          uiParams.sw !== 100 ||
          uiParams.sv !== 4 ||
          Math.abs(uiParams.iw - 1) > 1e-6 ||
          uiParams.ow !== 100 ||
          (showHd && uiParams.hd);

    const thumbByKey = useMemo(() => {
        const m = new Map<string, MjRefThumb>();
        for (const t of thumbs) m.set(t.key, t);
        return m;
    }, [thumbs]);

    const availablePool = useMemo(() => {
        const used = new Set([...imageKeys, ...(isSoonV9Blend ? [] : styleKeys), isV9 ? '' : subjectKey].filter(Boolean));
        return thumbs.filter((t) => !used.has(t.key));
    }, [thumbs, imageKeys, styleKeys, subjectKey, isV9, isSoonV9Blend]);

    const patchSettings = useCallback(
        (patch: Record<string, unknown>) => {
            updateNode(node.id, {
                settings: {
                    ...(node.settings || {}),
                    ...patch,
                },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const handleResetParams = useCallback(() => {
        if (isSoonV9) {
            patchSettings({
                mjV9Action: undefined,
                mjV9Quality: undefined,
                mjThinking: undefined,
                mjV9Hd: st.mjHd ? false : undefined,
                mjV9Raw: st.mjRaw ? false : undefined,
                mjTile: undefined,
                mjStylize: undefined,
                mjWeird: undefined,
                mjChaos: undefined,
                mjSw: undefined,
                mjV9Iw: st.mjIw != null && Number(st.mjIw) !== 1 ? 1 : undefined,
            });
        } else if (isV9) {
            patchSettings({
                mjThinking: undefined,
                mjV9Hd: st.mjHd ? false : undefined,
                mjV9Raw: st.mjRaw ? false : undefined,
                mjTile: undefined,
                mjV9Mode: st.mjMode === 'relax' ? 'fast' : undefined,
                mjStylize: undefined,
                mjWeird: undefined,
                mjChaos: undefined,
                mjSw: undefined,
                mjV9Iw: st.mjIw != null && Number(st.mjIw) !== 1 ? 1 : undefined,
            });
        } else {
            patchSettings({
                mjQuality: undefined,
                mjStylize: undefined,
                mjWeird: undefined,
                mjChaos: undefined,
                mjRaw: undefined,
                mjSw: undefined,
                mjSv: undefined,
                mjIw: undefined,
                mjOw: undefined,
                mjHd: undefined,
            });
        }
    }, [isSoonV9, isV9, patchSettings, st.mjHd, st.mjIw, st.mjMode, st.mjRaw]);

    const removeKeyFromAll = useCallback((key: string) => {
        const k = String(key || '').trim();
        if (!k) return { imageKeys, styleKeys, subjectKey };
        return {
            imageKeys: imageKeys.filter((x) => x !== k),
            styleKeys: styleKeys.filter((x) => x !== k),
            subjectKey: subjectKey === k ? '' : subjectKey,
        };
    }, [imageKeys, styleKeys, subjectKey]);

    const assignSlot = useCallback(
        (role: MjRefSlotRole, key: string) => {
            const k = String(key || '').trim();
            if (!k) return;
            const next = removeKeyFromAll(k);
            if (role === 'image') {
                if (next.imageKeys.length >= imageSlotLimit && !imageKeys.includes(k)) return;
                if (!next.imageKeys.includes(k)) next.imageKeys = [...next.imageKeys, k].slice(0, imageSlotLimit);
            } else if (role === 'style') {
                if (next.styleKeys.length >= MJ_STYLE_REF_MAX && !styleKeys.includes(k)) return;
                if (!next.styleKeys.includes(k)) next.styleKeys = [...next.styleKeys, k].slice(0, MJ_STYLE_REF_MAX);
            } else {
                next.subjectKey = k;
            }
            patchSettings({
                mjImageKeys: next.imageKeys.length ? next.imageKeys : undefined,
                mjStyleKeys: next.styleKeys.length ? next.styleKeys : undefined,
                mjSubjectKey: next.subjectKey || undefined,
            });
        },
        [removeKeyFromAll, imageKeys, styleKeys, patchSettings, imageSlotLimit],
    );

    const clearSlotKey = useCallback(
        (role: MjRefSlotRole, key: string) => {
            const k = String(key || '').trim();
            if (role === 'image') {
                const next = imageKeys.filter((x) => x !== k);
                patchSettings({ mjImageKeys: next.length ? next : undefined });
            } else if (role === 'style') {
                const next = styleKeys.filter((x) => x !== k);
                patchSettings({ mjStyleKeys: next.length ? next : undefined });
            } else {
                patchSettings({ mjSubjectKey: undefined });
            }
        },
        [imageKeys, styleKeys, patchSettings],
    );

    const [dragOverRole, setDragOverRole] = useState<MjRefSlotRole | 'pool' | null>(null);

    const onDragStartKey = (e: React.DragEvent, key: string) => {
        e.stopPropagation();
        e.dataTransfer.setData(DRAG_MIME, key);
        e.dataTransfer.setData('text/plain', key);
        e.dataTransfer.effectAllowed = 'move';
    };

    const keysForRole = (role: MjRefSlotRole): string[] => {
        if (role === 'image') return imageKeys;
        if (role === 'style') return styleKeys;
        return subjectKey ? [subjectKey] : [];
    };

    const onDropToRole = (e: React.DragEvent, role: MjRefSlotRole) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOverRole(null);
        const key = e.dataTransfer.getData(DRAG_MIME) || e.dataTransfer.getData('text/plain');
        if (!key) return;
        const current = keysForRole(role);
        const max = slotMax(role, imageSlotLimit);
        if (current.length >= max && !current.includes(key)) return;
        assignSlot(role, key);
    };

    const onDropToPool = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOverRole(null);
        const key = e.dataTransfer.getData(DRAG_MIME) || e.dataTransfer.getData('text/plain');
        if (!key) return;
        const next = removeKeyFromAll(key);
        patchSettings({
            mjImageKeys: next.imageKeys.length ? next.imageKeys : undefined,
            mjStyleKeys: next.styleKeys.length ? next.styleKeys : undefined,
            mjSubjectKey: next.subjectKey || undefined,
        });
    };

    const renderSlotThumb = (role: MjRefSlotRole, key: string) => {
        const thumb = thumbByKey.get(key);
        if (!thumb) {
            return (
                <div
                    key={key}
                    className={`relative h-8 w-8 rounded-md flex items-center justify-center text-[9px] shrink-0 ${
                        isDark ? 'bg-white/[0.06] text-white/45' : 'bg-black/[0.05] text-zinc-400'
                    }`}
                >
                    {tUi('失效')}
                    <button
                        type="button"
                        className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-black"
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                            e.stopPropagation();
                            clearSlotKey(role, key);
                        }}
                    >
                        <X size={9} />
                    </button>
                </div>
            );
        }
        return (
            <div
                key={key}
                draggable
                onDragStart={(e) => onDragStartKey(e, key)}
                className="relative h-8 w-8 rounded-md overflow-hidden shrink-0 cursor-grab active:cursor-grabbing ring-1 ring-white/10"
                title={tUi('拖拽移动到其他分类')}
            >
                <img
                    src={thumb.thumbSrc || thumb.url}
                    alt=""
                    className="h-full w-full object-cover pointer-events-none"
                    draggable={false}
                />
                <button
                    type="button"
                    className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.stopPropagation();
                        clearSlotKey(role, key);
                    }}
                    title={tUi('移出分类（不断开连线）')}
                >
                    <X size={9} />
                </button>
            </div>
        );
    };

    const renderRoleSlot = (role: MjRefSlotRole, label: string, disabledNote?: string) => {
        const keys = keysForRole(role);
        const max = slotMax(role, imageSlotLimit);
        const isFull = keys.length >= max;
        const isOver = dragOverRole === role;
        return (
            <div
                className={`inline-flex items-center gap-2 min-w-0 rounded-lg px-2 py-1 border border-dashed transition-colors ${
                    disabledNote ? 'opacity-50' : ''
                } ${
                    isOver
                        ? isDark
                            ? 'border-white/45 bg-white/[0.08]'
                            : 'border-zinc-500/60 bg-black/[0.05]'
                        : isDark
                          ? 'border-white/[0.1] bg-white/[0.025]'
                          : 'border-black/[0.1] bg-black/[0.02]'
                }`}
                onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = isFull ? 'none' : 'move';
                    setDragOverRole(role);
                }}
                onDragLeave={() => setDragOverRole((r) => (r === role ? null : r))}
                onDrop={(e) => onDropToRole(e, role)}
            >
                <div className="flex items-baseline gap-1 shrink-0 text-[11px] leading-none">
                    <span className={isDark ? 'text-white/80' : 'text-zinc-700'}>{tUi(label)}</span>
                    <span
                        className={`tabular-nums text-[10px] ${
                            keys.length > 0
                                ? isDark
                                    ? 'text-white/85 font-medium'
                                    : 'text-zinc-900 font-medium'
                                : isDark
                                  ? 'text-white/35'
                                  : 'text-zinc-400'
                        }`}
                    >
                        {keys.length}/{max}
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-1 min-h-[26px]">
                    {keys.length > 0 ? (
                        keys.map((k) => renderSlotThumb(role, k))
                    ) : (
                        <span
                            className={`inline-flex items-center justify-center h-[26px] px-2 rounded-md text-[10px] ${
                                isDark ? 'bg-white/[0.04] text-white/35' : 'bg-black/[0.04] text-zinc-400'
                            }`}
                        >
                            {tUi(disabledNote || '拖入')}
                        </span>
                    )}
                </div>
            </div>
        );
    };

    const hairlineClass = isDark ? 'bg-white/[0.07]' : 'bg-black/[0.07]';

    return (
        <div
            className={`mj-advanced-panel shrink-0 mt-1.5 px-3 pt-2.5 pb-2.5 flex flex-col gap-2.5 relative max-h-[min(46vh,360px)] overflow-y-auto overflow-x-hidden overscroll-contain rh-scroll-minimal custom-scrollbar border-t ${
                edgeToEdge ? '-mx-3 -mb-2 rounded-b-2xl' : 'rounded-b-xl'
            } ${
                isDark
                    ? 'bg-white/[0.025] border-white/[0.07] text-white'
                    : 'bg-black/[0.02] border-black/[0.07] text-gray-900'
            }`}
            data-mj-instructions="true"
            data-mj-advanced="true"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => {
                const el = e.currentTarget;
                if (el.scrollHeight > el.clientHeight + 1) e.stopPropagation();
            }}
        >
            <style>{mjParamSliderCss(isDark)}</style>

            {/* 第 1 行：参考图分类槽 + 复位 / 收起 */}
            <div
                className={`flex flex-wrap items-center gap-2 ${
                    dragOverRole === 'pool'
                        ? isDark
                            ? 'rounded-lg bg-white/[0.03]'
                            : 'rounded-lg bg-black/[0.03]'
                        : ''
                }`}
                onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverRole('pool');
                }}
                onDragLeave={() => setDragOverRole((r) => (r === 'pool' ? null : r))}
                onDrop={onDropToPool}
            >
                <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1" data-mj-ref-slots="true">
                    {renderRoleSlot(
                        'image',
                        isSoonV9Blend ? '融图素材' : '图片提示词',
                        isSoonV94K ? '4K 不支持' : undefined,
                    )}
                    {!isSoonV9Blend && renderRoleSlot('style', '风格', isSoonV94K ? '4K 不支持' : undefined)}
                    {!isV9 && renderRoleSlot('subject', '主体')}
                </div>
                <div className="flex items-center gap-1 shrink-0 ml-auto">
                    <button
                        type="button"
                        disabled={!hasModifiedParams}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                            e.stopPropagation();
                            handleResetParams();
                        }}
                        title={tUi('恢复默认参数')}
                        className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] transition-colors ${
                            hasModifiedParams
                                ? isDark
                                    ? 'text-white/75 hover:text-white hover:bg-white/[0.08]'
                                    : 'text-zinc-700 hover:text-zinc-900 hover:bg-black/[0.06]'
                                : isDark
                                  ? 'text-white/25 cursor-default'
                                  : 'text-zinc-300 cursor-default'
                        }`}
                    >
                        <RotateCcw size={11} />
                        <span>{tUi('重置')}</span>
                    </button>
                    <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                            e.stopPropagation();
                            patchSettings({ mjAdvancedOpen: false });
                        }}
                        title={tUi('收起面板')}
                        aria-label={tUi('收起面板')}
                        className={`inline-flex items-center justify-center h-7 w-7 rounded-lg transition-colors ${
                            isDark
                                ? 'text-white/50 hover:text-white hover:bg-white/[0.08]'
                                : 'text-zinc-500 hover:text-zinc-900 hover:bg-black/[0.06]'
                        }`}
                    >
                        <ChevronUp size={13} />
                    </button>
                </div>
            </div>

            {availablePool.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 px-0.5 -mt-1">
                    <span className={`text-[10px] shrink-0 mr-0.5 ${isDark ? 'text-white/40' : 'text-zinc-400'}`}>
                        {tUi('待分配')}
                    </span>
                    {availablePool.map((t) => (
                        <div
                            key={t.key}
                            draggable
                            onDragStart={(e) => onDragStartKey(e, t.key)}
                            className={`h-8 w-8 rounded-md overflow-hidden shrink-0 cursor-grab active:cursor-grabbing ring-1 transition-shadow ${
                                isDark
                                    ? 'ring-white/10 hover:ring-white/40'
                                    : 'ring-black/10 hover:ring-black/30'
                            }`}
                            title={tUi('拖到上方分类槽')}
                        >
                            <img
                                src={t.thumbSrc || t.url}
                                alt=""
                                className="h-full w-full object-cover pointer-events-none"
                                draggable={false}
                            />
                        </div>
                    ))}
                </div>
            ) : null}

            <div className={`h-px ${hairlineClass}`} />

            {/* 第 2 行 + 第 3/4 行：模式选项与滑杆矩阵 */}
            <div className="flex flex-col gap-2.5" data-mj-ui-params="true">
                {isV9 ? (
                    <MjV9Controls
                        settings={st}
                        onChange={patchSettings}
                        isDark={isDark}
                        layout="compact"
                        isSoonGateway={isSoonGateway}
                    />
                ) : (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <MjTogglePill
                                label={tUi('原始模式')}
                                help="更贴近真实描述（--style raw）"
                                checked={uiParams.raw}
                                isDark={isDark}
                                onChange={(v) => patchSettings({ mjRaw: v || undefined })}
                            />
                            {showHd ? (
                                <MjTogglePill
                                    label={tUi('原生高清')}
                                    help="仅 V8 / V8.1 / V8.2（--hd）"
                                    checked={uiParams.hd}
                                    isDark={isDark}
                                    onChange={(v) => patchSettings({ mjHd: v || undefined })}
                                />
                            ) : null}
                        </div>
                        <div
                            className={`hidden sm:block h-4 w-px shrink-0 ${
                                isDark ? 'bg-white/[0.1]' : 'bg-black/[0.1]'
                            }`}
                            aria-hidden
                        />
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:ml-auto">
                            <MjEnumDropdown
                                compact
                                label={tUi('质量')}
                                help="渲染质量（--q）"
                                isDark={isDark}
                                value={uiParams.quality}
                                modified={uiParams.quality !== '1'}
                                options={['0.25', '0.5', '1', '2']}
                                onChange={(v) => patchSettings({ mjQuality: String(v) })}
                            />
                            <MjEnumDropdown
                                compact
                                label={tUi('风格参考版本')}
                                help="有风格参考时生效（--sv）"
                                isDark={isDark}
                                value={uiParams.sv}
                                modified={uiParams.sv !== 4}
                                options={[1, 2, 3, 4, 5, 6]}
                                onChange={(v) => patchSettings({ mjSv: Number(v) })}
                            />
                            <MjEnumDropdown
                                compact
                                label={tUi('参考图像权重')}
                                help="有图片提示词时生效（--iw）"
                                isDark={isDark}
                                value={uiParams.iw}
                                modified={Math.abs(uiParams.iw - 1) > 1e-6}
                                options={[0.5, 1, 1.5, 2]}
                                onChange={(v) => patchSettings({ mjIw: Number(v) })}
                            />
                        </div>
                    </div>
                )}

                {!isSoonV9Blend && (
                <>
                <div className={`h-px ${hairlineClass}`} />

                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-5 gap-y-1.5">
                    <MjParamSlider
                        compact
                        label={tUi('风格化程度')}
                        help="美学风格强度（--stylize）"
                        value={uiParams.stylize}
                        defaultValue={100}
                        min={0}
                        max={1000}
                        step={1}
                        isDark={isDark}
                        onChange={(n) => patchSettings({ mjStylize: n })}
                    />

                    <MjParamSlider
                        compact
                        label={tUi('怪异度')}
                        help="注入离奇/非常规效果（--weird）"
                        value={uiParams.weird}
                        defaultValue={0}
                        min={0}
                        max={3000}
                        step={1}
                        isDark={isDark}
                        onChange={(n) => patchSettings({ mjWeird: n })}
                    />

                    <MjParamSlider
                        compact
                        label={tUi('多样性')}
                        help="控制结果的多样程度（--chaos）"
                        value={uiParams.chaos}
                        defaultValue={0}
                        min={0}
                        max={100}
                        step={1}
                        isDark={isDark}
                        onChange={(n) => patchSettings({ mjChaos: n })}
                    />
                </div>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-5 gap-y-1.5">
                    <MjParamSlider
                        compact
                        label={tUi('风格参考图像权重')}
                        help="有风格参考时生效（--sw）"
                        value={uiParams.sw}
                        defaultValue={100}
                        min={0}
                        max={1000}
                        step={1}
                        isDark={isDark}
                        onChange={(n) => patchSettings({ mjSw: n })}
                    />

                    {isV9 ? (
                        <MjParamSlider
                            compact
                            label={tUi('参考图像权重')}
                            help="有图片提示词时生效（--iw）"
                            value={v9Iw}
                            defaultValue={1}
                            min={0}
                            max={3}
                            step={0.1}
                            isDark={isDark}
                            onChange={(n) => patchSettings({ mjV9Iw: n })}
                        />
                    ) : (
                        <MjParamSlider
                            compact
                            label={tUi('主体参考权重')}
                            help="有主体参考时生效（--ow）"
                            value={uiParams.ow}
                            defaultValue={100}
                            min={0}
                            max={1000}
                            step={1}
                            isDark={isDark}
                            onChange={(n) => patchSettings({ mjOw: n > 0 ? n : undefined })}
                        />
                    )}
                </div>
                </>
                )}
            </div>
        </div>
    );
}
