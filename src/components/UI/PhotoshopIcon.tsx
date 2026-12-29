import type { SVGProps } from 'react';

export function PhotoshopIcon({ size = 24, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
    return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
        <rect x="2" y="2" width="28" height="28" rx="6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M9 23V10h4.2a4 4 0 0 1 0 8H9m15-3.6c-1.4-1.2-5.7-1.1-5.7 1.3 0 2.6 5.7 1.1 5.7 4 0 2.7-4.4 3-6 1.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>;
}
