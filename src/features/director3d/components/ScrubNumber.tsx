import React, { useEffect, useRef, useState } from "react";
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const roundTo = (value: number, digits: number) => {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
};

export const ScrubNumber = ({
    value,
    suffix = "",
    step = 0.05,
    digits = 1,
    className = "",
    onLive,
    onCommit,
}: {
    value: number;
    suffix?: string;
    step?: number;
    digits?: number;
    className?: string;
    onLive: (value: number) => void;
    onCommit: (value: number) => void;
}) => {
    useUiLanguage();
    const drag = useRef<{ x: number; y: number; value: number; moved: boolean } | null>(null);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!editing) return;
        inputRef.current?.focus();
        inputRef.current?.select();
    }, [editing]);

    const finishEdit = (commit: boolean) => {
        if (commit) {
            const parsed = Number(draft);
            if (Number.isFinite(parsed)) onCommit(roundTo(parsed, digits));
        }
        setEditing(false);
    };

    const deltaValue = (event: React.PointerEvent) => {
        if (!drag.current) return value;
        const scale = event.shiftKey ? step * 0.2 : step;
        const dx = event.clientX - drag.current.x;
        const dy = drag.current.y - event.clientY;
        return roundTo(drag.current.value + (dx + dy) * scale, 2);
    };

    if (editing) {
        return (
            <input
                ref={inputRef}
                value={draft}
                className={`h-4 w-12 rounded bg-[#111] px-0.5 text-right text-[10px] tabular-nums text-[#7ec8ff] outline-none ring-1 ring-cyan-400/40 ${className}`}
                onChange={(event) => setDraft(event.target.value)}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
                onBlur={() => finishEdit(true)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") finishEdit(true);
                    if (event.key === "Escape") finishEdit(false);
                }}
            />
        );
    }

    return (
        <span
            className={`inline-block cursor-ew-resize select-none rounded px-0.5 hover:bg-white/[0.08] ${className}`}
            title={tUi("拖动调整 · 双击输入")}
            onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                drag.current = { x: event.clientX, y: event.clientY, value, moved: false };
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
                if (!drag.current) return;
                if (Math.abs(event.clientX - drag.current.x) + Math.abs(event.clientY - drag.current.y) > 2) {
                    drag.current.moved = true;
                }
                if (!drag.current.moved) return;
                onLive(deltaValue(event));
            }}
            onPointerUp={(event) => {
                if (!drag.current) return;
                if (drag.current.moved) onCommit(deltaValue(event));
                drag.current = null;
            }}
            onDoubleClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                drag.current = null;
                setDraft(Number.isFinite(value) ? String(roundTo(value, digits)) : "0");
                setEditing(true);
            }}
        >
            {Number.isFinite(value) ? value.toFixed(digits) : "0.0"}{suffix}
        </span>
    );
};

export const ScrubVec3 = ({
    value,
    onLive,
    onCommit,
    step,
    digits,
    uniform = false,
}: {
    value: [number, number, number];
    onLive: (value: [number, number, number]) => void;
    onCommit: (value: [number, number, number]) => void;
    step?: number;
    digits?: number;
    /** 等比：改任一轴时 XYZ 同步 */
    uniform?: boolean;
}) => {
    useUiLanguage();
    const latest = useRef(value);
    latest.current = value;
    const setAxis = (index: number, next: number, commit: boolean) => {
        const vec: [number, number, number] = uniform ? [next, next, next] : [...latest.current];
        if (!uniform) vec[index] = next;
        latest.current = vec;
        if (commit) onCommit(vec);
        else onLive(vec);
    };
    return (
        <span className="min-w-0 truncate text-right text-[10px] tabular-nums text-[#7ec8ff]">
            {([0, 1, 2] as const).map((index) => (
                <React.Fragment key={index}>
                    {index > 0 && <span className="text-zinc-600">, </span>}
                    <ScrubNumber
                        value={latest.current[index]}
                        step={step}
                        digits={digits}
                        onLive={(n) => setAxis(index, n, false)}
                        onCommit={(n) => setAxis(index, n, true)}
                    />
                </React.Fragment>
            ))}
        </span>
    );
};
