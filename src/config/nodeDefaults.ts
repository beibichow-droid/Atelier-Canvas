// 节点默认配置
// 集中管理所有节点类型的默认尺寸和设置

import type { NodeType } from '../types';

/**
 * 节点默认尺寸配置
 */
export const NODE_DEFAULT_SIZES: Record<NodeType, { width: number; height: number }> = {
    'gen-image': { width: 250, height: 250 },
    'gen-video': { width: 444, height: 250 },
    // 含提示词区、双上传、保留原声/朝向/水印、开始按钮，420 会裁切底部
    // 与图片增强 / 智能超清一致：1:1 紧凑预览壳，设置浮在节点下方
    'motion-control': { width: 250, height: 250 },
    'virtual-try-on': { width: 250, height: 250 },
    'video-relight': { width: 250, height: 250 },
    // 与 text-node / gen-image 一致：壳内预览区 320×320 正方形
    'gen-music': { width: 444, height: 250 },
    'gen-speech': { width: 444, height: 250 },
    'input-image': { width: 250, height: 250 },
    'input-video': { width: 444, height: 250 },
    'video-input': { width: 360, height: 400 },
    'video-timeline': { width: 700, height: 86 },
    'text-node': { width: 250, height: 250 },
    'preview-node': { width: 400, height: 420 },
    'video-analyze': { width: 360, height: 340 },
    // 紧凑简约布局：视频预览自适应比例，高级参数折叠，避免底部留白
    'shot-breakdown': { width: 380, height: 440 },
    'script-parse': { width: 380, height: 440 },
    'storyboard-node': { width: 600, height: 500 },
    'image-compare': { width: 400, height: 350 },
    'image-tile': { width: 360, height: 280 },
    'novel-input': { width: 400, height: 500 },
    'extract-characters-scenes': { width: 400, height: 400 },
    'professional-camera': { width: 350, height: 300 },
    'custom-agent': { width: 620, height: 800 },
    'rh-app': { width: 420, height: 640 },
    'rh-comfy': { width: 420, height: 560 },
    // 与 gen-image / 图片增强一致：1:1 紧凑预览壳，设置浮在节点下方
    'jimeng-super-resolution': { width: 250, height: 250 },
    'topaz-upscale': { width: 250, height: 250 },
    'image-wash': { width: 250, height: 250 },
    'image-upscale': { width: 250, height: 250 },
    'fal-rembg': { width: 250, height: 250 },
    'layer-decomposition': { width: 250, height: 250 },
    'table-editor-node': { width: 520, height: 420 },
    'storyboard-chart-node': { width: 540, height: 480 },
    'director-3d': { width: 260, height: 260 },
    'previs-stage': { width: 560, height: 366 },
    'gen-3d': { width: 375, height: 250 },
    'world-3d': { width: 444, height: 250 },
    'three-d-studio': { width: 300, height: 300 },
} as Record<string, { width: number; height: number }>;

/**
 * LocalStorage 键名常量
 */
export const STORAGE_KEYS = {
    THEME: 'qiaodoumayi_theme',
    PERFORMANCE_MODE: 'qiaodoumayi_performance_mode',
    HISTORY: 'qiaodoumayi_history',
    CHARACTERS: 'qiaodoumayi_characters',
    KLING_SUBJECTS: 'qiaodoumayi_kling_subjects',
    PROJECT_NAME: 'qiaodoumayi_project_name',
    PROMPT_LIBRARY: 'qiaodoumayi_prompt_library',
    RH_API_KEY: 'qiaodoumayi_rh_api_key',
    RH_APP_LIBRARY: 'qiaodoumayi_rh_app_library',
    /** 收缩态 + 号溢出菜单项顺序（localStorage + Toolbar overflow order.json） */
    LEFT_TOOLBAR_OVERFLOW_ORDER: 'qiaodoumayi_left_toolbar_overflow_order',
    /** 收缩态侧栏钉住的工具（5–8 个，localStorage + Toolbar sidebar pins.json） */
    LEFT_TOOLBAR_SIDEBAR_PINS: 'qiaodoumayi_left_toolbar_sidebar_pins',
    /** 节点「…工具」菜单项顺序（localStorage + Node tools order.json） */
    NODE_TOOLS_ORDER: 'qiaodoumayi_node_tools_order',
    /** 画布空白处右键：简洁创建菜单常用节点（可自定义） */
    CANVAS_NODE_CUSTOMIZATION: 'qiaodoumayi_canvas_node_customization',
    /** 模型接口配置：勾选「隐藏」的 apiConfig.id 列表（画布下拉不显示） */
    MODEL_LIST_DISPLAY: 'qiaodoumayi_model_list_display',
    SHOW_CANVAS_GRID: 'qiaodoumayi_show_canvas_grid', // 画布网格圆点显示
    CANVAS_GRID_SPACING: 'qiaodoumayi_canvas_grid_spacing', // 网格圆点间距（世界坐标 px）
    CANVAS_GRID_DOT_SIZE: 'qiaodoumayi_canvas_grid_dot_size', // 网格圆点半径（世界坐标 px）
    CANVAS_GRID_STYLE_VERSION: 'qiaodoumayi_canvas_grid_style_version',
    SHOW_CANVAS_SNAP: 'qiaodoumayi_show_canvas_snap', // 吸附：15px 格子 + 节点边对齐
    SHOW_CANVAS_MINIMAP: 'qiaodoumayi_show_canvas_minimap', // 画布导航小窗显示
    /** 画布导航停靠：left=左下与素材库同坞，right=右下角独立小窗 */
    CANVAS_MINIMAP_DOCK: 'qiaodoumayi_canvas_minimap_dock',
    FOLLOW_DOWNSTREAM_ON_DRAG: 'qiaodoumayi_follow_downstream_on_drag', // 拖动节点时联动下游节点
    POSE_LIBRARY_PANEL: 'qiaodoumayi_pose_library_panel', // 本地资料查阅：open + floating 状态
    LEFT_TOOLBAR_COLLAPSED: 'qiaodoumayi_left_toolbar_collapsed',   // 左侧工具栏收缩状态
    /** 综合模式左侧工具栏停靠：side=左侧竖条，bottom=视口底部居中横条 */
    LEFT_TOOLBAR_DOCK: 'qiaodoumayi_left_toolbar_dock',
    /** 全局隐藏所有「图片输入」节点在画布上的大图预览（与单节点点小图标效果一致，省内存） */
    HIDE_ALL_INPUT_IMAGE_PREVIEWS: 'qiaodoumayi_hide_all_input_image_previews',
    /** 画布连线全显：跳过稀疏/单点聚焦，静态线走 Canvas2D；关闭=半显（当前稀疏逻辑） */
    CONNECTION_FULL_DISPLAY: 'qiaodoumayi_connection_full_display',
    /** 连线命中热区（屏幕 px） */
    CONNECTION_HIT_WIDTH: 'qiaodoumayi_connection_hit_width',
    /** 吸附时绘制对齐辅助线 */
    SHOW_ALIGNMENT_GUIDES: 'qiaodoumayi_show_alignment_guides',
    /** 定位动画节点上限：超过则瞬时跳转 */
    LOCATE_ANIMATION_MAX_NODES: 'qiaodoumayi_locate_animation_max_nodes',
    /** 画布背景氛围光晕 */
    SHOW_CANVAS_BG_GLOW: 'qiaodoumayi_show_canvas_bg_glow',
    /** 画布节点右上角删除叉叉显示（功能菜单「叉叉」） */
    SHOW_NODE_DELETE_BUTTON: 'qiaodoumayi_show_node_delete_button',
    CANVAS_BG_COLOR_LIGHT: 'qiaodoumayi_canvas_bg_color_light',
    CANVAS_BG_COLOR_DARK: 'qiaodoumayi_canvas_bg_color_dark',
    /** 画布内改图：上次选择的 Image 模型 id */
    EDIT_IMAGE_LAST_MODEL_ID: 'qiaodoumayi_edit_image_last_model_id',
    /** 拉线靠近可连接节点时 3D 倾斜 */
    ENABLE_CONNECT_WIRE_TILT: 'qiaodoumayi_enable_connect_wire_tilt',
    /** 拉线靠近/连接完成时节点边框跑马灯 */
    ENABLE_CONNECT_WIRE_MARQUEE: 'qiaodoumayi_enable_connect_wire_marquee',
    /** 生成中连线流光：default / off（兼容旧 true/false / jimeng） */
    ENABLE_GENERATION_CONNECTION_FLOW: 'qiaodoumayi_enable_generation_connection_flow',
    CONNECTION_FLOW_SETTINGS: 'qiaodoumayi_connection_flow_settings',
    /** 生成中节点动画：default / off / jimeng（兼容旧 true/false） */
    ENABLE_GENERATION_NODE_ANIMATION: 'qiaodoumayi_enable_generation_node_animation',
    /** 画布节点上方生成秒表（功能菜单「秒表」；关闭后不挂载 GenerationTimer） */
    SHOW_CANVAS_GENERATION_TIMER: 'qiaodoumayi_show_canvas_generation_timer',
    /** 连接线主线粗细（px） */
    CONNECTION_LINE_STROKE_WIDTH: 'qiaodoumayi_connection_line_stroke_width',
    /** 连接线相对内置 idle 不透明度（%） */
    CONNECTION_LINE_OPACITY_PERCENT: 'qiaodoumayi_connection_line_opacity_percent',
    /** 暗色主题连线基色 */
    CONNECTION_LINE_COLOR_DARK: 'qiaodoumayi_connection_line_color_dark',
    /** 亮色主题连线基色 */
    CONNECTION_LINE_COLOR_LIGHT: 'qiaodoumayi_connection_line_color_light',
    /** @deprecated Phase2 已移除，仅 migrateCanvasMediaTileDebugPrefs 清除用 */
    CANVAS_MEDIA_TILES: 'qiaodoumayi_canvas_media_tiles',
    /** @deprecated Phase3a 已移除，仅 migrateCanvasMediaTileDebugPrefs 清除用 */
    CANVAS_MEDIA_TILE_BACKEND: 'qiaodoumayi_canvas_media_tile_backend',
    /** @deprecated Phase3b 已移除，仅 migrateCanvasMediaTileDebugPrefs 清除用 */
    CANVAS_UNIFIED_GL: 'qiaodoumayi_canvas_unified_gl',
    /** @deprecated Phase3d 已移除，仅 migrateCanvasMediaTileDebugPrefs 清除用 */
    CANVAS_COMPOSITOR: 'qiaodoumayi_canvas_compositor',
    /** @deprecated Phase3d 已移除，仅 migrateCanvasMediaTileDebugPrefs 清除用 */
    CANVAS_VIDEO_TILE_FRAMES: 'qiaodoumayi_canvas_video_tile_frames',
    /** 性能面板 P 键：off | full */
    PERFORMANCE_PANEL_MODE: 'qiaodoumayi_performance_panel_mode',
} as const;

/**
 * 获取节点默认尺寸
 */
export function getNodeDefaultSize(nodeType: NodeType): { width: number; height: number } {
    return NODE_DEFAULT_SIZES[nodeType] || { width: 300, height: 200 };
}
