import type { StudioDesignThemeId } from './studioDesignThemes';
import { StudioThemeMotif } from './StudioThemeMotif';

// A single static mark on landing/library pages; never repeated in the canvas node tree.
export function StudioThemeMark({ theme }: { theme: StudioDesignThemeId }) {
    return <svg className="studio-theme-mark" viewBox="0 0 150 110" fill="none" aria-hidden="true">
        <StudioThemeMotif theme={theme} />
        {theme === 'paper' && <g stroke="currentColor" strokeWidth="1.1">
            <path d="m25 84 5-47 64 4-4 47Z" fill="var(--design-surface)" /><path d="m25 84 64 4 8-4M35 46l40 3m-40 5 36 2m-37 6 27 2M88 83l21-49" />
            <path d="M98 59q-27-20-4-31 11 10 4 31Zm7-17q6-27 25-15-3 15-25 15Zm-17 39q-25-12-15-27 18 3 15 27Z" fill="var(--studio-content-hover)" />
            <path d="m116 70-4 20h18l-4-20Zm-3 3h13" stroke="var(--studio-design-decoration)" /><path d="M29 97h94" stroke="var(--design-line)" />
        </g>}
        {theme === 'ink' && <g stroke="currentColor" strokeLinecap="round">
            <path d="m14 79 27-36 15 14 23-32 45 54" strokeWidth="12" opacity=".09" />
            <path d="m29 80 29-37 37 39m-31-12 23-42 38 57" strokeWidth="5" opacity=".21" />
            <path d="M25 92q39-8 93 0" opacity=".25" /><path d="m29 76 5-35m0 6-12-6m11 16 14-10" strokeWidth="1.2" />
            <rect x="122" y="26" width="12" height="19" rx="1" fill="var(--studio-design-decoration)" stroke="none" /><path d="M125 29v12h6m-6-7h6v-5h-3v12" stroke="var(--design-bg)" strokeWidth=".7" />
        </g>}
        {theme === 'risograph' && <g>
            <circle cx="99" cy="40" r="26" fill="var(--studio-design-decoration)" opacity=".56" />
            <path d="m34 83 48-66 42 65Z" fill="currentColor" opacity=".66" /><path d="M17 91h103v6H17Z" fill="var(--studio-design-decoration)" />
            <path d="m31 81 50-66 43 66Z" stroke="currentColor" opacity=".65" /><path d="M18 36h14m-7-7v14m103 30h12m-6-6v12" stroke="currentColor" />
        </g>}
        {theme === 'blueprint' && <g stroke="currentColor" strokeWidth=".8">
            <path d="M17 91V17h116v74ZM22 86V22h106v64Z" /><path d="M17 76h116m-35 0v15M57 17v74" opacity=".45" />
            <circle cx="80" cy="49" r="21" /><path d="M80 23v52M54 49h52M34 27v42m-3-42h6m-6 42h6" strokeDasharray="4 2" /><path d="M41 102h79m-79-3v6m79-6v6" />
            <text x="100" y="86" fill="currentColor" stroke="none" fontSize="6" fontFamily="monospace">01 / A</text>
        </g>}
        {theme === 'art-deco' && <g stroke="currentColor" strokeWidth="1">
            <path d="M25 94V44l50-32 50 32v50Zm7-7V48l43-28 43 28v39Z" /><path d="M49 94V47h9V35h34v12h9v47M75 35v59M25 94h100" />
            <path d="M75 12V2m-20 23L44 5m51 20L106 5M32 37 14 19m104 18 18-18" opacity=".6" /><path d="m69 73 6-10 6 10-6 10Z" fill="currentColor" /><path d="M41 102h68" opacity=".6" />
        </g>}
    </svg>;
}
