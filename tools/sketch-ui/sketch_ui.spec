# PyInstaller spec, run: python -m PyInstaller --noconfirm sketch_ui.spec
a = Analysis(['launcher.py'], pathex=[], binaries=[], datas=[('point-type.zlib', '.'), ('CLI_GUIDE.md', '.')], hiddenimports=[], hookspath=[], runtime_hooks=[], excludes=['scipy','skimage','cv2','torch','tkinter','matplotlib','IPython','pytest','pandas','sympy','PyQt6','PyQt5','PySide6','PySide2','setuptools','sphinx','Cython','astropy','numba','imageio','lxml','cryptography','fsspec','pydantic','jinja2','notebook','h5py'], noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, a.binaries, a.datas, [], name='sketch_ui', debug=False, strip=False, upx=False, console=True)
