"""Install only missing See-through dependencies into its owned cache, leaving shared Python intact."""
import json
from pathlib import Path
import subprocess
import sys


def main():
    root = Path(sys.argv[1]).resolve()
    nf4 = sys.argv[2] == 'nf4'
    packages = root / 'python-packages'
    packages.mkdir(exist_ok=True)
    requirements = root / 'ComfyUI/custom_nodes/ComfyUI-See-through/requirements.txt'
    requested = [line for line in requirements.read_text().splitlines()
                 if line.strip() and not line.startswith('#') and (nf4 or not line.startswith('bitsandbytes'))]
    requested += ['diffusers>=0.35.1']  # Model-level group offloading used by the managed runtime.
    # The shared runtime supplies ComfyUI's own requirements; resolve any missing ones in the same overlay.
    requested += ['-r', str(root / 'ComfyUI/requirements.txt')]
    wrapper = "import sys,runpy; sys.path.insert(0,sys.argv.pop(1)); sys.argv[0]='pip'; runpy.run_module('pip',run_name='__main__')"
    pip = [sys.executable, '-X', 'utf8', '-s', '-c', wrapper, str(packages)]
    plan_path = root / 'dependency-plan.json'
    subprocess.run(pip + ['install', '--disable-pip-version-check', '--dry-run', '--report', str(plan_path)] + requested, check=True)
    plan = json.loads(plan_path.read_text(encoding='utf-8'))
    installs = []
    for item in plan['install']:
        name, version = item['metadata']['name'], item['metadata']['version']
        key = name.lower().replace('_', '-')
        if key in ('torch', 'torchvision', 'torchaudio') or key.startswith(('nvidia-', 'triton')):
            raise RuntimeError('当前 Python 的 PyTorch 不满足组件要求，请在本地模型设置中选择兼容的 GPU 运行环境；不会替换已有 PyTorch。')
        installs.append(f'{name}=={version}')
    if installs:
        subprocess.run(pip + ['install', '--disable-pip-version-check', '--target', str(packages), '--upgrade', '--no-deps'] + installs, check=True)
    probe = "import sys; sys.path.insert(0,sys.argv[1]); import torch,diffusers,peft,accelerate,cv2,sklearn,matplotlib"
    if nf4:
        probe += '; import bitsandbytes'
    subprocess.run([sys.executable, '-X', 'utf8', '-s', '-c', probe, str(packages)], check=True)


if __name__ == '__main__':
    main()
