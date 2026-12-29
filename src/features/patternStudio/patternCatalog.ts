import { CircleDot, CircleDashed, ScanLine, Gauge, Barcode, Waves, AlignJustify, Grip, Hexagon, Mountain, Shapes, Layers, Globe, LayoutGrid, SunMedium, Orbit, Rotate3D } from 'lucide-react';

// Keep this list independent of the drawing engine so the toolbox stays cheap to open.
export const patternTools = [
    { id: 'concentric-circle', label: '同心圆', description: '调整圆环、描边与渐变，制作环形图案。', icon: CircleDot },
    { id: 'halftone-dots', label: '半调波点', description: '用形状、渐变或图片制作半调网点。', icon: CircleDashed },
    { id: 'hud-lines', label: 'HUD 线条', description: '组合圆弧、缺口与刻度，绘制 HUD 图形。', icon: ScanLine },
    { id: 'scale-circle', label: '刻度圆', description: '生成放射刻度，调整波浪与噪波节奏。', icon: Gauge },
    { id: 'barcode', label: '条形码', description: '制作条码风格的黑白条带与装饰纹理。', icon: Barcode },
    { id: 'waveTexture', label: '波浪纹理', description: '叠加波浪线条，调整频率、振幅与颜色。', icon: Waves },
    { id: 'linePattern', label: '重复线条', description: '排列横线、竖线和斜线，制作重复纹样。', icon: AlignJustify },
    { id: 'dot-matrix', label: '点阵', description: '调整点阵排列，点选或涂抹编辑图案。', icon: Grip },
    { id: 'polygon-grid', label: '多边形网格', description: '在三角形或六边形网格中填充图案。', icon: Hexagon },
    { id: 'contour', label: '等高线', description: '生成地形轮廓，逐层调整线条与填充。', icon: Mountain },
    { id: 'normal-shape', label: '常见图形', description: '用箭头、斜杆、括号和符号排列成可平铺的图形。', icon: Shapes },
    { id: 'nested-polygons', label: '嵌套多边形', description: '由外向内嵌套多边形，逐圈旋转并做颜色过渡。', icon: Layers },
    { id: 'globe-sphere', label: '经纬球', description: '绘制线框椭球，调整经线、纬线与轮廓。', icon: Globe },
    { id: 'square-grid', label: '方形网格', description: '制作带对角线和角标的方格，点选填充单元格。', icon: LayoutGrid },
    { id: 'rays', label: '射线', description: '从中心发出细线或扇区，点选隐藏单条射线。', icon: SunMedium },
    { id: 'y2k-ring', label: '星环', description: '组合椭圆轨道、四芒星与伴星，拖动星形调整位置。', icon: Orbit },
    { id: 'ring-array', label: '环形排列', description: '沿圆周排列图形，调整螺旋、尺寸递变与首尾渐变。', icon: Rotate3D },
] as const;

export type PatternToolId = typeof patternTools[number]['id'];
