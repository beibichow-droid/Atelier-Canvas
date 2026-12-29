# Atelier Houdini runtime. Compiled into the desktop app exe and run headless with hython.
# ATELIER_CONFIG points to a JSON file: { action, code, target, workspace, previewPath, resultPath }.
# Each request is a fresh process, so model code must save the .hip itself (hou.hipFile.save(path)).
import json
import os
import traceback

import hou


def state():
    path = hou.hipFile.path()
    name = os.path.basename(path)
    nodes = []
    for context in ('/obj', '/stage', '/out', '/mat'):
        parent = hou.node(context)
        if parent is None:
            continue
        for node in parent.children():
            if len(nodes) >= 300:
                break
            nodes.append({'path': node.path(), 'type': node.type().name(), 'children': len(node.children())})
    return {
        'version': hou.applicationVersionString(),
        'documents': [{'name': name, 'path': path, 'width': 0, 'height': 0, 'saved': not hou.hipFile.hasUnsavedChanges()}],
        'activeDocumentName': name,
        'license': hou.licenseCategory().name(),
        'frame': list(hou.playbar.frameRange()),
        'nodes': nodes,
    }


def jsonable(value):
    try:
        json.dumps(value)
        return value
    except TypeError:
        return repr(value)


def main():
    with open(os.environ['ATELIER_CONFIG'], encoding='utf-8') as handle:
        atelier = json.load(handle)
    try:
        if atelier['target']:
            hou.hipFile.load(atelier['target'], suppress_save_prompt=True, ignore_load_warnings=True)
        value = None
        if atelier['action'] == 'execute':
            scope = {'hou': hou, 'atelier': atelier, '__name__': '__atelier__'}
            exec(compile(atelier['code'], '<atelier>', 'exec'), scope)
            value = scope.get('result')
        result = {'ok': True, 'state': state(), 'value': jsonable(value)}
    except Exception as error:
        frames = traceback.extract_tb(error.__traceback__)
        line = next((frame.lineno for frame in reversed(frames) if frame.filename == '<atelier>'), None)
        result = {'ok': False, 'error': f'{type(error).__name__}: {error}', 'line': line}
    with open(atelier['resultPath'], 'w', encoding='utf-8') as handle:
        json.dump(result, handle, ensure_ascii=False)


main()
