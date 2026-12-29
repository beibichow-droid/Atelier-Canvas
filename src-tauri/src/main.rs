// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // [CRITICAL] 必须在任何 WebView2 初始化之前设置，因此放在 main 最前面
    //
    // 启动参数策略（按"低端 16GB 集显机器不崩"为目标重写）：
    //  - 启用 GPU 硬件加速（不传 --disable-gpu）：4K 全屏画布拖拽流畅
    //  - 不再传 --single-threaded-gc / --no-concurrent-marking / --no-concurrent-sweeping /
    //    --no-incremental-marking / --gc-interval=100：这些标志在低端 CPU 上会让每次 GC
    //    暂停跳到 1-3 秒，肉眼表现就是"画布瞬间白屏 / 黑屏"。V8 默认的并发 / 增量 GC
    //    在 4 核 i3、赛扬、入门 AMD APU 上反而是更优解。
    //  - --max-old-space-size=4096：V8 指针压缩硬性限制在 4GB，再大也无效；
    //    与其请求 16384 让 V8 报警，不如老实给 4096 + 让 GC 自由调度。
    //  - --max-semi-space-size=64：默认（16）对画布场景偏小，64 可显著减少 minor GC 次数；
    //    但不像之前 1024 那么夸张（1024 反而吃掉 1GB+ 新生代内存预算）。
    //  - --expose-gc：保留，让 MemoryMonitor 可以在紧急清理时主动 gc()。
    //  - --max-decoded-image-size-mb=512：限制 GPU 解码图像总量，集显机不爆显存。
    //  - --disk-cache-size=268435456（256MB）：原来设 1（几乎禁用）有两个副作用——
    //    1) V8/WebView2 的 JS 字节码缓存（code cache）也存这里，禁用后每次启动都要
    //       全量重新解析+编译单包大 bundle（inlineDynamicImports），启动明显变慢；
    //    2) OSS 远端缩略图的 HTTP 缓存被禁，每次会话重新下载（IndexedDB 只覆盖
    //       thumbnailStore 链路，直接 <img src=oss-url> 的不在内）。
    //    给 256MB 上限：启动提速 + 缩略图复用，又不会无限占盘。
    #[cfg(target_os = "windows")]
    {
        // 抗崩溃补强参数（与原低端机策略叠加）：
        //  - --disable-renderer-backgrounding / --disable-backgrounding-occluded-windows
        //    / --disable-background-timer-throttling：
        //      WebView2 在窗口最小化或被遮挡时会把渲染进程降级为后台，定时器节流到 1Hz、
        //      GPU 合成被冻结。低端集显机在切回前台时容易触发"渲染进程已恢复但 GPU 通道
        //      已断"的状态，肉眼表现为白屏 / SAD_TAB（图1/图2）。这三条同时关闭后台节流
        //      可以显著降低挂机后白屏概率。
        //  - --disable-features=RendererCodeIntegrity,CalculateNativeWinOcclusion,msEdgeTrackingPrevention,TrackingPrevention：
        //      RendererCodeIntegrity 历史上保留；CalculateNativeWinOcclusion 是 Win10+
        //      的"窗口被遮挡时停止渲染"机制，与 backgrounding 类似，是导致切回白屏的另一
        //      个常见来源。一并关掉。
        //      msEdgeTrackingPrevention / TrackingPrevention：Edge / WebView2 的"跟踪保护"
        //      会在第三方域(OSS/CDN，如 example-bucket.oss-cn-beijing.aliyuncs.com)读写
        //      cookie/localStorage 时刷"Tracking Prevention blocked access to storage for ..."
        //      警告。我们的 OSS 资源加载不依赖这些存储，警告纯噪音；这里关闭后控制台干净。
        //  - --enable-precise-memory-info：让 performance.memory.* 返回真实字节数。
        //      WebView2 默认会把读数四舍五入到 100MB 来防指纹，导致 MemoryMonitor / 看门狗
        //      在堆已经 95% 时还以为是 80%，等触发清理时已经撞 V8 4GB 硬顶 → SAD_TAB（图2）。
        //      开启后看门狗的 88%/10s 高水位线才能"踩点"准确，不会再被舍入吃掉判定。
        //  - --js-flags 中追加 --no-compilation-cache：64GB 顶配机用户大工程下 V8 会缓存
        //      巨量 SourceCache / RegExpCache，配合 inlineDynamicImports 单包反复执行同一段
        //      代码时缓存膨胀容易撞 4GB 老生代上限。关闭代码缓存可以让 V8 在 GC 时回收更彻底，
        //      启动稍慢一点（首次解析）换稳定性，对桌面应用是合算的。
        let mut js_flags = String::from(
            "--js-flags=\"--max-old-space-size=4096 --max-semi-space-size=64 --expose-gc",
        );
        // 正式包关掉 V8 编译缓存，避免大工程把老生代顶满；开发态反过来要缓存，否则每次 tauri dev 都全量解析。
        #[cfg(not(debug_assertions))]
        js_flags.push_str(" --no-compilation-cache");
        js_flags.push_str("\" ");
        // <-loopback>：系统代理开启时，Chromium 会把 127.0.0.1 也送进代理。
        // Clash / V2Ray 全局模式连不上本机 41600，控制台就是 POST /proxy 502。
        #[allow(unused_mut)]
        let mut args = format!(
      "{js_flags}\
       --max-decoded-image-size-mb=512 \
       --enable-precise-memory-info \
       --disable-features=RendererCodeIntegrity,CalculateNativeWinOcclusion,msEdgeTrackingPrevention,TrackingPrevention \
       --disable-renderer-backgrounding \
       --disable-backgrounding-occluded-windows \
       --disable-background-timer-throttling \
       --disk-cache-size=268435456 \
       --proxy-bypass-list=<-loopback>"
    );
        // 开发态性能排查：QDM_WEBVIEW_DEBUG_PORT=9222 npm run tauri dev 后用 CDP 连 127.0.0.1:9222。
        // 正式包与 tauri dev 共用用户目录，正式包已开着时 WebView2 复用它的浏览器进程，端口不会生效。
        #[cfg(debug_assertions)]
        if let Ok(port) = std::env::var("QDM_WEBVIEW_DEBUG_PORT") {
            args.push_str(&format!(" --remote-debugging-port={port}"));
        }
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", &args);
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGS", &args);
        // 正式包 / tauri dev 共用同一套 WebView2 用户目录，图床设置和 OSS 记录才不会丢。
        // 双开不再靠拆用户目录，避免第二份进程变成空配置。
    }
    app_lib::run();
}
