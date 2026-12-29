/**
 * 赞助感谢墙：固定 pastel 配色 + 每次打开随机排序
 * BGM 由父组件在点击爱心时同步 play（满足浏览器用户手势策略）
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Globe, X } from 'lucide-react';
import {
    SPONSOR_NAMES,
    sponsorAvatarUrl,
    sponsorFallbackEmoji,
} from '../../data/sponsors';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const C = {
    bgGradient: 'linear-gradient(110deg, #FDE2E4 0%, #f5e6ff 45%, #E2E2FB 100%)',
    title: '#D63384',
    subtitleSoft: 'rgba(214, 51, 132, 0.82)',
    cardBg: '#ffffff',
    cardBorder: 'rgba(233, 30, 99, 0.12)',
    headerTint: 'rgba(253, 226, 236, 0.65)',
    rowBorder: '#e9ecef',
    footerGray: '#6c757d',
    globeGrad: 'linear-gradient(145deg, #7c3aed 0%, #a855f7 40%, #ec4899 100%)',
    fullscreenBg:
        'radial-gradient(circle at 50% 38%, rgba(253,226,228,0.95) 0%, rgba(226,226,251,0.92) 45%, #FDE2E4 100%)',
} as const;

const CODE_CONTRIBUTORS = [
    {
        name: '派',
        description: '对于画板创建、标记模式提供了源代码支持',
    },
    {
        name: '梦梦',
        description: '对于文字编辑功能提供了源代码支持',
    },
    {
        name: '海盐幻想视觉',
        description: '对于剧本拆分json 单帧续写分镜提升了源代码支持',
    },
    {
        name: '菜兜兜',
        description: '对于改图工具提供了源代码支持',
    },
] as const;

function shuffleCopy<T>(arr: readonly T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

export interface SponsorThanksModalProps {
    open: boolean;
    onClose: () => void;
}

export const SponsorThanksModal: React.FC<SponsorThanksModalProps> = ({
    open,
    onClose,
}) => {
    useUiLanguage();
    const orderedNames = useMemo(() => {
        if (!open) return [];
        const pinnedNames = CODE_CONTRIBUTORS.map((c) => c.name);
        const pinnedSet = new Set<string>(pinnedNames);
        const shuffled = shuffleCopy(SPONSOR_NAMES);
        // 置顶贡献者固定在最前，其他赞助者维持随机顺序
        const rest = shuffled.filter((n) => !pinnedSet.has(n));
        return [...pinnedNames, ...rest];
    }, [open]);

    const [fullscreenName, setFullscreenName] = useState<string | null>(null);
    const [imgBroken, setImgBroken] = useState<Record<string, boolean>>({});

    useEffect(() => {
        if (!open) {
            setFullscreenName(null);
            setImgBroken({});
        }
    }, [open]);

    const handleKeyDown = useCallback(
        (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (fullscreenName) setFullscreenName(null);
                else onClose();
            }
        },
        [fullscreenName, onClose]
    );

    useEffect(() => {
        if (!open) return;
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, handleKeyDown]);

    if (!open) return null;

    const modal = (
        <div
            className="fixed inset-0 z-[20050] flex items-center justify-center p-4 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sponsor-modal-title"
        >
            <button
                type="button"
                className="absolute inset-0 cursor-default border-0"
                style={{ background: C.bgGradient }}
                onClick={onClose}
                aria-label={tUi("关闭")}
            />
            <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                aria-hidden
            >
                {[
                    { ch: '🐾', left: 8, top: 18, rot: -12 },
                    { ch: '✨', left: 6, top: 55, rot: 8 },
                    { ch: '🐾', left: 88, top: 22, rot: 15 },
                    { ch: '✨', left: 92, top: 48, rot: -8 },
                    { ch: '⭐', left: 14, top: 72, rot: 0 },
                    { ch: '🐾', left: 80, top: 70, rot: -18 },
                ].map((d, i) => (
                    <span
                        key={i}
                        className="absolute text-2xl opacity-[0.38] animate-breathe"
                        style={{
                            left: `${d.left}%`,
                            top: `${d.top}%`,
                            transform: `rotate(${d.rot}deg)`,
                            animationDelay: `${i * 0.35}s`,
                            filter:
                                d.ch === '🐾'
                                    ? 'sepia(0.35) saturate(2) hue-rotate(-15deg)'
                                    : undefined,
                        }}
                    >
                        {d.ch}
                    </span>
                ))}
            </div>

            <div
                className="relative z-10 flex max-h-[min(86vh,820px)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border shadow-2xl"
                style={{
                    background: C.cardBg,
                    borderColor: C.cardBorder,
                    boxShadow:
                        '0 25px 50px -12px rgba(214, 51, 132, 0.18), 0 0 0 1px rgba(255,255,255,0.8) inset',
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <div
                    className="flex shrink-0 items-start justify-between gap-3 border-b px-5 py-4"
                    style={{
                        borderColor: C.rowBorder,
                        background: C.headerTint,
                    }}
                >
                    <div className="flex items-center gap-3">
                        <div
                            className="sponsor-globe-wrap flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-lg"
                            style={{ background: C.globeGrad }}
                        >
                            <Globe
                                className="h-7 w-7 text-white drop-shadow-md"
                                strokeWidth={1.75}
                            />
                        </div>
                        <div>
                            <h2
                                id="sponsor-modal-title"
                                className="text-lg font-bold tracking-tight"
                                style={{ color: C.title }}
                            >
                                {tUi("地球上的感谢信号")}</h2>
                            <p
                                className="mt-0.5 text-xs"
                                style={{ color: C.subtitleSoft }}
                            >
                                {tUi("每一位支持者都像一颗小卫星 🛰️")}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl p-2 text-zinc-500 transition-colors hover:bg-black/5 hover:text-zinc-800"
                        title={tUi("关闭")}
                    >
                        <X size={22} />
                    </button>
                </div>

                <div
                    className="rh-scroll-minimal min-h-0 flex-1 overflow-y-auto px-4 py-4"
                    style={{ maxHeight: 'min(62vh, 640px)' }}
                >
                    <ul className="flex flex-col gap-2.5">
                        {orderedNames.map((name) => {
                            const broken = imgBroken[name];
                            const url = sponsorAvatarUrl(name);
                            const codeInfo = CODE_CONTRIBUTORS.find((c) => c.name === name);
                            const isCodeContributor = Boolean(codeInfo);
                            return (
                                <li key={name}>
                                    <button
                                        type="button"
                                        onClick={() => setFullscreenName(name)}
                                        className={`group flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left shadow-sm transition-all hover:shadow-md ${
                                            isCodeContributor
                                                ? 'border-pink-300/40 bg-[rgba(253,226,236,0.45)]'
                                                : 'border-zinc-200/90 bg-white'
                                        }`}
                                    >
                                        <div
                                            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-2xl shadow-inner"
                                            style={{
                                                background: isCodeContributor
                                                    ? 'rgba(253, 226, 236, 0.65)'
                                                    : 'rgba(253, 226, 236, 0.45)',
                                            }}
                                        >
                                            {!broken ? (
                                                <img
                                                    src={url}
                                                    alt=""
                                                    className="h-full w-full object-cover"
                                                    loading="eager"
                                                    decoding="async"
                                                    referrerPolicy="no-referrer"
                                                    onError={() =>
                                                        setImgBroken((m) => ({
                                                            ...m,
                                                            [name]: true,
                                                        }))
                                                    }
                                                />
                                            ) : (
                                                <span className="select-none">
                                                    {sponsorFallbackEmoji(name)}
                                                </span>
                                            )}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-sm font-medium text-zinc-900">
                                                @{name}
                                            </div>
                                            {isCodeContributor && codeInfo && (
                                                <div className="mt-0.5 text-xs text-zinc-600">
                                                    {tUi(codeInfo.description)}
                                                </div>
                                            )}
                                        </div>
                                        <span
                                            className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100"
                                            style={{
                                                background:
                                                    'rgba(214, 51, 132, 0.12)',
                                                color: C.title,
                                            }}
                                        >
                                            {tUi("全屏 ✦")}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>

                <div
                    className="shrink-0 border-t px-4 py-3 text-center text-[11px]"
                    style={{
                        borderColor: C.rowBorder,
                        color: C.footerGray,
                    }}
                >
                    {tUi("共 ")}{orderedNames.length}{tUi(" 位支持者 · 头像由 DiceBear（big-ears / croodles 等）")}</div>
            </div>
        </div>
    );

    const fullscreen =
        fullscreenName && open ? (
            <div
                className="fixed inset-0 z-[20060] flex flex-col items-center justify-center p-6"
                role="presentation"
                onClick={() => setFullscreenName(null)}
            >
                <div
                    className="absolute inset-0"
                    style={{ background: C.fullscreenBg }}
                />
                <div
                    className="relative z-10 flex max-w-lg flex-col items-center text-center"
                    onClick={(e) => e.stopPropagation()}
                >
                    <div
                        className="mb-6 flex h-[min(52vw,360px)] w-[min(52vw,360px)] items-center justify-center overflow-hidden rounded-[2rem] border-4 shadow-2xl"
                        style={{
                            borderColor: 'rgba(236, 72, 153, 0.45)',
                            background: '#fff5f8',
                        }}
                    >
                        {!imgBroken[fullscreenName] ? (
                            <img
                                src={sponsorAvatarUrl(fullscreenName)}
                                alt=""
                                className="h-full w-full object-cover"
                                referrerPolicy="no-referrer"
                                onError={() =>
                                    setImgBroken((m) => ({
                                        ...m,
                                        [fullscreenName]: true,
                                    }))
                                }
                            />
                        ) : (
                            <span className="text-[min(28vw,180px)] leading-none">
                                {sponsorFallbackEmoji(fullscreenName)}
                            </span>
                        )}
                    </div>
                    <h3
                        className="mt-2 text-2xl font-bold"
                        style={{ color: C.title }}
                    >
                        {tUi("谢谢你，")}{fullscreenName}
                    </h3>
                    <p
                        className="mt-2 text-sm"
                        style={{ color: C.subtitleSoft }}
                    >
                        {tUi("麻衣画布因你而更温暖 💖")}</p>

                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                        <button
                            type="button"
                            onClick={() => setFullscreenName(null)}
                            className="rounded-full border border-zinc-300 bg-white px-5 py-2 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-50"
                        >
                            {tUi("返回列表")}</button>
                    </div>
                </div>
            </div>
        ) : null;

    return (
        <>
            {createPortal(modal, document.body)}
            {fullscreen ? createPortal(fullscreen, document.body) : null}
        </>
    );
};
