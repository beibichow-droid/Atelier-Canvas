//! 文本预览截断工具：与前端 `toHistoryPromptPreview` / `isHistoryPromptPreview` 对齐。
//! 统一按 UTF-16 码元截断；不能用 `chars().count()`——emoji/代理对会让字符数与 JS `.length`（码元）不一致。

/// 列表 / 日志预览最大码元数（与前端 `HISTORY_PROMPT_PREVIEW_MAX = 160` 一致）。
pub const PREVIEW_MAX_CODE_UNITS: usize = 160;

/// 超过 160 个 UTF-16 码元则截断加「…」，否则原样返回（调用方负责先 trim）。
pub fn truncate_to_preview(text: &str) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    if units.len() <= PREVIEW_MAX_CODE_UNITS {
        text.to_string()
    } else {
        format!(
            "{}…",
            String::from_utf16_lossy(&units[..PREVIEW_MAX_CODE_UNITS])
        )
    }
}

/// 是否为截断预览串：结尾是「…」且恰好 161 个 UTF-16 码元（与前端 `isHistoryPromptPreview` 对齐）。
pub fn is_truncated_preview(text: &str) -> bool {
    text.ends_with('…') && text.encode_utf16().count() == PREVIEW_MAX_CODE_UNITS + 1
}
