import React from 'react';

export interface GenNodeFailureOverlayProps {
    message: string;
    /** strip：节点已有图时只在底部压一条，不盖住画面 */
    variant?: 'overlay' | 'banner' | 'strip';
    isDark?: boolean;
    className?: string;
    onMouseDown?: (e: React.MouseEvent) => void;
}

import { sanitizeGenerationApiErrorMessage } from '../../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import './genNodeFailure.css';

// 像素小机器人（静态）：低头道歉——大眼含泪、红脸蛋、下垂的嘴角和天线、微微前倾
export function FailBot({ size = 44 }: { size?: number }) {
    return (
        <svg
            className="gen-fail-bot"
            width={size}
            height={(size * 20) / 24}
            viewBox="0 0 24 20"
            style={{ transform: 'rotate(4deg)' }}
            aria-hidden
        >
            <path fill="currentColor" d="M11 2h2v1h-2z M13 3h2v1h-2z M15 4h1v2h-1z" />
            <path fill="currentColor" d="M4 5h16v10H4z M2 9h2v3H2z M20 9h2v3h-2z M6 15h3v3H6z M15 15h3v3h-3z" />
            <path fill="var(--gen-fail-eye, #1f1f1f)" d="M7 7h2v3H7z M15 7h2v3h-2z M6 6h2v1H6z M16 6h2v1h-2z M11 12h2v1h-2z M10 13h1v1h-1z M13 13h1v1h-1z" />
            <path fill="#fff3ea" d="M7 7h1v1H7z M15 7h1v1h-1z" />
            <path fill="#8ecbff" d="M8 10h1v2H8z M16 10h1v2h-1z M20 3h1v1h-1z M19 4h3v1h-3z M20 5h1v1h-1z" />
            <path fill="#ffb09a" opacity="0.85" d="M5 11h2v1H5z M17 11h2v1h-2z" />
        </svg>
    );
}

/** 绘画 / 视频节点生成失败展示（紧凑预览 overlay 与完整节点 banner 共用） */
export function GenNodeFailureOverlay({
    message,
    variant = 'overlay',
    isDark = true,
    className = '',
    onMouseDown,
}: GenNodeFailureOverlayProps) {
    useUiLanguage();
    const detail = sanitizeGenerationApiErrorMessage(message);
    const display = detail.length > 200 ? `${detail.slice(0, 200)}…` : detail;

    if (variant === 'banner') {
        return (
            <div
                data-gen-failure-overlay=""
                className={`gen-fail mb-2 shrink-0 flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                    isDark ? 'bg-[#d97757]/[0.07] border-[#d97757]/25' : 'bg-[#d97757]/[0.08] border-[#d97757]/30'
                } ${className}`}
                onMouseDown={onMouseDown}
            >
                <FailBot size={30} />
                <div className="min-w-0 flex-1">
                    <div className="gen-fail-title mb-0.5">{tUi("生成失败")}</div>
                    <div
                        className="gen-fail-msg text-[10px] break-words whitespace-pre-wrap max-h-28 overflow-y-auto custom-scrollbar"
                        title={detail}
                    >
                        {display}
                    </div>
                </div>
            </div>
        );
    }

    if (variant === 'strip') {
        return (
            <div
                data-gen-failure-overlay=""
                className={`gen-fail gen-fail--on-dark absolute inset-x-0 bottom-0 z-[55] flex items-center gap-2 px-2.5 py-1.5 rounded-b-2xl bg-[#1f1f1f]/85 ${className}`}
                onMouseDown={onMouseDown}
                title={detail}
            >
                <FailBot size={20} />
                <span className="gen-fail-title shrink-0 text-[11px]">{tUi("生成失败")}</span>
                <span className="gen-fail-msg min-w-0 flex-1 truncate text-[10px]">{display}</span>
            </div>
        );
    }

    return (
        <div
            data-gen-failure-overlay=""
            className={`gen-fail gen-fail--on-dark absolute inset-0 z-[55] flex flex-col items-center justify-center gap-2 p-3 text-center rounded-2xl bg-[#1f1f1f] ${className}`}
            onMouseDown={onMouseDown}
        >
            <FailBot />
            <span className="gen-fail-title">{tUi("生成失败")}</span>
            <span
                className="gen-fail-msg text-[11px] w-full max-h-[min(180px,45%)] overflow-y-auto break-words whitespace-pre-wrap custom-scrollbar"
                title={detail}
            >
                {display}
            </span>
        </div>
    );
}
