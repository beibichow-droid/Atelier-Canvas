/**
 * CatLogo - 顶栏品牌 Logo（静态图）
 */

import React from 'react';
import brandLogoLight from '../../assets/brand-logo.png';
import brandLogoDark from '../../assets/brand-logo-dark.png';

interface CatLogoProps {
    isDark: boolean;
    size?: number;
    /** 保留兼容；当前 Logo 为静态图，不再播放动画 */
    animated?: boolean;
}

export const CatLogo: React.FC<CatLogoProps> = ({ isDark, size = 32 }) => (
    <img
        src={isDark ? brandLogoDark : brandLogoLight}
        width={size}
        height={size}
        alt=""
        draggable={false}
        className="flex-shrink-0 rounded-full object-cover"
        aria-hidden
    />
);

export default CatLogo;
