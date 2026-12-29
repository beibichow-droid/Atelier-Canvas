import React from 'react';

export type ConnectionCommitGlowSide = 'left' | 'right' | 'both';

export interface ConnectionCommitGlowProps {
    /** 连线从左侧进入 → 光带向左扫到右；从右侧连出 → 反向 */
    side?: ConnectionCommitGlowSide;
    isDark?: boolean;
    className?: string;
}

/**
 * 连线成功：仅顶/底边一条光带横向扫过（左→右或右→左），带外侧 blur 光晕，播一次后由父级卸载。
 */
export const ConnectionCommitGlow: React.FC<ConnectionCommitGlowProps> = ({
    side = 'left',
    isDark = true,
    className = '',
}) => {
    const sweepDir = side === 'right' ? 'rtl' : 'ltr';

    return (
        <div
            className={[
                'node-connect-commit-glow',
                'pointer-events-none',
                'absolute',
                'inset-0',
                'rounded-[inherit]',
                isDark ? 'node-connect-commit-glow--dark' : 'node-connect-commit-glow--light',
                className,
            ]
                .filter(Boolean)
                .join(' ')}
            data-sweep-dir={sweepDir}
            aria-hidden
        >
            <div className="node-connect-commit-glow__halo" />
            <div className="node-connect-commit-glow__edge node-connect-commit-glow__edge--top">
                <div className="node-connect-commit-glow__band node-connect-commit-glow__band--core" />
                <div className="node-connect-commit-glow__band node-connect-commit-glow__band--bloom" />
            </div>
            <div className="node-connect-commit-glow__edge node-connect-commit-glow__edge--bottom">
                <div className="node-connect-commit-glow__band node-connect-commit-glow__band--core" />
                <div className="node-connect-commit-glow__band node-connect-commit-glow__band--bloom" />
            </div>
        </div>
    );
};
