import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Image as ImageIcon, Video } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { ChatGenerationPrefsContent } from '../../components/panels/ChatGenerationPrefsContent';
import { summarizeChatAgentGenPrefs, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHarnessImagePrefs({ prefs, onChange, imageConfigs, videoConfigs, isDark, editImage = false, disabled }: {
    prefs: ChatAgentGenPrefs;
    onChange: (next: ChatAgentGenPrefs) => void;
    imageConfigs: ApiConfig[];
    videoConfigs?: ApiConfig[];
    isDark: boolean;
    editImage?: boolean;
    disabled?: boolean;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const anchorRef = useRef<HTMLButtonElement>(null);
    const isVideo = prefs.mediaType === 'video';
    const baseTitle = tUi(isVideo ? "视频生成设置" : "图片生成设置");
    const summary = summarizeChatAgentGenPrefs(prefs);
    const buttonTitle = summary ? `${baseTitle} · ${summary}` : baseTitle;
    useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (anchorRef.current?.contains(target) || target?.closest('[data-harness-image-prefs], [data-platform-group-picker-menu], .model-source-popover')) return;
            setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setOpen(false);
            anchorRef.current?.focus();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    return <>
        <button ref={anchorRef} type="button" className="harness-composer-action" disabled={disabled}
            title={buttonTitle} aria-label={baseTitle} aria-expanded={open} aria-haspopup="dialog"
            onClick={() => setOpen(!open)}>
            {isVideo ? <Video size={14} /> : <ImageIcon size={14} />}<span>{tUi(isVideo ? "生视频" : "生图")}</span><ChevronDown size={12} />
        </button>
        <FloatingPortalMenu open={open} anchorRef={anchorRef} isDark={isDark} placement="auto" gap={8}
            unstyled zIndex={10250} dataPortalAttr="data-harness-image-prefs"
            className={`harness-picker harness-image-picker ${isDark ? 'is-dark' : ''}`}>
            <ChatGenerationPrefsContent prefs={prefs} onChange={next => onChange({ ...next, mediaType: prefs.mediaType })}
                imageConfigs={imageConfigs} videoConfigs={videoConfigs} editImage={editImage}
                allowAutoSelection={!editImage} showRunMode={!editImage} lockMedia isDark={isDark} onClose={() => setOpen(false)} />
        </FloatingPortalMenu>
    </>;
}
