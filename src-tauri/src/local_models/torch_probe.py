"""Inspect the selected Python/GPU runtime without loading model weights."""
import json

result = {}
try:
    import torch

    backend = "rocm" if torch.version.hip else "cuda" if torch.version.cuda else "cpu"
    if backend == "cpu" or not torch.cuda.is_available():
        raise RuntimeError(
            f"PyTorch {torch.__version__} ({backend}) did not detect a usable GPU"
        )
    devices = [torch.cuda.get_device_properties(i) for i in range(torch.cuda.device_count())]
    def device_priority(index):
        device = devices[index]
        name = device.name.lower()
        discrete_amd = backend == "rocm" and any(
            label in name for label in ("radeon rx", "radeon pro", "radeon ai pro")
        )
        return discrete_amd, device.total_memory

    index = max(range(len(devices)), key=device_priority)
    device = devices[index]
    free, total = torch.cuda.mem_get_info(index)
    result = {
        "backend": backend,
        "gpuName": device.name,
        "gpuUuid": str(index),
        "vramMib": device.total_memory // 1048576,
        "freeVramMib": free // 1048576,
        "computeCapability": (
            getattr(device, "gcnArchName", "").split(":")[0]
            if backend == "rocm" else f"{device.major}.{device.minor}"
        ),
        "driver": str(torch.version.hip or torch.version.cuda),
    }
except Exception as error:
    result = {"error": str(error)}
print("CANVAS_GPU=" + json.dumps(result, ensure_ascii=True))
