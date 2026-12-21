//! Convert Windows Precision Touchpad contact frames into the scroll and gesture
//! events a Mac receiver can inject. macOS has no contact injector, and a Mac
//! source already sends recognized gestures, so this path is only for Windows origins.

use oink_foundation::contacts::{Contact, Frame, MAX_CONTACTS, Phase};
use oink_foundation::input::{Gesture, GesturePhase, ScrollPhase, SwipeAxis};

/// Himetric units to pixels. One millimetre is 100 himetric and about 12 px.
const PX_PER_HIMETRIC: f64 = 0.12;
/// Centroid travel that commits a two-finger gesture, in himetric units.
const START_MOVE: f64 = 140.0;
const PINCH_RATIO: f64 = 0.045;
const ROTATE_DEG: f64 = 10.0;
/// Fraction of the pad used as one Dock swipe progress unit.
const SWIPE_SPAN: f64 = 0.32;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    Scroll { dx: f64, dy: f64, phase: ScrollPhase },
    Gesture(Gesture),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Mode {
    #[default]
    Idle,
    Pending,
    Scroll,
    Magnify,
    Rotate,
    Swipe,
}

#[derive(Debug, Default)]
pub struct Session {
    device: u32,
    slots: [Option<Contact>; MAX_CONTACTS],
    mode: Mode,
    start: [Option<Contact>; MAX_CONTACTS],
    last_centroid: (f64, f64),
    last_span: f64,
    last_angle: f64,
    progress: f64,
    axis: Option<SwipeAxis>,
    last_us: u64,
    scroll_open: bool,
    gesture_open: bool,
}

impl Session {
    pub fn active(&self) -> bool {
        self.mode != Mode::Idle || self.scroll_open || self.gesture_open
    }

    pub fn apply(&mut self, frame: &Frame, out: &mut Vec<Action>) {
        if frame.phase == Phase::Cancel {
            self.finish(true, frame.time_us, out);
            return;
        }
        if frame.phase == Phase::Begin {
            self.slots = [None; MAX_CONTACTS];
            self.device = frame.device;
        } else if self.device != 0 && frame.device != self.device {
            self.finish(true, frame.time_us, out);
            return;
        }
        for change in frame.changes() {
            match change.phase {
                Phase::Begin | Phase::Move => self.put(change.contact),
                Phase::End | Phase::Cancel => self.remove(change.contact.id),
            }
        }
        let points = self.points();
        if points.is_empty() || frame.phase.ends() {
            self.finish(frame.phase == Phase::Cancel, frame.time_us, out);
            return;
        }
        self.step(&points, frame, out);
    }

    pub fn cancel(&mut self, time_us: u64, out: &mut Vec<Action>) {
        self.finish(true, time_us, out);
    }

    fn step(&mut self, points: &[Contact], frame: &Frame, out: &mut Vec<Action>) {
        let centroid = centroid(points);
        let span = span(points);
        let angle = angle(points);
        if self.mode == Mode::Idle {
            self.mode = Mode::Pending;
            self.start = self.slots;
            self.last_centroid = centroid;
            self.last_span = span;
            self.last_angle = angle;
            self.last_us = frame.time_us;
            self.progress = 0.0;
            self.axis = None;
            return;
        }
        if self.mode == Mode::Pending {
            self.classify(points, centroid, span, angle, frame, out);
            return;
        }
        match self.mode {
            Mode::Scroll if points.len() == 2 => {
                let dx = (centroid.0 - self.last_centroid.0) * PX_PER_HIMETRIC;
                let dy = -(centroid.1 - self.last_centroid.1) * PX_PER_HIMETRIC;
                if dx != 0.0 || dy != 0.0 {
                    out.push(Action::Scroll {
                        dx,
                        dy,
                        phase: ScrollPhase::Changed,
                    });
                }
            }
            Mode::Magnify if points.len() == 2 && self.last_span > 1.0 => {
                let amount = span / self.last_span - 1.0;
                if amount.abs() > 0.0005 {
                    out.push(Action::Gesture(Gesture::Magnify {
                        phase: GesturePhase::Changed,
                        amount,
                    }));
                }
            }
            Mode::Rotate if points.len() == 2 => {
                let degrees = wrap_deg(angle - self.last_angle);
                if degrees.abs() > 0.05 {
                    out.push(Action::Gesture(Gesture::Rotate {
                        phase: GesturePhase::Changed,
                        degrees,
                    }));
                }
            }
            Mode::Swipe if points.len() >= 3 => {
                let axis = self.axis.unwrap_or(SwipeAxis::Horizontal);
                let progress = swipe_progress(axis, self.start_centroid(), centroid, frame);
                self.progress = progress;
                out.push(Action::Gesture(Gesture::DockSwipe {
                    axis,
                    phase: GesturePhase::Changed,
                    progress,
                    velocity: 0.0,
                }));
            }
            _ => {
                self.finish(false, frame.time_us, out);
                self.mode = Mode::Pending;
                self.start = self.slots;
            }
        }
        self.last_centroid = centroid;
        self.last_span = span;
        self.last_angle = angle;
        self.last_us = frame.time_us;
    }

    fn classify(
        &mut self,
        points: &[Contact],
        centroid: (f64, f64),
        span: f64,
        angle: f64,
        frame: &Frame,
        out: &mut Vec<Action>,
    ) {
        let start = centroid_of(&self.start);
        let moved = (centroid.0 - start.0).hypot(centroid.1 - start.1);
        let start_span = span_of(&self.start).max(1.0);
        let pinch = (span / start_span - 1.0).abs();
        let turned = wrap_deg(angle - angle_of(&self.start)).abs();
        if points.len() >= 3 {
            if moved < START_MOVE {
                return;
            }
            let axis = if (centroid.0 - start.0).abs() >= (centroid.1 - start.1).abs() {
                SwipeAxis::Horizontal
            } else {
                SwipeAxis::Vertical
            };
            self.mode = Mode::Swipe;
            self.axis = Some(axis);
            self.gesture_open = true;
            self.progress = swipe_progress(axis, start, centroid, frame);
            out.push(Action::Gesture(Gesture::DockSwipe {
                axis,
                phase: GesturePhase::Began,
                progress: self.progress,
                velocity: 0.0,
            }));
        } else if points.len() == 2 && pinch >= PINCH_RATIO && pinch * start_span >= moved {
            self.mode = Mode::Magnify;
            self.gesture_open = true;
            out.push(Action::Gesture(Gesture::Magnify {
                phase: GesturePhase::Began,
                amount: span / start_span - 1.0,
            }));
        } else if points.len() == 2 && turned >= ROTATE_DEG && moved < START_MOVE {
            self.mode = Mode::Rotate;
            self.gesture_open = true;
            out.push(Action::Gesture(Gesture::Rotate {
                phase: GesturePhase::Began,
                degrees: wrap_deg(angle - angle_of(&self.start)),
            }));
        } else if points.len() == 2 && moved >= START_MOVE {
            self.mode = Mode::Scroll;
            self.scroll_open = true;
            out.push(Action::Scroll {
                dx: (centroid.0 - start.0) * PX_PER_HIMETRIC,
                dy: -(centroid.1 - start.1) * PX_PER_HIMETRIC,
                phase: ScrollPhase::Began,
            });
        } else {
            return;
        }
        self.last_centroid = centroid;
        self.last_span = span;
        self.last_angle = angle;
        self.last_us = frame.time_us;
    }

    fn finish(&mut self, cancel: bool, time_us: u64, out: &mut Vec<Action>) {
        if self.scroll_open {
            out.push(Action::Scroll {
                dx: 0.0,
                dy: 0.0,
                phase: if cancel {
                    ScrollPhase::Cancelled
                } else {
                    ScrollPhase::Ended
                },
            });
        }
        if self.gesture_open {
            let phase = if cancel {
                GesturePhase::Cancelled
            } else {
                GesturePhase::Ended
            };
            let dt = time_us.saturating_sub(self.last_us).max(1) as f64 / 1_000_000.0;
            let gesture = match self.mode {
                Mode::Magnify => Gesture::Magnify { phase, amount: 0.0 },
                Mode::Rotate => Gesture::Rotate { phase, degrees: 0.0 },
                _ => Gesture::DockSwipe {
                    axis: self.axis.unwrap_or(SwipeAxis::Horizontal),
                    phase,
                    progress: self.progress,
                    velocity: if cancel { 0.0 } else { self.progress / dt.max(0.016) },
                },
            };
            out.push(Action::Gesture(gesture));
        }
        *self = Self::default();
    }

    fn put(&mut self, contact: Contact) {
        if let Some(slot) = self.slots.iter_mut().flatten().find(|c| c.id == contact.id) {
            *slot = contact;
            return;
        }
        if let Some(slot) = self.slots.iter_mut().find(|s| s.is_none()) {
            *slot = Some(contact);
        }
    }

    fn remove(&mut self, id: u32) {
        for slot in &mut self.slots {
            if slot.is_some_and(|c| c.id == id) {
                *slot = None;
            }
        }
    }

    fn points(&self) -> Vec<Contact> {
        self.slots.iter().flatten().copied().collect()
    }

    fn start_centroid(&self) -> (f64, f64) {
        centroid_of(&self.start)
    }
}

fn centroid(points: &[Contact]) -> (f64, f64) {
    let n = points.len().max(1) as f64;
    let x = points.iter().map(|p| f64::from(p.x)).sum::<f64>() / n;
    let y = points.iter().map(|p| f64::from(p.y)).sum::<f64>() / n;
    (x, y)
}

fn centroid_of(slots: &[Option<Contact>; MAX_CONTACTS]) -> (f64, f64) {
    let points: Vec<_> = slots.iter().flatten().copied().collect();
    centroid(&points)
}

fn span(points: &[Contact]) -> f64 {
    if points.len() < 2 {
        return 0.0;
    }
    let (a, b) = (points[0], points[1]);
    (f64::from(a.x) - f64::from(b.x)).hypot(f64::from(a.y) - f64::from(b.y))
}

fn span_of(slots: &[Option<Contact>; MAX_CONTACTS]) -> f64 {
    let points: Vec<_> = slots.iter().flatten().copied().collect();
    span(&points)
}

fn angle(points: &[Contact]) -> f64 {
    if points.len() < 2 {
        return 0.0;
    }
    let dx = f64::from(points[1].x) - f64::from(points[0].x);
    let dy = f64::from(points[1].y) - f64::from(points[0].y);
    // Surface Y grows downward; negate so a positive delta is counter-clockwise.
    (-dy).atan2(dx).to_degrees()
}

fn angle_of(slots: &[Option<Contact>; MAX_CONTACTS]) -> f64 {
    let points: Vec<_> = slots.iter().flatten().copied().collect();
    angle(&points)
}

fn wrap_deg(delta: f64) -> f64 {
    let mut delta = delta;
    while delta > 180.0 {
        delta -= 360.0;
    }
    while delta < -180.0 {
        delta += 360.0;
    }
    delta
}

fn swipe_progress(axis: SwipeAxis, start: (f64, f64), now: (f64, f64), frame: &Frame) -> f64 {
    let width = f64::from(frame.surface.width.max(1));
    let height = f64::from(frame.surface.height.max(1));
    match axis {
        // Positive progress means fingers moved left, matching the Mac wire.
        SwipeAxis::Horizontal => (start.0 - now.0) / (width * SWIPE_SPAN),
        // Negative progress means fingers moved up.
        SwipeAxis::Vertical => (now.1 - start.1) / (height * SWIPE_SPAN),
        SwipeAxis::Pinch => 0.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oink_foundation::contacts::{Frame, Surface};

    fn frame(phase_sample: &[(u32, i32, i32)], time_us: u64, begin: bool) -> Frame {
        let mut sample = oink_foundation::contacts::Sample {
            device: 1,
            time_us,
            surface: Surface {
                width: 10_160,
                height: 6_985,
            },
            len: phase_sample.len() as u8,
            contacts: [Contact::default(); MAX_CONTACTS],
        };
        for (i, (id, x, y)) in phase_sample.iter().enumerate() {
            sample.contacts[i] = Contact { id: *id, x: *x, y: *y };
        }
        if begin {
            Frame::between(None, &sample)
        } else {
            Frame::between(Some(&sample), &sample)
        }
    }

    fn moved(prev: &[(u32, i32, i32)], next: &[(u32, i32, i32)], time_us: u64) -> Frame {
        let surface = Surface {
            width: 10_160,
            height: 6_985,
        };
        let sample = |points: &[(u32, i32, i32)], time_us: u64| {
            let mut sample = oink_foundation::contacts::Sample {
                device: 1,
                time_us,
                surface,
                len: points.len() as u8,
                contacts: [Contact::default(); MAX_CONTACTS],
            };
            for (i, (id, x, y)) in points.iter().enumerate() {
                sample.contacts[i] = Contact { id: *id, x: *x, y: *y };
            }
            sample
        };
        Frame::between(Some(&sample(prev, time_us - 8_000)), &sample(next, time_us))
    }

    #[test]
    fn two_finger_pan_becomes_phased_scroll() {
        let mut session = Session::default();
        let mut out = Vec::new();
        session.apply(&frame(&[(1, 1000, 2000), (2, 1800, 2000)], 0, true), &mut out);
        session.apply(
            &moved(
                &[(1, 1000, 2000), (2, 1800, 2000)],
                &[(1, 1000, 2400), (2, 1800, 2400)],
                8_000,
            ),
            &mut out,
        );
        assert!(matches!(
            out.first(),
            Some(Action::Scroll {
                phase: ScrollPhase::Began,
                dy,
                ..
            }) if *dy < 0.0
        ));
        out.clear();
        session.apply(&moved(&[(1, 1000, 2400), (2, 1800, 2400)], &[], 16_000), &mut out);
        assert!(matches!(
            out.last(),
            Some(Action::Scroll {
                phase: ScrollPhase::Ended,
                ..
            })
        ));
    }

    #[test]
    fn pinch_becomes_magnify() {
        let mut session = Session::default();
        let mut out = Vec::new();
        session.apply(&frame(&[(1, 2000, 2000), (2, 3000, 2000)], 0, true), &mut out);
        session.apply(
            &moved(
                &[(1, 2000, 2000), (2, 3000, 2000)],
                &[(1, 1700, 2000), (2, 3300, 2000)],
                8_000,
            ),
            &mut out,
        );
        assert!(matches!(
            out.first(),
            Some(Action::Gesture(Gesture::Magnify {
                phase: GesturePhase::Began,
                amount,
            })) if *amount > 0.0
        ));
    }

    #[test]
    fn three_finger_up_swipe_is_negative_vertical_progress() {
        let mut session = Session::default();
        let mut out = Vec::new();
        let start = [(1, 2000, 3000), (2, 2800, 3000), (3, 3600, 3000)];
        let up = [(1, 2000, 2200), (2, 2800, 2200), (3, 3600, 2200)];
        session.apply(&frame(&start, 0, true), &mut out);
        session.apply(&moved(&start, &up, 8_000), &mut out);
        assert!(matches!(
            out.first(),
            Some(Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Vertical,
                phase: GesturePhase::Began,
                progress,
                ..
            })) if *progress < 0.0
        ));
    }
}
