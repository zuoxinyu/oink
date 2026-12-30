//! Direct local IPC client matching `crates/oink-agent/src/ipc.rs`.
//! Reuses authenticated pipe/socket connections so UI calls never spawn `oink-agent`.

use std::collections::VecDeque;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

const IPC_FILE: &str = "ipc.json";
const MAX_CALL_POOL: usize = 4;
const CALL_TIMEOUT: Duration = Duration::from_secs(15);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Clone, Debug)]
pub struct BuildIdentity {
    pub version: String,
    pub build: String,
    pub source: String,
}

impl BuildIdentity {
    pub fn to_json(&self) -> Value {
        json!({
            "version": self.version,
            "build": self.build,
            "source": self.source,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Owner {
    pub pid: u32,
    pub nonce: String,
}

#[derive(Clone, Debug)]
pub enum Address {
    Native {
        path: String,
        owner: Owner,
        lock: PathBuf,
    },
    Legacy {
        port: u16,
    },
}

#[derive(Clone, Debug)]
pub struct Endpoint {
    pub address: Address,
    pub token: String,
}

impl Endpoint {
    pub fn read(data_dir: &Path) -> Result<Self, String> {
        let path = data_dir.join(IPC_FILE);
        let text = std::fs::read_to_string(&path)
            .map_err(|error| format!("服务进程没有在运行（读不到 {}）: {error}", path.display()))?;
        let value: Value = serde_json::from_str(&text).map_err(|e| format!("ipc.json 无效：{e}"))?;
        let token = value
            .get("token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "ipc.json 缺少 token".to_string())?
            .to_string();
        if let Some(port) = value.get("port").and_then(|v| v.as_u64()) {
            let port = u16::try_from(port).map_err(|_| "ipc.json port 无效".to_string())?;
            return Ok(Self {
                address: Address::Legacy { port },
                token,
            });
        }
        let pipe_path = value
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "ipc.json 缺少 path".to_string())?
            .to_string();
        let owner_val = value
            .get("owner")
            .ok_or_else(|| "ipc.json 缺少 owner".to_string())?;
        let pid = owner_val
            .get("pid")
            .and_then(|v| v.as_u64())
            .and_then(|v| u32::try_from(v).ok())
            .ok_or_else(|| "ipc.json owner.pid 无效".to_string())?;
        let nonce = owner_val
            .get("nonce")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "ipc.json owner.nonce 无效".to_string())?
            .to_string();
        let lock = value
            .get("lock")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "ipc.json 缺少 lock".to_string())?;
        Ok(Self {
            address: Address::Native {
                path: pipe_path,
                owner: Owner { pid, nonce },
                lock: PathBuf::from(lock),
            },
            token,
        })
    }
}

pub fn data_dir() -> Result<PathBuf, String> {
    let default = default_data_dir()?;
    match std::env::var_os("OINK_HOME") {
        Some(path) if Path::new(&path) != default => Ok(PathBuf::from(path)),
        _ => Ok(default),
    }
}

fn default_data_dir() -> Result<PathBuf, String> {
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").ok_or_else(|| "HOME 未设置".to_string())?;
        return Ok(PathBuf::from(home).join("Library/Application Support/Oink"));
    }
    #[cfg(windows)]
    {
        let local = std::env::var_os("LOCALAPPDATA").ok_or_else(|| "LOCALAPPDATA 未设置".to_string())?;
        return Ok(PathBuf::from(local).join("Oink"));
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .ok_or_else(|| "HOME 未设置".to_string())?;
        let base = std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".local/share"));
        Ok(base.join("oink"))
    }
}

fn read_build_identity_in(dir: &Path) -> Option<BuildIdentity> {
    for name in ["oink-build.json", "installed.json"] {
        let Ok(text) = std::fs::read_to_string(dir.join(name)) else {
            continue;
        };
        let Ok(value) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        let version = value.get("version").and_then(|v| v.as_str())?;
        let source = value.get("source_tree_sha256").and_then(|v| v.as_str())?;
        let build = match value.get("build")? {
            Value::Number(num) => num.to_string(),
            Value::String(s) => s.clone(),
            _ => continue,
        };
        return Some(BuildIdentity {
            version: version.to_string(),
            build,
            source: source.to_string(),
        });
    }
    None
}

/// Packaged Mac apps keep `oink-build.json` in `Contents/Resources`, beside `Contents/MacOS`.
pub fn read_build_identity(dir: &Path) -> Option<BuildIdentity> {
    if let Some(found) = read_build_identity_in(dir) {
        return Some(found);
    }
    if dir.file_name().and_then(|name| name.to_str()) == Some("MacOS") {
        if let Some(resources) = dir.parent().map(|contents| contents.join("Resources")) {
            return read_build_identity_in(&resources);
        }
    }
    None
}

enum LocalStream {
    #[cfg(windows)]
    Pipe(win_pipe::PipeStream),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixStream),
    Legacy(TcpStream),
}

impl LocalStream {
    fn set_read_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        match self {
            #[cfg(windows)]
            Self::Pipe(s) => s.set_read_timeout(timeout),
            #[cfg(unix)]
            Self::Unix(s) => s.set_read_timeout(timeout),
            Self::Legacy(s) => s.set_read_timeout(timeout),
        }
    }

    fn set_write_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        match self {
            #[cfg(windows)]
            Self::Pipe(s) => s.set_write_timeout(timeout),
            #[cfg(unix)]
            Self::Unix(s) => s.set_write_timeout(timeout),
            Self::Legacy(s) => s.set_write_timeout(timeout),
        }
    }

    fn shutdown(&self) {
        match self {
            #[cfg(windows)]
            Self::Pipe(s) => s.shutdown(),
            #[cfg(unix)]
            Self::Unix(s) => {
                let _ = s.shutdown(std::net::Shutdown::Both);
            }
            Self::Legacy(s) => {
                let _ = s.shutdown(std::net::Shutdown::Both);
            }
        }
    }
}

impl Read for &LocalStream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            #[cfg(windows)]
            LocalStream::Pipe(s) => (&*s).read(buf),
            #[cfg(unix)]
            LocalStream::Unix(s) => (&*s).read(buf),
            LocalStream::Legacy(s) => (&*s).read(buf),
        }
    }
}

impl Write for &LocalStream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        match self {
            #[cfg(windows)]
            LocalStream::Pipe(s) => (&*s).write(buf),
            #[cfg(unix)]
            LocalStream::Unix(s) => (&*s).write(buf),
            LocalStream::Legacy(s) => (&*s).write(buf),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn connect_address(address: &Address, timeout: Duration) -> io::Result<LocalStream> {
    match address {
        Address::Legacy { port } => {
            TcpStream::connect_timeout(&([127, 0, 0, 1], *port).into(), timeout).map(LocalStream::Legacy)
        }
        #[cfg(windows)]
        Address::Native { path, owner, lock } => {
            win_pipe::verify_owner(lock, owner)?;
            let stream = win_pipe::connect(path, owner.pid, timeout)?;
            win_pipe::verify_owner(lock, owner)?;
            Ok(LocalStream::Pipe(stream))
        }
        #[cfg(unix)]
        Address::Native { path, owner, lock } => {
            unix_sock::verify_owner(lock, owner)?;
            let stream = unix_sock::connect(path, timeout)?;
            unix_sock::verify_owner(lock, owner)?;
            Ok(LocalStream::Unix(stream))
        }
    }
}

fn write_json_line(stream: &Arc<LocalStream>, value: &Value) -> io::Result<()> {
    let mut bytes = serde_json::to_vec(value).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    bytes.push(b'\n');
    let mut writer: &LocalStream = stream.as_ref();
    writer.write_all(&bytes)
}

#[derive(Clone)]
struct SharedReader(Arc<LocalStream>);

impl Read for SharedReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let mut reader: &LocalStream = self.0.as_ref();
        reader.read(buf)
    }
}

struct PooledConn {
    stream: Arc<LocalStream>,
    reader: BufReader<SharedReader>,
    token: String,
}

impl PooledConn {
    fn open(endpoint: &Endpoint) -> Result<Self, String> {
        let stream = Arc::new(connect_address(&endpoint.address, HANDSHAKE_TIMEOUT).map_err(|e| e.to_string())?);
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let reader = BufReader::new(SharedReader(stream.clone()));
        Ok(Self {
            stream,
            reader,
            token: endpoint.token.clone(),
        })
    }
}

enum CallError {
    Io(String),
    Api(String),
    Fatal(String),
}

pub struct IpcClient {
    data_dir: PathBuf,
    build: BuildIdentity,
    pool: Mutex<VecDeque<PooledConn>>,
    event_writer: Arc<Mutex<Option<Arc<LocalStream>>>>,
    event_write_lock: Mutex<()>,
    live_views: Arc<Mutex<Value>>,
    events: Arc<Mutex<Vec<String>>>,
}

impl IpcClient {
    pub fn connect_and_subscribe(
        data_dir: PathBuf,
        build: BuildIdentity,
        events: Arc<Mutex<Vec<String>>>,
    ) -> Result<Arc<Self>, String> {
        let default_views = json!({
            "stats": false,
            "card_signals": true,
            "group_quality": false,
            "audio_quality": false,
            "diagnostics": false,
        });
        let client = Arc::new(Self {
            data_dir,
            build,
            pool: Mutex::new(VecDeque::new()),
            event_writer: Arc::new(Mutex::new(None)),
            event_write_lock: Mutex::new(()),
            live_views: Arc::new(Mutex::new(default_views)),
            events,
        });
        let (stream, reader) = client.open_subscription()?;
        {
            let mut slot = client.event_writer.lock().unwrap_or_else(|e| e.into_inner());
            *slot = Some(stream.clone());
        }
        let thread_client = client.clone();
        std::thread::spawn(move || thread_client.run_subscription(stream, reader));
        Ok(client)
    }

    pub fn build(&self) -> &BuildIdentity {
        &self.build
    }

    pub fn set_live_views(&self, views_json: &str) -> Result<(), String> {
        let parsed: Value = serde_json::from_str(views_json).map_err(|e| e.to_string())?;
        {
            let mut current = self.live_views.lock().unwrap_or_else(|e| e.into_inner());
            *current = parsed.clone();
        }
        let writer = self.event_writer.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if let Some(stream) = writer {
            let _guard = self.event_write_lock.lock().unwrap_or_else(|e| e.into_inner());
            let _ = write_json_line(&stream, &parsed);
        }
        Ok(())
    }

    pub fn call(&self, method: &str, params: Option<&Value>) -> Result<String, String> {
        let mut request = json!({ "method": method });
        if let Some(p) = params {
            request["params"] = p.clone();
        }
        let unbounded = matches!(method, "export_diagnostics")
            || (method == "update"
                && params
                    .and_then(|p| p.get("command"))
                    .and_then(|c| c.get("type"))
                    .and_then(|t| t.as_str())
                    == Some("open_local"));
        let timeout = if unbounded { None } else { Some(CALL_TIMEOUT) };

        for attempt in 0..2 {
            let reused = self.pool.lock().unwrap_or_else(|e| e.into_inner()).pop_front();
            let mut conn = match reused {
                Some(conn) => conn,
                None => {
                    let endpoint = Endpoint::read(&self.data_dir)?;
                    PooledConn::open(&endpoint)?
                }
            };
            match self.call_on(&mut conn, &request, timeout) {
                Ok(reply) => {
                    let mut pool = self.pool.lock().unwrap_or_else(|e| e.into_inner());
                    if pool.len() < MAX_CALL_POOL {
                        pool.push_back(conn);
                    }
                    return Ok(reply);
                }
                Err(CallError::Api(err)) => {
                    let mut pool = self.pool.lock().unwrap_or_else(|e| e.into_inner());
                    if pool.len() < MAX_CALL_POOL {
                        pool.push_back(conn);
                    }
                    return Err(err);
                }
                Err(CallError::Fatal(err)) => return Err(err),
                Err(CallError::Io(err)) => {
                    conn.stream.shutdown();
                    if attempt == 1 {
                        return Err(err);
                    }
                }
            }
        }
        Err("IPC 请求失败".into())
    }

    fn call_on(
        &self,
        conn: &mut PooledConn,
        request: &Value,
        timeout: Option<Duration>,
    ) -> Result<String, CallError> {
        let _ = conn.stream.set_read_timeout(timeout);
        let envelope = json!({
            "token": conn.token,
            "build": self.build.to_json(),
            "call": request,
        });
        write_json_line(&conn.stream, &envelope).map_err(|e| CallError::Io(e.to_string()))?;
        let mut line = String::new();
        let read = conn
            .reader
            .read_line(&mut line)
            .map_err(|e| CallError::Io(e.to_string()))?;
        if read == 0 {
            return Err(CallError::Io("后台连接已断开".into()));
        }
        let reply: Value = serde_json::from_str(&line).map_err(|e| CallError::Io(e.to_string()))?;
        if reply.get("closing").and_then(|v| v.as_str()) == Some("build_mismatch") {
            let msg = reply
                .get("err")
                .map(|e| e.to_string())
                .unwrap_or_else(|| "local IPC build mismatch".into());
            return Err(CallError::Fatal(msg));
        }
        if let Some(ok) = reply.get("ok") {
            return serde_json::to_string(ok).map_err(|e| CallError::Fatal(e.to_string()));
        }
        if let Some(err) = reply.get("err") {
            return Err(CallError::Api(err.to_string()));
        }
        Err(CallError::Io(format!("未知 IPC 应答：{line}")))
    }

    pub fn send_show_window(data_dir: &Path, build: &BuildIdentity) -> Result<(), String> {
        let endpoint = Endpoint::read(data_dir)?;
        let mut conn = PooledConn::open(&endpoint)?;
        let _ = conn.stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT));
        let envelope = json!({
            "token": conn.token,
            "build": build.to_json(),
            "call": { "method": "show_window" },
        });
        write_json_line(&conn.stream, &envelope).map_err(|e| e.to_string())?;
        let mut line = String::new();
        if conn.reader.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
            return Err("后台未应答 show_window".into());
        }
        let reply: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        if reply.get("ok").is_some() {
            Ok(())
        } else {
            Err(format!("show_window 失败：{reply}"))
        }
    }

    fn open_subscription(&self) -> Result<(Arc<LocalStream>, BufReader<SharedReader>), String> {
        let endpoint = Endpoint::read(&self.data_dir)?;
        let stream = Arc::new(connect_address(&endpoint.address, HANDSHAKE_TIMEOUT).map_err(|e| e.to_string())?);
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let views = self.live_views.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let envelope = json!({
            "token": endpoint.token,
            "build": self.build.to_json(),
            "subscribe": true,
            "live_views": views,
        });
        write_json_line(&stream, &envelope).map_err(|e| e.to_string())?;
        let mut reader = BufReader::new(SharedReader(stream.clone()));
        let mut line = String::new();
        if reader.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
            return Err("后台未确认订阅".into());
        }
        let reply: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        if reply.get("closing").and_then(|v| v.as_str()) == Some("build_mismatch") {
            return Err(format!("local IPC build mismatch: {reply}"));
        }
        if reply.get("ok").is_none() {
            return Err(format!("后台拒绝订阅：{reply}"));
        }
        let _ = stream.set_read_timeout(None);
        Ok((stream, reader))
    }

    fn run_subscription(self: Arc<Self>, mut stream: Arc<LocalStream>, mut reader: BufReader<SharedReader>) {
        let mut line = String::new();
        loop {
            let should_reconnect: bool;
            loop {
                line.clear();
                match reader.read_line(&mut line) {
                    Ok(0) => {
                        should_reconnect = true;
                        break;
                    }
                    Ok(_) => {
                        let Ok(value) = serde_json::from_str::<Value>(&line) else {
                            continue;
                        };
                        if let Some(event) = value.get("event") {
                            if let Ok(text) = serde_json::to_string(event) {
                                self.events.lock().unwrap_or_else(|e| e.into_inner()).push(text);
                            }
                        } else if let Some(reason) = value.get("closing").and_then(|v| v.as_str()) {
                            should_reconnect = matches!(reason, "lagged" | "restarting");
                            break;
                        }
                    }
                    Err(_) => {
                        should_reconnect = true;
                        break;
                    }
                }
            }
            stream.shutdown();
            {
                let mut slot = self.event_writer.lock().unwrap_or_else(|e| e.into_inner());
                *slot = None;
            }
            if !should_reconnect {
                break;
            }
            let mut reconnected = None;
            for _ in 0..40 {
                std::thread::sleep(Duration::from_millis(500));
                if let Ok(next) = self.open_subscription() {
                    reconnected = Some(next);
                    break;
                }
            }
            let Some((next_stream, next_reader)) = reconnected else {
                break;
            };
            {
                let mut slot = self.event_writer.lock().unwrap_or_else(|e| e.into_inner());
                *slot = Some(next_stream.clone());
            }
            self.events
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .push(r#"{"type":"__ipc_reconnected","data":null}"#.to_string());
            stream = next_stream;
            reader = next_reader;
        }
    }
}

#[derive(Debug)]
pub enum UiLockError {
    AlreadyRunning,
    Io(String),
}

/// Exclusive kernel file lock on `<data_dir>/ui.lock`, interoperable with
/// `oink_agent::instance::acquire_ui` and `is_ui_running`. Released on drop
/// or process death.
#[derive(Debug)]
pub struct UiLock {
    file: std::fs::File,
}

pub fn acquire_ui_lock(data_dir: &Path) -> Result<UiLock, UiLockError> {
    std::fs::create_dir_all(data_dir).map_err(|e| UiLockError::Io(e.to_string()))?;
    let path = data_dir.join("ui.lock");
    #[cfg(windows)]
    {
        win_pipe::acquire_ui_lock(&path)
    }
    #[cfg(unix)]
    {
        unix_sock::acquire_ui_lock(&path)
    }
    #[cfg(not(any(windows, unix)))]
    {
        let _ = path;
        Err(UiLockError::Io("unsupported platform".into()))
    }
}

#[cfg(windows)]
mod win_pipe {
    use super::*;
    use std::ffi::c_void;
    use std::fs::File;
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, RawHandle};
    use std::ptr;
    use std::sync::atomic::{AtomicBool, Ordering};

    const SLOTS: usize = 32;
    const CLIENT_RIGHTS: u32 = 0x12019b;
    const OPEN_EXISTING: u32 = 3;
    const FILE_FLAG_OVERLAPPED: u32 = 1073741824;
    const SECURITY_IDENTIFICATION: u32 = 65536;
    const SECURITY_SQOS_PRESENT: u32 = 1048576;
    const ERROR_LOCK_VIOLATION: i32 = 33;
    const ERROR_BROKEN_PIPE: i32 = 109;
    const ERROR_PIPE_BUSY: i32 = 231;
    const ERROR_IO_PENDING: i32 = 997;
    const LOCKFILE_FAIL_IMMEDIATELY: u32 = 1;
    const LOCKFILE_EXCLUSIVE_LOCK: u32 = 2;
    const WAIT_OBJECT_0: u32 = 0;
    const WAIT_TIMEOUT: u32 = 258;
    const INFINITE: u32 = 4294967295;
    const INVALID_HANDLE_VALUE: RawHandle = -1isize as RawHandle;

    #[repr(C)]
    #[derive(Default)]
    struct Overlapped {
        internal: usize,
        internal_high: usize,
        offset: u32,
        offset_high: u32,
        h_event: RawHandle,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateFileW(
            lp_file_name: *const u16,
            dw_desired_access: u32,
            dw_share_mode: u32,
            lp_security_attributes: *const c_void,
            dw_creation_disposition: u32,
            dw_flags_and_attributes: u32,
            h_template_file: RawHandle,
        ) -> RawHandle;
        fn ReadFile(
            h_file: RawHandle,
            lp_buffer: *mut u8,
            n_number_of_bytes_to_read: u32,
            lp_number_of_bytes_read: *mut u32,
            lp_overlapped: *mut Overlapped,
        ) -> i32;
        fn WriteFile(
            h_file: RawHandle,
            lp_buffer: *const u8,
            n_number_of_bytes_to_write: u32,
            lp_number_of_bytes_written: *mut u32,
            lp_overlapped: *mut Overlapped,
        ) -> i32;
        fn CreateEventW(
            lp_event_attributes: *const c_void,
            b_manual_reset: i32,
            b_initial_state: i32,
            lp_name: *const u16,
        ) -> RawHandle;
        fn WaitForSingleObject(h_handle: RawHandle, dw_milliseconds: u32) -> u32;
        fn GetOverlappedResult(
            h_file: RawHandle,
            lp_overlapped: *const Overlapped,
            lp_number_of_bytes_transferred: *mut u32,
            b_wait: i32,
        ) -> i32;
        fn CancelIoEx(h_file: RawHandle, lp_overlapped: *const Overlapped) -> i32;
        fn GetNamedPipeServerProcessId(pipe: RawHandle, server_process_id: *mut u32) -> i32;
        fn LockFileEx(
            h_file: RawHandle,
            dw_flags: u32,
            dw_reserved: u32,
            n_number_of_bytes_to_lock_low: u32,
            n_number_of_bytes_to_lock_high: u32,
            lp_overlapped: *mut Overlapped,
        ) -> i32;
        fn UnlockFileEx(
            h_file: RawHandle,
            dw_reserved: u32,
            n_number_of_bytes_to_unlock_low: u32,
            n_number_of_bytes_to_unlock_high: u32,
            lp_overlapped: *mut Overlapped,
        ) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    pub struct PipeStream {
        file: File,
        timeouts: Mutex<(Option<Duration>, Option<Duration>)>,
        gate: Mutex<()>,
        closed: AtomicBool,
    }

    impl PipeStream {
        pub fn set_read_timeout(&self, t: Option<Duration>) -> io::Result<()> {
            self.timeouts.lock().unwrap_or_else(|e| e.into_inner()).0 = t;
            Ok(())
        }

        pub fn set_write_timeout(&self, t: Option<Duration>) -> io::Result<()> {
            self.timeouts.lock().unwrap_or_else(|e| e.into_inner()).1 = t;
            Ok(())
        }

        pub fn shutdown(&self) {
            let _gate = self.gate.lock().unwrap_or_else(|e| e.into_inner());
            self.closed.store(true, Ordering::Release);
            // SAFETY: handle remains valid while self is alive.
            unsafe {
                CancelIoEx(self.file.as_raw_handle(), ptr::null());
            }
        }

        fn transfer(&self, bytes: *mut u8, len: usize, read: bool) -> io::Result<usize> {
            if len == 0 {
                return Ok(0);
            }
            let timeout = {
                let t = self.timeouts.lock().unwrap_or_else(|e| e.into_inner());
                if read { t.0 } else { t.1 }
            };
            // SAFETY: local event handle and stack Overlapped stay alive until completion drains.
            unsafe {
                let event = CreateEventW(ptr::null(), 1, 0, ptr::null());
                if event.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let event = File::from_raw_handle(event);
                let mut operation = Overlapped {
                    internal: 0,
                    internal_high: 0,
                    offset: 0,
                    offset_high: 0,
                    h_event: event.as_raw_handle(),
                };
                let gate = self.gate.lock().unwrap_or_else(|e| e.into_inner());
                if self.closed.load(Ordering::Acquire) {
                    return Err(io::ErrorKind::BrokenPipe.into());
                }
                let handle = self.file.as_raw_handle();
                let size = len.min(u32::MAX as usize) as u32;
                let ok = if read {
                    ReadFile(handle, bytes, size, ptr::null_mut(), &mut operation)
                } else {
                    WriteFile(handle, bytes.cast_const(), size, ptr::null_mut(), &mut operation)
                };
                let error = io::Error::last_os_error();
                drop(gate);
                if ok == 0 && error.raw_os_error() != Some(ERROR_IO_PENDING) {
                    if read && error.raw_os_error() == Some(ERROR_BROKEN_PIPE) {
                        return Ok(0);
                    }
                    return Err(error);
                }
                if ok == 0 {
                    let ms = timeout
                        .map(|t| t.as_millis().min(u128::from(u32::MAX - 1)) as u32)
                        .unwrap_or(INFINITE);
                    let wait = WaitForSingleObject(event.as_raw_handle(), ms);
                    if wait != WAIT_OBJECT_0 {
                        CancelIoEx(handle, &operation);
                        let mut count = 0;
                        GetOverlappedResult(handle, &operation, &mut count, 1);
                        return Err(if wait == WAIT_TIMEOUT {
                            io::Error::new(io::ErrorKind::TimedOut, "local IPC operation timed out")
                        } else {
                            io::Error::last_os_error()
                        });
                    }
                }
                let mut count = 0;
                if GetOverlappedResult(handle, &operation, &mut count, 0) == 0 {
                    let e = io::Error::last_os_error();
                    if read && e.raw_os_error() == Some(ERROR_BROKEN_PIPE) {
                        return Ok(0);
                    }
                    return Err(e);
                }
                Ok(count as usize)
            }
        }
    }

    impl Read for &PipeStream {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.transfer(buf.as_mut_ptr(), buf.len(), true)
        }
    }

    impl Write for &PipeStream {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.transfer(buf.as_ptr().cast_mut(), buf.len(), false)
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    pub fn verify_owner(path: &Path, expected: &Owner) -> io::Result<()> {
        let mut file = std::fs::OpenOptions::new().read(true).share_mode(3).open(path)?;
        let mut op = Overlapped {
            internal: 0,
            internal_high: 0,
            offset: 0,
            offset_high: 1,
            h_event: ptr::null_mut(),
        };
        // SAFETY: live file and stack Overlapped; byte at 4 GiB mirrors server ownership lock.
        let locked = unsafe {
            LockFileEx(
                file.as_raw_handle(),
                LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
                0,
                1,
                0,
                &mut op,
            )
        };
        if locked != 0 {
            // SAFETY: matching unlock of the range we just acquired.
            unsafe {
                UnlockFileEx(file.as_raw_handle(), 0, 1, 0, &mut op);
            }
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "IPC endpoint has no instance-lock owner",
            ));
        }
        let err = io::Error::last_os_error();
        if err.raw_os_error() != Some(ERROR_LOCK_VIOLATION) {
            return Err(err);
        }
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        let actual: Value = serde_json::from_slice(&bytes)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        let pid = actual.get("pid").and_then(|v| v.as_u64()).and_then(|v| u32::try_from(v).ok());
        let nonce = actual.get("nonce").and_then(|v| v.as_str());
        if pid != Some(expected.pid) || nonce != Some(expected.nonce.as_str()) {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "IPC endpoint owner changed",
            ));
        }
        Ok(())
    }

    pub fn acquire_ui_lock(path: &Path) -> Result<UiLock, UiLockError> {
        // Share READ|WRITE (no DELETE), matching oink-foundation's open_private_lock,
        // and lock byte [0, 1) exclusively nonblocking to match fs2 / oink_agent::instance.
        let file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .share_mode(3)
            .open(path)
            .map_err(|e| UiLockError::Io(e.to_string()))?;
        let mut op = Overlapped::default();
        // SAFETY: live file handle and stack Overlapped; nonblocking exclusive lock on byte 0.
        let locked = unsafe {
            LockFileEx(
                file.as_raw_handle(),
                LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
                0,
                1,
                0,
                &mut op,
            )
        };
        if locked == 0 {
            let err = io::Error::last_os_error();
            if err.raw_os_error() == Some(ERROR_LOCK_VIOLATION) {
                return Err(UiLockError::AlreadyRunning);
            }
            return Err(UiLockError::Io(err.to_string()));
        }
        Ok(UiLock { file })
    }

    impl Drop for UiLock {
        fn drop(&mut self) {
            let mut op = Overlapped::default();
            // SAFETY: unlocks the byte range acquired in `acquire_ui_lock`.
            unsafe {
                let _ = UnlockFileEx(self.file.as_raw_handle(), 0, 1, 0, &mut op);
            }
        }
    }

    pub fn connect(path: &str, pid: u32, timeout: Duration) -> io::Result<PipeStream> {
        let mut last = io::Error::new(io::ErrorKind::WouldBlock, "all local IPC connections are occupied");
        for slot in 0..SLOTS {
            let name = wide(&format!("{path}.{slot}"));
            // SAFETY: null-terminated name, non-inherited handle; SECURITY_IDENTIFICATION prevents impersonation.
            let handle = unsafe {
                CreateFileW(
                    name.as_ptr(),
                    CLIENT_RIGHTS,
                    0,
                    ptr::null(),
                    OPEN_EXISTING,
                    FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                    ptr::null_mut(),
                )
            };
            if handle != INVALID_HANDLE_VALUE {
                // SAFETY: CreateFileW transferred ownership of this unique handle.
                let file = unsafe { File::from_raw_handle(handle) };
                let mut server = 0u32;
                // SAFETY: connected pipe handle and valid stack u32 output.
                if unsafe { GetNamedPipeServerProcessId(file.as_raw_handle(), &mut server) } == 0 {
                    return Err(io::Error::last_os_error());
                }
                if server != pid {
                    return Err(io::Error::new(
                        io::ErrorKind::PermissionDenied,
                        "IPC server does not match instance-lock owner",
                    ));
                }
                return Ok(PipeStream {
                    file,
                    timeouts: Mutex::new((Some(timeout), Some(timeout))),
                    gate: Mutex::new(()),
                    closed: AtomicBool::new(false),
                });
            }
            let error = io::Error::last_os_error();
            if error.raw_os_error() != Some(ERROR_PIPE_BUSY) {
                return Err(error);
            }
            last = error;
        }
        Err(last)
    }
}

#[cfg(unix)]
mod unix_sock {
    use super::*;
    use std::os::unix::net::UnixStream;

    pub fn verify_owner(path: &Path, expected: &Owner) -> io::Result<()> {
        let mut file = std::fs::OpenOptions::new().read(true).open(path)?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        let actual: Value = serde_json::from_slice(&bytes)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        let pid = actual.get("pid").and_then(|v| v.as_u64()).and_then(|v| u32::try_from(v).ok());
        let nonce = actual.get("nonce").and_then(|v| v.as_str());
        if pid != Some(expected.pid) || nonce != Some(expected.nonce.as_str()) {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "IPC endpoint owner changed",
            ));
        }
        Ok(())
    }

    pub fn acquire_ui_lock(path: &Path) -> Result<UiLock, UiLockError> {
        use std::os::unix::fs::OpenOptionsExt;
        let file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(path)
            .map_err(|e| UiLockError::Io(e.to_string()))?;
        match file.try_lock() {
            Ok(()) => Ok(UiLock { file }),
            Err(std::fs::TryLockError::WouldBlock) => Err(UiLockError::AlreadyRunning),
            Err(std::fs::TryLockError::Error(err)) => Err(UiLockError::Io(err.to_string())),
        }
    }

    impl Drop for UiLock {
        fn drop(&mut self) {
            let _ = self.file.unlock();
        }
    }

    pub fn connect(path: &str, timeout: Duration) -> io::Result<UnixStream> {
        let stream = UnixStream::connect(path)?;
        stream.set_read_timeout(Some(timeout))?;
        stream.set_write_timeout(Some(timeout))?;
        Ok(stream)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_lock_rejects_second_holder_and_releases_on_drop() {
        let dir = std::env::temp_dir().join(format!("oink-nsh-ui-lock-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let first = acquire_ui_lock(&dir).expect("first acquire succeeds");
        assert!(matches!(acquire_ui_lock(&dir), Err(UiLockError::AlreadyRunning)));
        drop(first);
        let second = acquire_ui_lock(&dir).expect("re-acquire succeeds after drop");
        drop(second);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
