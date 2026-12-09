use std::fs::{File, OpenOptions, TryLockError};
use std::path::Path;

const LOCK_FILE: &str = "plan-master.lock";

fn open(config: &Path) -> Result<File, String> {
    OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(config.join(LOCK_FILE))
        .map_err(|_| "无法打开计划主本的本机协调锁。".into())
}

// Use a stable file (never delete it). The OS releases its lock on process exit.
pub(crate) fn try_acquire(config: &Path, exclusive: bool) -> Result<File, String> {
    let lock = open(config)?;
    let result = if exclusive {
        lock.try_lock()
    } else {
        lock.try_lock_shared()
    };
    result.map_err(|error| match error {
        TryLockError::WouldBlock => "计划主本正在维护或被另一操作使用；本次未执行，请稍后重试。",
        TryLockError::Error(_) => "无法锁定计划主本；本次未执行。",
    })?;
    Ok(lock)
}

pub(crate) fn startup(config: &Path) -> Result<File, String> {
    let lock = open(config)?;
    lock.lock().map_err(|_| "无法锁定计划主本进行迁移。")?;
    Ok(lock)
}

pub(crate) fn refuse_staged_restore(config: &Path) -> Result<(), String> {
    match std::fs::symlink_metadata(config.join(super::STAGED_RESTORE_FILE)) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Ok(_) => Err("计划主本正在恢复或有未结束的恢复暂存；本次未执行。".into()),
        Err(_) => Err("无法核对计划主本的恢复状态；本次未执行。".into()),
    }
}
