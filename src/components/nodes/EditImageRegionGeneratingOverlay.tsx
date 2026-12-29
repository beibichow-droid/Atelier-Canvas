import React, { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import type { CropSelection } from './CropSelectOverlay';
import { getCoverDisplayRectLocal } from '../../utils/imageCoverLayout';

type Props = {
    imageSrc: string;
    containerWidth: number;
    containerHeight: number;
    naturalWidth: number;
    naturalHeight: number;
    selection: CropSelection;
    active: boolean;
    isDark: boolean;
};

/** 局部改图生成中：选区外高斯模糊，选区内 60% 黑底 + 转圈 */
export const EditImageRegionGeneratingOverlay: React.FC<Props> = ({
    imageSrc,
    containerWidth,
    containerHeight,
    naturalWidth,
    naturalHeight,
    selection,
    active,
}) => {
    const hole = useMemo(() => {
        if (!containerWidth || !containerHeight || !naturalWidth || !naturalHeight) return null;
        const disp = getCoverDisplayRectLocal(containerWidth, containerHeight, naturalWidth, naturalHeight);
        const left = disp.left + (selection.x / naturalWidth) * disp.width;
        const top = disp.top + (selection.y / naturalHeight) * disp.height;
        const width = (selection.width / naturalWidth) * disp.width;
        const height = (selection.height / naturalHeight) * disp.height;
        return { disp, left, top, width, height };
    }, [containerWidth, containerHeight, naturalWidth, naturalHeight, selection]);

    if (!active || !hole || !imageSrc) return null;

    return (
        <div
            className="edit-region-generating-overlay pointer-events-none absolute inset-0 z-[28] overflow-hidden rounded-2xl"
            aria-hidden
        >
            <img
                src={imageSrc}
                alt=""
                className="edit-region-blur-layer absolute h-full w-full object-contain"
                style={{ filter: 'blur(14px) saturate(0.92)', transform: 'scale(1.04)' }}
                draggable={false}
            />
            <div className="absolute inset-0 bg-black/35" />
            <div
                className="absolute overflow-hidden rounded-sm ring-1 ring-white/25"
                style={{
                    left: hole.left,
                    top: hole.top,
                    width: hole.width,
                    height: hole.height,
                }}
            >
                <img
                    src={imageSrc}
                    alt=""
                    className="absolute max-w-none"
                    style={{
                        width: hole.disp.width,
                        height: hole.disp.height,
                        left: hole.disp.left - hole.left,
                        top: hole.disp.top - hole.top,
                        objectFit: 'contain',
                    }}
                    draggable={false}
                />
                <div className="absolute inset-0 z-[2] flex items-center justify-center bg-black/60">
                    <Loader2 className="h-7 w-7 animate-spin text-white/90" strokeWidth={2} />
                </div>
            </div>
        </div>
    );
};

