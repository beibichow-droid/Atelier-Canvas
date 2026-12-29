import React from 'react';
import { Video, CheckCircle2 } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface VideoInputNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    frameSelectionRef: React.MutableRefObject<Record<string, number>>;
    setFrameContextMenu: React.Dispatch<React.SetStateAction<{
        visible: boolean;
        x: number;
        y: number;
        nodeId: string | null;
        frame: { url: string; time: number } | null;
    }>>;
}

const VideoInputNode: React.FC<VideoInputNodeProps> = ({
    node,
    isDark,
    updateNode,
    frameSelectionRef,
    setFrameContextMenu
}) => {
    useUiLanguage();
    const handleFileDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file && (file.type.startsWith('video/') || file.name.toLowerCase().endsWith('.webm'))) {
            const url = URL.createObjectURL(file);
            const video = document.createElement('video');
            // 从文件名提取节点名称（去除扩展名）
            const { extractNodeNameFromFileName } = await import('../../hooks/useFileDropHandler');
            const nodeName = extractNodeNameFromFileName(file.name);
            video.onloadedmetadata = () => {
                updateNode(node.id, { 
                    content: url,
                    videoFileName: file.name,
                    nodeName: nodeName,
                    videoMeta: { duration: video.duration, w: video.videoWidth, h: video.videoHeight }
                });
            };
            video.src = url;
        }
    };

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const url = URL.createObjectURL(file);
            const video = document.createElement('video');
            // 从文件名提取节点名称（去除扩展名）
            const { extractNodeNameFromFileName } = await import('../../hooks/useFileDropHandler');
            const nodeName = extractNodeNameFromFileName(file.name);
            video.onloadedmetadata = () => {
                updateNode(node.id, { 
                    content: url,
                    videoFileName: file.name,
                    nodeName: nodeName,
                    videoMeta: { duration: video.duration, w: video.videoWidth, h: video.videoHeight }
                });
            };
            video.src = url;
        }
    };

    const handleAutoExtract = async (fps: number) => {
        if (!node.content) return;
        const video = document.createElement('video');
        video.src = node.content;
        video.crossOrigin = 'anonymous';
        await new Promise(resolve => { video.onloadedmetadata = resolve; video.load(); });
        const duration = video.duration;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const frames: Array<{ url: string; time: number }> = [];
        updateNode(node.id, { extractingFrames: true });
        for (let t = 0; t < duration; t += 1 / fps) {
            video.currentTime = t;
            await new Promise(resolve => { video.onseeked = resolve; });
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx?.drawImage(video, 0, 0);
            frames.push({ url: canvas.toDataURL('image/jpeg', 0.8), time: t });
        }
        updateNode(node.id, { frames, extractingFrames: false });
    };

    const handleSmartExtract = async () => {
        if (!node.content) return;
        const video = document.createElement('video');
        video.src = node.content;
        video.crossOrigin = 'anonymous';
        await new Promise(resolve => { video.onloadedmetadata = resolve; video.load(); });
        const duration = video.duration;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const frames: Array<{ url: string; time: number }> = [];
        const numFrames = Math.min(30, Math.ceil(duration));
        updateNode(node.id, { extractingFrames: true });
        for (let i = 0; i < numFrames; i++) {
            const t = (i / numFrames) * duration;
            video.currentTime = t;
            await new Promise(resolve => { video.onseeked = resolve; });
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx?.drawImage(video, 0, 0);
            frames.push({ url: canvas.toDataURL('image/jpeg', 0.8), time: t });
        }
        updateNode(node.id, { frames, extractingFrames: false });
    };

    const frames = (node.frames as Array<{ url: string; time: number }>) || [];
    const currentSelected = (node.selectedKeyframes as Array<{ url: string; time: number }>) || [];
    const keyOf = (f: { url: string; time: number }) => `${f.time}-${f.url}`;

    return (
        <div
            className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto video-input-container ${
                isDark ? 'bg-[#1f1f1f]' : 'bg-white'
            }`}
            onDrop={handleFileDrop}
            onDragOver={(e) => e.preventDefault()}
        >
            <div className="flex items-center justify-between px-3 py-2 border-b text-xs font-semibold">
                <div className="flex items-center gap-1.5">
                    <Video size={13} className="text-blue-500" />
                    <span>{tUi("视频输入")}</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-zinc-500">
                    {(node.videoMeta as { duration?: number })?.duration ? <span>{tUi("时长 ")}{((node.videoMeta as { duration: number }).duration).toFixed(1)}s</span> : null}
                    {(node.videoMeta as { w?: number })?.w ? <span>{(node.videoMeta as { w: number }).w}x{(node.videoMeta as { h: number }).h}</span> : null}
                    {currentSelected.length > 0 ? <span className="text-blue-500">{tUi("关键帧 ")}{currentSelected.length}{tUi(" 个")}</span> : null}
                </div>
            </div>

            <div className="flex-1 flex flex-col gap-3 p-3 overflow-hidden min-h-0">
                {node.content ? (
                    <div className="space-y-2">
                        <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden flex items-center justify-center">
                            <video
                                src={node.content}
                                controls
                                className="w-full h-full object-contain"
                                onPlay={(e) => {
                                    const video = e.currentTarget;
                                    video.setAttribute('data-user-controlled', 'true');
                                    video.setAttribute('data-user-playing', 'true');
                                }}
                                onPause={(e) => {
                                    const video = e.currentTarget;
                                    video.setAttribute('data-user-controlled', 'true');
                                    video.setAttribute('data-user-playing', 'false');
                                }}
                                onDoubleClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                }}
                                draggable={false}
                                preload="metadata"
                                onMouseDown={(e) => e.stopPropagation()}
                            />
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <label
                                className={
                                    isDark
                                        ? 'px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer border bg-transparent text-white border-white/30 hover:bg-white/5'
                                    : 'bg-black hover:bg-[#1f1f1f] text-white px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer'
                                }
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {tUi("更换视频")}<input
                                    type="file"
                                    className="hidden"
                                    accept="video/*,.mp4,.webm,.mov,.avi,.mkv,.flv,.ogg"
                                    onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                            const url = URL.createObjectURL(file);
                                            const video = document.createElement('video');
                                            // 从文件名提取节点名称（去除扩展名）
                                            const { extractNodeNameFromFileName } = await import('../../hooks/useFileDropHandler');
                                            const nodeName = extractNodeNameFromFileName(file.name);
                                            video.onloadedmetadata = () => {
                                                updateNode(node.id, { 
                                                    content: url,
                                                    videoFileName: file.name,
                                                    nodeName: nodeName,
                                                    videoMeta: { duration: video.duration, w: video.videoWidth, h: video.videoHeight },
                                                    frames: [],
                                                    selectedKeyframes: []
                                                });
                                            };
                                            video.src = url;
                                        }
                                    }}
                                />
                            </label>
                            <button
                                className={`px-3 py-1.5 rounded text-xs border transition-colors ${
                                    isDark
                                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                        : 'border-zinc-300 hover:border-blue-500 hover:text-blue-600'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={() => handleAutoExtract(2)}
                            >
                                {tUi("自动抽帧（2fps）")}</button>
                            <button
                                className={`px-3 py-1.5 rounded text-xs border transition-colors ${
                                    isDark
                                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                        : 'bg-green-50 border-green-300 hover:border-green-500 hover:text-green-600'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={handleSmartExtract}
                            >
                                {tUi("智能抽帧")}</button>
                            {node.extractingFrames && (
                                <span className="text-[11px] text-blue-500">{tUi("抽帧中...")}</span>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center flex-1 gap-3">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center border ${
                            isDark ? 'bg-zinc-800 border-zinc-700/50' : 'bg-zinc-100 border-zinc-300'
                        }`}>
                            <Video className={`w-6 h-6 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`} />
                        </div>
                        <label
                            className={
                                isDark
                                    ? 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                    : 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer bg-black hover:bg-[#1f1f1f] text-white'
                            }
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {tUi("选择或拖拽视频")}<input
                                type="file"
                                className="hidden"
                                accept="video/*,.mp4,.webm,.mov,.avi,.mkv,.flv,.ogg"
                                onChange={handleFileSelect}
                            />
                        </label>
                        <div className="text-[10px] text-center text-zinc-500 pointer-events-none">
                            {tUi("支持 MP4/WEBM，拖拽或 Ctrl+V 不可用")}</div>
                    </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span>{tUi("抽帧缩略图")}</span>
                    <span>{frames.length}{tUi(" 张")}</span>
                </div>
                <div
                    className="grid gap-3 w-full overflow-y-auto custom-scrollbar flex-1 min-h-0"
                    style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(clamp(100px, 15vw, 160px), 1fr))', gridAutoRows: 'minmax(80px, auto)' }}
                >
                    {frames.length === 0 ? (
                        <div className={`col-span-full text-[11px] text-zinc-500 text-center py-4 border rounded ${
                            isDark ? 'bg-zinc-800/40 border-zinc-700' : 'bg-white/40 border-zinc-300'
                        }`}>
                            {tUi("点击「自动抽帧」即可生成缩略图")}</div>
                    ) : (
                        frames.map((frame, idx) => {
                            const selected = currentSelected.some(f => keyOf(f) === keyOf(frame));
                            return (
                                <button
                                    key={`${frame.url}-${idx}`}
                                    className={`relative rounded border overflow-hidden group ${selected ? 'ring-2 ring-blue-500' : ''}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                        const shiftKey = e.shiftKey;
                                        const frameMap = new Map(frames.map(f => [keyOf(f), f]));
                                        let nextSelected = [...currentSelected];

                                        if (shiftKey && frameSelectionRef.current[node.id] !== undefined && frames.length > 0) {
                                            const lastIndex = frameSelectionRef.current[node.id];
                                            const start = Math.min(lastIndex, idx);
                                            const end = Math.max(lastIndex, idx);
                                            const rangeFrames = frames.slice(start, end + 1);
                                            const selectedKeys = new Set(nextSelected.map(keyOf));
                                            rangeFrames.forEach(f => selectedKeys.add(keyOf(f)));
                                            nextSelected = Array.from(selectedKeys).map(k => frameMap.get(k)).filter(Boolean) as Array<{ url: string; time: number }>;
                                        } else {
                                            const exists = nextSelected.some(f => keyOf(f) === keyOf(frame));
                                            nextSelected = exists 
                                                ? nextSelected.filter(f => keyOf(f) !== keyOf(frame))
                                                : [...nextSelected, frame];
                                        }

                                        frameSelectionRef.current[node.id] = idx;
                                        updateNode(node.id, { selectedKeyframes: nextSelected });
                                    }}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setFrameContextMenu({ visible: true, x: e.clientX, y: e.clientY, nodeId: node.id, frame });
                                    }}
                                >
                                    <img src={frame.url} className="w-full aspect-video object-contain bg-black" alt={`frame-${idx}`} loading="lazy" />
                                    <div className="absolute left-1 top-1 text-[10px] px-1 py-0.5 rounded bg-black/60 text-white">
                                        {frame.time.toFixed(2)}s
                                    </div>
                                    <div className="absolute right-1 top-1 w-4 h-4 rounded-full border border-white/80 bg-black/40 flex items-center justify-center">
                                        {selected ? <CheckCircle2 size={10} className="text-white" /> : null}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
};

export default VideoInputNode;
