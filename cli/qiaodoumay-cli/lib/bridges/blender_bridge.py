# Atelier Bridge for Blender. Installed by the Atelier desktop app into
# %APPDATA%/Blender Foundation/Blender/<version>/scripts/startup and loaded with every Blender launch.
# The app drops <id>.request.json into the mailbox; this bridge runs it on Blender's main thread,
# in the scene the user has open, and writes the receipt to request["resultPath"].
import importlib.util
import json
import math
import os
import random
import re
import time
import traceback

import bmesh
import bpy
import mathutils
from mathutils import Color, Euler, Matrix, Vector

# 改动桥接后要升级版本号：桌面端发现软件里跑的是旧版本时会自动热更新。
BRIDGE_VERSION = '1.1.0'
MAILBOX = os.path.join(os.environ.get('LOCALAPPDATA') or os.path.expanduser('~'), 'Atelier', 'bridge', 'blender')
_last_beat = 0.0
# 跨次调用保留模型定义的变量和函数，像同一个 Python 控制台。
_session = {}


class Atelier(dict):
    """请求参数；atelier['workspace'] 和 atelier.workspace 都可用。"""
    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError:
            raise AttributeError(name) from None


def principled(material):
    """取材质的原理化 BSDF 节点（不依赖节点名，界面语言为中文时节点名会被翻译）；没有时自动创建。"""
    material.use_nodes = True
    nodes = material.node_tree.nodes
    node = next((item for item in nodes if item.type == 'BSDF_PRINCIPLED'), None)
    if node is None:
        node = nodes.new('ShaderNodeBsdfPrincipled')
        output = next((item for item in nodes if item.type == 'OUTPUT_MATERIAL'), None) or nodes.new('ShaderNodeOutputMaterial')
        material.node_tree.links.new(node.outputs[0], output.inputs[0])
    return node


def _missing_name(error):
    """NameError 里缺的名字是可导入的模块时，告诉模型先 import。"""
    match = re.search(r"name '(\w+)' is not defined", str(error))
    if not match:
        return ''
    try:
        return match.group(1) if importlib.util.find_spec(match.group(1)) else ''
    except (ImportError, ValueError):
        return ''


def _hint(error):
    """常见错误给模型一句改法。"""
    text = str(error)
    if isinstance(error, AttributeError) and "'NoneType'" in text:
        return '某个查找返回了 None。按名称取节点（如 nodes.get("Principled BSDF")）在中文界面会失败，用 principled(material) 取原理化 BSDF，或按 node.type 查找。'
    if isinstance(error, AttributeError) and 'could not be found' in text:
        match = re.search(r'bpy\.ops\.(\w+)\.(\w+)', text)
        name = match.group(2) if match else ''
        found = ['bpy.ops.%s.%s()' % (category, name) for category in dir(bpy.ops) if name and not category.startswith('_') and name in dir(getattr(bpy.ops, category))]
        if found:
            return '这个算子不在这个分类下，可以用：' + '、'.join(found[:5])
        return '这个 Blender 版本没有该算子，改用 bpy.data 或直接设置对象属性。'
    if isinstance(error, KeyError):
        return '按名称取的数据不存在；中文界面新建数据的名称可能被翻译，先 inspect 或按 type 查找。'
    if isinstance(error, NameError):
        module = _missing_name(error)
        if module:
            return '缺少 import：在代码开头加 import %s。' % module
        return '变量未定义。已预置 bpy、C、D、scene、os、math、random、bmesh、mathutils、Vector、Matrix、Euler、Color、view3d()、principled()、atelier.workspace；上一次调用里定义的变量会保留。'
    return ''


def _write(path, data):
    temporary = path + '.tmp'
    with open(temporary, 'w', encoding='utf-8') as handle:
        json.dump(data, handle, ensure_ascii=False)
    os.replace(temporary, path)


def view3d():
    """First 3D viewport as (window, area, region); use with bpy.context.temp_override for viewport operators."""
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == 'VIEW_3D':
                return window, area, next((region for region in area.regions if region.type == 'WINDOW'), None)
    return None, None, None


def _state():
    scene = bpy.context.scene
    name = os.path.basename(bpy.data.filepath) or '未保存的场景'
    objects = [{'name': item.name, 'type': item.type, 'location': [round(value, 3) for value in item.location],
                'parent': item.parent.name if item.parent else None} for item in list(scene.objects)[:300]]
    return {
        'version': bpy.app.version_string,
        'documents': [{'name': name, 'path': bpy.data.filepath, 'width': scene.render.resolution_x, 'height': scene.render.resolution_y, 'saved': not bpy.data.is_dirty}],
        'activeDocumentName': name,
        'scene': scene.name,
        'engine': scene.render.engine,
        'camera': scene.camera.name if scene.camera else None,
        'frame': [scene.frame_start, scene.frame_current, scene.frame_end],
        'selected': [item.name for item in bpy.context.selected_objects][:50] if hasattr(bpy.context, 'selected_objects') else [],
        'objects': objects,
    }


def _preview(path):
    scene = bpy.context.scene
    render = scene.render
    previous = render.resolution_percentage
    longest = max(render.resolution_x, render.resolution_y, 1)
    render.resolution_percentage = max(1, min(100, int(1280 * 100 / longest)))
    try:
        window, area, region = view3d()
        if area is not None:
            # 视口渲染：用户在 3D 视图里看到的画面。
            with bpy.context.temp_override(window=window, area=area, region=region):
                bpy.ops.render.opengl(write_still=False, view_context=True)
        else:
            bpy.ops.render.render(write_still=False)
        bpy.data.images['Render Result'].save_render(path)
    finally:
        render.resolution_percentage = previous


def _redraw():
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            area.tag_redraw()


def _run(request):
    value = None
    if request['action'] == 'execute':
        scope = _session
        scope.update({'bpy': bpy, 'C': bpy.context, 'D': bpy.data, 'scene': bpy.context.scene, 'atelier': Atelier(request),
                      'view3d': view3d, 'principled': principled, '__name__': '__atelier__',
                      'os': os, 'math': math, 'random': random, 'bmesh': bmesh, 'mathutils': mathutils,
                      'Vector': Vector, 'Matrix': Matrix, 'Euler': Euler, 'Color': Color})
        scope.pop('result', None)
        view = bpy.context.preferences.view
        translate = getattr(view, 'use_translate_new_dataname', False)
        # 新建的材质、节点、物体保持英文名，模型按名称查找才可靠。
        if translate:
            view.use_translate_new_dataname = False
        try:
            exec(compile(request['code'], '<atelier>', 'exec'), scope)
        finally:
            if translate:
                view.use_translate_new_dataname = True
        value = scope.get('result')
        try:
            bpy.ops.ed.undo_push(message='Atelier')
        except Exception:
            pass
        _redraw()
    elif request['action'] == 'preview':
        _preview(request['previewPath'])
    try:
        json.dumps(value)
    except TypeError:
        value = repr(value)
    return {'ok': True, 'state': _state(), 'value': value}


def _handle(path):
    working = path[:-len('.request.json')] + '.%d.working' % os.getpid()
    try:
        os.replace(path, working)  # 认领请求；同时开着多个 Blender 时只有一个会执行。
    except OSError:
        return
    with open(working, encoding='utf-8') as handle:
        request = json.load(handle)
    try:
        result = _run(request)
    except Exception as error:
        frames = traceback.extract_tb(error.__traceback__)
        line = next((frame.lineno for frame in reversed(frames) if frame.filename == '<atelier>'), None)
        if line is None and isinstance(error, SyntaxError) and error.filename == '<atelier>':
            line = error.lineno
        source = (request.get('code') or '').splitlines()
        message = '%s: %s' % (type(error).__name__, error)
        if line and 0 < line <= len(source):
            message += '\n出错代码：' + source[line - 1].strip()
        hint = _hint(error)
        if hint:
            message += '\n提示：' + hint
        # 出错前已执行的部分仍留在场景里，告诉模型先读取再继续。
        message += '\n出错前的语句已经生效，先 inspect 确认场景再继续，不要整段重跑。'
        result = {'ok': False, 'error': message, 'line': line}
    _write(request['resultPath'], result)
    try:
        os.remove(working)
    except OSError:
        pass


def _tick():
    global _last_beat
    try:
        os.makedirs(MAILBOX, exist_ok=True)
        now = time.time()
        if now - _last_beat > 2:
            _write(os.path.join(MAILBOX, 'heartbeat.json'), {'pid': os.getpid(), 'bridge': BRIDGE_VERSION, 'app': bpy.app.version_string, 'time': now})
            _last_beat = now
        for name in sorted(os.listdir(MAILBOX)):
            if name.endswith('.request.json'):
                _handle(os.path.join(MAILBOX, name))
                break
    except Exception:
        traceback.print_exc()
    return 0.25


def register():
    if not bpy.app.background and not bpy.app.timers.is_registered(_tick):
        bpy.app.timers.register(_tick, first_interval=1.0, persistent=True)


def unregister():
    if bpy.app.timers.is_registered(_tick):
        bpy.app.timers.unregister(_tick)
