//! The accepted private MultitouchSupport ABI, isolated from routing. The foreign
//! callback validates/copies into a preallocated queue and signals the capture loop.
//! No locks, allocation, formatting, or router calls on the framework thread.
use crate::{
    CapturedEvent, InputEvent, SourceKind,
    contact_capture::{Delivery, Gate, TimedSample},
    mt_contacts::{NativeContact, decode},
};
use crossbeam_queue::ArrayQueue;
use objc2_core_foundation::{CFBoolean, CFNumber, CFRetained, CFString, CFType};
use oink_foundation::contacts::{Sample, Surface};
use std::{
    ffi::{CStr, c_char, c_void},
    hash::BuildHasher,
    sync::atomic::{AtomicBool, AtomicPtr, AtomicU8, AtomicU32, AtomicU64, AtomicUsize, Ordering},
    time::{Duration, Instant},
};

use crate::contact_diagnostics::{self as diag, CaptureFailure as Failure};

const MAX_TRACKPADS: usize = 4;
const K_IO_REGISTRY_ITERATE_RECURSIVELY: u32 = 1;

type Device = *const c_void;
type Callback = unsafe extern "C" fn(Device, *const NativeContact, usize, f64, usize);
type Register = unsafe extern "C" fn(Device, Callback);
type Stop = unsafe extern "C" fn(Device) -> i32;

#[derive(Clone, Copy, Default)]
struct TrackpadSlot {
    raw_device: usize,
    device_id: u32,
    surface: Surface,
    three_finger_drag: bool,
}

struct Shared {
    queue: ArrayQueue<TimedSample>,
    failed: AtomicU8,
    remote: &'static AtomicBool,
    gate: Gate,
    source_us: std::sync::atomic::AtomicU64,
    source_token: std::sync::atomic::AtomicU64,
    trackpads: [TrackpadSlot; MAX_TRACKPADS],
    trackpad_count: usize,
    slot_touches: [AtomicU8; MAX_TRACKPADS],
    last_slot: AtomicUsize,
    device_count: u16,
    built_in_count: u16,
    device_hash: std::collections::hash_map::RandomState,
    trace: ArrayQueue<crate::mt_trace::Tracker>,
    wake: crate::capture_loop::Wake,
}
impl Shared {
    fn trace(&self, observation: crate::mt_trace::Observation) {
        if !crate::native_lifecycle::lifecycle_enabled() {
            return;
        }
        // Framework callback never blocks or allocates; concurrent diagnostic
        // consumers may skip an observation, never alter capture admission.
        if let Some(mut tracker) = self.trace.pop() {
            if let Some(observation) = tracker.observe(observation) {
                crate::native_lifecycle::emit_mt_contacts(observation);
            }
            let _ = self.trace.push(tracker);
        }
    }
    fn fail(&self, reason: u8) {
        diag::fault(reason);
        if reason != 5 {
            // A malformed report cannot establish a full lift, even if its
            // partially decoded prefix happened to contain no touching contacts.
            self.gate.observe(true);
        }
        let _ = self
            .failed
            .compare_exchange(0, reason, Ordering::AcqRel, Ordering::Acquire);
    }
}
// A bad report or queue overflow cancels that touch, not the subscription. macOS
// continues reporting a full lift afterwards. Preserve a queued final lift while
// discarding stale geometry, so recovery does not require another touch/restart.
fn take_fault(shared: &Shared, delivery: &mut Delivery, now_us: u64) -> Option<Sample> {
    let reason = shared.failed.swap(0, Ordering::AcqRel);
    if reason == 0 {
        return None;
    }
    delivery.pending = None;
    let source_us = shared.source_us.load(Ordering::Acquire);
    while shared.queue.pop().is_some() {}
    let slot = shared.trackpads[shared
        .last_slot
        .load(Ordering::Acquire)
        .min(shared.trackpad_count.saturating_sub(1))];
    let status = shared.gate.status();
    if status.validated_idle() && shared.source_token.load(Ordering::Acquire) == status.token() {
        // The validated latest hardware state was a full lift, possibly the
        // report lost to overflow. Retain that boundary, never stale geometry.
        delivery.pending = Some(TimedSample::new(
            Sample {
                device: slot.device_id,
                time_us: source_us,
                surface: slot.surface,
                ..Default::default()
            },
            now_us,
        ));
        delivery.pending.as_mut().unwrap().token = shared.gate.status().token();
    }
    crate::native_lifecycle::emit_lifecycle(
        crate::native_lifecycle::Kind::ContactCapture,
        crate::native_lifecycle::Data {
            message: 1,
            reason: u32::from(reason),
            success: Some(false),
            ..Default::default()
        },
    );
    Some(Sample {
        device: slot.device_id,
        time_us: source_us,
        surface: slot.surface,
        len: 255,
        ..Default::default()
    })
}
static CURRENT: AtomicPtr<Shared> = AtomicPtr::new(std::ptr::null_mut());
static NEXT_DEVICE: AtomicU32 = AtomicU32::new(1);
static CALLBACKS: AtomicUsize = AtomicUsize::new(0);
static ACTIVE_TOUCH_COUNT: AtomicU8 = AtomicU8::new(0);
static LAST_THREE_FINGER_US: AtomicU64 = AtomicU64::new(0);
static THREE_FINGER_DRAG: AtomicBool = AtomicBool::new(false);

/// Grace window covering MultitouchSupport-vs-WindowServer delivery jitter when
/// macOS Accessibility Three-Finger Drag emits LeftMouseDown right as a 3rd
/// finger lifts.
const THREE_FINGER_GRACE_US: u64 = 60_000;

/// Lock-free current touch count across subscribed macOS trackpads.
pub(super) fn active_touch_count() -> u8 {
    ACTIVE_TOUCH_COUNT.load(Ordering::Acquire)
}

/// True while 3+ fingers are actively touching a subscribed macOS trackpad or
/// were touching within the brief Multitouch-to-WindowServer jitter window.
pub(super) fn recent_three_finger_touch(now_us: u64) -> bool {
    if active_touch_count() >= 3 {
        return true;
    }
    let last = LAST_THREE_FINGER_US.load(Ordering::Acquire);
    last != 0 && now_us.saturating_sub(last) <= THREE_FINGER_GRACE_US
}

/// True when any subscribed macOS trackpad (or the currently active trackpad)
/// has Accessibility Three-Finger Drag enabled.
pub(super) fn three_finger_drag_enabled() -> bool {
    THREE_FINGER_DRAG.load(Ordering::Acquire)
}

/// Called after publishing capture mode. Retire queued/pending samples from the
/// previous focus, and atomically remember whether entry was already known idle.
pub(super) fn boundary() {
    CALLBACKS.fetch_add(1, Ordering::SeqCst);
    let pointer = CURRENT.load(Ordering::SeqCst);
    if !pointer.is_null() {
        // SAFETY: the reader count also protects this non-framework reader.
        let shared = unsafe { &*pointer };
        shared.gate.boundary();
        (shared.wake)();
    }
    CALLBACKS.fetch_sub(1, Ordering::SeqCst);
}

unsafe extern "C" fn observe(
    callback_device: Device,
    contacts: *const NativeContact,
    count: usize,
    timestamp: f64,
    frame_count: usize,
) {
    // SeqCst entry precedes loading CURRENT. Drop clears CURRENT before waiting
    // for readers, so a late callback cannot dereference freed callback storage.
    CALLBACKS.fetch_add(1, Ordering::SeqCst);
    let pointer = CURRENT.load(Ordering::SeqCst);
    if !pointer.is_null() {
        // SAFETY: the reader count retains Shared through the complete callback.
        let shared = unsafe { &*pointer };
        let Some(slot_idx) = (0..shared.trackpad_count)
            .find(|&i| shared.trackpads[i].raw_device == callback_device as usize)
        else {
            CALLBACKS.fetch_sub(1, Ordering::SeqCst);
            return;
        };
        let slot = shared.trackpads[slot_idx];
        shared.last_slot.store(slot_idx, Ordering::Release);
        let token = shared.gate.begin().token();
        let received_us = super::tap::now_event_ns() / 1_000;
        let mut sample = Sample {
            device: slot.device_id,
            time_us: (timestamp * 1_000_000.) as u64,
            surface: slot.surface,
            ..Default::default()
        };
        let valid = count <= 16 && (count == 0 || !contacts.is_null()) && timestamp.is_finite() && timestamp >= 0.;
        let mut trace = crate::mt_trace::Observation {
            kind: 1,
            device: slot.device_id,
            callback_device: shared.device_hash.hash_one(callback_device as usize) as u32,
            devices: shared.device_count,
            built_in: shared.built_in_count,
            frame_count: frame_count as u64,
            source_us: sample.time_us,
            received_us,
            raw_count: count.min(255) as u8,
            ..Default::default()
        };
        if !valid {
            diag::sample(received_us, false, false);
            shared.trace(trace);
            shared.slot_touches[slot_idx].store(1, Ordering::Release);
            shared.gate.finish(true);
            shared.fail(1);
        } else {
            // SAFETY: count was bounded; MultitouchSupport lends this array only
            // for the callback. A zero-length callback may have a null pointer.
            let native = if count == 0 {
                &[][..]
            } else {
                // SAFETY: validated bounded non-null array lent for this callback.
                unsafe { std::slice::from_raw_parts(contacts, count) }
            };
            for (out, p) in trace.contacts.iter_mut().zip(native) {
                *out = crate::mt_trace::Contact {
                    id: p.path_index,
                    finger_identity: p.finger_identity,
                    state: p.state,
                    frame: p.frame,
                    size_bits: p.size.to_bits(),
                    density_bits: p.density.to_bits(),
                };
            }
            let result = decode(native, &mut sample);
            let valid_frame = result.is_ok();
            diag::sample(received_us, valid_frame, valid_frame && sample.len == 0);
            trace.valid = valid_frame;
            trace.accepted = sample.len;
            shared.trace(trace);
            if let Err(reason) = result {
                shared.fail(reason);
            }
            let any_touching = if valid_frame {
                shared.slot_touches[slot_idx].store(sample.len, Ordering::Release);
                let mut max_count = 0u8;
                for i in 0..shared.trackpad_count {
                    max_count = max_count.max(shared.slot_touches[i].load(Ordering::Acquire));
                }
                ACTIVE_TOUCH_COUNT.store(max_count, Ordering::Release);
                if max_count >= 3 {
                    LAST_THREE_FINGER_US.store(received_us, Ordering::Release);
                }
                if sample.len > 0 {
                    THREE_FINGER_DRAG.store(slot.three_finger_drag, Ordering::Release);
                }
                max_count != 0
            } else {
                true
            };
            shared.source_us.store(sample.time_us, Ordering::Release);
            shared.source_token.store(token, Ordering::Release);
            let (old, _) = shared.gate.finish(!valid_frame || any_touching);
            if !valid_frame {
                (shared.wake)();
                CALLBACKS.fetch_sub(1, Ordering::SeqCst);
                return;
            }
            let was_touching = old.touching();
            let first = !old.observed();
            let mut queued = TimedSample::new(sample, received_us);
            queued.token = token;
            // Local geometry is not forwarded or queued. The empty lift boundary
            // alone lets routing retire a cancelled remote gesture after returning home.
            if (shared.remote.load(Ordering::Acquire) || sample.len == 0 && (was_touching || first))
                && shared.queue.push(queued).is_err()
            {
                shared.fail(5);
            }
        }
        if !shared.queue.is_empty() || shared.failed.load(Ordering::Acquire) != 0 {
            (shared.wake)();
        }
    }
    CALLBACKS.fetch_sub(1, Ordering::SeqCst);
}

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IORegistryEntryCreateCFProperty(
        entry: u32,
        key: *const c_void,
        allocator: *const c_void,
        options: u32,
    ) -> *const c_void;
    fn IORegistryEntrySearchCFProperty(
        entry: u32,
        plane: *const c_char,
        key: *const CFString,
        allocator: *const c_void,
        options: u32,
    ) -> *const CFType;
}

unsafe extern "C" {
    fn CFArrayGetCount(array: *const CFType) -> isize;
    fn CFArrayGetValueAtIndex(array: *const CFType, index: isize) -> *const CFType;
    fn CFPreferencesCopyAppValue(key: *const CFString, application_id: *const CFString) -> *const CFType;
    fn CFRelease(object: *const c_void);
}

fn cf_type_to_bool(value: &CFType) -> Option<bool> {
    if let Some(b) = value.downcast_ref::<CFBoolean>() {
        return Some(b.as_bool());
    }
    value
        .downcast_ref::<CFNumber>()
        .and_then(|n| n.as_i64())
        .map(|n| n != 0)
}

fn read_three_finger_drag_pref() -> Option<bool> {
    let key = CFString::from_str("TrackpadThreeFingerDrag");
    for domain in [
        "com.apple.AppleMultitouchTrackpad",
        "com.apple.driver.AppleBluetoothMultitouch.trackpad",
    ] {
        let app = CFString::from_str(domain);
        // SAFETY: CoreFoundation Copy-rule preference lookup.
        let raw = unsafe { CFPreferencesCopyAppValue(&*key, &*app) };
        if let Some(ptr) = std::ptr::NonNull::new(raw.cast_mut()) {
            // SAFETY: Create/Copy-rule owned reference.
            let val = unsafe { CFRetained::from_raw(ptr) };
            if let Some(flag) = cf_type_to_bool(&val) {
                if flag {
                    return Some(true);
                }
            }
        }
    }
    None
}

unsafe fn read_service_property(service: u32, key: &str) -> Option<CFRetained<CFType>> {
    if service == 0 {
        return None;
    }
    let cf_key = CFString::from_str(key);
    // SAFETY: read-only IOKit lookup; returned CF object follows the Create rule.
    let direct = unsafe {
        IORegistryEntryCreateCFProperty(service, (&*cf_key as *const CFString).cast(), std::ptr::null(), 0)
    };
    if let Some(ptr) = std::ptr::NonNull::new(direct.cast::<CFType>().cast_mut()) {
        // SAFETY: Create-rule owned reference.
        return Some(unsafe { CFRetained::from_raw(ptr) });
    }
    // Search only child driver entries under this exact multitouch device.
    let child = unsafe {
        IORegistryEntrySearchCFProperty(
            service,
            c"IOService".as_ptr(),
            &*cf_key,
            std::ptr::null(),
            K_IO_REGISTRY_ITERATE_RECURSIVELY,
        )
    };
    // SAFETY: Create-rule owned reference when non-null.
    std::ptr::NonNull::new(child.cast_mut()).map(|ptr| unsafe { CFRetained::from_raw(ptr) })
}

unsafe fn read_service_string(service: u32, key: &str) -> Option<String> {
    let value = unsafe { read_service_property(service, key)? };
    value.downcast_ref::<CFString>().map(|s| s.to_string())
}

unsafe fn read_service_bool(service: u32, key: &str) -> Option<bool> {
    let value = unsafe { read_service_property(service, key)? };
    cf_type_to_bool(&value)
}

/// Distinguish external Apple Magic Trackpads from touch mice (e.g. Magic Mouse)
/// using IORegistry acceleration/gesture metadata and MultitouchSupport family IDs.
fn is_external_trackpad(
    accel_type: Option<&str>,
    scroll_accel_type: Option<&str>,
    four_finger: Option<bool>,
    family_id: Option<i32>,
) -> bool {
    if let Some(accel) = accel_type {
        if accel.contains("Trackpad") {
            return true;
        }
        if accel.contains("Mouse") {
            return false;
        }
    }
    if let Some(scroll) = scroll_accel_type {
        if scroll.contains("Trackpad") {
            return true;
        }
        if scroll.contains("Mouse") {
            return false;
        }
    }
    if four_finger == Some(true) {
        return true;
    }
    // Apple Magic Trackpad 1/2/USB-C use family IDs 128/129; Magic Mouse uses 112/113.
    matches!(family_id, Some(128 | 129))
}

pub(super) struct Capture {
    shared: Box<Shared>,
    started_devices: [Device; MAX_TRACKPADS],
    started_count: usize,
    list: *const c_void,
    unregister: Register,
    stop: Stop,
    delivery: Delivery,
}
impl Capture {
    pub fn start(remote: &'static AtomicBool, wake: crate::capture_loop::Wake) -> Option<Self> {
        if !CURRENT.load(Ordering::SeqCst).is_null() {
            diag::failure(Failure::AlreadyActive);
            return None;
        }
        diag::begin(super::tap::now_event_ns() / 1_000);
        // SAFETY: all runtime symbols have verified C signatures. The library
        // remains loaded for process lifetime; it may retain its own worker threads.
        unsafe {
            let library = libc::dlopen(
                c"/System/Library/PrivateFrameworks/MultitouchSupport.framework/MultitouchSupport".as_ptr(),
                libc::RTLD_NOW | libc::RTLD_LOCAL,
            );
            if library.is_null() {
                diag::failure(Failure::Framework);
                return None;
            }
            let symbol = |name: &CStr, failure: Failure| {
                let p = libc::dlsym(library, name.as_ptr());
                if p.is_null() {
                    diag::failure(failure);
                }
                (!p.is_null()).then_some(p)
            };
            let optional_symbol = |name: &CStr| {
                let p = libc::dlsym(library, name.as_ptr());
                (!p.is_null()).then_some(p)
            };
            let list_fn: unsafe extern "C" fn() -> *const c_void =
                std::mem::transmute(symbol(c"MTDeviceCreateList", Failure::ListSymbol)?);
            let built_in: unsafe extern "C" fn(Device) -> bool =
                std::mem::transmute(symbol(c"MTDeviceIsBuiltIn", Failure::BuiltInSymbol)?);
            let dimensions: unsafe extern "C" fn(Device, *mut i32, *mut i32) -> i32 = std::mem::transmute(symbol(
                c"MTDeviceGetSensorSurfaceDimensions",
                Failure::DimensionsSymbol,
            )?);
            let register: Register =
                std::mem::transmute(symbol(c"MTRegisterContactFrameCallback", Failure::RegisterSymbol)?);
            let unregister: Register =
                std::mem::transmute(symbol(c"MTUnregisterContactFrameCallback", Failure::UnregisterSymbol)?);
            let start: unsafe extern "C" fn(Device, i32) -> i32 =
                std::mem::transmute(symbol(c"MTDeviceStart", Failure::StartSymbol)?);
            let stop: Stop = std::mem::transmute(symbol(c"MTDeviceStop", Failure::StopSymbol)?);
            // Optional metadata symbols used to accept external Magic Trackpads
            // while ignoring touch mice (e.g. Magic Mouse) without failing startup.
            let get_service: Option<unsafe extern "C" fn(Device) -> u32> =
                optional_symbol(c"MTDeviceGetService").map(|p| std::mem::transmute(p));
            let get_family_id: Option<unsafe extern "C" fn(Device, *mut i32) -> i32> =
                optional_symbol(c"MTDeviceGetFamilyID").map(|p| std::mem::transmute(p));

            let list = list_fn();
            if list.is_null() {
                diag::failure(Failure::DeviceList);
                return None;
            }
            let device_count = CFArrayGetCount(list.cast()).clamp(0, u16::MAX as isize) as u16;
            let mut built_in_count = 0u16;
            let mut non_trackpad_count = 0u16;
            let mut trackpads = [TrackpadSlot::default(); MAX_TRACKPADS];
            let mut devices: [Device; MAX_TRACKPADS] = [std::ptr::null(); MAX_TRACKPADS];
            let mut trackpad_count = 0usize;
            let mut last_dimensions_result = 0i32;
            let mut had_invalid_dimensions = false;

            for i in 0..device_count as isize {
                let candidate: Device = CFArrayGetValueAtIndex(list.cast(), i).cast();
                if candidate.is_null() {
                    continue;
                }
                let is_builtin = built_in(candidate);
                if is_builtin {
                    built_in_count += 1;
                }
                // MTDeviceGetService follows the Get rule (borrowed handle; never IOObjectRelease).
                let service = get_service.map_or(0, |f| f(candidate));
                let accepted = if is_builtin {
                    true
                } else {
                    let accel = read_service_string(service, "HIDPointerAccelerationType");
                    let scroll_accel = read_service_string(service, "HIDScrollAccelerationType");
                    let four_finger = read_service_bool(service, "TrackpadFourFingerGestures");
                    let family_id = get_family_id.and_then(|f| {
                        let mut fam = 0i32;
                        (f(candidate, &mut fam) == 0).then_some(fam)
                    });
                    is_external_trackpad(accel.as_deref(), scroll_accel.as_deref(), four_finger, family_id)
                };
                if !accepted {
                    non_trackpad_count += 1;
                    continue;
                }
                let (mut width, mut height) = (0, 0);
                last_dimensions_result = dimensions(candidate, &mut width, &mut height);
                // Native sensor units are 1e-5 metres. The fixed reference quantum
                // is exactly that length, so the integer boundary conversion is exact.
                let surface = Surface {
                    width: width as u32,
                    height: height as u32,
                };
                if !surface.valid() {
                    had_invalid_dimensions = true;
                    continue;
                }
                if trackpad_count >= MAX_TRACKPADS {
                    continue;
                }
                let three_finger_drag = read_service_bool(service, "TrackpadThreeFingerDrag")
                    .or_else(read_three_finger_drag_pref)
                    .unwrap_or(false);
                let device_id = NEXT_DEVICE.fetch_add(1, Ordering::Relaxed).max(1);
                trackpads[trackpad_count] = TrackpadSlot {
                    raw_device: candidate as usize,
                    device_id,
                    surface,
                    three_finger_drag,
                };
                devices[trackpad_count] = candidate;
                trackpad_count += 1;
            }
            diag::set(10, device_count.into());
            diag::set(11, built_in_count.into());
            diag::set(12, non_trackpad_count.into());
            diag::set(13, 1);
            diag::set(16, last_dimensions_result as u32 as u64);
            let primary_device_id = if trackpad_count > 0 {
                trackpads[0].device_id
            } else {
                NEXT_DEVICE.fetch_add(1, Ordering::Relaxed).max(1)
            };
            crate::native_lifecycle::emit_mt_contacts(crate::mt_trace::Observation {
                kind: 0,
                device: primary_device_id,
                devices: device_count,
                built_in: built_in_count,
                valid: trackpad_count > 0,
                ..Default::default()
            });
            if trackpad_count == 0 {
                diag::failure(if had_invalid_dimensions {
                    Failure::InvalidDimensions
                } else {
                    Failure::NoBuiltIn
                });
                CFRelease(list);
                return None;
            }
            let any_three_finger_drag = trackpads[..trackpad_count].iter().any(|t| t.three_finger_drag);
            ACTIVE_TOUCH_COUNT.store(0, Ordering::Release);
            LAST_THREE_FINGER_US.store(0, Ordering::Release);
            THREE_FINGER_DRAG.store(any_three_finger_drag, Ordering::Release);
            let mut capture = Self {
                shared: Box::new(Shared {
                    queue: ArrayQueue::new(256),
                    failed: AtomicU8::new(0),
                    remote,
                    gate: Gate::default(),
                    source_us: std::sync::atomic::AtomicU64::new(0),
                    source_token: std::sync::atomic::AtomicU64::new(0),
                    trackpads,
                    trackpad_count,
                    slot_touches: [const { AtomicU8::new(0) }; MAX_TRACKPADS],
                    last_slot: AtomicUsize::new(0),
                    device_count,
                    built_in_count,
                    device_hash: std::collections::hash_map::RandomState::new(),
                    trace: {
                        let q = ArrayQueue::new(1);
                        let _ = q.push(crate::mt_trace::Tracker::default());
                        q
                    },
                    wake,
                }),
                started_devices: [std::ptr::null(); MAX_TRACKPADS],
                started_count: 0,
                list,
                unregister,
                stop,
                delivery: Delivery::default(),
            };
            // The product owns one capture thread; startup/stop are serialized.
            CURRENT.store(&mut *capture.shared, Ordering::SeqCst);
            let mut last_start_result = 0i32;
            for &dev in &devices[..trackpad_count] {
                register(dev, observe);
                let start_result = start(dev, 0);
                last_start_result = start_result;
                if start_result == 0 {
                    capture.started_devices[capture.started_count] = dev;
                    capture.started_count += 1;
                } else {
                    unregister(dev, observe);
                }
            }
            diag::set(14, u64::from(capture.started_count > 0));
            diag::set(15, last_start_result as u32 as u64);
            if capture.started_count == 0 {
                diag::failure(Failure::StartRejected);
                return None;
            }
            diag::set(0, 2);
            crate::native_lifecycle::emit_lifecycle(
                crate::native_lifecycle::Kind::ContactCapture,
                crate::native_lifecycle::Data {
                    success: Some(true),
                    ..Default::default()
                },
            );
            Some(capture)
        }
    }
    /// Eight milliseconds gives the normal CG pan channel a chance to arrive
    /// before a contact-only first movement commits raw. It is not a pan timeout.
    pub fn pop(&mut self, now_us: u64) -> Option<CapturedEvent> {
        if self.delivery.take_boundary(self.shared.gate.status()) {
            crate::native_lifecycle::emit_lifecycle(
                crate::native_lifecycle::Kind::ContactCapture,
                crate::native_lifecycle::Data {
                    message: 3,
                    extra: self.shared.gate.status().token(),
                    ..Default::default()
                },
            );
            return Some(CapturedEvent {
                physical: false,
                source: SourceKind::Touchpad,
                time_us: now_us,
                cursor: None,
                event: InputEvent::TouchpadBoundary,
            });
        }
        if let Some(fault) = take_fault(&self.shared, &mut self.delivery, now_us) {
            return Some(event(fault));
        }
        let sample = self
            .delivery
            .pop(&self.shared.queue, self.shared.gate.status(), now_us)?;
        if self.delivery.attested_lift {
            // Distinguish an entry's known-idle attestation from a new hardware
            // zero in the recorder; raw MT metadata always remains unmodified.
            crate::native_lifecycle::emit_lifecycle(
                crate::native_lifecycle::Kind::ContactCapture,
                crate::native_lifecycle::Data {
                    message: 2,
                    extra: self.shared.gate.status().token(),
                    success: Some(true),
                    ..Default::default()
                },
            );
        }
        Some(event(sample))
    }
    pub fn deadline(&self) -> Option<Instant> {
        self.delivery
            .pending
            .map(|s| Instant::now() + Duration::from_micros(s.remaining_us(super::tap::now_event_ns() / 1_000)))
    }
}
fn event(sample: Sample) -> CapturedEvent {
    CapturedEvent {
        // Nonempty validated snapshots come from the hardware contact callback.
        // Empty lift attestations and corruption/overflow sentinels can also be
        // synthesized by Delivery; those must never renew group activity.
        physical: sample.valid() && sample.len != 0,
        source: SourceKind::Touchpad,
        time_us: sample.time_us,
        cursor: None,
        event: InputEvent::TouchpadSample(sample),
    }
}
impl Drop for Capture {
    fn drop(&mut self) {
        if diag::snapshot().next().is_some_and(|(_, state)| state == 2) {
            diag::set(0, 4);
        }
        CURRENT.store(std::ptr::null_mut(), Ordering::SeqCst);
        ACTIVE_TOUCH_COUNT.store(0, Ordering::Release);
        LAST_THREE_FINGER_US.store(0, Ordering::Release);
        THREE_FINGER_DRAG.store(false, Ordering::Release);
        // SAFETY: same retained devices and registered callback, capture owner only.
        unsafe {
            for &device in &self.started_devices[..self.started_count] {
                (self.stop)(device);
                (self.unregister)(device, observe);
            }
        }
        while CALLBACKS.load(Ordering::SeqCst) != 0 {
            std::thread::yield_now();
        }
        // SAFETY: callbacks can no longer refer to the device list or Shared.
        unsafe { CFRelease(self.list) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    static REMOTE: AtomicBool = AtomicBool::new(true);
    /// Device-test lock required. Only opens/closes the contact subscription;
    /// never installs a tap, changes capture mode, or touches cursor/focus/settings.
    #[test]
    #[ignore = "device: requires native contact subscription; run under scripts/device-test.sh"]
    fn capture_availability_on_device() {
        static LOCAL: AtomicBool = AtomicBool::new(false);
        let capture = Capture::start(&LOCAL, std::sync::Arc::new(|| {}));
        std::thread::sleep(Duration::from_millis(250));
        let values: std::collections::BTreeMap<_, _> = diag::snapshot().collect();
        for (key, value) in &values {
            println!("{key}={value}");
        }
        println!("three_finger_drag_enabled={}", three_finger_drag_enabled());
        assert_eq!(values["capture_state"], if capture.is_some() { 2 } else { 3 });
        assert_eq!(values["capture_failure"] == 0, capture.is_some());
        assert!(values["capture_started_us"] > 0);
        drop(capture);
    }
    #[test]
    fn hardware_contact_activity_excludes_delivery_lifts_and_faults() {
        let mut sample = Sample {
            device: 1,
            surface: Surface {
                width: 15000,
                height: 9000,
            },
            len: 1,
            ..Default::default()
        };
        sample.contacts[0] = oink_foundation::contacts::Contact {
            id: 1,
            x: 5000,
            y: 4000,
        };
        assert!(event(sample).physical);
        sample.len = 0;
        assert!(!event(sample).physical);
        sample.len = 255;
        assert!(!event(sample).physical);
        sample.len = 1;
        sample.contacts[0].id = 0;
        assert!(!event(sample).physical);
    }

    #[test]
    fn external_trackpad_classification_accepts_magic_trackpad_and_ignores_magic_mouse() {
        // Apple Magic Trackpad 2 / USB-C on Mac mini (observed live).
        assert!(is_external_trackpad(
            Some("HIDTrackpadAcceleration"),
            Some("HIDTrackpadScrollAcceleration"),
            Some(true),
            Some(129),
        ));
        // Apple Magic Trackpad 1 fallback via family ID alone.
        assert!(is_external_trackpad(None, None, None, Some(128)));
        assert!(is_external_trackpad(None, None, None, Some(129)));
        // Scroll acceleration or four-finger gesture metadata alone.
        assert!(is_external_trackpad(
            None,
            Some("HIDTrackpadScrollAcceleration"),
            None,
            None,
        ));
        assert!(is_external_trackpad(None, None, Some(true), None));
        // Apple Magic Mouse 1/2/USB-C must never be treated as a trackpad.
        assert!(!is_external_trackpad(
            Some("HIDMouseAcceleration"),
            Some("HIDMouseScrollAcceleration"),
            None,
            Some(112),
        ));
        assert!(!is_external_trackpad(
            Some("HIDMouseAcceleration"),
            None,
            Some(true),
            Some(129),
        ));
        assert!(!is_external_trackpad(None, None, None, Some(112)));
        assert!(!is_external_trackpad(None, None, None, Some(113)));
        assert!(!is_external_trackpad(None, None, Some(false), None));
    }

    #[test]
    fn capture_fault_preserves_full_lift_and_reports_subsequent_faults() {
        let surface = Surface {
            width: 15000,
            height: 9000,
        };
        let mut trackpads = [TrackpadSlot::default(); MAX_TRACKPADS];
        trackpads[0] = TrackpadSlot {
            raw_device: 1,
            device_id: 1,
            surface,
            three_finger_drag: false,
        };
        let shared = Shared {
            queue: ArrayQueue::new(2),
            failed: AtomicU8::new(0),
            remote: &REMOTE,
            gate: Gate::default(),
            source_us: std::sync::atomic::AtomicU64::new(0),
            source_token: std::sync::atomic::AtomicU64::new(0),
            trackpads,
            trackpad_count: 1,
            slot_touches: [const { AtomicU8::new(0) }; MAX_TRACKPADS],
            last_slot: AtomicUsize::new(0),
            device_count: 1,
            built_in_count: 1,
            device_hash: std::collections::hash_map::RandomState::new(),
            trace: ArrayQueue::new(1),
            wake: std::sync::Arc::new(|| {}),
        };
        shared.gate.observe(false);
        let mut pending = Delivery::default();
        for time_us in [10000, 20000] {
            shared
                .queue
                .push(TimedSample::new(
                    Sample {
                        device: 1,
                        time_us,
                        surface,
                        ..Default::default()
                    },
                    time_us,
                ))
                .unwrap();
            shared.source_us.store(time_us, Ordering::Release);
            shared.fail(5);
            assert_eq!(take_fault(&shared, &mut pending, time_us + 1000).unwrap().len, 255);
            assert_eq!(pending.pending.take().unwrap().sample.time_us, time_us);
            assert!(take_fault(&shared, &mut pending, time_us + 2000).is_none());
        }
        // An old callback that completes across entry cannot smuggle its zero
        // through the overflow recovery path as a current-epoch lift.
        shared.gate.observe(true);
        let old = shared.gate.begin();
        shared.gate.boundary();
        shared.gate.finish(false);
        shared.source_token.store(old.token(), Ordering::Release);
        shared.fail(5);
        assert!(take_fault(&shared, &mut pending, 39000).is_some());
        assert!(pending.pending.is_none());
        shared.fail(3);
        assert_eq!(take_fault(&shared, &mut pending, 40000).unwrap().len, 255);
        assert!(pending.pending.is_none(), "a malformed empty prefix is not a full lift");
    }
}
