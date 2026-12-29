import { useCallback, useEffect, useState } from 'react';
import {
    setSeedanceVideoUrlFallbackOpener,
    type SeedanceVideoUrlFallbackRequest,
} from '../../utils/seedanceVideoUrlFallbackBridge';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = {
    isDark: boolean;
};

/**
 * 全局挂载：任意视频上传失败（Seedance / Kling / Motion Control / 视频分析等）时展示同一 URL 输入弹窗。
 */
export function SeedanceVideoUrlFallbackHost({ isDark }: Props) {
    useUiLanguage();
    const [req, setReq] = useState<SeedanceVideoUrlFallbackRequest | null>(null);
    const [urlInput, setUrlInput] = useState('');
    const [hint, setHint] = useState('');

    useEffect(() => {
        setSeedanceVideoUrlFallbackOpener((r) => {
            setUrlInput('');
            setHint('');
            setReq(r);
        });
        return () => setSeedanceVideoUrlFallbackOpener(null);
    }, []);

    const handleFinish = useCallback(
        (result: string | null) => {
            req?.resolve(result);
            setReq(null);
            setUrlInput('');
            setHint('');
        },
        [req]
    );

    const handleSubmit = useCallback(() => {
        const t = urlInput.trim();
        if (!t) {
            setHint('请输入公网视频 URL');
            return;
        }
        if (!/^https?:\/\//i.test(t)) {
            setHint('请以 http:// 或 https:// 开头');
            return;
        }
        handleFinish(t);
    }, [urlInput, handleFinish]);

    if (!req) return null;

    return (
        <div
            className="fixed inset-0 z-[20000] flex items-center justify-center bg-black/55 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="seedance-video-fallback-title"
            onClick={() => handleFinish(null)}
            onKeyDown={(e) => {
                if (e.key === 'Escape') handleFinish(null);
            }}
        >
            <div
                className={`w-full max-w-lg rounded-xl border shadow-2xl p-4 space-y-3 ${
                    isDark ? 'bg-[#18181b] border-zinc-700 text-zinc-100' : 'bg-white border-zinc-200 text-zinc-900'
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                <h3 id="seedance-video-fallback-title" className="text-sm font-semibold">
                    {tUi("视频上传失败 · 使用公网直链")}</h3>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi("自动上传到当前 API（如 /v1/files）失败。请粘贴")}<strong>{tUi("可直接下载")}</strong>{tUi("的 ")}<code className="text-[11px]">https://</code>{' '}
                    {tUi("视频地址（建议 .mp4 / .mov）。Streamable 可填观看页（streamable.com/xxxx），将尝试解析为 CDN 直链。")}</p>
                <div
                    className={`text-[10px] rounded-lg p-2 max-h-28 overflow-auto font-mono whitespace-pre-wrap break-all ${
                        isDark ? 'bg-zinc-900/80 text-zinc-400' : 'bg-zinc-100 text-zinc-600'
                    }`}
                >
                    {req.errorMessage || tUi("（无详细错误）")}
                </div>
                <div>
                    <label
                        className={`block text-[10px] uppercase tracking-wide mb-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                    >
                        {tUi("公网视频 URL")}</label>
                    <input
                        type="url"
                        value={urlInput}
                        onChange={(e) => {
                            setUrlInput(e.target.value);
                            setHint('');
                        }}
                        placeholder={tUi("https://…/video.mp4 或 https://streamable.com/xxxx")}
                        className={`w-full px-3 py-2 text-xs rounded-lg border outline-none focus:border-blue-500 ${
                            isDark
                                ? 'bg-zinc-900 border-zinc-600 text-zinc-100 placeholder-zinc-600'
                                : 'bg-white border-zinc-300 text-zinc-900 placeholder-zinc-400'
                        }`}
                        autoFocus
                    />
                    {hint ? <p className="mt-1 text-[11px] text-red-500">{hint}</p> : null}
                </div>
                <div className="flex justify-end gap-2 pt-1">
                    <button
                        type="button"
                        onClick={() => handleFinish(null)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                            isDark
                                ? 'text-zinc-300 hover:bg-zinc-800 border border-zinc-600'
                                : 'text-zinc-700 hover:bg-zinc-100 border border-zinc-300'
                        }`}
                    >
                        {tUi("取消")}</button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-500"
                    >
                        {tUi("使用此链接继续")}</button>
                </div>
            </div>
        </div>
    );
}
