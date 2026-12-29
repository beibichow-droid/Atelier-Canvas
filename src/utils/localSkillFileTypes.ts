/** 附件和 Local Skill 共用的文本/源码格式；不依赖工作区或原生桥接。 */
export const LOCAL_SKILL_TEXT_EXTS = new Set([
    'md', 'txt', 'json', 'yaml', 'yml', 'csv', 'tsv', 'xml', 'html', 'css',
    'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'rs',
    'go', 'toml', 'ini', 'log', 'sql', 'sh', 'bat', 'ps1', 'prompt', 'srt',
    'vtt', 'markdown', 'rst', 'org', 'tex', 'cfg', 'conf', 'properties',
    'gitignore', 'env', 'lock', 'svg',
]);
export const LOCAL_SKILL_CODE_EXTS = new Set([
    'mjs', 'cjs', 'mts', 'cts', 'vue', 'svelte', 'scss', 'sass', 'less', 'cs',
    'swift', 'kt', 'kts', 'rb', 'php', 'dart', 'gradle', 'cmake', 'r', 'lua',
    'ipynb', 'jsonc', 'json5', 'cmd', 'htm',
]);
