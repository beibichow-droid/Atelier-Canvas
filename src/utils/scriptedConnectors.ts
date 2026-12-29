import type { SessionToolDef } from './sessionHarness';
import { createAppConnector, type AppConnectorSetup } from './appConnector';

const text = (value: unknown) => typeof value === 'string' ? value : '';
const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): SessionToolDef =>
    ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const pathSetup = (executable: string, example: string): AppConnectorSetup => ({
    field: 'executablePath', label: '程序路径（可选）', placeholder: example,
    help: `留空会自动查找本机安装的 ${executable}；装在其它位置时填写完整路径。`, required: false, secret: false,
});
const codeRule = '执行出错不代表回滚，先 inspect 再判断，禁止盲目重试；已有文件先另存副本，不覆盖原件；保存和导出用完整路径，可用 atelier.workspace 获取工作区绝对路径。';

export const indesignConnector = createAppConnector({
    id: 'indesign', name: 'InDesign', command: 'indesign_connector',
    storageKey: 'atelier_indesign_connector_enabled', changedEvent: 'atelier-indesign-connector-changed', mention: '@InDesign',
    tools: [
        tool('indesign_inspect', '读取真实 InDesign 版本、打开的文档、活动文档名、页数、图层和文本内容摘要。开始 ID 任务前调用；先在工具页连接 InDesign。'),
        tool('indesign_execute', `在本机 InDesign 执行 ExtendScript（ES3），完成多页排版、主页、段落/字符样式、文本框、图片置入、导出 PDF 等。先 inspect，document_name 填活动文档名，新建文档填空字符串。code 是函数体，可 return 普通 JSON 数据，勿 return InDesign 原生对象。使用 app.documents.add、pages、textFrames、paragraphStyles、exportFile(ExportFormat.PDF_TYPE, File) 等 InDesign DOM。${codeRule}完成后调用 preview 检查。`,
            { code: { type: 'string', description: '可执行的 InDesign ExtendScript 函数体。' }, document_name: { type: 'string', description: '刚读取的活动文档名；新建文档为空字符串。' } }, ['code', 'document_name']),
        tool('indesign_preview', '把 InDesign 活动文档的当前页导出为真实 PNG 预览并注入模型视觉上下文，不修改文档。', { document_name: { type: 'string' } }, ['document_name']),
    ],
    target: args => ({ documentName: text(args.document_name) }),
});

export const afterEffectsConnector = createAppConnector({
    id: 'aftereffects', name: 'After Effects', command: 'aftereffects_connector',
    plugin: '脚本访问权限', storageKey: 'atelier_aftereffects_connector_enabled', changedEvent: 'atelier-aftereffects-connector-changed', mention: '@AfterEffects',
    setup: pathSetup('AfterFX.exe', 'C:\\Program Files\\Adobe\\Adobe After Effects 2025\\Support Files\\AfterFX.exe'),
    tools: [
        tool('aftereffects_inspect', '读取正在运行的 After Effects 版本、工程路径、所有合成（尺寸、时长、帧率、图层数）和活动合成的图层。开始 AE 任务前调用；先在工具页连接 After Effects。'),
        tool('aftereffects_execute', `在正在运行的 After Effects 中执行 ExtendScript（ES3），完成合成、形状/文字图层、关键帧、表达式、效果、渲染队列等。整段脚本是一个撤销步骤。先 inspect，composition_name 填要操作的合成名（会在查看器中打开），不指定填空字符串。code 是函数体，可 return 普通 JSON 数据，勿 return AE 原生对象。使用 app.project.items.addComp、comp.layers.addShape/addText、property("Position").setValueAtTime、app.project.save(File) 等 AE DOM。${codeRule}完成后调用 preview 检查画面。`,
            { code: { type: 'string', description: '可执行的 After Effects ExtendScript 函数体。' }, composition_name: { type: 'string', description: '要操作的合成名；不指定为空字符串。' } }, ['code', 'composition_name']),
        tool('aftereffects_preview', '把合成在当前时间指示器处的画面导出为真实 PNG 并注入模型视觉上下文，不修改工程。可先在 execute 中设置 comp.time 选择帧。', { composition_name: { type: 'string', description: '合成名；空字符串为活动合成。' } }, ['composition_name']),
    ],
    target: args => ({ target: text(args.composition_name) }),
});

const sceneRule = '每次调用都是独立的后台进程：改动必须在本次 code 里保存到工程文件，下次用 file_path 打开该文件才能继续。';

export const blenderConnector = createAppConnector({
    id: 'blender', name: 'Blender', command: 'blender_connector', plugin: 'Atelier Bridge（Blender 启动脚本）',
    storageKey: 'atelier_blender_connector_enabled', changedEvent: 'atelier-blender-connector-changed', mention: '@Blender',
    setup: pathSetup('blender.exe', 'C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe'),
    tools: [
        tool('blender_inspect', '读取正在运行的 Blender 当前场景：版本、文件、渲染引擎、相机、帧范围、选中物体和物体列表。开始 Blender 任务前调用；先在工具页连接 Blender。'),
        tool('blender_execute', `在正在运行的 Blender 中执行 Python（bpy），直接在用户打开的软件窗口里实时执行，每一步都会立刻出现在软件中，可用 Ctrl+Z 撤销。用于建模、材质、灯光、相机、动画和导入导出。把大任务拆成多次调用，一次完成一部分（例如先地面、再物体、再灯光），让用户看到进展。已预置 bpy、C（bpy.context）、D（bpy.data）、scene、os、math、random、bmesh、mathutils、Vector、Matrix、Euler、Color、view3d()、principled(material)、atelier.workspace，其他模块（json 等）先 import；打包贴图用 bpy.ops.file.pack_all()；渲染会占住 Blender 直到完成，先用较低采样或 EEVEE 出图；上一次调用定义的变量和函数会保留。材质节点用 principled(mat) 取原理化 BSDF，不要按节点名查找（中文界面名称会被翻译）。需要视口上下文的算子用 with bpy.context.temp_override(window=w, area=a, region=r)，w, a, r = view3d()。出错时出错前的语句已生效，先 inspect 再只补剩下的部分。不要调用 wm.read_homefile 或清空场景，除非用户要求。保存用 bpy.ops.wm.save_as_mainfile(filepath=...)。可给变量 result 赋值普通 JSON 数据作为返回。${codeRule}`,
            { code: { type: 'string', description: 'Blender Python 代码（模块级，已导入 bpy）。' } }, ['code']),
        tool('blender_preview', '把用户 3D 视口当前看到的画面渲染成真实 PNG 并注入模型视觉上下文，不修改场景。'),
    ],
    target: () => ({}),
});

export const houdiniConnector = createAppConnector({
    id: 'houdini', name: 'Houdini', command: 'houdini_connector',
    storageKey: 'atelier_houdini_connector_enabled', changedEvent: 'atelier-houdini-connector-changed', mention: '@Houdini',
    setup: pathSetup('hython.exe', 'C:\\Program Files\\Side Effects Software\\Houdini 20.5.370\\bin\\hython.exe'),
    tools: [
        tool('houdini_inspect', '用 hython 在后台打开 .hip（file_path 为空则为新场景），返回 Houdini 版本、许可类型、帧范围和 /obj /stage /out /mat 下的节点。', { file_path: { type: 'string', description: '已存在 .hip/.hipnc/.hiplc 的绝对路径；新场景为空字符串。' } }),
        tool('houdini_execute', `在后台 hython 中运行 Python（hou），搭建节点网络、程序化建模、模拟和 ROP 渲染。${sceneRule}保存用 hou.hipFile.save(path)。可给变量 result 赋值普通 JSON 数据作为返回。${codeRule}`,
            { code: { type: 'string', description: 'Houdini Python 代码（模块级，已导入 hou）。' }, file_path: { type: 'string', description: '要打开的 .hip 绝对路径；新场景为空字符串。' } }, ['code', 'file_path']),
    ],
    target: args => ({ target: text(args.file_path) }),
});

export const mayaConnector = createAppConnector({
    id: 'maya', name: 'Maya', command: 'maya_connector', plugin: 'Atelier Bridge（Maya userSetup）',
    storageKey: 'atelier_maya_connector_enabled', changedEvent: 'atelier-maya-connector-changed', mention: '@Maya',
    setup: pathSetup('maya.exe', 'C:\\Program Files\\Autodesk\\Maya2025\\bin\\maya.exe'),
    tools: [
        tool('maya_inspect', '读取正在运行的 Maya 当前场景：版本、文件、渲染器、分辨率、帧范围、选中物体和顶层物体。开始 Maya 任务前调用；先在工具页连接 Maya。'),
        tool('maya_execute', `在正在运行的 Maya 中执行 Python（maya.cmds），直接在用户打开的软件窗口里实时执行，每一步都会立刻出现在软件中，可用 Ctrl+Z 撤销。整段代码是一个撤销块。用于建模、UV、材质、绑定、动画和导出。把大任务拆成多次调用，让用户看到进展。保存用 cmds.file(rename=path) 后 cmds.file(save=True, type="mayaAscii")。可给变量 result 赋值普通 JSON 数据作为返回。${codeRule}`,
            { code: { type: 'string', description: 'Maya Python 代码（模块级，已导入 cmds）。' } }, ['code']),
        tool('maya_preview', '对当前视口做单帧拍屏（playblast），得到真实 PNG 并注入模型视觉上下文，不修改场景。'),
    ],
    target: () => ({}),
});

export const figmaConnector = createAppConnector({
    id: 'figma', name: 'Figma', command: 'figma_connector',
    storageKey: 'atelier_figma_connector_enabled', changedEvent: 'atelier-figma-connector-changed', mention: '@Figma',
    setup: {
        field: 'token', label: '个人访问令牌', placeholder: 'figd_…', required: true, secret: true,
        help: '在 Figma「设置 > 安全 > 个人访问令牌」生成，勾选文件内容只读权限。令牌只保存在本机。',
    },
    tools: [
        tool('figma_inspect', '通过 Figma 官方接口读取设计文件：页面、顶层画框（id、名称、尺寸）和样式数量。file 可填文件链接或 key。Figma 不允许外部修改设计稿，只能读取和导出。',
            { file: { type: 'string', description: 'Figma 文件链接或 key。' } }, ['file']),
        tool('figma_preview', '把 Figma 画框导出为真实 PNG 并注入模型视觉上下文，用于审查布局、配色和字体。node_id 来自 inspect 或链接里的 node-id。',
            { file: { type: 'string', description: 'Figma 文件链接或 key。' }, node_id: { type: 'string', description: '画框 id，如 12:34。' } }, ['file', 'node_id']),
    ],
    target: args => ({ target: text(args.file), nodeId: text(args.node_id) }),
});

export const unityConnector = createAppConnector({
    id: 'unity', name: 'Unity', command: 'unity_connector', plugin: 'Atelier Bridge（UPM 包）',
    storageKey: 'atelier_unity_connector_enabled', changedEvent: 'atelier-unity-connector-changed', mention: '@Unity',
    setup: {
        field: 'projectPath', label: 'Unity 工程文件夹', placeholder: 'D:\\UnityProjects\\MyGame', required: true, secret: false,
        help: '填写包含 Assets 和 ProjectSettings 的工程文件夹。安装插件后用 Unity 打开这个工程即可实时连接。',
    },
    tools: [
        tool('unity_inspect', '读取正在打开的 Unity 编辑器：版本、工程场景、当前场景的根物体与组件、选中物体。开始 Unity 任务前调用；先在工具页连接 Unity。'),
        tool('unity_execute', `在打开的 Unity 编辑器中编译并运行一段 C#，直接在用户打开的软件窗口里实时执行，每一步都会立刻出现在软件中，可用 Ctrl+Z 撤销。代码是方法体，参数 atelier 是 Dictionary<string,string>（workspace），必须 return 一个值（可 return null），已 using UnityEngine、UnityEditor、UnityEditor.SceneManagement、System.Linq、System.IO，Object、Random、Debug 已指向 UnityEngine 版本，直接写即可。用 GameObject.CreatePrimitive、AddComponent、Undo.RegisterCreatedObjectUndo、AssetDatabase、EditorSceneManager.SaveScene 等编辑器 API。每次调用需要 Unity 编译几秒，把大任务拆成几次完成。新增 MonoBehaviour 脚本用 File.WriteAllText 写入 Assets 后 AssetDatabase.Refresh()。编译错误会原样返回，修正后再试，禁止盲目重试。完成后调用 preview 检查画面。`,
            { code: { type: 'string', description: 'C# 方法体。' } }, ['code']),
        tool('unity_preview', '用场景视图相机（没有时用主相机）渲染 1280×720 真实 PNG 并注入模型视觉上下文，不修改工程。'),
    ],
    target: () => ({}),
});

export const unrealConnector = createAppConnector({
    id: 'unreal', name: 'Unreal Engine', command: 'unreal_connector', plugin: 'Atelier Bridge（Python 编辑器脚本）',
    storageKey: 'atelier_unreal_connector_enabled', changedEvent: 'atelier-unreal-connector-changed', mention: '@Unreal',
    setup: {
        field: 'projectPath', label: 'Unreal 工程文件（.uproject）', placeholder: 'D:\\Unreal Projects\\MyLevel\\MyLevel.uproject', required: true, secret: false,
        help: '填写工程的 .uproject 文件。安装插件会启用 Python 编辑器脚本插件并装入桥接，之后重新打开工程即可实时连接。',
    },
    tools: [
        tool('unreal_inspect', '读取正在打开的 Unreal 编辑器：引擎版本、当前关卡和关卡中的 Actor。开始 Unreal 任务前调用；先在工具页连接 Unreal Engine。'),
        tool('unreal_execute', `在打开的 Unreal 编辑器中运行 Python（import unreal），直接在用户打开的软件窗口里实时执行，每一步都会立刻出现在软件中，可用 Ctrl+Z 撤销。整段代码是一个编辑器事务。用 EditorActorSubsystem、EditorAssetLibrary、AssetToolsHelpers 等摆放 Actor、创建材质与资产。把大任务拆成多次调用，让用户看到进展。保存用 unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)。可给变量 result 赋值普通 JSON 数据作为返回。${codeRule}`,
            { code: { type: 'string', description: 'Unreal Python 代码（模块级，已导入 unreal）。' } }, ['code']),
        tool('unreal_preview', '截取编辑器视口当前画面为真实 PNG 并注入模型视觉上下文，不修改关卡。'),
    ],
    target: () => ({}),
});
