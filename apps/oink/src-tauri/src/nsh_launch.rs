//! 产品界面由 NSH 窗口承担。`oink` 仍先处理服务和安装参数，然后打开 NSH 界面。

use std::path::PathBuf;
use std::process::Command;

pub fn run() {
    match launch() {
        Ok(code) => {
            if code != 0 {
                eprintln!("Oink 界面退出：{code}");
            }
        }
        Err(error) => eprintln!("{error}"),
    }
}

fn start_backend() {
    let data_dir = oink_foundation::paths::data_dir();
    let remote = oink_agent::remote::RemoteApi::new(data_dir);
    #[cfg(windows)]
    {
        let exe = std::env::current_exe().unwrap_or_default();
        if let Err(error) = crate::service::start_once(&remote, &exe) {
            eprintln!("后台启动失败：{error}");
        }
    }
    #[cfg(not(windows))]
    {
        if let Err(error) = remote.hello() {
            eprintln!("后台启动失败：{error}");
        }
    }
}

fn launch() -> Result<i32, String> {
    let data_dir = oink_foundation::paths::data_dir();
    let remote = oink_agent::remote::RemoteApi::new(data_dir.clone());
    if oink_agent::instance::is_ui_running(&data_dir) == Some(true) {
        let background =
            oink_autostart::launched_at_login() || std::env::args().any(|arg| arg == "--background");
        if !background {
            use oink_agent::api::AgentApi;
            let _ = remote.show_window();
        }
        return Ok(0);
    }
    start_backend();
    let ui = ui_executable()?;
    let mut command = if ui.extension().and_then(|ext| ext.to_str()) == Some("cmd") {
        let mut command = Command::new("cmd");
        command.arg("/C").arg(&ui);
        command
    } else {
        Command::new(&ui)
    };
    if let Some(dir) = ui.parent() {
        command.current_dir(dir);
    }
    let agent = agent_executable();
    if let Some(agent) = agent {
        command.env("OINK_AGENT", agent);
    }
    let status = command.status().map_err(|e| format!("无法打开 NSH 界面：{e}"))?;
    Ok(status.code().unwrap_or(1))
}

fn ui_executable() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("OINK_NSH_UI") {
        let path = PathBuf::from(path);
        if path.is_file() {
            return Ok(path);
        }
        return Err(format!("OINK_NSH_UI 不存在：{}", path.display()));
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or_else(|| "无法确定程序目录".to_string())?;
    let packaged = dir.join("nsh-ui").join(if cfg!(windows) { "Oink.exe" } else { "Oink" });
    if packaged.is_file() {
        return Ok(packaged);
    }
    Err("找不到 NSH 界面。请先运行 nsh package apps/oink-nsh。".into())
}

fn agent_executable() -> Option<PathBuf> {
    let name = if cfg!(windows) { "oink-agent.exe" } else { "oink-agent" };
    let exe = std::env::current_exe().ok()?;
    let beside = exe.parent()?.join(name);
    beside.is_file().then_some(beside)
}
