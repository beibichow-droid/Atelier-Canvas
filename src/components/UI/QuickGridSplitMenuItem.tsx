import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const MAX_GRID_SIZE = 9;

/** 参考图风格：3×3 实心圆点宫格图标 */
function QuickSplitDotsIcon({ size = 14, className }: { size?: number; className?: string }) {
    useUiLanguage();
    const positions = [3.5, 12, 20.5];
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden
            className={className}
        >
            {positions.flatMap((y) =>
                positions.map((x) => (
                    <circle key={`${x}-${y}`} cx={x} cy={y} r={2.15} />
                )),
            )}
        </svg>
    );
}

export type QuickGridSplitSelection = {
    rows: number;
    columns: number;
};

type QuickGridSplitMenuItemProps = {
    isDark: boolean;
    active?: boolean;
    onSplit: (rows: number, columns: number) => void | Promise<void>;
    onRequestClose?: () => void;
};

function clampGridSize(value: number): number {
    return Math.max(1, Math.min(MAX_GRID_SIZE, value));
}

/** qiaodomayi 风格的快速切分菜单项：悬停九宫格选择器。 */
export function QuickGridSplitMenuItem({
    isDark,
    active = false,
    onSplit,
    onRequestClose,
}: QuickGridSplitMenuItemProps) {
    useUiLanguage();
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const popoverRef = useRef<HTMLDivElement | null>(null);
    const gridRef = useRef<HTMLDivElement | null>(null);
    const closeTimerRef = useRef<number | null>(null);
    const selectionRef = useRef<QuickGridSplitSelection>({ rows: 2, columns: 2 });
    const [open, setOpen] = useState(false);
    const [selection, setSelection] = useState<QuickGridSplitSelection>({ rows: 2, columns: 2 });

    const updateSelection = useCallback((next: QuickGridSplitSelection) => {
        const prev = selectionRef.current;
        if (prev.rows === next.rows && prev.columns === next.columns) return;
        selectionRef.current = next;
        setSelection(next);
    }, []);

    const cancelClose = useCallback(() => {
        if (closeTimerRef.current != null) {
            window.clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);

    const openPicker = useCallback(() => {
        cancelClose();
        setOpen(true);
    }, [cancelClose]);

    const scheduleClose = useCallback(() => {
        cancelClose();
        closeTimerRef.current = window.setTimeout(() => setOpen(false), 140);
    }, [cancelClose]);

    useEffect(() => cancelClose, [cancelClose]);

    useLayoutEffect(() => {
        if (!open) return;
        const syncPosition = () => {
            const anchor = anchorRef.current;
            const popover = popoverRef.current;
            if (!anchor || !popover) return;
            const anchorRect = anchor.getBoundingClientRect();
            const popoverRect = popover.getBoundingClientRect();
            const edge = 8;
            const gap = 8;
            const placeRight = anchorRect.right + gap + popoverRect.width <= window.innerWidth - edge;
            const left = placeRight
                ? anchorRect.right + gap
                : Math.max(edge, anchorRect.left - gap - popoverRect.width);
            const top = Math.min(
                Math.max(edge, anchorRect.top),
                Math.max(edge, window.innerHeight - popoverRect.height - edge),
            );
            popover.style.left = `${left}px`;
            popover.style.top = `${top}px`;
        };
        syncPosition();
        let raf = requestAnimationFrame(function tick() {
            syncPosition();
            raf = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(raf);
    }, [open]);

    const resolveSelectionFromPoint = useCallback((clientX: number, clientY: number) => {
        const grid = gridRef.current;
        if (!grid) return;
        const rect = grid.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = Math.min(Math.max(clientX - rect.left, 0), rect.width - 0.001);
        const y = Math.min(Math.max(clientY - rect.top, 0), rect.height - 0.001);
        const columns = clampGridSize(Math.floor((x / rect.width) * MAX_GRID_SIZE) + 1);
        const rows = clampGridSize(Math.floor((y / rect.height) * MAX_GRID_SIZE) + 1);
        updateSelection({ rows, columns });
    }, [updateSelection]);

    const handleGridPointerMove = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            resolveSelectionFromPoint(event.clientX, event.clientY);
        },
        [resolveSelectionFromPoint],
    );

    const handleGridClick = useCallback(() => {
        const { rows, columns } = selectionRef.current;
        void (async () => {
            setOpen(false);
            onRequestClose?.();
            await onSplit(rows, columns);
        })();
    }, [onRequestClose, onSplit]);

    const rowClass = active || open
        ? isDark
            ? 'bg-white/10 text-white'
            : 'bg-zinc-100 text-zinc-900'
        : isDark
          ? 'text-zinc-100 hover:bg-white/10'
          : 'text-zinc-800 hover:bg-zinc-100';

    const cellIdleClass = isDark
        ? 'border-white/[0.06] bg-[#3a3a3a]'
        : 'border-zinc-200 bg-zinc-100';
    const cellActiveClass = isDark
        ? 'border-white/40 bg-white/[0.16]'
        : 'border-zinc-500 bg-zinc-300/70';

    const picker = open && typeof document !== 'undefined'
        ? createPortal(
              <div
                  ref={popoverRef}
                  data-quick-grid-split-picker
                  className={`node-dropdown-menu fixed z-[10220] w-[224px] rounded-2xl border p-3 shadow-2xl ${
                      isDark
                          ? 'border-zinc-700 bg-[#262626] text-zinc-100'
                          : 'border-zinc-200 bg-white text-zinc-900'
                  }`}
                  onMouseEnter={cancelClose}
                  onMouseLeave={scheduleClose}
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  onMouseDown={(event) => event.stopPropagation()}
              >
                  <div
                      ref={gridRef}
                      className="grid cursor-default gap-[3px]"
                      style={{ gridTemplateColumns: `repeat(${MAX_GRID_SIZE}, minmax(0, 1fr))` }}
                      role="grid"
                      aria-label={tUi("选择快速切分行列")}
                      aria-rowcount={MAX_GRID_SIZE}
                      aria-colcount={MAX_GRID_SIZE}
                      onPointerEnter={handleGridPointerMove}
                      onPointerMove={handleGridPointerMove}
                      onClick={handleGridClick}
                  >
                      {Array.from({ length: MAX_GRID_SIZE * MAX_GRID_SIZE }, (_, index) => {
                          const row = Math.floor(index / MAX_GRID_SIZE) + 1;
                          const column = (index % MAX_GRID_SIZE) + 1;
                          const highlighted = row <= selection.rows && column <= selection.columns;
                          return (
                              <div
                                  key={`${row}-${column}`}
                                  role="gridcell"
                                  aria-selected={highlighted}
                                  aria-label={tUi("{0} 行 {1} 列", row, column)}
                                  className={`pointer-events-none aspect-square rounded-[4px] border ${
                                      highlighted ? cellActiveClass : cellIdleClass
                                  }`}
                              />
                          );
                      })}
                  </div>
                  <div className="mt-3 text-center text-sm font-medium tabular-nums">
                      {selection.rows}×{selection.columns}
                  </div>
              </div>,
              document.body,
          )
        : null;

    return (
        <div
            ref={anchorRef}
            className={`flex w-full items-center px-3 py-1.5 text-xs transition-colors ${rowClass}`}
            onMouseEnter={openPicker}
            onMouseLeave={scheduleClose}
        >
            <button
                type="button"
                className="flex min-w-0 flex-1 cursor-default items-center gap-2 py-0.5 text-left"
                onClick={() => setOpen((value) => !value)}
            >
                <QuickSplitDotsIcon size={14} className="shrink-0" />
                <span className="whitespace-nowrap">{tUi("快速切分")}</span>
            </button>
            <ChevronRight size={13} className="ml-1 shrink-0 opacity-60" />
            {picker}
        </div>
    );
}
