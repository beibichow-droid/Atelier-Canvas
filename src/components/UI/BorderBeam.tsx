import React from 'react';

export type BorderBeamMode = 'commit' | 'hover';
export type BorderBeamSide = 'left' | 'right' | 'both';

export interface BorderBeamProps {
    /** commit：连接完成后短时循环；hover：拉线悬停时持续循环 */
    mode?: BorderBeamMode;
    /** left：光带反向（连线从左侧进入，对齐 qiaodomayi flow-reverse） */
    side?: BorderBeamSide;
    isDark?: boolean;
    className?: string;
}

/**
 * qiaodomayi flowing-border：白芯光带 + 8px 外发光，沿节点边缘横向循环。
 * 挂载即点亮（由调用方控制显隐），不依赖 :hover。
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
    mode = 'commit',
    side = 'both',
    isDark = true,
    className = '',
}) => (
    <div
        className={[
            'node-border-beam',
            'pointer-events-none',
            'absolute',
            'inset-0',
            mode === 'hover' ? 'node-border-beam--hover' : 'node-border-beam--commit',
            side === 'left' ? 'node-border-beam--reverse' : '',
            isDark ? 'node-border-beam--dark' : 'node-border-beam--light',
            className,
        ]
            .filter(Boolean)
            .join(' ')}
        data-connect-glow-side={side}
        aria-hidden
    />
);
