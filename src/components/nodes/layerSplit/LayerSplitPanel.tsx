import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { LayerSplitChannel, SplitBBox, SplitRegion } from '../../../utils/layerSplit';
import {
    bboxToRelative,
    clientPointToLocal,
    isLayerSplit55Channel,
    LAYER_SPLIT_CHANNELS,
    LAYER_SPLIT_MAX_REGIONS,
    LAYER_SPLIT_PROMPT_MAX,
    layerSplitChannelEndpointLabel,
    normalizeBox,
} from '../../../utils/layerSplit';
import { layerSplitReviewChatModels, type LayerSplitSession } from './useLayerSplit';
import { apiConfigManager } from '../../../config';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../../utils/platformGroupTokens';
import { ITERATIVE_SPLIT_ROUNDS_MAX, ITERATIVE_SPLIT_ROUNDS_MIN } from '../../../utils/layerSplitReview';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { NodeParamDropdown, type NodeDropdownActive } from '../../UI/NodeParamDropdown';


const T = {
    panelTitle: '拆分图层',
    promptPlaceholder: '例如：拆出人物、文字和背景。留空则自动拆分主要元素。',
    pickRegion: '框选内容',
    pickHint: '框选你想拆分的区域',
    submit: '拆分',
    cancel: '取消',
    regionLimit: (n: number) => `最多 ${n} 个区域`,
} as const;

const MODEL_OPTIONS = LAYER_SPLIT_CHANNELS.map(({ id, label }) => ({ value: id, label }));

export function LayerSplitPanel({
    session,
    imageUrl,
    isDark,
}: {
    session: LayerSplitSession;
    imageUrl: string;
    isDark: boolean;
}) {
    useUiLanguage();
    const { prompt, regions, isPicking, isSubmitting, channel, keyChoice, keyOptions, setKeyChoice, setPrompt, setChannel, setPicking, removeRegion, submitCustom, exit } =
        session;
    const promptRef = useRef<HTMLTextAreaElement>(null);
    const caretRef = useRef<number | undefined>(undefined);
    const [hint, setHint] = useState(true);
    const modelScopeId = useId();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [chatMenu, setChatMenu] = useState<ChatModelDropdownActive>(null);
    const { iterative, setIterative, iterativeRounds, setIterativeRounds, reviewChatId, setReviewChatId, reviewChatGroup, setReviewChatGroup } = session;
    const iterativeChannel = channel === 'nb3' || channel === 'nb3-google' || channel === 'flow';
    const reviewModels = useMemo(() => (iterative && iterativeChannel ? layerSplitReviewChatModels(reviewChatId || '') : []), [iterative, iterativeChannel, reviewChatId, isSubmitting]);
    const reviewValue = reviewModels.some(m => m.id === reviewChatId) ? reviewChatId : reviewModels[0]?.id || '';
    const reviewConfig = reviewModels.find(m => m.id === reviewValue);
    const showReviewKey = Boolean(reviewConfig && shouldShowGatewayKeyPicker(reviewConfig, apiConfigManager.getGlobalBaseUrl()));

    const canSubmit = !isSubmitting;

    return (
        <div
            data-testid="layer-split-panel"
            data-layer-split-panel
            className={`nodrag nowheel pointer-events-auto flex w-[320px] flex-col items-start gap-3 rounded-2xl border shadow-xl ${
                isDark
                    ? 'border-white/10 bg-[#1c1c1e] text-zinc-100'
                    : 'border-zinc-200 bg-white text-zinc-900'
            }`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
        >
            <div className="flex h-12 w-full items-center justify-between px-4">
                <span className="text-sm font-semibold"> {tUi(T.panelTitle)}</span>
                <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {channel === 'nb3' || channel === 'nb3-google' || channel === 'flow' ? tUi('3–6 层（含背景）') : isLayerSplit55Channel(channel) ? tUi('最多 30 层') : T.regionLimit(LAYER_SPLIT_MAX_REGIONS)}
                </span>
            </div>

            <div className="flex w-full flex-col gap-2 px-4">
                <div className="flex flex-col gap-2 text-xs" data-testid="layer-split-model-select">
                    <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>{tUi('拆分模型')}</span>
                    <NodeParamDropdown
                        scopeId={modelScopeId}
                        dropdownType="layer-split-model"
                        ariaLabel="拆分模型"
                        value={channel}
                        options={MODEL_OPTIONS}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={isSubmitting ? null : activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        disabled={isSubmitting}
                        onSelect={(value) => setChannel(value as LayerSplitChannel)}
                        menuPlacement="auto"
                        maxMenuHeight={240}
                        className="w-full"
                        buttonClassName="h-10 !rounded-lg"
                        captureEscape
                    />
                </div>
                <p className="break-all text-[10px] leading-relaxed text-zinc-500">
                    {layerSplitChannelEndpointLabel(channel)}
                </p>
                {channel === 'flow' ? <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tUi('使用内置浏览器已登录的 Flow 项目 · 无需 API Key · 约 40 秒 · 消耗 Flow 点数')}
                </p> : <div className="flex items-center gap-3" data-testid="layer-split-key-select">
                    <span className={`shrink-0 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>API Key</span>
                    <NodeParamDropdown
                        scopeId={modelScopeId}
                        dropdownType="layer-split-key"
                        ariaLabel="拆分 API Key"
                        value={keyChoice}
                        unmatchedLabel="Key 已失效，请重新选择"
                        options={keyOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={isSubmitting ? null : activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        disabled={isSubmitting}
                        onSelect={setKeyChoice}
                        menuPlacement="auto"
                        maxMenuHeight={240}
                        className="min-w-0 flex-1"
                        buttonClassName="h-9 !rounded-lg"
                        captureEscape
                    />
                </div>}
                {isLayerSplit55Channel(channel) && <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tUi(channel === 'soon' ? '使用 Soon 渠道密钥 · 自动分辨率 · PNG' : channel === 'api55' ? '使用 Comfly / T8 渠道密钥 · 2K · PNG' : '使用 Fal 渠道密钥 · 自动分辨率 · PNG')}
                </p>}
            </div>

            {iterativeChannel && (
                <div className="flex w-full flex-col gap-2 px-4" data-testid="layer-split-iterative">
                    <label className="flex cursor-pointer items-center gap-2 text-xs">
                        <input type="checkbox" data-testid="layer-split-iterative-toggle" checked={!!iterative} disabled={isSubmitting}
                            onChange={e => setIterative(e.target.checked)} />
                        <span>{tUi('角色迭代拆分')}</span>
                    </label>
                    <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {tUi('首批最多 6 层，看图模型逐层评审：合格的保留，混了多个部件的按清单继续拆，直到全部合格或达到轮数。每次二次拆分都会额外消耗一次拆层。')}
                    </p>
                    {iterative ? <>
                        <div className="flex items-center gap-2 text-xs" data-testid="layer-split-iterative-rounds">
                            <span className={`w-14 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi('最多轮数')}</span>
                            {Array.from({ length: ITERATIVE_SPLIT_ROUNDS_MAX - ITERATIVE_SPLIT_ROUNDS_MIN + 1 }, (_, i) => i + ITERATIVE_SPLIT_ROUNDS_MIN).map(n => (
                                <button key={n} type="button" disabled={isSubmitting} onClick={() => setIterativeRounds(n)}
                                    className={`h-7 w-7 rounded-md border text-xs ${iterativeRounds === n
                                        ? isDark ? 'border-white/40 bg-white/10' : 'border-zinc-900 bg-zinc-100'
                                        : isDark ? 'border-white/10 hover:bg-white/5' : 'border-zinc-200 hover:bg-zinc-50'}`}>{n}</button>
                            ))}
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                            <span className={`w-14 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi('评审模型')}</span>
                            <ChatModelDropdown scopeId={`${modelScopeId}-review`} dropdownType="layer-split-review-chat" value={reviewValue} models={reviewModels}
                                isDark={isDark} activeDropdown={isSubmitting ? null : chatMenu} setActiveDropdown={setChatMenu}
                                onSelect={setReviewChatId} disabled={isSubmitting} menuPlacement="auto" menuAlign="end" menuZIndex={12000}
                                buttonVariant="transparent" logoKind="chat" />
                        </div>
                        {showReviewKey ? <div className="flex items-center gap-2 pl-16">
                            <PlatformGroupPicker platformGroup={reviewChatGroup || PLATFORM_GROUP_AUTO} modelId={reviewValue} modelConfigId={reviewValue}
                                modelName={reviewConfig?.modelName || reviewValue} isDark={isDark} compact buttonVariant="square" plainTextButtonLabel
                                menuPlacement="below" showModelKeyOption persistModelSettings={false} onGroupChange={setReviewChatGroup} />
                        </div> : null}
                        {!reviewModels.length ? <p className="text-[11px] text-amber-500">{tUi('没有可用的看图模型，请先在模型配置中启用支持图片输入的对话模型。')}</p> : null}
                    </> : null}
                </div>
            )}

            {regions.length > 0 && (
                <div className="flex max-h-36 w-full flex-col gap-1.5 overflow-y-auto px-4">
                    {regions.map((r, i) => {
                        const rel = bboxToRelative(r.bbox);
                        const rw = Math.max(rel[2] - rel[0], 0.01);
                        const rh = Math.max(rel[3] - rel[1], 0.01);
                        return (
                            <div
                                key={r.refId}
                                data-testid={`layer-split-region-${i + 1}`}
                                className={`flex h-9 items-center gap-2 rounded-lg border px-2 ${
                                    isDark ? 'border-white/10' : 'border-zinc-200'
                                }`}
                            >
                                {imageUrl ? (
                                    <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded">
                                        <img
                                            src={imageUrl}
                                            alt=""
                                            className="absolute max-w-none"
                                            style={{
                                                left: `${-rel[0] * 100}%`,
                                                top: `${-rel[1] * 100}%`,
                                                width: `${100 / rw}%`,
                                                height: `${100 / rh}%`,
                                            }}
                                        />
                                    </span>
                                ) : null}
                                <span className="min-w-0 flex-1 truncate text-xs">{tUi("区域 ")}{i + 1}</span>
                                <button
                                    type="button"
                                    data-testid="layer-split-region-delete"
                                    aria-label={`${tUi('删除区域')} ${i + 1}`}
                                    disabled={isSubmitting}
                                    className={isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-zinc-900'}
                                    onClick={() => removeRegion(r.refId)}
                                >
                                    ×
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}

            <div className="flex w-full items-center justify-between gap-2 px-4">
                <button
                    type="button"
                    data-testid="layer-split-pick-toggle"
                    disabled={isSubmitting}
                    onClick={() => {
                        setPicking(!isPicking);
                        setHint(true);
                    }}
                    className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs ${
                        isPicking
                            ? isDark
                                ? 'border-white/40 bg-white/10'
                                : 'border-zinc-900 bg-zinc-100'
                            : isDark
                              ? 'border-white/10 hover:bg-white/5'
                              : 'border-zinc-200 hover:bg-zinc-50'
                    }`}
                >
                    {isPicking ? tUi("停止框选") : T.pickRegion}
                </button>
                <span className="text-[11px] text-zinc-500">
                    {tUi('已框选')} {regions.length}/{LAYER_SPLIT_MAX_REGIONS}
                </span>
            </div>
            {hint ? (
                <p className={`px-4 text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi(T.pickHint)}</p>
            ) : null}

            <div className="w-full px-4">
                <textarea
                    data-testid="layer-split-prompt-input"
                    aria-label={tUi('拆分要求')}
                    disabled={isSubmitting}
                    ref={promptRef}
                    maxLength={LAYER_SPLIT_PROMPT_MAX}
                    placeholder={tUi(T.promptPlaceholder)}
                    value={prompt}
                    onChange={(e) => {
                        caretRef.current = e.target.selectionStart;
                        setPrompt(e.target.value);
                    }}
                    onKeyUp={(e) => {
                        caretRef.current = e.currentTarget.selectionStart ?? undefined;
                    }}
                    onClick={(e) => {
                        caretRef.current = e.currentTarget.selectionStart ?? undefined;
                    }}
                    className={`min-h-[96px] w-full resize-none rounded-lg border p-3 text-xs leading-relaxed outline-none ${
                        isDark
                            ? 'border-white/10 bg-black/30 focus:border-white/30'
                            : 'border-zinc-200 bg-zinc-50 focus:border-zinc-400'
                    }`}
                />
            </div>

            <div className="flex w-full items-center gap-2 px-4 pb-4">
                <button
                    type="button"
                    data-testid="layer-split-cancel"
                    disabled={isSubmitting}
                    onClick={() => exit()}
                    className={`min-w-15 flex-1 rounded-lg border py-2 text-xs ${
                        isDark ? 'border-white/10 hover:bg-white/5' : 'border-zinc-200 hover:bg-zinc-50'
                    }`}
                >
                    {tUi(T.cancel)}
                </button>
                <button
                    type="button"
                    data-testid="layer-split-submit"
                    disabled={!canSubmit}
                    onClick={() => {
                        const el = promptRef.current;
                        if (el) caretRef.current = el.selectionStart;
                        submitCustom();
                    }}
                    className={`min-w-15 flex-1 rounded-lg py-2 text-xs font-medium disabled:opacity-50 ${
                        isDark ? 'bg-white text-zinc-900' : 'bg-zinc-900 text-white'
                    }`}
                >
                    {isSubmitting ? tUi("拆分中…") : T.submit}
                </button>
            </div>
        </div>
    );
}

export function LayerSplitMarqueeOverlay({
    regions,
    isPicking,
    onRegionAdd,
    className,
}: {
    regions: SplitRegion[];
    isPicking: boolean;
    onRegionAdd: (bbox: SplitBBox) => void;
    className?: string;
}) {
    useUiLanguage();
    const boxRef = useRef<HTMLDivElement>(null);
    const [drag, setDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
    const start = useRef<{ x: number; y: number } | null>(null);
    const dragRef = useRef(drag);
    dragRef.current = drag;

    const localPoint = useCallback((e: React.PointerEvent) => {
        const el = boxRef.current;
        if (!el) return { x: 0, y: 0 };
        return clientPointToLocal(
            e.clientX,
            e.clientY,
            el.getBoundingClientRect(),
            el.offsetWidth,
            el.offsetHeight,
        );
    }, []);

    const onPointerDown = useCallback((e: React.PointerEvent) => {
        if (!isPicking || !boxRef.current) return;
        e.stopPropagation();
        e.preventDefault();
        start.current = localPoint(e);
        setDrag({ x: start.current.x, y: start.current.y, w: 0, h: 0 });
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }, [isPicking, localPoint]);

    const onPointerMove = useCallback((e: React.PointerEvent) => {
        if (!start.current || !boxRef.current) return;
        const p = localPoint(e);
        setDrag({
            x: Math.min(start.current.x, p.x),
            y: Math.min(start.current.y, p.y),
            w: Math.abs(p.x - start.current.x),
            h: Math.abs(p.y - start.current.y),
        });
    }, [localPoint]);

    const onPointerUp = useCallback(() => {
        const current = dragRef.current;
        const el = boxRef.current;
        if (start.current && current && current.w >= 4 && current.h >= 4 && el) {
            onRegionAdd(normalizeBox(
                { left: current.x, top: current.y, width: current.w, height: current.h },
                el.offsetWidth || 1,
                el.offsetHeight || 1,
            ));
        }
        start.current = null;
        setDrag(null);
    }, [onRegionAdd]);

    return (
        <div
            ref={boxRef}
            data-testid="layer-split-marquee-overlay"
            data-layer-split-marquee-overlay
            data-crop-select-mode={isPicking ? 'true' : undefined}
            data-crop-select-overlay={isPicking ? '' : undefined}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className={`absolute z-[80] overflow-hidden rounded-2xl ${className || 'inset-0'} ${
                isPicking ? 'cursor-crosshair' : 'pointer-events-none'
            }`}
        >
            {isPicking ? <div className="pointer-events-none absolute inset-0 bg-black/10" /> : null}
            {regions.map((r, i) => {
                const [x1, y1, x2, y2] = r.bbox;
                return (
                    <div
                        key={r.refId}
                        data-testid={`layer-split-region-${i + 1}`}
                        className="pointer-events-none absolute border border-solid border-white bg-white/[0.12]"
                        style={{
                            left: `${x1 / 10}%`,
                            top: `${y1 / 10}%`,
                            width: `${(x2 - x1) / 10}%`,
                            height: `${(y2 - y1) / 10}%`,
                            mixBlendMode: 'plus-lighter',
                        }}
                    />
                );
            })}
            {drag ? (
                <div
                    className="pointer-events-none absolute border border-dashed border-white bg-black/20"
                    style={{ left: drag.x, top: drag.y, width: drag.w, height: drag.h }}
                />
            ) : null}
        </div>
    );
}
