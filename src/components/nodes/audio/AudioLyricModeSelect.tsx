import React, { useRef } from 'react';
import { FileText, Music2, Sparkles } from 'lucide-react';
import {
    MUSIC_LYRIC_MODE_OPTIONS,
    type MusicLyricMode,
} from '../../../utils/audioNodeScene';
import { AudioNodePortalMenu } from './AudioNodePortalMenu';
import { AudioSegmentedControl } from './AudioSegmentedControl';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type DropdownActive = { nodeId: string; type: string } | null;

const MODE_ICONS: Record<MusicLyricMode, React.ReactNode> = {
    auto: <Sparkles size={14} className="shrink-0" />,
    custom: <FileText size={14} className="shrink-0" />,
    instrumental: <Music2 size={14} className="shrink-0" />,
};

export const AudioLyricModeSelect: React.FC<{
    nodeId: string;
    lyricMode: MusicLyricMode;
    isDark: boolean;
    disabled?: boolean;
    dropdownBtnClass: string;
    activeDropdown: DropdownActive;
    setActiveDropdown: React.Dispatch<React.SetStateAction<DropdownActive>>;
    onChange: (mode: MusicLyricMode) => void;
    modes?: readonly MusicLyricMode[];
}> = ({
    nodeId,
    lyricMode,
    isDark,
    disabled = false,
    dropdownBtnClass,
    activeDropdown,
    setActiveDropdown,
    onChange,
    modes,
}) => {
    useUiLanguage();
    const btnRef = useRef<HTMLButtonElement>(null);
    const open = activeDropdown?.nodeId === nodeId && activeDropdown.type === 'music-lyric-mode';
    const visibleOptions = MUSIC_LYRIC_MODE_OPTIONS.filter((opt) => !modes || modes.includes(opt.id));
    const current = visibleOptions.find((opt) => opt.id === lyricMode) || visibleOptions[0] || MUSIC_LYRIC_MODE_OPTIONS[0];

    return (
        <div className="relative shrink-0" data-model-select-area>
            <button
                ref={btnRef}
                type="button"
                title={tUi("歌词模式")}
                disabled={disabled}
                onClick={(e) => {
                    e.stopPropagation();
                    if (disabled) return;
                    setActiveDropdown(open ? null : { nodeId, type: 'music-lyric-mode' });
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={`${dropdownBtnClass} flex h-8 items-center gap-1.5 rounded border px-2 text-[10px]`}
            >
                {MODE_ICONS[lyricMode]}
                <span className="max-w-[72px] truncate">{tUi(current.label)}</span>
            </button>
            <AudioNodePortalMenu open={open} anchorRef={btnRef} isDark={isDark} menuWidth={340} maxHeight={220}>
                <div className="flex flex-col gap-1.5 p-2">
                    <div className={`px-1 text-xs font-medium ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                        {tUi("歌词")}</div>
                    <AudioSegmentedControl
                        isDark={isDark}
                        disabled={disabled}
                        value={lyricMode}
                        options={visibleOptions.map((opt) => ({ value: opt.id, label: opt.label }))}
                        onChange={(next) => {
                            onChange(next);
                            setActiveDropdown(null);
                        }}
                    />
                </div>
            </AudioNodePortalMenu>
        </div>
    );
};
