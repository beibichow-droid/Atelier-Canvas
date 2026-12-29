import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { validateKlingMotionVideo } from '../../utils/klingMotionVideoValidation';
import { captureVideoPosterDataUrl } from '../../utils/image';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import type { MotionDraft } from './studioMotionControl';

export function useMotionVideoPreparation(draft: MotionDraft, setDraft: Dispatch<SetStateAction<MotionDraft>>) {
    const [globalOss, setGlobalOss] = useState(isGlobalOssUploadEnabled);
    const [revision, setRevision] = useState(0);
    const [state, setState] = useState<{ file?: File; phase: 'checking' | 'trimming' | 'uploading' | 'ready' | 'error'; duration?: number; error?: string }>({ phase: 'ready' });
    useEffect(() => {
        const sync = () => setGlobalOss(isGlobalOssUploadEnabled());
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);
    const hosted = globalOss || draft.useHosting;
    useEffect(() => {
        const file = draft.videoFile;
        if (!file) return;
        let active = true;
        setState({ file, phase: 'checking' });
        void (async () => {
            try {
                const duration = await validateKlingMotionVideo(file, { allowTrim: true });
                if (!active) return;
                if (duration > 10) { setState({ file, phase: 'trimming', duration }); return; }
                const previewUrl = URL.createObjectURL(file);
                let poster = '';
                try { poster = await captureVideoPosterDataUrl(previewUrl); } catch { /* A missing poster does not invalidate a video. */ }
                finally { URL.revokeObjectURL(previewUrl); }
                if (!active) return;
                setDraft(current => current.videoFile === file ? { ...current, videoPoster: poster } : current);
                let videoUrl = draft.videoUrl;
                if (hosted && !videoUrl) {
                    setState({ file, phase: 'uploading' });
                    const { uploadKlingPanelFileToMediaHosting } = await import('../../utils/agentAliyunOssMedia');
                    if (!active) return;
                    videoUrl = await uploadKlingPanelFileToMediaHosting(file, 'video');
                }
                if (!active) return;
                setDraft(current => current.videoFile === file ? { ...current, videoUrl } : current);
                setState({ file, phase: 'ready' });
            } catch (error) {
                if (active) setState({ file, phase: 'error', error: error instanceof Error ? error.message : '视频准备失败，请重试。' });
            }
        })();
        return () => { active = false; };
    }, [draft.videoFile, hosted, revision, setDraft]);
    const phase = draft.videoFile && state.file !== draft.videoFile ? 'checking' : state.phase;
    return { ready: !draft.videoFile || (state.file === draft.videoFile && phase === 'ready' && (!hosted || Boolean(draft.videoUrl))),
        label: !draft.videoFile ? '' : phase === 'checking' ? '正在检查视频…' : phase === 'trimming' ? '请选择 3–10 秒的动作片段' : phase === 'uploading' ? '正在上传视频…' : phase === 'error' ? state.error || '视频准备失败' : hosted ? '视频已上传' : '视频已就绪',
        trim: draft.videoFile && state.file === draft.videoFile && phase === 'trimming' ? { file: draft.videoFile, duration: state.duration! } : null,
        failed: Boolean(draft.videoFile && state.file === draft.videoFile && phase === 'error'),
        retry: () => setRevision(value => value + 1) };
}
