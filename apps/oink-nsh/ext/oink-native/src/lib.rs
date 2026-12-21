//! Oink 的 NSH 原生模块。界面通过现有的 `oink-agent call` / `events` 访问服务，
//! 这样 NSH 的依赖解析不会和产品工作区里锁定的 `cc` 版本冲突。

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};

use nsh_core::prelude::*;

static EVENTS: Mutex<Vec<String>> = Mutex::new(Vec::new());
static WATCH: OnceLock<()> = OnceLock::new();

/// 界面调用的本机入口。
#[module]
pub struct Oink;

#[module]
impl Oink {
    /// 连上服务并开始接收事件。成功返回启动信息 JSON。
    pub async fn start() -> Result<String, String> {
        blocking(start_now).await.map_err(|e| e.to_string())?
    }

    /// 执行一次与原界面相同的 API 调用，参数和结果都是 JSON。
    pub async fn call(request: String) -> Result<String, String> {
        blocking(move || call_now(&request)).await.map_err(|e| e.to_string())?
    }

    /// 取走服务推来的事件。
    pub fn take_events() -> String {
        let mut events = EVENTS.lock().unwrap_or_else(|e| e.into_inner());
        let taken = std::mem::take(&mut *events);
        serde_json::to_string(&taken).unwrap_or_else(|_| "[]".into())
    }

    /// 打开本机上的文件夹。
    pub async fn open_folder(path: String) -> Result<(), String> {
        blocking(move || open_folder_now(&path)).await.map_err(|e| e.to_string())?
    }
}

#[native_module("oink-native")]
fn native(registry: &mut Registry) {
    registry.module::<Oink>();
}

fn start_now() -> Result<String, String> {
    let agent = agent_exe()?;
    let status = Command::new(&agent)
        .arg("status")
        .output()
        .map_err(|e| format!("无法启动 oink-agent：{e}"))?;
    if !status.status.success() {
        let detail = String::from_utf8_lossy(&status.stderr);
        let stdout = String::from_utf8_lossy(&status.stdout);
        let _ = (stdout, detail);
        return Err("Cannot reach the Oink backend".into());
    }
    watch_events(&agent);
    serde_json::to_string(&serde_json::json!({
        "backend": "agent",
        "platform": if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" },
        "version": env!("CARGO_PKG_VERSION"),
        "build": null,
        "open_update_failure": false,
    }))
    .map_err(|e| e.to_string())
}

fn call_now(request: &str) -> Result<String, String> {
    let value: serde_json::Value = serde_json::from_str(request).map_err(|e| e.to_string())?;
    let method = value
        .get("method")
        .and_then(|m| m.as_str())
        .ok_or_else(|| "缺少 method".to_string())?;
    let mut command = Command::new(agent_exe()?);
    command.arg("call").arg(method);
    if let Some(params) = value.get("params") {
        command.arg(params.to_string());
    }
    let output = command.output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        let out = String::from_utf8_lossy(&output.stdout);
        return Err(if err.trim().is_empty() { out.trim().to_string() } else { err.trim().to_string() });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn watch_events(agent: &PathBuf) {
    if WATCH.set(()).is_err() {
        return;
    }
    let agent = agent.clone();
    std::thread::spawn(move || {
        let Ok(mut child) = Command::new(agent).arg("events").stdout(Stdio::piped()).spawn() else {
            return;
        };
        let Some(stdout) = child.stdout.take() else {
            return;
        };
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                EVENTS.lock().unwrap_or_else(|e| e.into_inner()).push(line);
            }
        }
    });
}

fn agent_exe() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("OINK_AGENT") {
        return Ok(PathBuf::from(path));
    }
    let name = if cfg!(windows) { "oink-agent.exe" } else { "oink-agent" };
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let beside = dir.join(name);
        if beside.is_file() {
            return Ok(beside);
        }
    }
    let mut dir = std::env::current_dir().map_err(|e| e.to_string())?;
    for _ in 0..6 {
        for profile in ["debug", "release"] {
            let candidate = dir.join("target").join(profile).join(name);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
        if !dir.pop() {
            break;
        }
    }
    Err("找不到 oink-agent。请先构建服务程序。".into())
}

fn open_folder_now(path: &str) -> Result<(), String> {
    let path = std::path::Path::new(path);
    if !path.is_absolute() {
        return Err("路径必须是绝对路径".into());
    }
    #[cfg(windows)]
    {
        Command::new("explorer").arg(path).spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(path).spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = path;
        Err("当前系统不能打开文件夹".into())
    }
}
