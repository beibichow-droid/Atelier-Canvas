import type { ComponentType, SVGProps } from 'react';
import { PhotoshopBrandIcon } from '../../components/UI/PhotoshopBrandIcon';
import { IllustratorBrandIcon } from '../../components/UI/IllustratorBrandIcon';
import { AfterEffectsBrandIcon, BlenderBrandIcon, MayaBrandIcon, UnityBrandIcon, UnrealBrandIcon } from '../../components/UI/AppBrandIcons';
import { photoshopConnector } from '../../utils/photoshopConnector';
import { illustratorConnector } from '../../utils/illustratorConnector';
import { afterEffectsConnector, blenderConnector, mayaConnector, unityConnector, unrealConnector } from '../../utils/scriptedConnectors';
import type { AppConnector } from '../../utils/appConnector';

export type StudioConnectorCategory = 'design' | '3d';
export type StudioConnectorIcon = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
export type StudioConnectorExample = { title: string; text: string };
export type StudioConnectorSkill = { name: string; description: string };
export type StudioConnectorApp = { name: string; detail: string };

/** 一个连接器 = 本机软件通道（工具）+ 使用方法（技能）+ 随包示例用法；界面只做渲染。 */
export type StudioConnector = {
    id: string;
    name: string;
    description: string;
    category: StudioConnectorCategory;
    accent: string;
    icon: StudioConnectorIcon;
    /** 已接入原生桥的连接器；没有时显示为"即将支持"，只能浏览不能连接。 */
    runtime?: AppConnector;
    /** 暂不能接入时向用户说明原因。 */
    soonReason?: string;
    apps: StudioConnectorApp[];
    skills: StudioConnectorSkill[];
    examples: StudioConnectorExample[];
};

export const STUDIO_CONNECTOR_CATEGORIES: Array<{ id: StudioConnectorCategory; label: string; en: string }> = [
    { id: 'design', label: '平面与动效', en: 'DESIGN & MOTION' },
    { id: '3d', label: '3D 与游戏引擎', en: '3D & ENGINES' },
];

export const STUDIO_CONNECTORS: StudioConnector[] = [{
    id: 'photoshop',
    name: 'Photoshop',
    description: '修图、图层合成、文字排版，保存可编辑 PSD 与图片。',
    category: 'design',
    accent: '#31a8ff',
    icon: PhotoshopBrandIcon,
    runtime: photoshopConnector,
    apps: [{ name: 'Adobe Photoshop', detail: '本机已安装的 Photoshop，通过脚本读取文档、编辑图层并导出预览。' }],
    skills: [
        { name: 'PS 分层设计', description: '按需求新建或另存文档，标题、主体、背景分别成层，交付可继续编辑的 PSD。' },
        { name: '真实像素检查', description: '每次编辑后导出 PNG 预览给模型查看，确认结果后再继续，不覆盖原稿。' },
    ],
    examples: [
        { title: '分层活动海报', text: '新建一张 1080×1350 的竖版活动海报，标题、副标题、背景分别成层，保存 PSD 并导出 PNG 让我检查。' },
        { title: '商品主图换背景', text: '把当前打开的商品图另存一份，抠出主体放到干净的浅色渐变背景上，加柔和投影，导出 1:1 PNG。' },
        { title: '统一调色', text: '为当前文档新建曲线和色彩平衡调整图层，做成偏暖的胶片色调，保留原图层不动，导出前后对比预览。' },
        { title: '多尺寸改版', text: '把当前设计另存为 1:1、9:16、16:9 三个尺寸，重新排版文字和主体位置，分别保存 PSD 与 PNG。' },
    ],
}, {
    id: 'illustrator',
    name: 'Illustrator',
    description: '绘制矢量标志、图标与版式，导出 AI、SVG、PNG 或 PDF。',
    category: 'design',
    accent: '#ff9a00',
    icon: IllustratorBrandIcon,
    runtime: illustratorConnector,
    apps: [{ name: 'Adobe Illustrator', detail: '本机已安装的 Illustrator，通过脚本读取文档与画板、绘制矢量并导出预览。' }],
    skills: [
        { name: 'AI 矢量设计', description: '用路径、形状和文字搭建标志、图标与版式，按图层组织，交付可继续编辑的 AI 文件。' },
        { name: '画板预览检查', description: '每次编辑后把当前画板导出为 PNG 给模型查看，确认后再继续，不覆盖原稿。' },
    ],
    examples: [
        { title: '极简品牌标志', text: '新建 1000×1000 pt 画板，为「山野咖啡」设计一个极简矢量标志：图形和字标分层，保存 AI，并导出 SVG 和 PNG 让我检查。' },
        { title: '线性图标组', text: '画一组 6 个 48×48 pt 的线性图标（首页、搜索、收藏、购物车、消息、我的），统一 2pt 描边和圆角，每个图标放在独立画板，导出 SVG。' },
        { title: '名片排版', text: '新建 90×54 mm 的双面名片，正面放标志和姓名职位，背面放联系方式，文字保持可编辑，保存 AI 并导出 PDF。' },
        { title: '整理现有文档', text: '读取当前文档的图层和画板，把散落对象按「背景 / 图形 / 文字」整理到对应图层，另存一份并导出预览。' },
    ],
}, {
    id: 'after-effects',
    name: 'After Effects',
    description: '制作动态图形与片头动画，调整合成、关键帧与渲染队列。',
    category: 'design',
    accent: '#9999ff',
    icon: AfterEffectsBrandIcon,
    runtime: afterEffectsConnector,
    apps: [{ name: 'Adobe After Effects', detail: '正在运行的 After Effects，脚本直接作用于当前工程。需在 AE「首选项 > 脚本和表达式」中勾选「允许脚本写入文件和访问网络」。' }],
    skills: [
        { name: '动态图形', description: '用合成、形状与文字图层、关键帧和表达式搭建可编辑的动画工程，整段改动可一次撤销。' },
        { name: '画面检查', description: '把合成指定帧导出为 PNG 给模型查看，确认节奏和构图后再继续。' },
    ],
    examples: [
        { title: '标志演绎', text: '新建 1920×1080、5 秒的合成，把工作区里的 logo.png 做成缩放淡入加光晕的片头动画，保存工程并导出第 2 秒画面让我检查。' },
        { title: '字幕条模板', text: '在当前工程新建一个下方字幕条合成，文字可编辑，带滑入滑出动画，导出中间帧预览。' },
        { title: '批量改文字', text: '读取当前工程所有合成，把文字图层里的「2025」统一改成「2026」，列出改动的合成和图层。' },
    ],
}, {
    id: 'blender',
    name: 'Blender',
    description: '构建 3D 场景、材质与灯光动画，交付工程预览。',
    category: '3d',
    accent: '#f5792a',
    icon: BlenderBrandIcon,
    runtime: blenderConnector,
    apps: [{ name: 'Blender', detail: '你正在使用的 Blender 窗口：装入 Atelier Bridge 后，模型的每一步操作都实时出现在当前场景里，可撤销。' }],
    skills: [
        { name: '场景搭建', description: '用 Python 分步建模、布光、设置材质和相机，你能在 Blender 里看着场景一点点搭起来。' },
        { name: '渲染检查', description: '把 3D 视口当前画面渲染给模型查看，确认后再继续。' },
    ],
    examples: [
        { title: '产品棚拍', text: '在当前场景导入工作区里的 product.glb，搭建白色无缝背景和三点布光，加相机，渲染视口预览让我检查。' },
        { title: '低多边形小场景', text: '用 Blender 搭一个低多边形风格的小岛：地面、树、石头和水面，暖色夕阳光，保存 .blend 并渲染预览。' },
        { title: '旋转展示动画', text: '给当前场景里选中的主体加一圈 120 帧的转台动画，另存一份 .blend 到工作区并渲染第 1 帧预览。' },
    ],
}, {
    id: 'maya',
    name: 'Maya',
    description: '建模、绑定与动画，整理层级并导出 FBX。',
    category: '3d',
    accent: '#37c5c9',
    icon: MayaBrandIcon,
    runtime: mayaConnector,
    apps: [{ name: 'Autodesk Maya', detail: '你正在使用的 Maya 窗口：装入 Atelier Bridge 后，模型的操作实时作用于当前场景，可撤销。' }],
    skills: [{ name: '场景整理', description: '按规范重命名、分组和冻结变换，清理历史并导出交换格式。' }],
    examples: [
        { title: '整理场景', text: '把当前场景的物体按「部位_类型」规范重命名、清理历史、冻结变换，另存一份到工作区并导出 FBX。' },
        { title: '道具建模', text: '在当前场景用多边形建一个带抽屉的木质床头柜，分好组，拍屏预览给我看。' },
    ],
}, {
    id: 'unreal',
    name: 'Unreal Engine',
    description: '在工程中搭建关卡，摆放 Actor、创建材质与资产。',
    category: '3d',
    accent: '#9fb8e3',
    icon: UnrealBrandIcon,
    runtime: unrealConnector,
    apps: [{ name: 'Unreal Engine 5', detail: '你打开的 Unreal 编辑器：装入 Atelier Bridge 后，模型的操作实时作用于当前关卡，可撤销。' }],
    skills: [
        { name: '关卡搭建', description: '在当前关卡里分步摆放 Actor、灯光与相机，截取视口检查后保存。' },
        { name: '资产整理', description: '列出 /Game 资产，批量重命名、移动和创建材质实例。' },
    ],
    examples: [
        { title: '布置展厅', text: '在当前关卡布置一个展厅：地面、三座展台和三盏聚光灯，截取视口预览，保存关卡并列出新增的 Actor。' },
        { title: '材质实例批量生成', text: '为 /Game/Materials 下的主材质批量生成红、蓝、金三个材质实例，保存后列出路径。' },
        { title: '资产体检', text: '检查 /Game 下的资产，列出命名不规范和未被引用的资产，先给我清单，不要删除。' },
    ],
}, {
    id: 'unity',
    name: 'Unity',
    description: '搭建 3D 场景与游戏原型，制作交互与物理界面。',
    category: '3d',
    accent: '#cfd6e3',
    icon: UnityBrandIcon,
    runtime: unityConnector,
    apps: [{ name: 'Unity Editor', detail: '你打开的 Unity 编辑器：在工程里装入 Atelier Bridge 包后，模型的 C# 实时在当前场景执行，可撤销。' }],
    skills: [
        { name: '原型搭建', description: '创建场景物体、脚本与物理组件，保存场景，快速做出可玩原型。' },
        { name: '画面检查', description: '用场景视图相机渲染真实 PNG 给模型查看，确认布局后再继续。' },
    ],
    examples: [
        { title: '寻宝小游戏', text: '在当前场景做一个地面、四面围墙和五个可收集的宝箱，加主相机俯视，保存场景后渲染预览给我看。' },
        { title: '物理迷宫', text: '新建一个倾斜木板迷宫场景，用刚体小球和碰撞墙搭建路线，保存场景并渲染预览。' },
        { title: '产品展示', text: '新建一个干净的产品展示场景：圆形展台、三点布光和缓慢旋转的立方体占位，保存并渲染预览。' },
    ],
}];
