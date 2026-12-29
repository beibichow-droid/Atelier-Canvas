import React from 'react';
import {
    Clapperboard,
    Film,
    Globe2,
    Grid3x3,
    LayoutGrid,
    Maximize2,
    Package,
    PenTool,
    ScanFace,
    Smile,
    Sparkles,
    Sun,
    UserCircle,
    Users,
    Palette,
    type LucideIcon,
} from 'lucide-react';
import type { PromptTemplateIconId, PromptTemplateItem } from '../../config/promptTemplateLibrary';
import { ALL_PROMPT_TEMPLATES } from '../../config/promptTemplateLibrary';

interface InputImagePromptTemplateMenuProps {
    isDark: boolean;
    onSelect: (template: PromptTemplateItem) => void;
}

const ICON_MAP: Record<PromptTemplateIconId, LucideIcon> = {
    'grid3x3': Grid3x3,
    'grid3x3-hd': Sparkles,
    'layout-grid': LayoutGrid,
    'scan-face': ScanFace,
    package: Package,
    film: Film,
    sun: Sun,
    users: Users,
    smile: Smile,
    globe: Globe2,
    upscale: Maximize2,
    palette: Palette,
    clapperboard: Clapperboard,
    'user-circle': UserCircle,
    'pen-tool': PenTool,
};

function PromptTemplateMenuIcon({ icon, isDark }: { icon: PromptTemplateIconId; isDark: boolean }) {
    const Icon = ICON_MAP[icon];
    return (
        <span
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${
                isDark ? 'bg-white/10 text-zinc-300' : 'bg-zinc-100 text-zinc-600'
            }`}
            aria-hidden
        >
            <Icon size={12} strokeWidth={2.2} />
        </span>
    );
}

export const InputImagePromptTemplateMenu: React.FC<InputImagePromptTemplateMenuProps> = ({
    isDark,
    onSelect,
}) => {
    return (
        <div
            className={
                isDark
                    ? 'absolute left-1/2 top-full z-[200] mt-1 max-h-[min(22rem,70vh)] w-max min-w-[10rem] max-w-[12rem] -translate-x-1/2 overflow-y-auto rounded-lg border border-white/10 bg-[#1f1f1f] py-1 shadow-lg minimal-scrollbar'
                    : 'absolute left-1/2 top-full z-[200] mt-1 max-h-[min(22rem,70vh)] w-max min-w-[10rem] max-w-[12rem] -translate-x-1/2 overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-lg minimal-scrollbar'
            }
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
        >
            {ALL_PROMPT_TEMPLATES.map((item) => (
                <button
                    key={item.id}
                    type="button"
                    className={
                        isDark
                            ? 'flex w-full items-center gap-2 px-2.5 py-2 text-left text-xs text-zinc-100 transition-colors hover:bg-white/10'
                            : 'flex w-full items-center gap-2 px-2.5 py-2 text-left text-xs text-zinc-800 transition-colors hover:bg-zinc-100'
                    }
                    onClick={() => onSelect(item)}
                >
                    <PromptTemplateMenuIcon icon={item.icon} isDark={isDark} />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                </button>
            ))}
        </div>
    );
};
