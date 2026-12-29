import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenPreviewImageModalProps = {
    previewImageUrl: string;
    onClose: () => void;
};

/** 生成节点大图预览：点击遮罩关闭、滚轮缩放、中键拖拽 */
export function GenPreviewImageModal({
    previewImageUrl,
    onClose,
}: GenPreviewImageModalProps) {
    useUiLanguage();
    const [previewScale, setPreviewScale] = useState(1);
    const [previewTranslate, setPreviewTranslate] = useState({ x: 0, y: 0 });
    const [previewPanning, setPreviewPanning] = useState(false);
    const previewPanStartRef = useRef({ x: 0, y: 0, translateX: 0, translateY: 0 });
    useEffect(() => {
        setPreviewScale(1);
        setPreviewTranslate({ x: 0, y: 0 });
        setPreviewPanning(false);
    }, [previewImageUrl]);
    useEffect(() => {
        if (!previewPanning) return;
        const handleMove = (e: MouseEvent) => {
            const start = previewPanStartRef.current;
            setPreviewTranslate({
                x: start.translateX + e.clientX - start.x,
                y: start.translateY + e.clientY - start.y,
            });
        };
        const handleUp = () => setPreviewPanning(false);
        window.addEventListener('mousemove', handleMove);
        window.addEventListener('mouseup', handleUp);
        window.addEventListener('blur', handleUp);
        return () => {
            window.removeEventListener('mousemove', handleMove);
            window.removeEventListener('mouseup', handleUp);
            window.removeEventListener('blur', handleUp);
        };
    }, [previewPanning]);
    const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setPreviewScale((s) => Math.min(5, Math.max(0.2, s + (e.deltaY > 0 ? -0.15 : 0.15))));
    };
    const onMouseDown = (e: React.MouseEvent) => {
        if (e.button !== 1) return;
        e.preventDefault();
        previewPanStartRef.current = {
            x: e.clientX, y: e.clientY,
            translateX: previewTranslate.x, translateY: previewTranslate.y,
        };
        setPreviewPanning(true);
    };
    const onAuxClick = (e: React.MouseEvent) => {
        if (e.button === 1) e.preventDefault();
    };
    // React 17+ 将 wheel 以 passive 方式绑定在根容器上，合成事件的 preventDefault 无效，
    // 会导致预览滚轮缩放时底层画布同步缩放。改用原生非 passive 监听并手动 preventDefault。
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const onWheelRef = useRef(onWheel);
    onWheelRef.current = onWheel;

    useEffect(() => {
        const el = viewportRef.current;
        if (!el) return;
        const handleWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            onWheelRef.current(e);
        };
        el.addEventListener('wheel', handleWheel, { passive: false });
        return () => el.removeEventListener('wheel', handleWheel);
    }, []);

    return (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="absolute inset-0 z-0" onClick={onClose} aria-hidden />
            <button
                onClick={onClose}
                className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white transition-colors pointer-events-auto"
            >
                <X size={20} />
            </button>
            <div
                className="relative flex items-center justify-center pointer-events-none z-10 overflow-hidden"
                style={{ cursor: previewPanning ? 'grabbing' : previewScale > 1 ? 'grab' : 'zoom-out' }}
            >
                <div
                    ref={viewportRef}
                    className="pointer-events-auto select-none overflow-hidden flex items-center justify-center"
                    style={{ width: '90vw', height: '85vh', maxWidth: '100%', maxHeight: '100%' }}
                    onMouseDown={onMouseDown}
                    onAuxClick={onAuxClick}
                >
                    <img
                        src={previewImageUrl}
                        alt={tUi("预览")}
                        className="w-full h-full object-contain rounded-lg pointer-events-none"
                        style={{
                            transform: `scale(${previewScale}) translate(${previewTranslate.x}px, ${previewTranslate.y}px)`,
                            transition: previewPanning ? 'none' : 'transform 0.1s ease-out',
                        }}
                        draggable={false}
                    />
                </div>
            </div>
        </div>
    );
}