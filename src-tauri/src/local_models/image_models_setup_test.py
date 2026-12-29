import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("image_models_setup", Path(__file__).with_name("image_models_setup.py"))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class SetupTests(unittest.TestCase):
    def test_links_weights_and_can_repeat_without_duplicate_detection(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source, package = root / "下载", root / "模型包"
            source.mkdir()
            (package / "ComfyUI").mkdir(parents=True)
            (package / "ComfyUI/main.py").touch()
            files = [
                "qwen/diffusion_models/qwen-image-2.1-UC-Q4_K_M.gguf",
                "qwen/text_encoders/qwen3vl_8b_int8_convrot.safetensors",
                "qwen/vae/qwen_image_2.1_vae_bf16.safetensors",
                "turbo/model/Qwen-Image-2.1-Turbo-AD-Q4_K.gguf",
                "turbo/encoder/Qwen-Image-2.1-Turbo-Abliterated-Uncensored-AD-Q4_K.gguf",
                "turbo/encoder/mmproj-Qwen-Image-2.1-Turbo-Abliterated-Uncensored-F16.gguf",
                "turbo/vae/qwen_image_2.1_vae_bf16.safetensors",
                "moss/diffusion_models/moss_image_sft_int8_convrot.safetensors",
                "moss/text_encoders/qwen3.5_9b_int8_convrot.safetensors",
                "moss/vae/flux2-vae.safetensors",
            ]
            for name in files:
                path = source / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"weight")
            for name, entry in [
                ("sd-master-1b0ba10-bin-win-cuda12-x64.zip", "sd-cli.exe"),
                ("cudart-sd-bin-win-cu12-x64.zip", "cudart64_12.dll"),
                ("MOSS-Image-main.zip", "MOSS-Image-main/comfyui/moss-image/nodes.py"),
            ]:
                with zipfile.ZipFile(source / name, "w") as archive:
                    archive.writestr(entry, b"component")
            first = setup.setup(source, package)
            self.assertEqual(first, setup.setup(source, package))
            self.assertEqual([m["id"] for m in first["models"]], ["qwen-image-2.1", "qwen-image-2.1-turbo", "moss-image"])
            self.assertTrue((source / ".canvas-local-models/weights/qwen-image-2.1/diffusion.gguf").samefile(source / files[0]))

    def test_choose_falls_back_to_keywords(self):
        files = [Path("a/Qwen-Image-2.1-Uncensored-Q5_K_M.gguf"), Path("a/Qwen-Image-2.1-Turbo-Q4_K.gguf"),
                 Path("a/qwen-image-2.1-Uncensored-Q8_0.gguf")]
        picked = setup.choose(files, ["qwen-image-2.1-Q8_0.gguf_missing"], include=("qwen-image-2.1",), exclude=("turbo",), suffix=".gguf")
        self.assertEqual(picked, str(files[0]))
        with self.assertRaisesRegex(ValueError, "缺少模型文件"):
            setup.choose(files, ["x.gguf"], include=("moss",), suffix=".gguf")

    def test_extraction_rejects_parent_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            archive = root / "bad.zip"
            with zipfile.ZipFile(archive, "w") as zipped:
                zipped.writestr("../outside.txt", "invalid")
            with self.assertRaisesRegex(ValueError, "无效路径"):
                setup.extract(archive, root / "output")
            self.assertFalse((root / "outside.txt").exists())


if __name__ == "__main__":
    unittest.main()
