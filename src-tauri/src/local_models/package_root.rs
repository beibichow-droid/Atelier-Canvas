use std::path::PathBuf;

/// Accept the package itself, its ComfyUI folder, or a parent with one package.
pub fn resolve(directory: &str) -> Result<PathBuf, String> {
    let root = std::fs::canonicalize(directory.trim()).map_err(|e| format!("无法读取模型目录：{e}"))?;
    if root.join("ComfyUI/main.py").is_file() { return Ok(root); }
    if root.file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case("ComfyUI")) && root.join("main.py").is_file() {
        return Ok(root.parent().unwrap().to_path_buf());
    }
    let mut packages = Vec::new();
    for entry in std::fs::read_dir(&root).map_err(|e| format!("无法读取模型目录：{e}"))? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.is_dir() && path.join("ComfyUI/main.py").is_file() { packages.push(path); }
    }
    match packages.len() {
        1 => std::fs::canonicalize(&packages[0]).map_err(|e| e.to_string()),
        0 => Err(format!("所选目录「{}」没有本地运行环境。请选择包含 ComfyUI 和 Python 的模型包文件夹；Qwen / MOSS 权重目录请填在下方“图片模型下载目录”。", root.display())),
        _ => {
            packages.sort();
            Err(format!("所选目录包含多个本地模型包，请选择具体文件夹：{}", packages.iter().map(|path| path.display().to_string()).collect::<Vec<_>>().join("、")))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_parent_and_comfy_folder_without_guessing_between_packages() {
        let temporary = std::env::temp_dir().join(format!("canvas-package-root-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&temporary).unwrap();
        let package = temporary.join("本地AI");
        std::fs::create_dir_all(package.join("ComfyUI")).unwrap();
        std::fs::write(package.join("ComfyUI/main.py"), "").unwrap();
        let expected = std::fs::canonicalize(&package).unwrap();
        for input in [&temporary, &package, &package.join("ComfyUI")] {
            assert_eq!(resolve(&input.to_string_lossy()).unwrap(), expected);
        }
        let downloads = temporary.join("夸克下载");
        std::fs::create_dir(&downloads).unwrap();
        assert!(resolve(&downloads.to_string_lossy()).unwrap_err().contains("图片模型下载目录"));
        let second = temporary.join("另一个模型包");
        std::fs::create_dir_all(second.join("ComfyUI")).unwrap();
        std::fs::write(second.join("ComfyUI/main.py"), "").unwrap();
        assert!(resolve(&temporary.to_string_lossy()).unwrap_err().contains("多个本地模型包"));
        assert!(temporary.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(temporary).unwrap();
    }
}
