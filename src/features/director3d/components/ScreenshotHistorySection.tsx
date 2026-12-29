import React, { useState } from 'react';
import { Image, Send, Trash2 } from 'lucide-react';
import type { CameraObject } from '../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface ScreenshotHistorySectionProps {
    camera: CameraObject | null;
    onDelete: (cameraId: string, screenshotId: string) => void;
    onSendToCanvas?: (dataUrl: string, cameraName: string) => void | Promise<void>;
}

export const ScreenshotHistorySection: React.FC<ScreenshotHistorySectionProps> = ({
    camera,
    onDelete,
    onSendToCanvas,
}) => {
    useUiLanguage();
    const [sendingShotId, setSendingShotId] = useState<string | null>(null);

    const handleSend = async (shotId: string, dataUrl: string, cameraName: string) => {
        if (!onSendToCanvas || sendingShotId) return;
        setSendingShotId(shotId);
        try {
            await onSendToCanvas(dataUrl, cameraName);
        } finally {
            setSendingShotId(null);
        }
    };

    const screenshots = camera?.screenshots ?? [];
    const cameraName = camera?.name ?? '主机位';

    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-400">
                <Image size={13} />
                {tUi("截图记录 · ")}{cameraName}
            </div>
            {screenshots.length === 0 ? (
                <div className="rounded-lg border border-dashed border-white/[0.08] bg-white/[0.02] p-4 text-center text-[10px] text-zinc-600">
                    {tUi("暂无截图，使用底部相机按钮拍摄")}</div>
            ) : (
                <div className="space-y-2">
                    {screenshots.map((shot) => (
                        <div key={shot.id} className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#242424]">
                            <div className="relative">
                                <img src={shot.dataUrl} alt={shot.cameraName} className="aspect-video w-full object-cover" />
                                <button
                                    type="button"
                                    className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-md border border-white/10 bg-black/70 text-zinc-400 shadow-sm transition hover:border-red-400/30 hover:text-red-300"
                                    onClick={() => camera && onDelete(camera.id, shot.id)}
                                    title={tUi("删除截图")}
                                >
                                    <Trash2 size={13} />
                                </button>
                            </div>
                            {onSendToCanvas && (
                                <button
                                    type="button"
                                    className="flex w-full items-center justify-center gap-1.5 border-t border-white/[0.06] bg-white/[0.025] px-2 py-2 text-[10px] text-zinc-400 transition hover:bg-white/[0.05] hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                                    disabled={sendingShotId === shot.id}
                                    onClick={() => void handleSend(shot.id, shot.dataUrl, shot.cameraName)}
                                >
                                    <Send size={12} />
                                    {sendingShotId === shot.id ? tUi("发送中…") : tUi("发送到画布")}
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};
