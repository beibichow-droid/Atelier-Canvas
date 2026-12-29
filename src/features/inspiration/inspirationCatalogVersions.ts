/**
 * 内置灵感目录的版本号。
 *
 * 单独放一个文件：版本比对在每次打开灵感库时都要做，但目录 JSON 合计约 30MB，
 * 只有版本升级或用户手动同步时才需要。版本号若留在 *Source.ts 里，静态 import
 * 会把对应 JSON 一起拉进灵感页 chunk。各 *Source.ts 继续 re-export 这些常量。
 */
/** 已写入本地灵感库的 MOKE 全量目录版本。升高后会补上提示词库，不覆盖已保存的原文。 */
export const MOKE_SELECTION_VERSION = 6;
/** 已写入本地灵感库的官方目录版本。升高后会换掉旧快照。 */
export const H3_CATALOG_VERSION = 4;
export const METASO_CATALOG_VERSION = 1;
/** 已写入本地灵感库的 Flova 目录版本。升高后会换掉旧快照。 */
export const FLOVA_CATALOG_VERSION = 3;
/** 已写入本地灵感库的即梦目录版本。升高后会换掉旧快照。 */
export const JIMENG_CATALOG_VERSION = 4;
/** 已写入本地灵感库的技能广场目录版本。升高后会换掉旧快照。 */
export const LOVART_CATALOG_VERSION = 1;
/** 已写入本地灵感库的小云雀目录版本。升高后会换掉旧快照。 */
export const XYQ_CATALOG_VERSION = 2;
/** 单人姿势全分类目录，不包含双人缠绵。 */
export const POSE_CATALOG_VERSION = 2;
/** yang0/handraw-style 的风格、排版与主题色目录。升高后会换掉旧快照。 */
export const HANDRAW_CATALOG_VERSION = 2;
/** NoPreeRole 人物三视图目录。升高后会换掉旧快照。 */
export const ROLE_CATALOG_VERSION = 1;
