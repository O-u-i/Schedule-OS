use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

pub(crate) fn is_link_or_reparse(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    metadata.file_type().is_symlink()
}

pub(crate) fn reject_git_worktree(directory: &Path) -> Result<(), String> {
    for ancestor in directory.ancestors() {
        // Ordinary checkouts have a .git directory; linked worktrees and submodules can have a file.
        match fs::symlink_metadata(ancestor.join(".git")) {
            Ok(_) => return Err("不能将私人数据导出到 Git 仓库。请选择仓库外的目录。".into()),
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(e) => return Err(format!("无法检查导出目录是否位于 Git 仓库：{e}")),
        }
    }
    Ok(())
}

pub(crate) fn checked_file_destination(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("请选择绝对路径作为导出目标。".into());
    }
    let name = path.file_name().ok_or("导出文件名无效。")?;
    #[cfg(windows)]
    if name.to_string_lossy().contains(':') {
        return Err("导出文件名不能含冒号。".into());
    }
    let directory = path
        .parent()
        .ok_or("导出路径缺少目录。")?
        .canonicalize()
        .map_err(|e| format!("无法定位导出目录：{e}"))?;
    reject_git_worktree(&directory)?;
    let target = directory.join(name);
    match fs::symlink_metadata(&target) {
        Ok(m) if !m.is_file() || is_link_or_reparse(&m) => {
            return Err("导出目标必须是普通文件，不能是链接。".into());
        }
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(format!("无法检查导出目标：{e}")),
        _ => {}
    }
    Ok(target)
}

#[cfg(all(test, windows))]
#[test]
fn backup_destination_rejects_windows_drive_prefix_in_the_filename() {
    let path = Path::new(r"C:\synthetic\D:backup.zip");
    assert!(matches!(checked_file_destination(path), Err(message) if message.contains("冒号")));
}
