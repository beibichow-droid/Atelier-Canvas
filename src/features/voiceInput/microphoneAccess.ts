const AUDIO_CONSTRAINTS: MediaStreamConstraints[] = [
    { audio: true },
    { audio: { echoCancellation: true, noiseSuppression: true } },
    { audio: { deviceId: 'default' } },
];

function asDomError(err: unknown): { name: string; message: string } {
    if (err && typeof err === 'object') {
        const name = String((err as { name?: unknown }).name || '');
        const message = String((err as { message?: unknown }).message || err);
        return { name, message };
    }
    return { name: '', message: String(err || '') };
}

/** 把 getUserMedia 的英文 DOMException 收成可操作的中文。 */
export function explainMicrophoneError(err: unknown): string {
    const { name, message } = asDomError(err);
    const blob = `${name} ${message}`.toLowerCase();

    if (name === 'NotAllowedError' || /permission|notallowed|denied|dismissed/.test(blob)) {
        return '麦克风权限被拒绝。请在系统设置里允许本应用使用麦克风后再试。';
    }
    if (
        name === 'NotFoundError' ||
        /notfound|not found|requested device/.test(blob)
    ) {
        return '找不到可用麦克风。请确认已接入麦克风，并在 Windows「设置 → 隐私和安全性 → 麦克风」里打开「允许桌面应用访问麦克风」。';
    }
    if (name === 'NotReadableError' || /notreadable|in use|占用/.test(blob)) {
        return '麦克风正被其他程序占用，请关闭后再试。';
    }
    if (name === 'SecurityError' || /secure context|insecure/.test(blob)) {
        return '当前页面无法访问麦克风，请重启应用后再试。';
    }
    if (name === 'OverconstrainedError') {
        return '当前麦克风不满足录音要求，请换一个输入设备。';
    }
    if (/unavailable|undefined is not/.test(blob)) {
        return '当前环境无法使用麦克风，请检查系统权限后重启应用。';
    }
    return message && !/^requested device/i.test(message) ? message : '无法开始录音，请检查麦克风后重试。';
}

async function listAudioInputs(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        return devices.filter((item) => item.kind === 'audioinput');
    } catch {
        return [];
    }
}

export async function acquireMicrophoneStream(): Promise<MediaStream> {
    const getUserMedia = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    if (!getUserMedia) {
        throw new Error('当前环境无法使用麦克风，请检查系统权限');
    }

    const inputs = await listAudioInputs();
    const preferredId = inputs.find((item) => item.deviceId && item.deviceId !== 'default')?.deviceId;
    const attempts: MediaStreamConstraints[] = preferredId
        ? [{ audio: { deviceId: { exact: preferredId } } }, ...AUDIO_CONSTRAINTS]
        : AUDIO_CONSTRAINTS;

    let lastError: unknown = null;
    for (const constraints of attempts) {
        try {
            return await getUserMedia(constraints);
        } catch (err) {
            lastError = err;
        }
    }
    throw new Error(explainMicrophoneError(lastError));
}
