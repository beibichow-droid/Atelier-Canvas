import { useId, type SVGProps } from 'react';

type MonoIconProps = SVGProps<SVGSVGElement> & {
    id: string;
    size?: number;
};

/** 简约单色软件标记（统一 currentColor、无彩色底块），用于连接器卡片与详情弹窗。 */
export function ConnectorMonoIcon({ id, size = 24, ...props }: MonoIconProps) {
    const rawId = useId();
    const maskId = `sc-mono-blender-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    switch (id) {
        case 'photoshop':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" fill="currentColor" aria-hidden="true" {...props}>
                    <path
                        transform="translate(120 117) scale(1.08) translate(-123 -112.5)"
                        d="M54 164.1V61.2c0-.7.3-1.1 1-1.1 1.7 0 3.3 0 5.6-.1 2.4-.1 4.9-.1 7.6-.2 2.7-.1 5.6-.1 8.7-.2 3.1-.1 6.1-.1 9.1-.1 8.2 0 15 1 20.6 3.1 5 1.7 9.6 4.5 13.4 8.2 3.2 3.2 5.7 7.1 7.3 11.4 1.5 4.2 2.3 8.5 2.3 13 0 8.6-2 15.7-6 21.3-4 5.6-9.6 9.8-16.1 12.2-6.8 2.5-14.3 3.4-22.5 3.4-2.4 0-4 0-5-.1s-2.4-.1-4.3-.1v32.1c.1.7-.4 1.3-1.1 1.4H55.2c-.8 0-1.2-.4-1.2-1.3zm21.8-84.7V113c1.4.1 2.7.2 3.9.2H85c3.5 0 7-.5 10.3-1.6 2.8-.8 5.3-2.5 7.2-4.7 1.8-2.1 2.7-5 2.7-8.7.1-2.6-.6-5.2-1.9-7.5-1.4-2.2-3.4-3.9-5.8-4.8-3.1-1.2-6.5-1.8-10-1.7-2.2 0-4.2 0-5.9.1-1.8-.1-3.1 0-3.8.1zM192 106.9c-3-1.6-6.2-2.7-9.6-3.4-3.7-.8-7.4-1.3-11.2-1.3-2-.1-4.1.2-6 .7-1.3.3-2.4 1-3.1 2-.5.8-.8 1.8-.8 2.7 0 .9.4 1.8 1 2.6.9 1.1 2.1 2 3.4 2.7 2.3 1.2 4.7 2.3 7.1 3.3 5.4 1.8 10.6 4.3 15.4 7.3 3.3 2.1 6 4.9 7.9 8.3 1.6 3.2 2.4 6.7 2.3 10.3.1 4.7-1.3 9.4-3.9 13.3-2.8 4-6.7 7.1-11.2 8.9-4.9 2.1-10.9 3.2-18.1 3.2-4.6 0-9.1-.4-13.6-1.3-3.5-.6-7-1.7-10.2-3.2-.7-.4-1.2-1.1-1.1-1.9v-17.4c0-.3.1-.7.4-.9.3-.2.6-.1.9.1 3.9 2.3 8 3.9 12.4 4.9 3.8 1 7.8 1.5 11.8 1.5 3.8 0 6.5-.5 8.3-1.4 1.6-.7 2.7-2.4 2.7-4.2 0-1.4-.8-2.7-2.4-4-1.6-1.3-4.9-2.8-9.8-4.7-5.1-1.8-9.8-4.2-14.2-7.2-3.1-2.2-5.7-5.1-7.6-8.5-1.6-3.2-2.4-6.7-2.3-10.2 0-4.3 1.2-8.4 3.4-12.1 2.5-4 6.2-7.2 10.5-9.2 4.7-2.4 10.6-3.5 17.7-3.5 4.1 0 8.3.3 12.4.9 3 .4 5.9 1.2 8.6 2.3.4.1.8.5 1 .9.1.4.2.8.2 1.2v16.3c0 .4-.2.8-.5 1-.9.2-1.4.2-1.8 0z"
                    />
                </svg>
            );
        case 'illustrator':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" fill="currentColor" aria-hidden="true" {...props}>
                    <path
                        transform="translate(120 117) scale(1.1) translate(-112 -114)"
                        d="M114.5 142H77.4l-7.6 23.5c-.2.9-1 1.5-1.9 1.4H49.1c-1.1 0-1.4-.6-1.1-1.8l32.1-92.4c.3-1 .6-2.1 1-3.3.4-2.1.6-4.3.6-6.5-.1-.5.3-1 .8-1.1H108.4c.8 0 1.2.3 1.3.8l36.4 102.7c.3 1.1 0 1.6-1 1.6h-20.8c-.7.1-1.4-.4-1.6-1.1L114.5 142zm-31.3-20.2h25.3c-.6-2.1-1.4-4.6-2.3-7.2-.9-2.7-1.8-5.6-2.7-8.6-1-3.1-1.9-6.1-2.9-9.2s-1.9-6-2.7-8.9c-.8-2.8-1.5-5.4-2.2-7.8h-.2c-.9 4.3-2 8.6-3.4 12.9-1.5 4.8-3 9.8-4.6 14.8-1.4 5.1-2.9 9.8-4.3 14zM163 80.5c-3.3.1-6.5-1.2-8.9-3.5-2.3-2.5-3.5-5.8-3.4-9.2-.1-3.4 1.2-6.6 3.6-8.9s5.6-3.5 8.9-3.5c3.9 0 6.9 1.2 9.1 3.5 2.2 2.4 3.4 5.6 3.3 8.9.1 3.4-1.1 6.7-3.5 9.2-2.3 2.4-5.7 3.7-9.1 3.5zm-11.7 85.2V93c0-.9.4-1.3 1.2-1.3h20.3c.8 0 1.2.5 1.2 1.3v72.7c0 1-.4 1.5-1.2 1.5h-20c-.9 0-1.5-.6-1.5-1.5z"
                    />
                </svg>
            );
        case 'after-effects':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" fill="currentColor" aria-hidden="true" {...props}>
                    <text
                        x="120"
                        y="165"
                        textAnchor="middle"
                        fontFamily="'Segoe UI', 'Inter', 'Helvetica Neue', Arial, sans-serif"
                        fontSize="140"
                        fontWeight="800"
                        letterSpacing="-7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                    >
                        Ae
                    </text>
                </svg>
            );
        case 'blender':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
                    <defs>
                        <mask id={maskId}>
                            <rect width="240" height="234" fill="#ffffff" />
                            <circle cx="141" cy="129" r="25" fill="#000000" />
                        </mask>
                    </defs>
                    <g transform="translate(120 117) scale(1.06) translate(-118.5 -119.5)">
                        <g mask={`url(#${maskId})`}>
                            <g fill="none" stroke="currentColor" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M104 66l49 36" />
                                <path d="M52 110h68" />
                                <path d="M74 166l39-34" />
                            </g>
                            <circle cx="141" cy="129" r="44" fill="currentColor" />
                        </g>
                        <circle cx="141" cy="129" r="13.5" fill="currentColor" />
                    </g>
                </svg>
            );
        case 'maya':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" fill="currentColor" aria-hidden="true" {...props}>
                    <path
                        transform="translate(120 117) scale(1.08) translate(-120 -117)"
                        d="M56 168V66h25l39 58 39-58h25v102h-23v-64l-33 48h-16l-33-48v64z"
                    />
                </svg>
            );
        case 'unreal':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
                    <circle cx="120" cy="117" r="69" fill="none" stroke="currentColor" strokeWidth="11.5" />
                    <text
                        x="120"
                        y="149"
                        textAnchor="middle"
                        fill="currentColor"
                        fontFamily="Georgia, 'Times New Roman', serif"
                        fontSize="94"
                        fontWeight="700"
                    >
                        U
                    </text>
                </svg>
            );
        case 'unity':
            return (
                <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
                    <g
                        transform="translate(120 117) scale(0.95) translate(-120 -117)"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="13"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                    >
                        <path d="M120 48l60 35v68l-60 35-60-35V83z" />
                        <path d="M120 117l60-34M120 117v69M120 117L60 83" />
                    </g>
                </svg>
            );
        default:
            return null;
    }
}
