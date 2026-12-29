import { useCallback, useEffect, useState } from 'react';

export type GenPromptPreviewKind =
    | 'upstream'
    | 'lighting'
    | 'textEdit'
    | 'moveObject'
    | 'angle'
    | 'portraitTexture'
    | 'moodAdjust';
type Props = {
    summaries: Record<GenPromptPreviewKind, string>;
    storedPrompt: string;
    hideStoredPrompt: boolean;
};

/** 只管理预览选择，不持有草稿、不写文档，也不改变输入框挂载策略。 */
export function useGenPromptPreview({ summaries, storedPrompt, hideStoredPrompt }: Props) {
    const [selected, setSelected] = useState<GenPromptPreviewKind | null>(null);
    const selectedText = selected ? summaries[selected] : '';
    const active = selectedText ? selected : null;
    useEffect(() => {
        if (selected && !selectedText) setSelected(previous => previous === selected ? null : previous);
    }, [selected, selectedText]);
    const togglePreview = useCallback((kind: GenPromptPreviewKind) => {
        setSelected(previous => previous === kind ? null : kind);
    }, []);
    const setPreview = useCallback((kind: GenPromptPreviewKind, show: boolean) => {
        setSelected(previous => show ? kind : previous === kind ? null : previous);
    }, []);
    const setShowLightingPreview = useCallback((show: boolean) => setPreview('lighting', show), [setPreview]);
    const setShowTextEditPreview = useCallback((show: boolean) => setPreview('textEdit', show), [setPreview]);
    const setShowMoveObjectPreview = useCallback((show: boolean) => setPreview('moveObject', show), [setPreview]);
    const setShowAnglePreview = useCallback((show: boolean) => setPreview('angle', show), [setPreview]);
    const setShowPortraitTexturePreview = useCallback((show: boolean) => setPreview('portraitTexture', show), [setPreview]);
    const setShowMoodAdjustPreview = useCallback((show: boolean) => setPreview('moodAdjust', show), [setPreview]);
    return {
        togglePreview, setShowLightingPreview, setShowTextEditPreview, setShowMoveObjectPreview, setShowAnglePreview,
        setShowPortraitTexturePreview, setShowMoodAdjustPreview,
        showUpstreamTextPreview: selected === 'upstream', showLightingPreview: selected === 'lighting',
        showTextEditPreview: selected === 'textEdit', showMoveObjectPreview: selected === 'moveObject', showAnglePreview: selected === 'angle',
        showPortraitTexturePreview: selected === 'portraitTexture', showMoodAdjustPreview: selected === 'moodAdjust',
        showUpstreamPromptPreview: active === 'upstream', showLightingPromptPreview: active === 'lighting',
        showTextEditPromptPreview: active === 'textEdit', showMoveObjectPromptPreview: active === 'moveObject', showAnglePromptPreview: active === 'angle',
        showPortraitTexturePromptPreview: active === 'portraitTexture', showMoodAdjustPromptPreview: active === 'moodAdjust',
        promptInputValue: active ? selectedText : hideStoredPrompt ? '' : storedPrompt,
    };
}
