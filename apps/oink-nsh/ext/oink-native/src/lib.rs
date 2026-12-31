//! Oink 的 NSH 原生模块。优先直接复用本机认证 IPC（与原版 Tauri 一致，不启动子进程），
//! 仅在找不到 `oink-build.json`/`installed.json` 的开发构建上回退到 `oink-agent` CLI。

mod ipc;

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};

use nsh_core::prelude::*;

use ipc::IpcClient;

static EVENTS: OnceLock<Arc<Mutex<Vec<String>>>> = OnceLock::new();
static IPC_CLIENT: Mutex<Option<Arc<IpcClient>>> = Mutex::new(None);
static UI_LOCK: OnceLock<ipc::UiLock> = OnceLock::new();
static WATCH: OnceLock<()> = OnceLock::new();
static AGENT: OnceLock<PathBuf> = OnceLock::new();

fn events_buf() -> Arc<Mutex<Vec<String>>> {
    EVENTS.get_or_init(|| Arc::new(Mutex::new(Vec::new()))).clone()
}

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

    /// 更新当前订阅连接需要推送的实时视图（如诊断延迟曲线）。
    pub async fn set_live_views(views: String) -> Result<(), String> {
        blocking(move || set_live_views_now(&views)).await.map_err(|e| e.to_string())?
    }

    /// 取走服务推来的事件。
    pub fn take_events() -> String {
        let buf = events_buf();
        let mut events = buf.lock().unwrap_or_else(|e| e.into_inner());
        let taken = std::mem::take(&mut *events);
        serde_json::to_string(&taken).unwrap_or_else(|_| "[]".into())
    }

    /// 打开本机上的文件夹。
    pub async fn open_folder(path: String) -> Result<(), String> {
        blocking(move || open_folder_now(&path)).await.map_err(|e| e.to_string())?
    }

    /// 用系统浏览器打开 https 链接。
    pub async fn open_url(url: String) -> Result<(), String> {
        blocking(move || open_url_now(&url)).await.map_err(|e| e.to_string())?
    }

    /// 读取与原版相同的许可与声明文件。
    pub async fn attribution(path: String) -> Result<String, String> {
        blocking(move || attribution_now(&path)).await.map_err(|e| e.to_string())?
    }
}

#[native_module("oink-native")]
fn native(registry: &mut Registry) {
    registry.module::<Oink>();
}

fn start_json(version: &str, build: Option<String>, backend: &str, already_running: bool) -> Result<String, String> {
    serde_json::to_string(&serde_json::json!({
        "backend": backend,
        "platform": if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" },
        "version": version,
        "build": build,
        "open_update_failure": false,
        "already_running": already_running,
    }))
    .map_err(|e| e.to_string())
}

fn notify_running_ui(data_dir: &Path, candidates: &[PathBuf]) {
    for agent in candidates {
        let Some(dir) = agent.parent() else { continue };
        let Some(build) = ipc::read_build_identity(dir) else { continue };
        if IpcClient::send_show_window(data_dir, &build).is_ok() {
            return;
        }
    }
    for agent in candidates {
        if hidden_command(agent)
            .args(["call", "show_window"])
            .output()
            .is_ok_and(|out| out.status.success())
        {
            return;
        }
    }
}

fn start_now() -> Result<String, String> {
    if let Some(client) = IPC_CLIENT.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        let b = client.build();
        return start_json(&b.version, Some(b.build.clone()), "ipc", false);
    }

    let data_dir = ipc::data_dir()?;
    let candidates = agent_candidates();

    if UI_LOCK.get().is_none() {
        match ipc::acquire_ui_lock(&data_dir) {
            Ok(lock) => {
                let _ = UI_LOCK.set(lock);
            }
            Err(ipc::UiLockError::AlreadyRunning) => {
                notify_running_ui(&data_dir, &candidates);
                return start_json(env!("CARGO_PKG_VERSION"), None, "already_running", true);
            }
            Err(ipc::UiLockError::Io(err)) => {
                return Err(format!("无法获取界面单实例锁：{err}"));
            }
        }
    }

    let mut last_error: Option<String> = None;

    // 1. Prefer direct local IPC using build identity from oink-build.json / installed.json.
    for agent in &candidates {
        let Some(dir) = agent.parent() else { continue };
        let Some(build) = ipc::read_build_identity(dir) else { continue };
        match IpcClient::connect_and_subscribe(data_dir.clone(), build.clone(), events_buf()) {
            Ok(client) => {
                let _ = AGENT.set(agent.clone());
                *IPC_CLIENT.lock().unwrap_or_else(|e| e.into_inner()) = Some(client);
                return start_json(&build.version, Some(build.build), "ipc", false);
            }
            Err(err) => last_error = Some(err),
        }
    }

    // 2. Fallback for raw dev binaries without oink-build.json / installed.json.
    let agent = reachable_agent(&candidates).map_err(|err| last_error.unwrap_or(err))?;
    let _ = AGENT.set(agent.clone());
    watch_events_cli(&agent);
    let (version, build) = product_info(&agent);
    start_json(&version, build, "agent", false)
}

fn set_live_views_now(views: &str) -> Result<(), String> {
    if let Some(client) = IPC_CLIENT.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        return client.set_live_views(views);
    }
    Ok(())
}

fn product_info(agent: &Path) -> (String, Option<String>) {
    if let Some(dir) = agent.parent() {
        if let Some(build) = ipc::read_build_identity(dir) {
            return (build.version, Some(build.build));
        }
    }
    (env!("CARGO_PKG_VERSION").to_string(), None)
}

fn attribution_allowed(path: &str) -> bool {
    matches!(
        path,
        "third-party-licenses.json" | "THIRD_PARTY_LICENSES.md" | "NOTICE" | "LICENSE" | "LICENSE-ADDITIONAL-TERMS.md"
    ) || (path.starts_with("licenses/texts/") && path.ends_with(".txt") && !path.contains("..") && !path.contains('\\'))
}

fn attribution_now(path: &str) -> Result<String, String> {
    if !attribution_allowed(path) {
        return Err("许可路径无效".into());
    }
    let mut roots = Vec::new();
    let mut push_root = |dir: &Path| {
        roots.push(dir.to_path_buf());
        if dir.file_name().and_then(|name| name.to_str()) == Some("MacOS") {
            if let Some(contents) = dir.parent() {
                roots.push(contents.join("Resources"));
            }
        }
    };
    if let Some(agent) = AGENT.get().cloned() {
        if let Some(dir) = agent.parent() {
            push_root(dir);
        }
    } else {
        for agent in agent_candidates() {
            if let Some(dir) = agent.parent() {
                push_root(dir);
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            push_root(dir);
        }
    }
    for root in roots {
        let file = root.join(path);
        if file.is_file() {
            return fs::read_to_string(file).map_err(|error| error.to_string());
        }
    }
    Err("无法读取许可文件".into())
}

fn hidden_command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn call_now(request: &str) -> Result<String, String> {
    let value: serde_json::Value = serde_json::from_str(request).map_err(|e| e.to_string())?;
    let method = value
        .get("method")
        .and_then(|m| m.as_str())
        .ok_or_else(|| "缺少 method".to_string())?;
    let params = value.get("params");

    if let Some(client) = IPC_CLIENT.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        return client.call(method, params);
    }

    let mut command = hidden_command(AGENT.get().cloned().map(Ok).unwrap_or_else(agent_exe)?);
    command.arg("call").arg(method);
    if let Some(params) = params {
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

fn watch_events_cli(agent: &Path) {
    if WATCH.set(()).is_err() {
        return;
    }
    let agent = agent.to_path_buf();
    let events = events_buf();
    std::thread::spawn(move || {
        let Ok(mut child) = hidden_command(&agent).arg("events").stdout(Stdio::piped()).spawn() else {
            return;
        };
        let Some(stdout) = child.stdout.take() else {
            return;
        };
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                events.lock().unwrap_or_else(|e| e.into_inner()).push(line);
            }
        }
    });
}

fn agent_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(path) = std::env::var_os("OINK_AGENT") {
        out.push(PathBuf::from(path));
    }
    let name = if cfg!(windows) { "oink-agent.exe" } else { "oink-agent" };
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let beside = dir.join(name);
        if beside.is_file() {
            out.push(beside);
        }
    }
    if let Ok(mut dir) = std::env::current_dir() {
        for _ in 0..6 {
            for profile in ["debug", "release"] {
                let candidate = dir.join("target").join(profile).join(name);
                if candidate.is_file() {
                    out.push(candidate);
                }
            }
            if !dir.pop() {
                break;
            }
        }
    }
    #[cfg(windows)]
    {
        let installed = PathBuf::from(r"C:\Program Files\Oink\oink-agent.exe");
        if installed.is_file() {
            out.push(installed);
        }
    }
    out
}

fn agent_exe() -> Result<PathBuf, String> {
    agent_candidates()
        .into_iter()
        .next()
        .ok_or_else(|| "找不到 oink-agent。请先构建服务程序。".into())
}

fn reachable_agent(candidates: &[PathBuf]) -> Result<PathBuf, String> {
    let mut last = "找不到 oink-agent。请先构建服务程序。".to_string();
    for agent in candidates {
        match hidden_command(agent).arg("status").output() {
            Ok(status) if status.status.success() => return Ok(agent.clone()),
            Ok(_) => last = "Cannot reach the Oink backend".into(),
            Err(error) => last = format!("无法启动 oink-agent：{error}"),
        }
    }
    Err(last)
}

fn open_url_now(url: &str) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("只打开 https 链接".into());
    }
    #[cfg(windows)]
    {
        hidden_command("cmd")
            .args(["/C", "start", "", url])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(url).spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Command::new("xdg-open").arg(url).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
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
