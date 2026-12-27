//! Precision Touchpad contact frames, independent of the Windows HID parser.
//!
//! A frame may arrive as one parallel report or as a hybrid sequence whose first
//! report carries the contact count and whose later reports carry count 0.
//! Coordinates are mapped into the himetric surface used by `TouchpadSample`.

use oink_foundation::contacts::{Contact, MAX_CONTACTS, Sample, Surface};

/// One axis of a digitizer, in the units reported by the HID descriptor.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Axis {
    pub logical_min: i32,
    pub logical_max: i32,
    pub physical_min: i32,
    pub physical_max: i32,
    /// HID unit nibble encoding. Inch is English Linear with length 1 (`0x13`).
    pub units: u32,
    pub units_exp: i32,
}

/// One finger slot decoded from a single HID report.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Finger {
    pub id: u32,
    pub tip: bool,
    /// False when the device reports Confidence and that bit is clear.
    pub confidence: bool,
    pub x: i32,
    pub y: i32,
}

/// Contacts contained in one input report. `contact_count` is absent only when
/// the report has no Contact Count usage.
#[derive(Clone, Copy, Debug, Default)]
pub struct Report {
    pub contact_count: Option<u32>,
    pub scan_time: Option<u32>,
    pub len: u8,
    pub fingers: [Finger; MAX_CONTACTS],
}

impl Report {
    pub fn fingers(&self) -> &[Finger] {
        &self.fingers[..usize::from(self.len).min(MAX_CONTACTS)]
    }
}

/// Assembles hybrid and parallel reports into complete samples.
#[derive(Debug)]
pub struct Assembler {
    device: u32,
    surface: Surface,
    expected: u8,
    scan: Option<u32>,
    open: bool,
    touching: bool,
    slots: [Option<Contact>; MAX_CONTACTS],
    len: u8,
    observed: u8,
}

impl Assembler {
    pub fn new(device: u32, surface: Surface) -> Self {
        Self {
            device,
            surface,
            expected: 0,
            scan: None,
            open: false,
            touching: false,
            slots: [None; MAX_CONTACTS],
            len: 0,
            observed: 0,
        }
    }

    pub fn surface(&self) -> Surface {
        self.surface
    }

    /// True while any finger is down or a hybrid frame is mid-assembly.
    pub fn touching(&self) -> bool {
        self.touching || self.open
    }

    /// Feed one decoded report. Returns a sample when a frame is complete, or
    /// when every finger has lifted.
    pub fn push(&mut self, report: &Report, time_us: u64) -> Option<Sample> {
        if !self.surface.valid() || self.device == 0 {
            return None;
        }
        let count = report.contact_count.unwrap_or(0);
        if count > 0 {
            if self.open && self.len > 0 && self.len < self.expected {
                // A new frame started before the previous hybrid sequence finished.
                self.clear_frame();
            }
            self.open = true;
            self.expected = count.min(MAX_CONTACTS as u32) as u8;
            self.scan = report.scan_time;
            self.slots = [None; MAX_CONTACTS];
            self.len = 0;
            self.observed = 0;
        } else if !self.open {
            if self.touching && report.fingers().iter().all(|f| !f.tip) {
                self.touching = false;
                return Some(self.sample(time_us, &[]));
            }
            return None;
        } else if report.scan_time.is_some() && self.scan.is_some() && report.scan_time != self.scan {
            self.clear_frame();
            return None;
        }
        for finger in report.fingers() {
            self.observed = self.observed.saturating_add(1);
            if !finger.tip || !finger.confidence {
                continue;
            }
            let Some(contact) = map_contact(*finger, self.surface) else {
                continue;
            };
            if self.slots.iter().flatten().any(|c| c.id == contact.id) {
                continue;
            }
            if usize::from(self.len) >= MAX_CONTACTS {
                self.clear_frame();
                return None;
            }
            self.slots[usize::from(self.len)] = Some(contact);
            self.len += 1;
        }
        if self.open && self.observed >= self.expected {
            let mut contacts = [Contact::default(); MAX_CONTACTS];
            let mut n = 0usize;
            for slot in self.slots.iter().flatten() {
                contacts[n] = *slot;
                n += 1;
            }
            self.clear_frame();
            self.touching = n > 0;
            return Some(self.sample(time_us, &contacts[..n]));
        }
        if self.open && self.expected == 0 {
            self.clear_frame();
        }
        None
    }

    fn clear_frame(&mut self) {
        self.open = false;
        self.expected = 0;
        self.scan = None;
        self.slots = [None; MAX_CONTACTS];
        self.len = 0;
        self.observed = 0;
    }

    fn sample(&self, time_us: u64, contacts: &[Contact]) -> Sample {
        let mut sample = Sample {
            device: self.device,
            time_us,
            surface: self.surface,
            len: contacts.len() as u8,
            contacts: [Contact::default(); MAX_CONTACTS],
        };
        sample.contacts[..contacts.len()].copy_from_slice(contacts);
        sample
    }
}

/// Surface size in himetric units (0.01 mm), matching the Mac contact wire.
pub fn surface_from_axes(x: Axis, y: Axis) -> Option<Surface> {
    let width = axis_himetric(x)?;
    let height = axis_himetric(y)?;
    let surface = Surface { width, height };
    surface.valid().then_some(surface)
}

/// Map a logical coordinate onto the himetric surface.
pub fn map_axis(logical: i32, axis: Axis, extent: u32) -> Option<i32> {
    if axis.logical_max <= axis.logical_min || extent == 0 {
        return None;
    }
    let logical = logical.clamp(axis.logical_min, axis.logical_max);
    let span = i64::from(axis.logical_max) - i64::from(axis.logical_min);
    let num = i64::from(logical) - i64::from(axis.logical_min);
    let mapped = (num * i64::from(extent) + span / 2) / span;
    Some(mapped.clamp(0, i64::from(extent)) as i32)
}

fn map_contact(finger: Finger, surface: Surface) -> Option<Contact> {
    // PTP contact identifiers may be 0. The wire rejects id 0, so shift by one.
    let id = finger.id.checked_add(1)?;
    Some(Contact {
        id,
        x: finger.x.clamp(0, surface.width as i32),
        y: finger.y.clamp(0, surface.height as i32),
    })
}

fn axis_himetric(axis: Axis) -> Option<u32> {
    if axis.physical_max > axis.physical_min {
        let span = f64::from(axis.physical_max - axis.physical_min) * 10f64.powi(axis.units_exp);
        let himetric = match unit_himetric(axis.units) {
            Some(per_unit) => span * per_unit,
            None => return logical_extent(axis),
        };
        let rounded = himetric.round();
        if rounded.is_finite() && (1_000.0..=100_000.0).contains(&rounded) {
            return Some(rounded as u32);
        }
    }
    logical_extent(axis)
}

fn logical_extent(axis: Axis) -> Option<u32> {
    let span = axis.logical_max.checked_sub(axis.logical_min)?;
    let span = u32::try_from(span).ok()?;
    (1_000..=100_000).contains(&span).then_some(span)
}

/// Himetric units per one physical unit after the HID exponent is applied.
fn unit_himetric(units: u32) -> Option<f64> {
    let system = units & 0x0f;
    let length = (units >> 4) & 0x0f;
    match (system, length) {
        // English Linear, inch.
        (3, 1) => Some(2540.0),
        // SI Linear, centimetre.
        (1, 1) => Some(1000.0),
        _ => None,
    }
}

/// Stable non-zero device id derived from a Raw Input device handle.
pub fn device_id(handle: isize) -> u32 {
    let mixed = (handle as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let id = (mixed ^ (mixed >> 32)) as u32;
    if id == 0 { 1 } else { id }
}

/// Tracks remote-entry idle attestation for Precision Touchpad sources so the
/// router's `AwaitLift` gate does not drop the entire first gesture after
/// entering Remote with an idle touchpad.
#[derive(Debug, Default)]
pub struct EntryAttestation {
    remote_active: bool,
    seed_lift: bool,
}

impl EntryAttestation {
    pub fn on_mode_change(&mut self, remote: bool, any_touching: bool) {
        self.remote_active = remote;
        self.seed_lift = remote && !any_touching;
    }

    pub fn sync_remote(&mut self, remote: bool, any_touching: bool) {
        if self.remote_active != remote {
            self.on_mode_change(remote, any_touching);
        }
    }

    /// Returns a synthetic empty lift attestation to emit immediately before
    /// `sample` when entering Remote while idle and receiving the first touch.
    pub fn attest_before(&mut self, sample: Sample) -> Option<Sample> {
        if !self.remote_active || !self.seed_lift {
            return None;
        }
        self.seed_lift = false;
        (sample.len > 0).then_some(Sample {
            len: 0,
            contacts: [Contact::default(); MAX_CONTACTS],
            ..sample
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn axis_inch(physical_max: i32) -> Axis {
        Axis {
            logical_min: 0,
            logical_max: 4095,
            physical_min: 0,
            physical_max,
            units: 0x13,
            units_exp: -2,
        }
    }

    fn finger(id: u32, x: i32, y: i32) -> Finger {
        Finger {
            id,
            tip: true,
            confidence: true,
            x,
            y,
        }
    }

    fn report(count: u32, scan: u32, fingers: &[Finger]) -> Report {
        let mut report = Report {
            contact_count: Some(count),
            scan_time: Some(scan),
            len: fingers.len() as u8,
            fingers: [Finger::default(); MAX_CONTACTS],
        };
        report.fingers[..fingers.len()].copy_from_slice(fingers);
        report
    }

    #[test]
    fn sample_descriptor_surface_matches_himetric_inches() {
        let surface = surface_from_axes(axis_inch(400), axis_inch(275)).unwrap();
        // 4.00 in × 2.75 in, one inch = 2540 himetric.
        assert_eq!(surface.width, 10_160);
        assert_eq!(surface.height, 6_985);
    }

    #[test]
    fn hybrid_reports_emit_one_sample_after_the_last_contact() {
        let surface = Surface {
            width: 10_160,
            height: 6_985,
        };
        let mut assembler = Assembler::new(7, surface);
        assert!(assembler.push(&report(2, 10, &[finger(0, 100, 200)]), 1_000).is_none());
        let sample = assembler.push(&report(0, 10, &[finger(1, 300, 400)]), 1_100).unwrap();
        assert!(sample.valid());
        assert_eq!(sample.len, 2);
        assert_eq!(sample.contacts[0].id, 1);
        assert_eq!(sample.contacts[1].id, 2);
        assert_eq!((sample.contacts[0].x, sample.contacts[0].y), (100, 200));
    }

    #[test]
    fn parallel_report_emits_immediately_and_lift_clears_contacts() {
        let surface = Surface {
            width: 10_160,
            height: 6_985,
        };
        let mut assembler = Assembler::new(3, surface);
        let sample = assembler
            .push(&report(2, 1, &[finger(4, 10, 20), finger(5, 30, 40)]), 50)
            .unwrap();
        assert_eq!(sample.len, 2);
        let lifted = assembler.push(&report(0, 2, &[]), 60).unwrap();
        assert_eq!(lifted.len, 0);
        assert!(lifted.valid());
    }

    #[test]
    fn palm_contacts_without_confidence_are_omitted() {
        let surface = Surface {
            width: 10_160,
            height: 6_985,
        };
        let mut assembler = Assembler::new(3, surface);
        let mut palm = finger(1, 10, 20);
        palm.confidence = false;
        let sample = assembler.push(&report(2, 1, &[finger(0, 50, 60), palm]), 1).unwrap();
        assert_eq!(sample.len, 1);
        assert_eq!(sample.contacts[0].id, 1);
    }

    #[test]
    fn logical_coordinates_scale_onto_the_surface() {
        let axis = axis_inch(400);
        assert_eq!(map_axis(0, axis, 10_160), Some(0));
        assert_eq!(map_axis(4095, axis, 10_160), Some(10_160));
        assert_eq!(map_axis(2048, axis, 10_160), Some(5_081));
    }

    #[test]
    fn assembler_touching_and_entry_attestation_arm_idle_entry_only() {
        let surface = Surface {
            width: 10_160,
            height: 6_985,
        };
        let mut assembler = Assembler::new(3, surface);
        assert!(!assembler.touching());
        let mut att = EntryAttestation::default();

        // Entering Remote while idle arms one synthetic lift before the first fresh touch.
        att.on_mode_change(true, assembler.touching());
        let first = assembler
            .push(&report(2, 1, &[finger(0, 100, 200), finger(1, 300, 400)]), 5_000)
            .unwrap();
        assert!(assembler.touching());
        let lift = att.attest_before(first).expect("idle entry attests lift");
        assert_eq!(lift.len, 0);
        assert_eq!(lift.device, first.device);
        assert_eq!(lift.time_us, first.time_us);
        assert_eq!(lift.surface, first.surface);
        assert!(att.attest_before(first).is_none(), "attestation fires at most once");

        // Entering Remote while already touching must NOT attest idle.
        att.on_mode_change(false, assembler.touching());
        att.on_mode_change(true, assembler.touching());
        assert!(att.attest_before(first).is_none());

        // Lifting clears touching(); subsequent Remote entry attests idle again.
        let lifted = assembler.push(&report(0, 2, &[]), 10_000).unwrap();
        assert_eq!(lifted.len, 0);
        assert!(!assembler.touching());
        att.on_mode_change(true, assembler.touching());
        assert!(att.attest_before(first).is_some());
    }
}
