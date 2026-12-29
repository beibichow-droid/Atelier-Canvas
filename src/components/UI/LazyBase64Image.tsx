import React, { useState, useEffect, useRef } from 'react';

interface LazyBase64ImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
    src: string | undefined;
}

/**
 * 将 Base64 转换为 Blob URL 的智能图片组件
 * 优化内存使用，避免大量 Base64 字符串占用内存
 */
const LazyBase64Image: React.FC<LazyBase64ImageProps> = ({ 
    src, 
    className, 
    alt, 
    onError, 
    onLoad, 
    ...props 
}) => {
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    const [error, setError] = useState(false);
    const blobUrlRef = useRef<string | null>(null);

    useEffect(() => {
        // 如果没有 src，清空
        if (!src) {
            setBlobUrl(null);
            return;
        }
        
        // 如果是 HTTP URL，直接使用
        if (src.startsWith('http://') || src.startsWith('https://')) {
            setBlobUrl(src);
            return;
        }
        
        // 如果是 Blob URL，验证是否仍然有效（页面刷新后会失效）
        if (src.startsWith('blob:')) {
            const testImg = new Image();
            testImg.onload = () => setBlobUrl(src);
            testImg.onerror = () => {
                setError(true);
                setBlobUrl(null);
            };
            testImg.src = src;
            return;
        }

        // 如果是 Base64 Data URL，转换为 Blob URL
        if (src.startsWith('data:')) {
            const convertToBlobUrl = async () => {
                try {
                    const res = await fetch(src);
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    blobUrlRef.current = url;
                    setBlobUrl(url);
                } catch (err) {
                    console.error('Base64转Blob失败', err);
                    setError(true);
                    setBlobUrl(src); // 失败时使用原始数据
                }
            };
            convertToBlobUrl();
        } else {
            setBlobUrl(src);
        }

        // 清理函数：组件卸载时释放 Blob URL
        return () => {
            if (blobUrlRef.current && blobUrlRef.current.startsWith('blob:')) {
                URL.revokeObjectURL(blobUrlRef.current);
                blobUrlRef.current = null;
            }
        };
    }, [src]);

    if (error && !blobUrl) {
        return null;
    }

    return (
        <img
            src={blobUrl || src}
            className={className}
            alt={alt}
            onError={onError}
            onLoad={onLoad}
            {...props}
        />
    );
};

export default LazyBase64Image;
