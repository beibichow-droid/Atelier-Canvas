import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

/** 侧栏行级进行中状态：2×2 四点顺时针渐变追逐指示器。 */
export function StudioBusyDots({ className = 'studio-row-busy' }: { className?: string }) {
    useUiLanguage();
    return (
        <svg
            className={className}
            width={12}
            height={12}
            viewBox="0 0 12 12"
            fill="currentColor"
            role="img"
            aria-label={tUi('进行中')}
        >
            <circle cx="3" cy="3" r="2" />
            <circle cx="9" cy="3" r="2" />
            <circle cx="3" cy="9" r="2" />
            <circle cx="9" cy="9" r="2" />
        </svg>
    );
}
