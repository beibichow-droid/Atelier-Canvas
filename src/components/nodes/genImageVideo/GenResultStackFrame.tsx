import type { ReactNode } from 'react';
import { compactResultStackPose, type CompactResultCardSize } from './compactResultExpandLayout';

const MAX_BACKS = 3;

/** 多结果叠卡背板：纯装饰，点击/拖动/画廊仍走现有预览层 */
export function stackBackCount(resultCount: number): number {
    if (resultCount <= 1) return 0;
    return Math.min(resultCount - 1, MAX_BACKS);
}

export function GenResultStackBacks({
    count,
    isDark,
    sizes,
}: {
    count: number;
    isDark: boolean;
    sizes?: CompactResultCardSize[];
}) {
    const backs = sizes?.length ? sizes.length : stackBackCount(count);
    if (backs === 0) return null;

    return (
        <div data-compact-stack-backs className="pointer-events-none absolute inset-0 z-0" aria-hidden>
            {Array.from({ length: backs }, (_, index) => {
                const depth = index + 1;
                const pose = compactResultStackPose(depth);
                const size = sizes?.[index];
                return (
                    <div
                        key={depth}
                        className={`absolute rounded-2xl border ${
                            size ? 'left-1/2 top-1/2' : 'inset-0'
                        } ${
                            isDark
                                ? 'border-white/10 bg-[#1f1f1f]'
                                : 'border-black/15 bg-zinc-800'
                        }`}
                        style={{
                            ...(size
                                ? { width: size.width, height: size.height }
                                : {}),
                            transform: size
                                ? `translate(-50%, -50%) translate(${pose.x}px, ${pose.y}px) rotate(${pose.rotate}deg) scale(${pose.scale})`
                                : `translate(${pose.x}px, ${pose.y}px) rotate(${pose.rotate}deg) scale(${pose.scale})`,
                            opacity: pose.opacity,
                            boxShadow: isDark
                                ? '0 8px 18px rgba(0,0,0,0.45)'
                                : '0 8px 18px rgba(0,0,0,0.18)',
                        }}
                    />
                );
            })}
        </div>
    );
}

/** 轻壳装饰叠卡：静态 3 槽 + CSS，不跟完整预览树、不写 inline transform。 */
export function CompactLightStackBacks({
    backs,
    isDark,
    sizes,
}: {
    backs: number;
    isDark: boolean;
    sizes?: CompactResultCardSize[];
}) {
    const count = sizes?.length ? sizes.length : backs;
    if (count <= 0) return null;
    return (
        <div
            data-compact-light-stack={count}
            className={`compact-light-stack ${isDark ? 'compact-light-stack--dark' : 'compact-light-stack--light'}`}
            aria-hidden
        >
            {Array.from({ length: 3 }, (_, index) => {
                const size = sizes?.[index];
                return (
                    <i
                        key={index}
                        style={
                            size
                                ? { width: size.width, height: size.height }
                                : undefined
                        }
                    />
                );
            })}
        </div>
    );
}

export function GenResultStackFrame({
    count,
    expanded = false,
    isDark,
    children,
    backSizes,
}: {
    count: number;
    expanded?: boolean;
    isDark: boolean;
    children: ReactNode;
    backSizes?: CompactResultCardSize[];
}) {
    const backs = expanded ? 0 : backSizes?.length ? backSizes.length : stackBackCount(count);
    if (backs === 0 && !expanded) return children;

    return (
        <div className="relative z-[10] h-full w-full min-h-0 min-w-0">
            {backs > 0 ? (
                <GenResultStackBacks count={count} isDark={isDark} sizes={expanded ? undefined : backSizes} />
            ) : null}
            <div className="relative z-[1] h-full w-full overflow-hidden rounded-2xl">
                {children}
            </div>
        </div>
    );
}
