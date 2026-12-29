import React, { memo } from 'react';
import './historyGenerationProgress.css';

interface HistoryGenerationProgressProps {
    progress: number; // 0-100
    isDark?: boolean;
}

/**
 * 生成历史卡片的进度：不画卡片底色，只用一圈细描边勾出“将要出现的那张图”。
 * 描边沿边框按进度画出，中心是细体百分比。
 * 外层预览区需为 relative，SVG 铺满它。
 */
const HistoryGenerationProgressComponent: React.FC<HistoryGenerationProgressProps> = ({ progress, isDark = true }) => {
    const pct = Math.min(100, Math.max(0, Math.round(Number.isFinite(progress) ? progress : 0)));
    return (
        <div className={`hgp ${isDark ? 'hgp--dark' : 'hgp--light'}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <svg className="hgp-frame" aria-hidden>
                <rect className="hgp-frame-track" pathLength={100} />
                <rect className="hgp-frame-fill" pathLength={100} style={{ strokeDashoffset: 100 - pct }} />
            </svg>
            <span className="hgp-pct">
                {pct}
                <span className="hgp-unit">%</span>
            </span>
        </div>
    );
};

export const HistoryGenerationProgress = memo(HistoryGenerationProgressComponent);

export default HistoryGenerationProgress;
