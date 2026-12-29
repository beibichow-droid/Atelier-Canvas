import React, { useCallback, useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { UPLOAD_SIZE_LIMIT_LABELS } from '../../../utils/uploadFileMetadata';
import './inputImageUploadSweep.css';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


function stopNodePointer(event: React.SyntheticEvent) {
    event.stopPropagation();
}

export function InputImageEmptyUploadButton({
    isDark,
    disabled,
    onPick,
}: {
    isDark: boolean;
    disabled?: boolean;
    onPick: () => void;
}) {
    useUiLanguage();
    return (
        <button
            type="button"
            disabled={disabled}
            aria-disabled={disabled}
            className={
                isDark
                    ? 'flex items-center gap-2 rounded-lg border border-zinc-500 bg-transparent px-4 py-2 text-zinc-100 hover:bg-zinc-800/60 disabled:cursor-not-allowed disabled:opacity-50'
                    : 'flex items-center gap-2 rounded-lg bg-black px-4 py-2 text-white hover:bg-[#1f1f1f] disabled:cursor-not-allowed disabled:opacity-50'
            }
            onClick={(event) => {
                stopNodePointer(event);
                if (!disabled) onPick();
            }}
            onPointerDown={stopNodePointer}
            onMouseDown={stopNodePointer}
        >
            <Upload size={16} strokeWidth={2} />
            <span className="text-sm font-medium">{tUi("上传")}</span>
        </button>
    );
}

export function InputImageEmptyUploadHints({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    return (
        <>
            <div className={`mt-2 text-center text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                {tUi("或拖放文件到此处")}<br />
                {tUi("或 Ctrl+V 粘贴")}</div>
            <div className={`mt-1 text-center text-[9px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                {tUi("支持图片、视频、音频")}</div>
            <div className={`mt-0.5 text-center text-[9px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                {tUi("图片 ")}{UPLOAD_SIZE_LIMIT_LABELS.image}{tUi(" · 视频 ")}{UPLOAD_SIZE_LIMIT_LABELS.video}{tUi(" · 音频 ")}{UPLOAD_SIZE_LIMIT_LABELS.audio}
            </div>
        </>
    );
}

/** 有预览时的上传态：暗色压一层 + 居中圆环 */
export function InputImageUploadBusyOverlay() {
    useUiLanguage();
    return (
        <div className="input-image-upload-busy" aria-hidden>
            <span className="input-image-upload-preview-mask" />
            <span className="input-image-upload-spinner" />
        </div>
    );
}

function uploadingCopy(
    isCropSplitPending?: boolean,
    mediaType?: string,
): { title: string; hint?: string } {
    if (isCropSplitPending) return { title: '切分中…' };
    const kind = String(mediaType || 'image').toLowerCase();
    if (kind === 'video') return { title: '视频上传中...', hint: '上传至云端素材库' };
    if (kind === 'audio') return { title: '音频上传中...', hint: '上传至云端素材库' };
    return { title: '图片上传中...', hint: '上传至云端素材库' };
}

export function InputImageUploadingState({
    isDark,
    isCropSplitPending,
    isOssUploading,
    previewUrl,
    mediaType,
}: {
    isDark: boolean;
    isCropSplitPending?: boolean;
    isOssUploading?: boolean;
    previewUrl?: string;
    mediaType?: string;
}) {
    useUiLanguage();
    const [decoded, setDecoded] = useState(false);
    const previewRef = React.useRef<HTMLImageElement | null>(null);
    useEffect(() => {
        setDecoded(false);
        const img = previewRef.current;
        if (img?.complete && img.naturalWidth > 0) setDecoded(true);
    }, [previewUrl]);

    const handleLoad = useCallback(() => {
        setDecoded(true);
    }, []);

    const showPreview = Boolean(previewUrl) && !isCropSplitPending;
    const previewReady = showPreview && decoded;
    const copy = uploadingCopy(isCropSplitPending, mediaType);
    const announce = isOssUploading && !isCropSplitPending ? `${copy.title} ${copy.hint ?? ''}`.trim() : copy.title;

    return (
        <div
            className={`input-image-upload-shell ${
                isDark ? 'input-image-upload-shell--dark' : 'input-image-upload-shell--light'
            }`}
            data-testid="upload-image-uploading-overlay"
            data-status={isCropSplitPending ? 'decoding' : 'uploading'}
            aria-busy
        >
            {showPreview ? (
                <img
                    ref={previewRef}
                    alt=""
                    aria-hidden={!decoded || undefined}
                    className="input-image-upload-preview"
                    decoding="async"
                    draggable={false}
                    src={previewUrl}
                    style={{ visibility: decoded ? 'visible' : 'hidden' }}
                    onLoad={handleLoad}
                />
            ) : null}
            {previewReady ? <InputImageUploadBusyOverlay /> : (
                <>
                    <span className="input-image-upload-spinner input-image-upload-spinner--inline" />
                    <div
                        className={`input-image-upload-copy ${
                            isDark ? 'text-white/38' : 'text-zinc-500'
                        }`}
                    >
                        <span className="input-image-upload-copy__title">{copy.title}</span>
                        {isOssUploading && copy.hint ? (
                            <span className="input-image-upload-copy__hint">{copy.hint}</span>
                        ) : null}
                    </div>
                </>
            )}
            <span aria-live="polite" className="input-image-upload-sr-only" role="status">
                {announce}
            </span>
        </div>
    );
}
