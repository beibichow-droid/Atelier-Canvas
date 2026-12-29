import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/** Adobe 系列原版配色方块图标（深色底 + 品牌色缩写）。 */
function adobeIcon(letters: string, background: string, foreground: string) {
    return function AdobeBrandIcon({ size = 24, ...props }: IconProps) {
        return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
            <rect width="240" height="234" rx="42.5" fill={background} />
            <text x="120" y="162" textAnchor="middle" fill={foreground} fontFamily="'Segoe UI', 'Helvetica Neue', Arial, sans-serif" fontSize="118" fontWeight="700" letterSpacing="-4">{letters}</text>
        </svg>;
    };
}

export const InDesignBrandIcon = adobeIcon('Id', '#49021F', '#FF3366');
export function AfterEffectsBrandIcon({ size = 24, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
        <rect width="240" height="234" rx="46" fill="#00005B" />
        <text x="120" y="159" textAnchor="middle" fill="#9B9BFF" fontFamily="'Segoe UI', 'Inter', 'Helvetica Neue', Arial, sans-serif" fontSize="116" fontWeight="700" letterSpacing="-5">Ae</text>
    </svg>;
}
export const PremiereBrandIcon = adobeIcon('Pr', '#00005B', '#9999FF');

export function FigmaBrandIcon({ size = 24, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
        <rect width="240" height="234" rx="42.5" fill="#1E1E1E" />
        <g transform="translate(87 42)">
            <path d="M17 150a17 17 0 0 0 17-17v-17H17a17 17 0 0 0 0 34z" fill="#0ACF83" />
            <path d="M0 99a17 17 0 0 1 17-17h17v34H17A17 17 0 0 1 0 99z" fill="#A259FF" />
            <path d="M0 65a17 17 0 0 1 17-17h17v34H17A17 17 0 0 1 0 65z" fill="#F24E1E" />
            <path d="M34 48h17a17 17 0 0 1 0 34H34z" fill="#FF7262" />
            <path d="M68 99a17 17 0 1 1-34 0 17 17 0 0 1 34 0z" fill="#1ABCFE" />
        </g>
    </svg>;
}

export function BlenderBrandIcon({ size = 24, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
        <rect width="240" height="234" rx="46" fill="#1C2430" />
        <g fill="none" stroke="#F5792A" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round">
            <path d="M104 66l49 36" />
            <path d="M52 110h68" />
            <path d="M74 166l39-34" />
        </g>
        <circle cx="141" cy="129" r="44" fill="#F5792A" />
        <circle cx="141" cy="129" r="26" fill="#FFFFFF" />
        <circle cx="141" cy="129" r="14" fill="#265787" />
    </svg>;
}

/** 非 Adobe 软件的品牌色字标图标。 */
function badgeIcon(letters: string, background: string, foreground: string, fontSize = 110) {
    return function BadgeBrandIcon({ size = 24, ...props }: IconProps) {
        return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
            <rect width="240" height="234" rx="42.5" fill={background} />
            <text x="120" y={117 + fontSize * 0.36} textAnchor="middle" fill={foreground} fontFamily="'Segoe UI', 'Helvetica Neue', Arial, sans-serif" fontSize={fontSize} fontWeight="800" letterSpacing="-4">{letters}</text>
        </svg>;
    };
}

export const HoudiniBrandIcon = badgeIcon('H', '#1B1B1B', '#FF4713', 130);
export function MayaBrandIcon({ size = 24, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
        <rect width="240" height="234" rx="46" fill="#0A333E" />
        <path d="M56 168V66h25l39 58 39-58h25v102h-23v-64l-33 48h-16l-33-48v64z" fill="#37C5C9" />
    </svg>;
}
export const TouchDesignerBrandIcon = badgeIcon('TD', '#111111', '#F2F2F2', 96);

export function UnrealBrandIcon({ size = 24, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
        <rect width="240" height="234" rx="46" fill="#0E1220" />
        <circle cx="120" cy="117" r="71" fill="none" stroke="#E8EDF7" strokeWidth="9" />
        <text x="120" y="158" textAnchor="middle" fill="#F4F7FC" fontFamily="Georgia, 'Times New Roman', serif" fontSize="116" fontWeight="700">U</text>
    </svg>;
}

export function UnityBrandIcon({ size = 24, ...props }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 240 234" aria-hidden="true" {...props}>
        <rect width="240" height="234" rx="46" fill="#1C232D" />
        <g fill="none" stroke="#F0F4FA" strokeWidth="12" strokeLinejoin="round" strokeLinecap="round">
            <path d="M120 48l60 35v68l-60 35-60-35V83z" />
            <path d="M120 117l60-34M120 117v69M120 117L60 83" />
        </g>
    </svg>;
}
