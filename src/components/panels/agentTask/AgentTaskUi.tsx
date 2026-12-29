import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    formatProgress,
    formatSummary,
    isCompleted,
    isInProgress,
    pickActiveRow,
    rowKey,
    viewFromSnapshot,
    type AgentTaskSnapshot,
    type TaskRow,
    type TaskView,
} from '../../../utils/taskProgress.util';
import './task-system.css';

const RING_RADIUS = 8;
const RING_SIZE = 20;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function IconTodoDone({ className }: { className?: string }) {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="m8.4 12.3 2.4 2.4 4.8-5.1" />
        </svg>
    );
}

function IconTodoInProgress({ className }: { className?: string }) {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={className} aria-hidden="true">
            <path d="M12 3a9 9 0 1 0 9 9" />
        </svg>
    );
}

function IconTodoPending({ className }: { className?: string }) {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
        </svg>
    );
}

function IconTodoList() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6h11M9 12h11M9 18h11" />
            <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
        </svg>
    );
}

function IconChevronDown({ open }: { open: boolean }) {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className={`qiaodoumayi-task-chevron${open ? ' is-open' : ''}`} aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
        </svg>
    );
}

export function TaskProgressRing({ current, total, label }: { current: number; total: number; label: string }) {
    const ratio = total > 0 ? Math.min(current / total, 1) : 0;
    const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
    return (
        <span className="qiaodoumayi-task-ring" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={current}>
            <svg aria-hidden="true" width={RING_SIZE} height={RING_SIZE} viewBox="0 0 20 20">
                <circle className="qiaodoumayi-task-ring-track" cx="10" cy="10" fill="none" r={RING_RADIUS} strokeWidth="2.5" />
                <circle
                    className="qiaodoumayi-task-ring-value"
                    cx="10"
                    cy="10"
                    fill="none"
                    r={RING_RADIUS}
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                    strokeWidth="2.5"
                />
            </svg>
        </span>
    );
}

function TaskProgressRow({
    item,
    index,
    showDetails = true,
    showIndex = true,
}: {
    item: TaskRow;
    index: number;
    showDetails?: boolean;
    showIndex?: boolean;
}) {
    const completed = isCompleted(item.status);
    const inProgress = isInProgress(item.status);
    return (
        <li className="qiaodoumayi-task-row">
            <span className={`qiaodoumayi-task-row-icon${inProgress ? ' is-spin' : ''}`}>
                {completed ? <IconTodoDone /> : inProgress ? <IconTodoInProgress /> : <IconTodoPending />}
            </span>
            <span className="qiaodoumayi-task-row-body">
                <span className={`qiaodoumayi-task-row-title${completed ? ' is-done' : inProgress ? ' is-active' : ''}`} title={item.content}>
                    {showIndex ? `${index + 1}. ` : null}
                    {item.content}
                </span>
                {showDetails && item.description ? (
                    <span className={`qiaodoumayi-task-row-desc${completed ? ' is-done' : ''}`} title={item.description}>
                        {item.description}
                    </span>
                ) : null}
                {showDetails && inProgress && item.activeForm ? (
                    <span className="qiaodoumayi-task-row-active">{item.activeForm}</span>
                ) : null}
            </span>
        </li>
    );
}

export function TaskProgressList({
    items,
    showDetails = true,
    showIndex = true,
    comfortable = false,
}: {
    items: TaskRow[];
    showDetails?: boolean;
    showIndex?: boolean;
    comfortable?: boolean;
}) {
    return (
        <ul className={`qiaodoumayi-task-list${comfortable ? ' is-comfortable' : ''}`}>
            {items.map((item, index) => (
                <TaskProgressRow
                    key={rowKey(item, index)}
                    item={item}
                    index={index}
                    showDetails={showDetails}
                    showIndex={showIndex}
                />
            ))}
        </ul>
    );
}

export const TaskHistoryCard = React.memo(function TaskHistoryCard({
    snapshot,
    isDark = true,
}: {
    snapshot: AgentTaskSnapshot | null | undefined;
    isDark?: boolean;
}) {
    const view = useMemo(() => viewFromSnapshot(snapshot), [snapshot]);
    const allCompleted = Boolean(view?.allCompleted);
    const [open, setOpen] = useState(!allCompleted);

    if (!view) return null;

    return (
        <div className={`qiaodoumayi-task${isDark ? '' : ' qiaodoumayi-task--light'}`} data-testid="task-history-card">
            <section className="qiaodoumayi-task-history">
                <button
                    type="button"
                    className="qiaodoumayi-task-history-trigger"
                    aria-expanded={open}
                    onClick={() => setOpen((value) => !value)}
                >
                    <span className="qiaodoumayi-task-history-summary">
                        <span className="qiaodoumayi-task-history-icon">
                            <IconTodoList />
                        </span>
                        <span className="qiaodoumayi-task-history-label">
                            {formatSummary(view.progress.total, view.progress.completed)}
                        </span>
                    </span>
                    <IconChevronDown open={open} />
                </button>
                <div className={`qiaodoumayi-task-collapse${open ? ' is-open' : ''}`}>
                    <div className="qiaodoumayi-task-collapse-inner">
                        <div className="qiaodoumayi-task-scroll">
                            <TaskProgressList items={view.items} />
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
});

export const TodoQueueSheet = React.memo(function TodoQueueSheet({
    visible,
    activeTodo,
    isDark = true,
    onHeightChange,
}: {
    visible: boolean;
    activeTodo: TaskView | null;
    isDark?: boolean;
    onHeightChange?: (height: number) => void;
}) {
    const panelId = useId();
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const panelOpen = hovered || focused;
    const lastActiveRef = useRef<TaskView | null>(activeTodo);
    useLayoutEffect(() => {
        if (activeTodo) lastActiveRef.current = activeTodo;
    }, [activeTodo]);
    const current = activeTodo ?? lastActiveRef.current;

    useEffect(() => {
        if (!visible) {
            setHovered(false);
            setFocused(false);
        }
    }, [visible]);

    const activeItem = current ? pickActiveRow(current.items) : null;
    const completedCount = current?.progress.completed ?? 0;
    const panelRef = useRef<HTMLDivElement | null>(null);
    const lastReportedHeight = useRef(0);
    const reportHeight = useCallback((height: number) => {
        const rounded = Math.round(height);
        if (rounded !== lastReportedHeight.current) {
            lastReportedHeight.current = rounded;
            onHeightChange?.(rounded);
        }
    }, [onHeightChange]);

    useEffect(() => {
        if (!visible) {
            reportHeight(0);
            return;
        }
        const el = panelRef.current;
        if (!el) return;
        reportHeight(el.offsetHeight);
        const observer = new ResizeObserver((entries) => {
            for (const entry of entries) reportHeight((entry.target as HTMLElement).offsetHeight);
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [current?.digest, reportHeight, visible]);

    const handleBlurCapture = useCallback((event: React.FocusEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
    }, []);

    if (!current || !visible) return null;

    const summaryLabel = formatSummary(current.progress.total, current.progress.completed);
    const progressLabel = formatProgress(completedCount, current.progress.total);

    return (
        <div className={`qiaodoumayi-task${isDark ? '' : ' qiaodoumayi-task--light'}`}>
            <div ref={panelRef} className="qiaodoumayi-task-capsule-wrap is-visible">
                <div
                    className="qiaodoumayi-task-capsule-inner"
                    onMouseEnter={() => setHovered(true)}
                    onMouseLeave={() => setHovered(false)}
                    onFocusCapture={() => setFocused(true)}
                    onBlurCapture={handleBlurCapture}
                >
                    {panelOpen ? (
                        <section id={panelId} className="qiaodoumayi-task-capsule-panel" aria-label={summaryLabel}>
                            <div className="qiaodoumayi-task-capsule-panel-card">
                                <div className="qiaodoumayi-task-scroll">
                                    <TaskProgressList items={current.items} showDetails={false} showIndex={false} comfortable />
                                </div>
                            </div>
                        </section>
                    ) : null}
                    <button
                        type="button"
                        className="qiaodoumayi-task-capsule-btn"
                        aria-controls={panelId}
                        aria-expanded={panelOpen}
                        aria-label={`${summaryLabel}: ${activeItem?.content ?? ''}`}
                    >
                        <TaskProgressRing current={completedCount} total={current.progress.total} label={progressLabel} />
                        <span className="qiaodoumayi-task-capsule-progress">{progressLabel}</span>
                        <span className="qiaodoumayi-task-capsule-dot" aria-hidden="true" />
                        <span className="qiaodoumayi-task-capsule-current">{activeItem?.content}</span>
                    </button>
                </div>
            </div>
        </div>
    );
});
