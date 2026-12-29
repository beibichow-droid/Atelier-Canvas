/**
 * 视频文件上传工具
 * 用于将视频文件上传到服务器并获取 URL
 */

import { promptPublicVideoUrlAfterAllUploadsFailed } from './referenceVideoUploadFallback';

const UPLOAD_TIMEOUT_MS = 45_000;

/**
 * 上传视频文件到服务器
 * @param videoFile 视频文件
 * @param segment 视频片段信息（可选）
 * @param apiKey API Key（用于认证）
 * @param baseUrl API 基础 URL
 * @returns 视频文件的公网可访问 URL
 */
export async function uploadVideoFile(
    videoFile: File,
    segment?: { startTime: number; endTime: number },
    apiKey?: string,
    baseUrl?: string
): Promise<string> {
    console.log('[VideoUploader] 上传视频文件:', {
        name: videoFile.name,
        size: videoFile.size,
        type: videoFile.type,
        segment
    });

    if (apiKey && baseUrl) {
        try {
            // 如果需要裁剪视频，先裁剪
            let fileToUpload = videoFile;
            const duration = await videoDuration(videoFile);
            if (segment && (segment.startTime > 0 || segment.endTime < duration)) {
                console.log('[VideoUploader] 需要裁剪视频片段:', segment);
                // 注意：视频裁剪在浏览器中比较复杂，这里先上传完整视频
                // 实际裁剪可以在服务端完成，或者使用 FFmpeg.wasm
                console.warn('[VideoUploader] 浏览器端视频裁剪暂未实现，上传完整视频');
            }

            // 只尝试文档要求的上传端点，失败后立即走公网 URL 回退（与归档/aget 办公一致）
            const uploadEndpoint = `${baseUrl}/v1/upload`;

            console.log('[VideoUploader] 文件信息:', {
                name: fileToUpload.name,
                size: fileToUpload.size,
                type: fileToUpload.type
            });

            let lastError: Error | null = null;
            const uploadController = new AbortController();
            let uploadTimeoutId: ReturnType<typeof setTimeout> | null = null;
            try {
                console.log('[VideoUploader] 尝试上传接口:', uploadEndpoint);

                const formData = new FormData();
                formData.append('file', fileToUpload);

                uploadTimeoutId = setTimeout(() => uploadController.abort(), UPLOAD_TIMEOUT_MS);

                const response = await fetch(uploadEndpoint, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${apiKey}`,
                    },
                    body: formData,
                    signal: uploadController.signal,
                });

                if (!response.ok) {
                    const errorText = await response.text().catch(() => '');
                    lastError = new Error(`HTTP ${response.status}: ${errorText || response.statusText}`);
                    return await promptPublicVideoUrlAfterAllUploadsFailed(lastError);
                }

                let data: unknown = null;
                try {
                    data = await response.json();
                } catch {
                    lastError = new Error('上传接口响应不是 JSON');
                    return await promptPublicVideoUrlAfterAllUploadsFailed(lastError);
                }

                console.log('[VideoUploader] 上传成功:', data);
                const d = data as Record<string, unknown> | null;
                const nested = d?.data as Record<string, unknown> | undefined;
                const fileUrl =
                    (typeof d?.url === 'string' && d.url) ||
                    (typeof d?.file_url === 'string' && d.file_url) ||
                    (typeof d?.download_url === 'string' && d.download_url) ||
                    (nested && typeof nested.url === 'string' && nested.url);
                if (!fileUrl || typeof fileUrl !== 'string') {
                    lastError = new Error('上传接口响应中未找到可用 url');
                    return await promptPublicVideoUrlAfterAllUploadsFailed(lastError);
                }

                console.log('[VideoUploader] 文件 URL:', fileUrl);
                return fileUrl;
            } catch (error) {
                const err = error as Error;
                if (err?.name === 'AbortError') {
                    lastError = new Error(`文件上传超时（${Math.round(UPLOAD_TIMEOUT_MS / 1000)}秒）`);
                } else {
                    lastError = err instanceof Error ? err : new Error(String(error));
                }
                return await promptPublicVideoUrlAfterAllUploadsFailed(lastError);
            } finally {
                if (uploadTimeoutId) clearTimeout(uploadTimeoutId);
            }

        } catch (error) {
            console.error('[VideoUploader] 上传到服务器失败:', error);
            throw error;
        }
    }

    throw new Error('视频上传需要提供 API Key 和 Base URL');
}

/**
 * 获取视频时长的辅助函数
 */
function videoDuration(videoFile: File): Promise<number> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
            URL.revokeObjectURL(video.src);
            resolve(video.duration);
        };
        video.onerror = () => {
            URL.revokeObjectURL(video.src);
            reject(new Error('无法读取视频信息'));
        };
        video.src = URL.createObjectURL(videoFile);
    });
}
