# Atelier Bridge for Maya. Installed by the Atelier desktop app into Documents/maya/scripts and
# started from userSetup.py. The app drops <id>.request.json into the mailbox; this bridge runs it on
# Maya's main thread, in the scene the user has open, and writes the receipt to request["resultPath"].
import importlib.util
import json
import math
import os
import random
import re
import time
import traceback

import maya.cmds as cmds
import maya.mel as mel

try:
    from PySide6 import QtCore
except ImportError:
    from PySide2 import QtCore

# 改动桥接后要升级版本号：桌面端发现软件里跑的是旧版本时会自动热更新。
BRIDGE_VERSION = '1.1.0'
MAILBOX = os.path.join(os.environ.get('LOCALAPPDATA') or os.path.expanduser('~'), 'Atelier', 'bridge', 'maya')
# 热更新时整份源码重新执行，保留已启动的定时器。
_timer = globals().get('_timer')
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


def _state():
    path = cmds.file(query=True, sceneName=True) or ''
    name = os.path.basename(path) or '未保存的场景'
    objects = []
    for node in (cmds.ls(assemblies=True, long=False) or [])[:300]:
        shapes = cmds.listRelatives(node, shapes=True) or []
        objects.append({'name': node, 'type': cmds.nodeType(shapes[0]) if shapes else cmds.nodeType(node),
                        'translate': [round(value, 3) for value in cmds.getAttr(node + '.translate')[0]]})
    return {
        'version': cmds.about(version=True),
        'documents': [{'name': name, 'path': path, 'width': cmds.getAttr('defaultResolution.width'), 'height': cmds.getAttr('defaultResolution.height'),
                       'saved': not cmds.file(query=True, modified=True)}],
        'activeDocumentName': name,
        'renderer': cmds.getAttr('defaultRenderGlobals.currentRenderer'),
        'frame': [cmds.playbackOptions(query=True, minTime=True), cmds.currentTime(query=True), cmds.playbackOptions(query=True, maxTime=True)],
        'selected': (cmds.ls(selection=True) or [])[:50],
        'objects': objects,
    }


def _preview(path):
    frame = cmds.currentTime(query=True)
    cmds.playblast(completeFilename=path, format='image', compression='png', frame=[frame], viewer=False, showOrnaments=False,
                   offScreen=True, percent=100, widthHeight=(1280, 720), forceOverwrite=True)


def _run(request):
    value = None
    if request['action'] == 'execute':
        scope = _session
        scope.update({'cmds': cmds, 'mel': mel, 'os': os, 'math': math, 'random': random, 'atelier': Atelier(request), '__name__': '__atelier__'})
        scope.pop('result', None)
        cmds.undoInfo(openChunk=True, chunkName='Atelier')
        try:
            exec(compile(request['code'], '<atelier>', 'exec'), scope)
        finally:
            cmds.undoInfo(closeChunk=True)
        value = scope.get('result')
        cmds.refresh()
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
            message += '\n提示：' + ('缺少 import：在代码开头加 import %s。' % module if module else '已预置 cmds、mel、os、math、random、atelier.workspace；上一次调用里定义的变量会保留。')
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
            _write(os.path.join(MAILBOX, 'heartbeat.json'), {'pid': os.getpid(), 'bridge': BRIDGE_VERSION, 'app': cmds.about(version=True), 'time': now})
            _last_beat = now
        for name in sorted(os.listdir(MAILBOX)):
            if name.endswith('.request.json'):
                _handle(os.path.join(MAILBOX, name))
                break
    except Exception:
        traceback.print_exc()


def start():
    global _timer
    if cmds.about(batch=True) or _timer is not None:
        return
    _timer = QtCore.QTimer()
    _timer.setInterval(250)
    _timer.timeout.connect(_tick)
    _timer.start()
