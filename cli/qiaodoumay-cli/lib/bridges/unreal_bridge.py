# Atelier Bridge for Unreal Engine. Installed by the Atelier desktop app into <project>/Content/Python
# and imported from init_unreal.py when the editor opens the project. The app drops <id>.request.json
# into Saved/AtelierBridge; this bridge runs it on the editor tick, in the level the user has open.
import importlib.util
import json
import math
import os
import random
import re
import time
import traceback

import unreal

# 改动桥接后要升级版本号：桌面端发现软件里跑的是旧版本时会自动热更新。
BRIDGE_VERSION = '1.1.0'
MAILBOX = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), 'AtelierBridge')
_elapsed = 0.0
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


def _missing_name(error):
    """NameError 里缺的名字是可导入的模块时，告诉模型先 import。"""
    match = re.search(r"name '(\w+)' is not defined", str(error))
    if not match:
        return ''
    try:
        return match.group(1) if importlib.util.find_spec(match.group(1)) else ''
    except (ImportError, ValueError):
        return ''


def _write(path, data):
    temporary = path + '.tmp'
    with open(temporary, 'w', encoding='utf-8') as handle:
        json.dump(data, handle, ensure_ascii=False)
    os.replace(temporary, path)


def _world():
    try:
        return unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    except Exception:
        return unreal.EditorLevelLibrary.get_editor_world()


def _actors():
    try:
        return unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
    except Exception:
        return unreal.EditorLevelLibrary.get_all_level_actors()


def _state():
    world = _world()
    level = world.get_path_name().split('.')[0] if world else ''
    actors = [{'name': actor.get_actor_label(), 'class': actor.get_class().get_name(),
               'location': [round(value, 1) for value in (actor.get_actor_location().x, actor.get_actor_location().y, actor.get_actor_location().z)]}
              for actor in list(_actors())[:300]]
    return {
        'version': unreal.SystemLibrary.get_engine_version(),
        'project': unreal.Paths.get_project_file_path(),
        'documents': [{'name': level, 'width': 0, 'height': 0, 'saved': True}],
        'activeDocumentName': level or None,
        'actors': actors,
    }


def _run(request):
    value = None
    if request['action'] == 'execute':
        scope = _session
        scope.update({'unreal': unreal, 'os': os, 'math': math, 'random': random, 'atelier': Atelier(request), '__name__': '__atelier__'})
        scope.pop('result', None)
        with unreal.ScopedEditorTransaction('Atelier'):
            exec(compile(request['code'], '<atelier>', 'exec'), scope)
        value = scope.get('result')
    elif request['action'] == 'preview':
        # 截取当前编辑器视口；文件在之后几帧写出，由桌面端等待。
        unreal.AutomationLibrary.take_high_res_screenshot(1280, 720, request['previewPath'])
    try:
        json.dumps(value)
    except TypeError:
        value = repr(value)
    return {'ok': True, 'state': _state(), 'value': value}


def _handle(path):
    working = path[:-len('.request.json')] + '.%d.working' % os.getpid()
    try:
        os.replace(path, working)
    except OSError:
        return
    with open(working, encoding='utf-8') as handle:
        request = json.load(handle)
    try:
        result = _run(request)
    except Exception as error:
        frames = traceback.extract_tb(error.__traceback__)
        line = next((frame.lineno for frame in reversed(frames) if frame.filename == '<atelier>'), None)
        source = (request.get('code') or '').splitlines()
        message = '%s: %s' % (type(error).__name__, error)
        if line and 0 < line <= len(source):
            message += '\n出错代码：' + source[line - 1].strip()
        if isinstance(error, NameError):
            module = _missing_name(error)
            message += '\n提示：' + ('缺少 import：在代码开头加 import %s。' % module if module else '已预置 unreal、os、math、random、atelier.workspace；上一次调用里定义的变量会保留。')
        message += '\n出错前的语句已经生效，先 inspect 确认场景再继续，不要整段重跑。'
        result = {'ok': False, 'error': message, 'line': line}
    _write(request['resultPath'], result)
    try:
        os.remove(working)
    except OSError:
        pass


def _tick(delta):
    global _elapsed, _last_beat
    _elapsed += delta
    if _elapsed < 0.25:
        return
    _elapsed = 0.0
    try:
        os.makedirs(MAILBOX, exist_ok=True)
        now = time.time()
        if now - _last_beat > 2:
            _write(os.path.join(MAILBOX, 'heartbeat.json'), {'pid': os.getpid(), 'bridge': BRIDGE_VERSION, 'app': unreal.SystemLibrary.get_engine_version(), 'time': now})
            _last_beat = now
        for name in sorted(os.listdir(MAILBOX)):
            if name.endswith('.request.json'):
                _handle(os.path.join(MAILBOX, name))
                break
    except Exception:
        traceback.print_exc()


# 热更新时整份源码重新执行，已注册的回调按名字调用新的 _tick，不再重复注册。
if '_tick_handle' not in globals():
    _tick_handle = unreal.register_slate_post_tick_callback(_tick)
