//! Decode Precision Touchpad HID reports with the preparsed data from Raw Input.
//!
//! Contact Count and Scan Time sit on the top-level collection. Finger data lives
//! in link collections, so each finger usage is read with its collection index.
//! Tip Switch and Confidence are buttons.

use windows::Win32::Devices::HumanInterfaceDevice::{
    HIDP_BUTTON_CAPS, HIDP_CAPS, HIDP_STATUS_SUCCESS, HIDP_VALUE_CAPS, HidP_GetButtonCaps, HidP_GetCaps,
    HidP_GetUsageValue, HidP_GetUsages, HidP_GetValueCaps, HidP_Input, HidP_MaxUsageListLength, PHIDP_PREPARSED_DATA,
};

use crate::ptp::{Axis, Finger, Report, map_axis, surface_from_axes};
use oink_foundation::contacts::{MAX_CONTACTS, Surface};

const PAGE_GENERIC: u16 = 0x01;
const PAGE_DIGITIZER: u16 = 0x0D;
const USAGE_X: u16 = 0x30;
const USAGE_Y: u16 = 0x31;
const USAGE_TIP: u16 = 0x42;
const USAGE_CONFIDENCE: u16 = 0x47;
const USAGE_CONTACT_ID: u16 = 0x51;
const USAGE_SCAN_TIME: u16 = 0x56;
const USAGE_CONTACT_COUNT: u16 = 0x54;

#[derive(Clone, Copy, Debug)]
struct FingerCaps {
    collection: u16,
    x: Axis,
    y: Axis,
    confidence: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct Layout {
    fingers: Vec<FingerCaps>,
    pub surface: Surface,
}

impl Layout {
    pub(crate) fn discover(preparsed: PHIDP_PREPARSED_DATA) -> Option<Self> {
        // SAFETY: `preparsed` comes from GetRawInputDeviceInfo and stays alive
        // for the duration of this call. Caps buffers are sized from HidP_GetCaps.
        unsafe {
            let mut caps = HIDP_CAPS::default();
            if HidP_GetCaps(preparsed, &mut caps) != HIDP_STATUS_SUCCESS {
                return None;
            }
            let mut values = vec![HIDP_VALUE_CAPS::default(); caps.NumberInputValueCaps as usize];
            let mut value_len = caps.NumberInputValueCaps;
            if value_len == 0
                || HidP_GetValueCaps(HidP_Input, values.as_mut_ptr(), &mut value_len, preparsed) != HIDP_STATUS_SUCCESS
            {
                return None;
            }
            values.truncate(value_len as usize);
            let mut buttons = vec![HIDP_BUTTON_CAPS::default(); caps.NumberInputButtonCaps as usize];
            let mut button_len = caps.NumberInputButtonCaps;
            if button_len > 0
                && HidP_GetButtonCaps(HidP_Input, buttons.as_mut_ptr(), &mut button_len, preparsed)
                    != HIDP_STATUS_SUCCESS
            {
                return None;
            }
            buttons.truncate(button_len as usize);

            let mut fingers = Vec::new();
            for value in &values {
                if value.UsagePage != PAGE_DIGITIZER || usage_of_value(value) != Some(USAGE_CONTACT_ID) {
                    continue;
                }
                let collection = value.LinkCollection;
                let Some(x) = axis_caps(&values, collection, PAGE_GENERIC, USAGE_X) else {
                    continue;
                };
                let Some(y) = axis_caps(&values, collection, PAGE_GENERIC, USAGE_Y) else {
                    continue;
                };
                let confidence = buttons.iter().any(|b| {
                    b.LinkCollection == collection
                        && b.UsagePage == PAGE_DIGITIZER
                        && usage_of_button(b) == Some(USAGE_CONFIDENCE)
                });
                if fingers.iter().any(|f: &FingerCaps| f.collection == collection) {
                    continue;
                }
                fingers.push(FingerCaps {
                    collection,
                    x,
                    y,
                    confidence,
                });
                if fingers.len() == MAX_CONTACTS {
                    break;
                }
            }
            let first = fingers.first()?;
            let surface = surface_from_axes(first.x, first.y)?;
            Some(Self { fingers, surface })
        }
    }

    pub(crate) fn decode(&self, preparsed: PHIDP_PREPARSED_DATA, report: &mut [u8]) -> Option<Report> {
        // SAFETY: preparsed data and the report slice are valid for this HID read.
        unsafe {
            let mut decoded = Report {
                contact_count: usage_value(preparsed, report, PAGE_DIGITIZER, None, USAGE_CONTACT_COUNT),
                scan_time: usage_value(preparsed, report, PAGE_DIGITIZER, None, USAGE_SCAN_TIME),
                ..Report::default()
            };
            for finger in &self.fingers {
                let Some(id) = usage_value(
                    preparsed,
                    report,
                    PAGE_DIGITIZER,
                    Some(finger.collection),
                    USAGE_CONTACT_ID,
                ) else {
                    continue;
                };
                let Some(x_logical) = usage_value(preparsed, report, PAGE_GENERIC, Some(finger.collection), USAGE_X)
                else {
                    continue;
                };
                let Some(y_logical) = usage_value(preparsed, report, PAGE_GENERIC, Some(finger.collection), USAGE_Y)
                else {
                    continue;
                };
                let tip = button_on(preparsed, report, finger.collection, USAGE_TIP);
                let confidence = if finger.confidence {
                    button_on(preparsed, report, finger.collection, USAGE_CONFIDENCE)
                } else {
                    true
                };
                let Some(x) = map_axis(x_logical as i32, finger.x, self.surface.width) else {
                    continue;
                };
                let Some(y) = map_axis(y_logical as i32, finger.y, self.surface.height) else {
                    continue;
                };
                if usize::from(decoded.len) >= MAX_CONTACTS {
                    break;
                }
                decoded.fingers[usize::from(decoded.len)] = Finger {
                    id,
                    tip,
                    confidence,
                    x,
                    y,
                };
                decoded.len += 1;
            }
            Some(decoded)
        }
    }
}

fn axis_caps(values: &[HIDP_VALUE_CAPS], collection: u16, page: u16, usage: u16) -> Option<Axis> {
    let caps = values
        .iter()
        .find(|v| v.LinkCollection == collection && v.UsagePage == page && usage_of_value(v) == Some(usage))?;
    Some(Axis {
        logical_min: caps.LogicalMin,
        logical_max: caps.LogicalMax,
        physical_min: caps.PhysicalMin,
        physical_max: caps.PhysicalMax,
        units: caps.Units,
        units_exp: unit_exponent(caps.UnitsExp as u32),
    })
}

/// HID 1.11 Unit Exponent is a 4-bit two's-complement nibble (0x8..=0xF map to -8..=-1).
fn unit_exponent(raw: u32) -> i32 {
    let nibble = (raw & 0x0f) as i32;
    if nibble >= 8 { nibble - 16 } else { nibble }
}

fn usage_of_value(caps: &HIDP_VALUE_CAPS) -> Option<u16> {
    // SAFETY: the union arm is selected by the IsRange flag filled by HidP_GetValueCaps.
    unsafe {
        if caps.IsRange {
            let range = caps.Anonymous.Range;
            (range.UsageMin == range.UsageMax).then_some(range.UsageMin)
        } else {
            Some(caps.Anonymous.NotRange.Usage)
        }
    }
}

fn usage_of_button(caps: &HIDP_BUTTON_CAPS) -> Option<u16> {
    // SAFETY: the union arm is selected by the IsRange flag filled by HidP_GetButtonCaps.
    unsafe {
        if caps.IsRange {
            let range = caps.Anonymous.Range;
            (range.UsageMin == range.UsageMax).then_some(range.UsageMin)
        } else {
            Some(caps.Anonymous.NotRange.Usage)
        }
    }
}

unsafe fn usage_value(
    preparsed: PHIDP_PREPARSED_DATA,
    report: &[u8],
    page: u16,
    collection: Option<u16>,
    usage: u16,
) -> Option<u32> {
    let mut value = 0u32;
    // SAFETY: caller guarantees preparsed data and the report buffer belong to this HID read.
    let status = unsafe { HidP_GetUsageValue(HidP_Input, page, collection, usage, &mut value, preparsed, report) };
    (status == HIDP_STATUS_SUCCESS).then_some(value)
}

unsafe fn button_on(preparsed: PHIDP_PREPARSED_DATA, report: &mut [u8], collection: u16, usage: u16) -> bool {
    // SAFETY: caller guarantees preparsed data belongs to this HID device.
    let max = unsafe { HidP_MaxUsageListLength(HidP_Input, Some(PAGE_DIGITIZER), preparsed) };
    if max == 0 {
        return false;
    }
    let mut usages = [0u16; 16];
    let mut len = max.min(usages.len() as u32);
    // SAFETY: caller guarantees preparsed data and the mutable report buffer belong to this HID read.
    let status = unsafe {
        HidP_GetUsages(
            HidP_Input,
            PAGE_DIGITIZER,
            Some(collection),
            usages.as_mut_ptr(),
            &mut len,
            preparsed,
            report,
        )
    };
    status == HIDP_STATUS_SUCCESS && usages[..len as usize].contains(&usage)
}

#[cfg(test)]
mod tests {
    use super::unit_exponent;
    use crate::ptp::{Axis, surface_from_axes};

    #[test]
    fn hid_unit_exponent_nibble_is_signed() {
        assert_eq!(unit_exponent(0x00), 0);
        assert_eq!(unit_exponent(0x07), 7);
        assert_eq!(unit_exponent(0x08), -8);
        assert_eq!(unit_exponent(0x0d), -3);
        assert_eq!(unit_exponent(0x0e), -2);
        assert_eq!(unit_exponent(0x0f), -1);
    }

    #[test]
    fn real_touchpad_descriptor_decodes_to_physical_himetric() {
        let x = Axis {
            logical_min: 0,
            logical_max: 3282,
            physical_min: 0,
            physical_max: 547,
            units: 0x13,
            units_exp: unit_exponent(14),
        };
        let y = Axis {
            logical_min: 0,
            logical_max: 2124,
            physical_min: 0,
            physical_max: 354,
            units: 0x13,
            units_exp: unit_exponent(14),
        };
        let surface = surface_from_axes(x, y).unwrap();
        assert_eq!(surface.width, 13_894);
        assert_eq!(surface.height, 8_992);
    }
}
