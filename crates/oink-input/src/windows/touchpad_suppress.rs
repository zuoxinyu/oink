//! Suppresses local Windows Precision Touchpad responses while input is routed
//! to a remote device, without altering user touchpad settings or blocking raw
//! HID (`WM_INPUT`) contact capture.
//!
//! Two documented Windows 11 APIs are bound at runtime so older OS builds
//! gracefully keep existing behavior:
//! 1. `RegisterTouchpadCapableWindow` on Oink's cursor-cover and foreground
//!    capture windows absorbs two-finger pan/zoom `WM_POINTER*` messages
//!    targeted at those windows instead of falling through to DirectManipulation
//!    or legacy wheel promotion.
//! 2. `Windows.UI.Input.TouchpadGesturesController` (WinRT, UniversalApiContract
//!    v19 / Windows 11 24H2+) claims all 3-, 4-, and 5-finger global gestures
//!    (`0x3F`) while Oink's foreground capture window owns foreground, stopping
//!    local Shell actions (Task View, Show Desktop, App Switcher, Virtual
//!    Desktop switching, and 3/4-finger taps).

use std::ffi::c_void;
use std::ptr;

use windows::Win32::Foundation::HWND;
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
use windows::core::{BOOL, GUID, HRESULT, PCWSTR, s, w};

/// All `Windows.UI.Input.TouchpadGlobalGestureKinds` flags:
/// Three/Four/Five-finger manipulations (0x1 | 0x2 | 0x4) + actions (0x8 | 0x10 | 0x20).
pub(crate) const ALL_GLOBAL_GESTURES: u32 = 0x3F;

/// `Windows.UI.Input.ITouchpadGesturesControllerStatics`
const IID_STATICS: GUID = GUID::from_u128(0x207ef171_1a73_51cd_a694_8840e09dbafa);
const CLASS_NAME: &str = "Windows.UI.Input.TouchpadGesturesController";

const RO_INIT_SINGLETHREADED: u32 = 0;
const RPC_E_CHANGED_MODE: i32 = 0x8001_0106u32 as i32;

const WM_GESTURE: u32 = 0x0119;
const WM_GESTURENOTIFY: u32 = 0x011A;
const WM_NCPOINTERUPDATE: u32 = 0x0241;
const WM_NCPOINTERUP: u32 = 0x0243;
const WM_POINTERUPDATE: u32 = 0x0245;
const WM_POINTERUP: u32 = 0x0247;
const WM_POINTERENTER: u32 = 0x0249;
pub(crate) const WM_POINTERACTIVATE: u32 = 0x024B;
const WM_POINTERWHEEL: u32 = 0x024E;
const DM_POINTERHITTEST: u32 = 0x0250;
const WM_POINTERROUTEDRELEASED: u32 = 0x0253;

/// Pointer / gesture / DirectManipulation hit-test messages that should be
/// swallowed by Oink's non-interactive capture and cursor-cover windows.
pub(crate) fn is_pointer_message(msg: u32) -> bool {
    matches!(
        msg,
        WM_GESTURE..=WM_GESTURENOTIFY
            | WM_NCPOINTERUPDATE..=WM_NCPOINTERUP
            | WM_POINTERUPDATE..=WM_POINTERUP
            | WM_POINTERENTER..=WM_POINTERROUTEDRELEASED
    )
}

type RegisterTouchpadCapableWindowFn = unsafe extern "system" fn(HWND, BOOL) -> BOOL;

/// Opts a window into native touchpad pointer delivery (`user32!RegisterTouchpadCapableWindow`).
pub(crate) fn register_touchpad_capable_window(hwnd: HWND, enable: bool) -> bool {
    if hwnd.0.is_null() {
        return false;
    }
    // SAFETY: `user32.dll` is loaded for process lifetime and the resolved
    // symbol matches Microsoft's documented `BOOL WINAPI (HWND, BOOL)` ABI.
    unsafe {
        let Ok(user32) = GetModuleHandleW(w!("user32.dll")) else {
            return false;
        };
        let Some(proc) = GetProcAddress(user32, s!("RegisterTouchpadCapableWindow")) else {
            return false;
        };
        let register: RegisterTouchpadCapableWindowFn = std::mem::transmute(proc);
        register(hwnd, BOOL::from(enable)).as_bool()
    }
}

type RoInitializeFn = unsafe extern "system" fn(u32) -> HRESULT;
type RoUninitializeFn = unsafe extern "system" fn();
type WindowsCreateStringFn = unsafe extern "system" fn(PCWSTR, u32, *mut *mut c_void) -> HRESULT;
type WindowsDeleteStringFn = unsafe extern "system" fn(*mut c_void) -> HRESULT;
type RoGetActivationFactoryFn = unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT;

type ComReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;
type IsSupportedFn = unsafe extern "system" fn(*mut c_void, *mut bool) -> HRESULT;
type CreateForProcessFn = unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT;
#[cfg(test)]
type GetEnabledFn = unsafe extern "system" fn(*mut c_void, *mut bool) -> HRESULT;
type PutEnabledFn = unsafe extern "system" fn(*mut c_void, bool) -> HRESULT;
#[cfg(test)]
type GetSupportedGesturesFn = unsafe extern "system" fn(*mut c_void, *mut u32) -> HRESULT;
type PutSupportedGesturesFn = unsafe extern "system" fn(*mut c_void, u32) -> HRESULT;

unsafe fn vtable_slot(obj: *mut c_void, index: usize) -> *const c_void {
    // SAFETY: Caller guarantees `obj` is a valid COM/WinRT interface pointer
    // whose vtable contains `index`.
    unsafe {
        let vtable = *(obj as *const *const *const c_void);
        *vtable.add(index)
    }
}

unsafe fn com_release(obj: *mut c_void) {
    if !obj.is_null() {
        // SAFETY: IUnknown::Release is vtable slot 2 on every COM/WinRT object.
        unsafe {
            let release: ComReleaseFn = std::mem::transmute(vtable_slot(obj, 2));
            let _ = release(obj);
        }
    }
}

/// Thread-affine owner of `Windows.UI.Input.TouchpadGesturesController`.
/// Must live on a UI thread that pumps Win32 messages (e.g. `oink-source-foreground`).
pub(crate) struct GlobalGestureBlocker {
    controller: *mut c_void,
    ro_uninitialize: Option<RoUninitializeFn>,
    enabled: bool,
}

impl GlobalGestureBlocker {
    pub(crate) fn new() -> Self {
        let mut this = Self {
            controller: ptr::null_mut(),
            ro_uninitialize: None,
            enabled: false,
        };
        // SAFETY: All WinRT/COM functions are resolved from `combase.dll` with
        // their documented ABIs and checked for `S_OK` before dereferencing.
        unsafe {
            let Ok(combase) = LoadLibraryW(w!("combase.dll")) else {
                return this;
            };
            let (Some(ro_init), Some(ro_uninit), Some(create_str), Some(delete_str), Some(get_factory)) = (
                GetProcAddress(combase, s!("RoInitialize")),
                GetProcAddress(combase, s!("RoUninitialize")),
                GetProcAddress(combase, s!("WindowsCreateString")),
                GetProcAddress(combase, s!("WindowsDeleteString")),
                GetProcAddress(combase, s!("RoGetActivationFactory")),
            ) else {
                return this;
            };
            let ro_init: RoInitializeFn = std::mem::transmute(ro_init);
            let ro_uninit: RoUninitializeFn = std::mem::transmute(ro_uninit);
            let create_str: WindowsCreateStringFn = std::mem::transmute(create_str);
            let delete_str: WindowsDeleteStringFn = std::mem::transmute(delete_str);
            let get_factory: RoGetActivationFactoryFn = std::mem::transmute(get_factory);

            let hr = ro_init(RO_INIT_SINGLETHREADED);
            if hr.is_ok() {
                this.ro_uninitialize = Some(ro_uninit);
            } else if hr.0 != RPC_E_CHANGED_MODE {
                tracing::debug!(hr = format_args!("0x{:08X}", hr.0 as u32), "RoInitialize failed");
                return this;
            }

            let wide: Vec<u16> = CLASS_NAME.encode_utf16().chain(std::iter::once(0)).collect();
            let mut hstr: *mut c_void = ptr::null_mut();
            if create_str(PCWSTR(wide.as_ptr()), CLASS_NAME.len() as u32, &mut hstr).is_err() {
                return this;
            }
            let mut statics: *mut c_void = ptr::null_mut();
            let hr = get_factory(hstr, &IID_STATICS, &mut statics);
            let _ = delete_str(hstr);
            if hr.is_err() || statics.is_null() {
                tracing::debug!(
                    hr = format_args!("0x{:08X}", hr.0 as u32),
                    "TouchpadGesturesController unavailable on this Windows build"
                );
                return this;
            }

            let is_supported_fn: IsSupportedFn = std::mem::transmute(vtable_slot(statics, 6));
            let mut supported = false;
            if is_supported_fn(statics, &mut supported).is_err() || !supported {
                com_release(statics);
                tracing::debug!(supported, "TouchpadGesturesController not supported");
                return this;
            }

            let create_fn: CreateForProcessFn = std::mem::transmute(vtable_slot(statics, 7));
            let mut ctrl: *mut c_void = ptr::null_mut();
            let hr = create_fn(statics, &mut ctrl);
            com_release(statics);
            if hr.is_err() || ctrl.is_null() {
                tracing::warn!(
                    hr = format_args!("0x{:08X}", hr.0 as u32),
                    "TouchpadGesturesController::CreateForProcess failed"
                );
                return this;
            }

            let put_gestures: PutSupportedGesturesFn = std::mem::transmute(vtable_slot(ctrl, 9));
            let put_enabled: PutEnabledFn = std::mem::transmute(vtable_slot(ctrl, 7));
            let hr_gestures = put_gestures(ctrl, ALL_GLOBAL_GESTURES);
            let hr_enabled = put_enabled(ctrl, false);
            if hr_gestures.is_err() || hr_enabled.is_err() {
                tracing::warn!(
                    hr_gestures = format_args!("0x{:08X}", hr_gestures.0 as u32),
                    hr_enabled = format_args!("0x{:08X}", hr_enabled.0 as u32),
                    "TouchpadGesturesController configuration failed"
                );
                com_release(ctrl);
                return this;
            }

            this.controller = ctrl;
            tracing::info!(
                gestures = format_args!("0x{ALL_GLOBAL_GESTURES:X}"),
                "Windows global touchpad gesture suppression ready"
            );
        }
        this
    }

    pub(crate) fn is_available(&self) -> bool {
        !self.controller.is_null()
    }

    pub(crate) fn set_enabled(&mut self, enabled: bool) {
        if self.controller.is_null() || self.enabled == enabled {
            return;
        }
        // SAFETY: `self.controller` is a valid `ITouchpadGesturesController`
        // pointer owned by this thread; `put_Enabled` is vtable slot 7.
        let ok = unsafe {
            let put_enabled: PutEnabledFn = std::mem::transmute(vtable_slot(self.controller, 7));
            put_enabled(self.controller, enabled).is_ok()
        };
        if ok {
            self.enabled = enabled;
        }
        tracing::debug!(enabled, ok, "Windows global touchpad gesture suppression updated");
    }

    #[cfg(test)]
    fn readback(&self) -> Option<(bool, u32)> {
        if self.controller.is_null() {
            return None;
        }
        // SAFETY: `get_Enabled` is slot 6 and `get_SupportedGestures` is slot 8.
        unsafe {
            let get_enabled: GetEnabledFn = std::mem::transmute(vtable_slot(self.controller, 6));
            let get_gestures: GetSupportedGesturesFn = std::mem::transmute(vtable_slot(self.controller, 8));
            let mut en = false;
            let mut sg = 0u32;
            (get_enabled(self.controller, &mut en).is_ok() && get_gestures(self.controller, &mut sg).is_ok())
                .then_some((en, sg))
        }
    }
}

impl Drop for GlobalGestureBlocker {
    fn drop(&mut self) {
        self.set_enabled(false);
        // SAFETY: Releases our owned controller reference before uninitializing WinRT.
        unsafe {
            com_release(self.controller);
            self.controller = ptr::null_mut();
            if let Some(uninit) = self.ro_uninitialize.take() {
                uninit();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, WINDOW_EX_STYLE, WINDOW_STYLE};

    #[test]
    fn pointer_message_classifier_covers_pointer_and_dm_hittest() {
        assert!(is_pointer_message(WM_GESTURE));
        assert!(is_pointer_message(WM_GESTURENOTIFY));
        assert!(is_pointer_message(WM_POINTERUPDATE));
        assert!(is_pointer_message(0x0246)); // WM_POINTERDOWN
        assert!(is_pointer_message(WM_POINTERUP));
        assert!(is_pointer_message(WM_POINTERACTIVATE));
        assert!(is_pointer_message(WM_POINTERWHEEL));
        assert!(is_pointer_message(0x024F)); // WM_POINTERHWHEEL
        assert!(is_pointer_message(DM_POINTERHITTEST));
        assert!(is_pointer_message(WM_POINTERROUTEDRELEASED));
        assert!(!is_pointer_message(0x0200)); // WM_MOUSEMOVE
        assert!(!is_pointer_message(0x0020)); // WM_SETCURSOR
    }

    #[test]
    fn global_gesture_blocker_toggles_cleanly_when_supported() {
        let mut blocker = GlobalGestureBlocker::new();
        if !blocker.is_available() {
            return;
        }
        assert_eq!(blocker.readback(), Some((false, ALL_GLOBAL_GESTURES)));
        blocker.set_enabled(true);
        assert_eq!(blocker.readback(), Some((true, ALL_GLOBAL_GESTURES)));
        blocker.set_enabled(false);
        assert_eq!(blocker.readback(), Some((false, ALL_GLOBAL_GESTURES)));
    }

    #[test]
    fn register_touchpad_capable_window_accepts_top_level_window() {
        // SAFETY: Temporary hidden STATIC window created and destroyed on this thread.
        unsafe {
            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("STATIC"),
                w!("oink-ptp-test"),
                WINDOW_STYLE(0),
                0,
                0,
                10,
                10,
                None,
                None,
                None,
                None,
            )
            .expect("create test window");
            let registered = register_touchpad_capable_window(hwnd, true);
            if registered {
                assert!(register_touchpad_capable_window(hwnd, false));
            }
            let _ = DestroyWindow(hwnd);
        }
    }
}
