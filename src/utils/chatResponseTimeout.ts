/** 同时约束等待首个字节和两次流数据之间的空闲；停止/超时会取消底层请求。 */
export async function fetchChatWithTimeout(
    request: (signal: AbortSignal) => Promise<Response>,
    options: { signal?: AbortSignal; timeoutMs: number; idleTimeoutMs?: number },
): Promise<Response> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let phase: 'response' | 'stream' = 'response';
    let seenByte = false;
    const firstByteMs = options.timeoutMs;
    const idleMs = options.idleTimeoutMs ?? options.timeoutMs;
    let rejectWait: (reason: unknown) => void = () => {};
    const interrupted = new Promise<never>((_, reject) => { rejectWait = reject; });
    // 调用方处理响应头与读取流之间也可能发生取消。
    void interrupted.catch(() => {});
    const abort = () => controller.abort(options.signal?.reason);
    const fail = () => rejectWait(controller.signal.reason || new DOMException('已停止', 'AbortError'));
    controller.signal.addEventListener('abort', fail, { once: true });
    options.signal?.addEventListener('abort', abort, { once: true });
    const cleanup = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', abort);
        controller.signal.removeEventListener('abort', fail);
    };
    const arm = () => {
        clearTimeout(timer);
        const ms = seenByte ? idleMs : firstByteMs;
        const waited = seenByte ? '新数据' : '首个数据';
        // 首个字节前的超时不再自动重发：网关往往把整段思考缓冲到结束，重发只会再等一遍。
        timer = setTimeout(() => controller.abort(Object.assign(new Error(`接口响应超时（${Math.round(ms / 1000)} 秒未收到${waited}）。已完成的工具结果还在，可以发送“继续”。`), { code: 'MODEL_TIMEOUT', retryable: seenByte, phase })), ms);
    };
    arm();
    if (options.signal?.aborted) abort();
    try {
        if (controller.signal.aborted) throw controller.signal.reason;
        const response = await Promise.race([request(controller.signal), interrupted]);
        phase = 'stream';
        if (!response.body) { cleanup(); return response; }
        const reader = response.body.getReader();
        const body = new ReadableStream<Uint8Array>({
            async pull(stream) {
                try {
                    const { done, value } = await Promise.race([reader.read(), interrupted]);
                    if (done) { cleanup(); reader.releaseLock(); stream.close(); }
                    else { seenByte = true; arm(); stream.enqueue(value); }
                } catch (error) {
                    cleanup();
                    void reader.cancel(error).catch(() => {});
                    stream.error(error);
                }
            },
            cancel(reason) {
                controller.abort(reason);
                cleanup();
                void reader.cancel(reason).catch(() => {});
            },
        });
        return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) {
        cleanup();
        throw controller.signal.aborted ? controller.signal.reason : error;
    }
}
