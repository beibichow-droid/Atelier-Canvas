/// <reference types="vite/client" />

declare module 'xlsx/dist/cpexcel.full.mjs';

interface ImportMetaEnv {
    readonly VITE_DASHSCOPE_API_KEY?: string;
    readonly VITE_KLING_CALLBACK_URL?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}

/**
 * 构建时由 vite `define` 注入的 package.json#version。
 * 用于启动时检测「覆盖安装升级」并跑迁移脚本（见 src/utils/appUpgradeMigration.ts）。
 * 未被 define 替换时（极端构建配置遗漏）走运行时 fallback，不会引用为 undefined。
 */
declare const __APP_VERSION__: string;

/**
 * 构建时由 vite `define` 注入的「构建 ID」（生产配置为 Date.now()）。
 * 即便 package.json#version 没改，重打包覆盖安装也能被识别为升级，触发迁移。
 * dev 下固定为 'dev'，避免本机调试每次启动都跑迁移。
 */
declare const __BUILD_ID__: string;

declare module '*?raw' {
    const src: string;
    export default src;
}

declare module '*?url' {
    const src: string;
    export default src;
}

declare module '*?worker&inline' {
    const WorkerConstructor: {
        new (options?: { name?: string }): Worker;
    };
    export default WorkerConstructor;
}
