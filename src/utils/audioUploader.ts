/**
 * 音频文件上传工具
 * 用于将音频文件上传到服务器并获取 URL
 */

/**
 * 上传音频文件到阿里云 OSS 或其他服务器
 * @param audioFile 音频文件
 * @param segment 音频片段信息（可选）
 * @param apiKey API Key（用于认证）
 * @param baseUrl API 基础 URL
 * @returns 音频文件的公网可访问 URL
 */
export async function uploadAudioFile(
    audioFile: File,
    segment?: { startTime: number; endTime: number },
    apiKey?: string,
    baseUrl?: string
): Promise<string> {
    console.log('[AudioUploader] 上传音频文件:', {
        name: audioFile.name,
        size: audioFile.size,
        type: audioFile.type,
        segment
    });
    
    // 如果是阿里云官方 API（dashscope），直接使用 Base64
    if (baseUrl && baseUrl.includes('dashscope')) {
        console.log('[AudioUploader] 检测到阿里云官方 API，使用 Base64 编码');
        return uploadAudioFileAsBase64(audioFile, segment);
    }
    
    // 方案1: 使用第三方代理的文件上传接口
    // 第三方代理通常提供 /v1/uploads 或类似的上传端点
    
    if (apiKey && baseUrl) {
        try {
            // 如果需要裁剪音频，先裁剪
            let fileToUpload = audioFile;
            if (segment) {
                console.log('[AudioUploader] 裁剪音频片段:', segment);
                const croppedBlob = await cropAudioFile(audioFile, segment.startTime, segment.endTime);
                fileToUpload = new File([croppedBlob], audioFile.name, { type: 'audio/wav' });
            }
            
            // 尝试多个可能的上传端点
            const possibleEndpoints = [
                `${baseUrl}/v1/uploads`,           // 常见的第三方代理格式
                `${baseUrl}/api/v1/uploads`,       // 带 api 前缀
                `${baseUrl}/v1/files`,             // OpenAI 风格
                `${baseUrl}/uploads`,              // 简化格式
            ];
            
            console.log('[AudioUploader] 文件信息:', {
                name: fileToUpload.name,
                size: fileToUpload.size,
                type: fileToUpload.type
            });
            
            let lastError: Error | null = null;
            
            // 尝试每个端点
            for (const uploadEndpoint of possibleEndpoints) {
                try {
                    console.log('[AudioUploader] 尝试上传接口:', uploadEndpoint);
                    
                    const formData = new FormData();
                    formData.append('file', fileToUpload);
                    formData.append('purpose', 'assistants'); // 通用用途
                    
                    const response = await fetch(uploadEndpoint, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                        },
                        body: formData
                    });
                    
                    if (!response.ok) {
                        const errorText = await response.text();
                        console.warn('[AudioUploader] 端点失败:', uploadEndpoint, response.status, errorText);
                        lastError = new Error(`HTTP ${response.status}: ${errorText}`);
                        continue; // 尝试下一个端点
                    }
                    
                    const data = await response.json();
                    console.log('[AudioUploader] 上传成功:', data);
                    
                    // 尝试多种响应格式
                    let fileUrl = data.url || data.file_url || data.download_url || data.data?.url;
                    
                    // 如果返回的是文件 ID，构建 URL
                    if (!fileUrl && data.id) {
                        fileUrl = `${baseUrl}/v1/files/${data.id}/content`;
                    }
                    
                    if (!fileUrl) {
                        console.warn('[AudioUploader] 响应中未找到文件 URL，尝试下一个端点');
                        lastError = new Error('响应中未找到文件 URL');
                        continue;
                    }
                    
                    console.log('[AudioUploader] 文件 URL:', fileUrl);
                    return fileUrl;
                    
                } catch (error) {
                    console.warn('[AudioUploader] 端点请求失败:', uploadEndpoint, error);
                    lastError = error instanceof Error ? error : new Error(String(error));
                    continue;
                }
            }
            
            // 所有端点都失败了，使用 Base64 作为备选方案
            console.warn('[AudioUploader] 所有上传端点都失败，使用 Base64 编码作为备选方案');
            return uploadAudioFileAsBase64(audioFile, segment);
            
        } catch (error) {
            console.error('[AudioUploader] 上传到服务器失败:', error);
            // 使用 Base64 作为备选方案
            return uploadAudioFileAsBase64(audioFile, segment);
        }
    }
    
    // 默认使用 Base64 编码
    return uploadAudioFileAsBase64(audioFile, segment);
}

/**
 * 将音频文件转换为 Base64 格式
 */
async function uploadAudioFileAsBase64(
    audioFile: File,
    segment?: { startTime: number; endTime: number }
): Promise<string> {
    console.warn('[AudioUploader] 使用 Base64 编码');
    console.warn('[AudioUploader] 注意：Base64 编码会增加文件大小约 33%');
    
    try {
        // 如果需要裁剪音频，先裁剪
        let fileToEncode = audioFile;
        if (segment) {
            console.log('[AudioUploader] 裁剪音频片段:', segment);
            const croppedBlob = await cropAudioFile(audioFile, segment.startTime, segment.endTime);
            fileToEncode = new File([croppedBlob], audioFile.name, { type: 'audio/wav' });
        }
        
        // 读取文件并转换为 Base64
        const arrayBuffer = await fileToEncode.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        const base64 = btoa(binary);
        
        // 构建 data URL
        const mimeType = fileToEncode.type || 'audio/wav';
        const dataUrl = `data:${mimeType};base64,${base64}`;
        
        console.log('[AudioUploader] Base64 编码完成，大小:', dataUrl.length, '字符');
        
        return dataUrl;
    } catch (error) {
        console.error('[AudioUploader] Base64 编码失败:', error);
        throw new Error('音频处理失败：无法上传文件且 Base64 编码失败');
    }
}

/**
 * 裁剪音频文件
 * @param audioFile 原始音频文件
 * @param startTime 开始时间（秒）
 * @param endTime 结束时间（秒）
 * @returns 裁剪后的音频 Blob
 */
export async function cropAudioFile(
    audioFile: File,
    startTime: number,
    endTime: number
): Promise<Blob> {
    // 使用 Web Audio API 裁剪音频
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    
    // 读取音频文件
    const arrayBuffer = await audioFile.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    
    // 计算裁剪参数
    const sampleRate = audioBuffer.sampleRate;
    const startSample = Math.floor(startTime * sampleRate);
    const endSample = Math.floor(endTime * sampleRate);
    const duration = endTime - startTime;
    const numberOfChannels = audioBuffer.numberOfChannels;
    
    // 创建新的 AudioBuffer
    const croppedBuffer = audioContext.createBuffer(
        numberOfChannels,
        Math.floor(duration * sampleRate),
        sampleRate
    );
    
    // 复制音频数据
    for (let channel = 0; channel < numberOfChannels; channel++) {
        const sourceData = audioBuffer.getChannelData(channel);
        const targetData = croppedBuffer.getChannelData(channel);
        
        for (let i = 0; i < targetData.length; i++) {
            targetData[i] = sourceData[startSample + i] || 0;
        }
    }
    
    // 将 AudioBuffer 转换为 WAV 格式的 Blob
    const wavBlob = await audioBufferToWav(croppedBuffer);
    
    return wavBlob;
}

/**
 * 将 AudioBuffer 转换为 WAV 格式的 Blob
 */
async function audioBufferToWav(audioBuffer: AudioBuffer): Promise<Blob> {
    const numberOfChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const format = 1; // PCM
    const bitDepth = 16;
    
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numberOfChannels * bytesPerSample;
    
    const data = new Float32Array(audioBuffer.length * numberOfChannels);
    
    // 交错音频数据
    for (let channel = 0; channel < numberOfChannels; channel++) {
        const channelData = audioBuffer.getChannelData(channel);
        for (let i = 0; i < audioBuffer.length; i++) {
            data[i * numberOfChannels + channel] = channelData[i];
        }
    }
    
    const dataLength = data.length * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataLength);
    const view = new DataView(buffer);
    
    // WAV 文件头
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // fmt chunk size
    view.setUint16(20, format, true);
    view.setUint16(22, numberOfChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeString(view, 36, 'data');
    view.setUint32(40, dataLength, true);
    
    // 写入音频数据
    floatTo16BitPCM(view, 44, data);
    
    return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view: DataView, offset: number, string: string) {
    for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
    }
}

function floatTo16BitPCM(view: DataView, offset: number, input: Float32Array) {
    for (let i = 0; i < input.length; i++, offset += 2) {
        const s = Math.max(-1, Math.min(1, input[i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
}
