/**
 * 生产构建入口（保留此文件名供 scripts/electron-build-prod.js 等旧脚本与 Mac 打包继续引用）。
 *
 * 实际配置已统一到 vite.config.ts：dev（tauri dev）与 prod（tauri:build:prod）跑同一份
 * plugins / define / 分包策略，避免两边漂移导致「dev 正常、打包后异常」。
 *
 * 回滚：QDM_INLINE_BUNDLE=1 vite build --config vite.config.production.ts
 */
export { default } from './vite.config'
