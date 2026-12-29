import React from 'react';
import { CanvasActionMenu, CanvasActionMenuItem } from './CanvasActionMenu';
import { MessageSquare, CopyPlus, Eye } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { contentStore } from '../../utils/contentStore';
import { canvasPointerEventToWorld } from '../../utils/canvasRenderScale';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface FrameContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
    frame: { url: string; time: number } | null;
}

interface FrameContextMenuProps {
    frameContextMenu: FrameContextMenuState;
    setFrameContextMenu: React.Dispatch<React.SetStateAction<FrameContextMenuState>>;
    isDark: boolean;
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    canvasRef: React.RefObject<HTMLDivElement>;
    setChatFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setIsChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    generateId: () => string;
}

export const FrameContextMenu: React.FC<FrameContextMenuProps> = ({
    frameContextMenu,
    setFrameContextMenu,
    isDark,
    nodes,
    view,
    canvasRef,
    setChatFiles,
    setIsChatOpen,
    setNodes,
    updateNode,
    generateId
}) => {
    useUiLanguage();
    if (!frameContextMenu.visible) return null;

    const closeMenu = () => {
        setFrameContextMenu({ visible: false, x: 0, y: 0, nodeId: null, frame: null });
    };

    // 发送到当前对话（落盘 + 稳态 preview，与「+」上传一致）
    const handleSendToChat = async () => {
        const frame = frameContextMenu.frame;
        if (frame?.url) {
            let content: string = frame.url;

            // 【修复打包后图片裂开】content_ref 需先解析
            if (contentStore.isContentRef(content)) {
                try {
                    await contentStore.init();
                    const contentId = contentStore.extractId(content);
                    const resolved = await contentStore.get(contentId);
                    if (resolved) content = resolved;
                } catch (e) {
                    console.error('[FrameContextMenu] content_ref 解析失败:', e);
                }
            }

            try {
                const { buildChatComposerMediaFromUrl } = await import('../../utils/chatLocalMedia');
                const attachment = await buildChatComposerMediaFromUrl({
                    sourceUrl: content,
                    name: `Frame-${(frame.time ?? 0).toFixed(2)}s.png`,
                    isImage: true,
                    isVideo: false,
                    mimeType: 'image/png',
                    index: Date.now() % 100000,
                });
                if (!attachment) {
                    console.error('[FrameContextMenu] 发送到对话失败：媒体落盘失败');
                    closeMenu();
                    return;
                }
                setIsChatOpen(true);
                setChatFiles((prev) => [
                    ...prev,
                    { ...attachment, fromHistory: true } as unknown as File,
                ]);
            } catch (error) {
                console.error('[FrameContextMenu] 发送到对话失败:', error);
            }
        }
        closeMenu();
    };

    // 发送到画布：与历史/预览一致，OSS 走 OSS、本地走本地缓存
    const handleSendToCanvas = async () => {
        const frame = frameContextMenu.frame;
        if (!frame?.url) {
            closeMenu();
            return;
        }

        const sourceNode = frameContextMenu.nodeId
            ? nodes.find((n) => n.id === frameContextMenu.nodeId) ?? null
            : null;
        const nodeName = `Frame-${(frame.time ?? 0).toFixed(2)}s`;

        const {
            resolveUrlForInputImageCanvas,
            canvasNodeTypeForMediaDrop,
            defaultCanvasNodeSizeForMediaDrop,
        } = await import('../../utils/inputImageCanvasDrop');

        const assetId = String(
            (sourceNode as CanvasNode & { _contentAssetId?: string })?._contentAssetId ||
                (sourceNode?.settings as Record<string, unknown> | undefined)?._contentAssetId ||
                (sourceNode?.settings as Record<string, unknown> | undefined)?._assetId ||
                '',
        ).trim();

        const resolved = await resolveUrlForInputImageCanvas(frame.url, {
            nodeName,
            assetId: assetId || undefined,
            sourceNode,
        });
        if (!resolved) {
            closeMenu();
            return;
        }

        const { width, height } = defaultCanvasNodeSizeForMediaDrop(resolved.mediaType);
        const sideGap = 24;
        let placeX: number;
        let placeY: number;

        if (sourceNode) {
            placeX = sourceNode.x + (sourceNode.width ?? 320) + sideGap;
            placeY = sourceNode.y;
        } else {
            const world = canvasPointerEventToWorld(
                window.innerWidth / 2,
                window.innerHeight / 2,
                view,
                canvasRef.current,
            );
            placeX = world?.x ?? 100;
            placeY = world?.y ?? 100;
        }

        const localId = String(
            resolved.settings._localCacheAssetId || resolved.settings._assetId || assetId || '',
        ).trim();

        setNodes((prev) => {
            let x = placeX;
            while (prev.some((n) => Math.abs(n.x - x) < 16 && Math.abs(n.y - placeY) < 16)) {
                x += width + sideGap;
            }
            const newNode: CanvasNode = {
                id: generateId(),
                type: canvasNodeTypeForMediaDrop(),
                x,
                y: placeY,
                width,
                height,
                content: resolved.content,
                prompt: '',
                nodeName: resolved.nodeName || nodeName,
                settings: { ...resolved.settings },
                ...(localId ? { _contentAssetId: localId } : {}),
                ...(resolved.videoPosterUrl ? { videoPosterUrl: resolved.videoPosterUrl } : {}),
            };
            return [...prev, newNode];
        });
        closeMenu();
    };

    // 发送到预览窗口
    const handleSendToPreview = () => {
        const frame = frameContextMenu.frame;
        if (frame?.url) {
            const previews = nodes.filter(n => n.type === 'preview');
            if (previews.length > 0) {
                const targetId = previews[previews.length - 1].id;
                updateNode(targetId, { content: frame.url, previewType: 'image' });
            }
        }
        closeMenu();
    };

    return (
        <CanvasActionMenu
            x={frameContextMenu.x}
            y={frameContextMenu.y}
            isDark={isDark}
        >
            <CanvasActionMenuItem icon={MessageSquare} label={tUi('发送到当前对话')} description={tUi('添加到当前对话作为参考')} onClick={handleSendToChat} />
            <CanvasActionMenuItem icon={CopyPlus} label={tUi('发送到画布')} description={tUi('在画布中创建素材节点')} onClick={handleSendToCanvas} />
            <CanvasActionMenuItem icon={Eye} label={tUi('发送到预览窗口')} description={tUi('在预览节点中查看这一帧')} onClick={handleSendToPreview} />
        </CanvasActionMenu>
    );
};

export default FrameContextMenu;
