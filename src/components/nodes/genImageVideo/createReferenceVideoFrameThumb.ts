export function createReferenceVideoFrameThumb(videoUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = String(videoUrl || "").trim();
    if (!url) {
      reject(new Error("视频 URL 为空"));
      return;
    }

    const video = document.createElement("video");
    let settled = false;
    let timeout = 0;
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.removeAttribute("src");
        video.load();
      } catch {
        /* ignore */
      }
    };
    const finish = (thumb?: string, err?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (thumb) resolve(thumb);
      else reject(err || new Error("视频帧生成失败"));
    };

    const capture = () => {
      try {
        const w = video.videoWidth || 160;
        const h = video.videoHeight || 90;
        const max = 256;
        const scale = Math.min(1, max / Math.max(w, h));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("canvas context unavailable");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL("image/webp", 0.78));
      } catch (e) {
        finish(undefined, e instanceof Error ? e : new Error("视频帧生成失败"));
      }
    };

    timeout = window.setTimeout(
      () => finish(undefined, new Error("视频帧加载超时")),
      8000,
    );
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      try {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.min(
            0.12,
            Math.max(0.01, video.duration * 0.02),
          );
        } else {
          capture();
        }
      } catch {
        capture();
      }
    };
    video.onseeked = capture;
    video.onerror = () => finish(undefined, new Error("视频帧加载失败"));
    video.src = url;
    video.load();
  });
}

