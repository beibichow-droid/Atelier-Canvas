// 端点快速连接配置
// 定义每种节点类型的输出/输入端点可以连接到哪些节点类型

export type PortDirection = 'output' | 'input';

export interface QuickConnectOption {
  type: string;          // 目标节点类型，例如 'gen-image'
  label: string;         // UI 上展示的简短文字，例如 'AI 绘图'
  icon?: string;         // 可选：图标 key，方便以后加图标
}

export type QuickConnectConfig = {
  [sourceType: string]: {
    [direction in PortDirection]?: QuickConnectOption[];
  };
};

// 快速连接配置表
export const QUICK_CONNECT_CONFIG: QuickConnectConfig = {
  // 文本节点 -> 可连文字、绘画、视频、Agent（拨盘不显示分镜视表、分镜图表）
  'text-node': {
    output: [
      { type: 'text-node', label: '文本' },
      { type: 'gen-image', label: '绘画' },
      { type: 'gen-video', label: '视频' },
      { type: 'gen-3d', label: '3D' },
      { type: 'custom-agent', label: 'Agent' },
      { type: 'gen-music', label: '音频' },
      { type: 'script-parse', label: '脚本解析' },
      { type: 'table-editor-node', label: '表格' },
    ],
  },
  
  // 图片输入 -> 可以连接到 AI 绘图、AI 视频、分镜表、裁剪局部重绘、语音（Seed Audio 参考图/音频）
  'input-image': {
    output: [
      { type: 'image-wash', label: '质感增强' },
      { type: 'image-upscale', label: '图像放大' },
      { type: 'gen-image', label: '绘画' },
      { type: 'gen-video', label: '视频' },
      { type: 'gen-3d', label: '3D' },
      { type: 'storyboard-node', label: '分镜视表' },
      { type: 'inpaint-crop', label: '裁剪局部重绘' },
      { type: 'gen-music', label: '音频' },
    ],
  },
  
  // AI 绘图 -> 拉线菜单可连音频（Seed Audio 参考图）；拨盘仍隐藏复杂出口
  'gen-image': {
    output: [
      { type: 'image-wash', label: '质感增强' },
      { type: 'image-upscale', label: '图像放大' },
      { type: 'gen-music', label: '音频' },
    ],
  },
  
  // AI 视频 -> 拉线菜单仅显示预览；拨盘隐藏（output 为空）
  'gen-video': {
    output: [],
  },

  'gen-3d': {
    output: [],
  },

  'three-d-studio': {
    output: [],
  },

  // 可灵动作迁移 -> 与 AI 视频一致：出线仅走上下文菜单连预览；拨盘隐藏
  'motion-control': {
    output: [],
  },
  'video-relight': {
    output: [],
  },
  
  // 小说输入 -> 可以连接到 Agent、文本节点、RH 应用
  'novel-input': {
    output: [
      { type: 'custom-agent', label: 'Agent' },
      { type: 'text-node', label: '文本' },
      { type: 'rh-app', label: 'RH 应用' },
      { type: 'script-parse', label: '脚本解析' },
    ],
  },
  
  // 视频输入 -> 可以连接到预览、RH 应用
  'video-input': {
    output: [
      { type: 'preview', label: '预览与拼图' },
      { type: 'rh-app', label: 'RH 应用' },
      { type: 'shot-breakdown', label: '逐帧拉片' },
    ],
  },
  
  // 视频分析 -> 可以连接到分镜表、AI 绘图
  'video-analyze': {
    output: [
      { type: 'storyboard-node', label: '分镜视表' },
      { type: 'gen-image', label: '绘画' },
    ],
  },

  // 逐帧拉片 -> 文本备忘、分镜表、绘画/视频
  'shot-breakdown': {
    output: [
      { type: 'text-node', label: '文本' },
      { type: 'storyboard-node', label: '分镜视表' },
      { type: 'gen-image', label: '绘画' },
      { type: 'gen-video', label: '视频' },
    ],
  },

  'script-parse': {
    output: [
      { type: 'text-node', label: '文本' },
      { type: 'storyboard-node', label: '分镜视表' },
      { type: 'gen-image', label: '绘画' },
      { type: 'gen-video', label: '视频' },
    ],
  },

  // 表格编辑器 -> 可以连接到分镜表
  'table-editor-node': {
    output: [
      { type: 'gen-image', label: '绘画' },
      { type: 'storyboard-node', label: '分镜视表' },
    ],
  },

  // 分镜表 -> 可以连接到 AI 绘图、AI 视频
  'storyboard-node': {
    output: [
      { type: 'gen-image', label: '绘画' },
      { type: 'gen-video', label: '视频' },
    ],
  },

  // 分镜图表 -> 可以连接到预览
  'storyboard-chart-node': {
    output: [
      { type: 'preview', label: '预览与拼图' },
    ],
  },
  
  // Agent -> 拉线菜单仅显示分镜表、文本、绘画、视频、Agent；不显示自定义常用 / 显示更多；拨盘隐藏
  'custom-agent': {
    output: [],
  },

  // RH 应用 -> 拉线菜单仅显示预览；拨盘隐藏（output 为空）
  'rh-app': {
    output: [],
  },

  // RH Comfy -> 拉线菜单仅显示预览；拨盘隐藏（output 为空）
  'rh-comfy': {
    output: [],
  },

  // 即梦智能超清 -> 拉线菜单仅显示预览；拨盘隐藏（output 为空）
  'jimeng-super-resolution': {
    output: [],
  },
  'topaz-upscale': {
    output: [],
  },
  'image-wash': {
    input: [{ type: 'input-image', label: '上传图片' }, { type: 'gen-image', label: '绘画' }],
    output: [{ type: 'gen-image', label: '绘画' }, { type: 'gen-video', label: '视频' }, { type: 'image-upscale', label: '图像放大' }, { type: 'preview', label: '预览与拼图' }],
  },
  'image-upscale': {
    input: [{ type: 'input-image', label: '上传图片' }, { type: 'gen-image', label: '绘画' }],
    output: [{ type: 'gen-image', label: '绘画' }, { type: 'gen-video', label: '视频' }, { type: 'image-wash', label: '质感增强' }, { type: 'preview', label: '预览与拼图' }],
  },
  'fal-rembg': {
    output: [],
  },
  'virtual-try-on': {
    output: [],
  },
  
  // AI 音乐 -> 可连语音作 Seed Audio 参考音频；拨盘仍可扩展
  'gen-music': {
    output: [
      { type: 'preview', label: '预览与拼图' },
      { type: 'local-save', label: '指定保存' },
      { type: 'gen-music', label: '音频' },
    ],
  },

  'gen-speech': {
    output: [
      { type: 'preview', label: '预览与拼图' },
      { type: 'local-save', label: '指定保存' },
      { type: 'gen-music', label: '音频' },
    ],
  },

  // 本地保存 -> 输出连接点与拨盘隐藏
  'local-save': {
    output: [],
  },

  // 裁剪局部重绘 -> 拨盘隐藏，拉线菜单仅显示绘画
  'inpaint-crop': {
    output: [],
  },

  // 无缝拼回 -> 可连预览、保存
  'inpaint-stitch': {
    output: [
      { type: 'preview', label: '预览与拼图' },
      { type: 'local-save', label: '指定保存' },
    ],
  },

  // 预览窗口 -> 不显示拨盘（拉线时通过 CanvasContextMenu 根据内容类型展示菜单）
  'preview': {
    output: [],
  },
};

// 获取指定节点类型和方向的快速连接选项
export function getQuickConnectOptions(
  nodeType: string,
  direction: PortDirection
): QuickConnectOption[] {
  const config = QUICK_CONNECT_CONFIG[nodeType];
  if (!config) return [];
  return config[direction] || [];
}
