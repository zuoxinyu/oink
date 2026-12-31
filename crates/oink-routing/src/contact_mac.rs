//! Convert Windows Precision Touchpad contact frames into the scroll and gesture
//! events a Mac receiver can inject. macOS has no contact injector, and a Mac
//! source already sends recognized gestures, so this path is only for Windows origins.

use oink_foundation::contacts::{Contact, Frame, MAX_CONTACTS, Phase};
use oink_foundation::input::{Gesture, GesturePhase, ScrollPhase, SwipeAxis};

/// Base himetric units to pixels at slow finger speed.
/// One millimetre is 100 himetric (~14 px at slow precision speed).
const PX_PER_HIMETRIC: f64 = 0.14;
/// Centroid travel that commits a two-finger scroll, in himetric units (~0.55 mm).
const START_MOVE_SCROLL: f64 = 55.0;
/// Fast two-finger travel that commits immediately without waiting for the
/// staggered-landing settle window (~1.5 mm).
const FAST_MOVE_SCROLL: f64 = 150.0;
/// Centroid travel that commits a 3/4-finger Dock swipe, in himetric units (~1.1 mm).
const START_MOVE_SWIPE: f64 = 110.0;
/// Brief settle window for two-finger touches so staggered 3rd/4th fingers can
/// land before scroll commits (24 ms).
const TWO_FINGER_SETTLE_US: u64 = 24_000;
/// Grace window allowing an early two-finger scroll to promote into a 3/4-finger
/// swipe when the 3rd finger lands slightly late.
const SCROLL_PROMOTE_MAX_US: u64 = 140_000;
const SCROLL_PROMOTE_MAX_PX: f64 = 45.0;
/// Two-finger pinch distance/ratio and rotation thresholds (himetric / degrees).
const START_PINCH_DIST: f64 = 100.0;
const PINCH_RATIO: f64 = 0.045;
const START_ROTATE_ARC: f64 = 140.0;
const ROTATE_DEG: f64 = 8.0;
/// Four-finger pinch/spread thresholds for Launchpad / Show Desktop.
const FOUR_PINCH_RATIO: f64 = 0.09;
const FOUR_PINCH_MIN_RADIUS: f64 = 200.0;
const FOUR_PINCH_SPAN: f64 = 0.45;
/// Fraction of the pad used as one Dock swipe progress unit.
const SWIPE_SPAN: f64 = 0.28;
/// Maximum realistic Dock swipe exit velocity (progress units / second).
const MAX_SWIPE_VELOCITY: f64 = 8.0;
/// Apple MultitouchHID asymmetric velocity filter & fluid completion constants.
const DECAY_BASIS_SEC: f64 = 0.008_000_000_38;
const FILTER_AGE_SEC: f64 = 0.4;
const FILTER_RISING_OLD: f64 = 0.800_000_011_9;
const FILTER_FALLING: f64 = 0.850_000_023_8;
const FLUID_INERTIA_SEC: f64 = 0.5;
const FLUID_COMPLETE: f64 = 0.5;
const FLUID_PEAK_KEEP: f64 = 0.800_000_011_9;
/// Pause duration before lift that zeros scroll release velocity.
const PAUSE_ZERO_US: u64 = 75_000;
/// Pause duration before lift that zeros swipe release velocity (Apple uses 100 ms;
/// momentum_alpha already decays continuously across shorter stationary tails).
const SWIPE_PAUSE_ZERO_US: u64 = 120_000;
/// Inertial momentum parameters (120 Hz, smooth macOS-like exponential decay).
const MOMENTUM_STEP_US: u64 = 8_333;
const MOMENTUM_TAU_SEC: f64 = 0.24;
const MOMENTUM_START_PX_PER_SEC: f64 = 180.0;
const MOMENTUM_STOP_PX_PER_SEC: f64 = 25.0;
const MOMENTUM_MAX_PX_PER_SEC: f64 = 6_000.0;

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
    /// Waiting for all remaining fingers to lift after a committed gesture ends.
    AwaitLift,
}

#[derive(Clone, Copy, Debug)]
struct Momentum {
    vx: f64,
    vy: f64,
    last_tick_us: u64,
    next_tick_us: u64,
    started: bool,
}

#[derive(Debug, Default)]
pub struct Session {
    device: u32,
    slots: [Option<Contact>; MAX_CONTACTS],
    mode: Mode,
    start_count: usize,
    start_centroid: (f64, f64),
    start_span: f64,
    start_angle: f64,
    start_radius: f64,
    pending_since_us: u64,
    scroll_started_us: u64,
    scroll_total_px: f64,
    last_centroid: (f64, f64),
    last_span: f64,
    last_angle: f64,
    last_radius: f64,
    last_count: usize,
    last_frame_us: u64,
    last_motion_us: u64,
    scroll_vx: f64,
    scroll_vy: f64,
    progress: f64,
    swipe_peak: f64,
    swipe_vel: f64,
    swipe_pending: f64,
    swipe_start_us: u64,
    axis: Option<SwipeAxis>,
    scroll_open: bool,
    gesture_open: bool,
    momentum: Option<Momentum>,
}

impl Session {
    pub fn active(&self) -> bool {
        self.mode != Mode::Idle || self.scroll_open || self.gesture_open || self.momentum.is_some()
    }

    pub fn next_deadline(&self) -> Option<u64> {
        self.momentum.map(|m| m.next_tick_us)
    }

    pub fn apply(&mut self, frame: &Frame, now_us: u64, out: &mut Vec<Action>) {
        if frame.phase == Phase::Cancel {
            self.finish_all(true, frame.time_us, now_us, out);
            return;
        }
        if frame.phase == Phase::Begin {
            // A fresh multi-finger touch immediately stops any coasting momentum.
            self.stop_momentum(out);
            self.close_active_touch(true, frame.time_us, now_us, out);
            self.slots = [None; MAX_CONTACTS];
            self.device = frame.device;
            self.mode = Mode::Idle;
        } else if self.device != 0 && frame.device != self.device {
            self.finish_all(true, frame.time_us, now_us, out);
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
            let cancel = frame.phase == Phase::Cancel;
            self.close_active_touch(cancel, frame.time_us, now_us, out);
            self.slots = [None; MAX_CONTACTS];
            self.device = 0;
            self.mode = Mode::Idle;
            return;
        }
        self.step(&points, frame, now_us, out);
    }

    pub fn tick(&mut self, now_us: u64, out: &mut Vec<Action>) {
        let Some(mut m) = self.momentum else {
            return;
        };
        if now_us < m.next_tick_us {
            return;
        }
        let dt_us = now_us.saturating_sub(m.last_tick_us).clamp(4_000, 50_000);
        let dt = dt_us as f64 / 1_000_000.0;
        let dx = m.vx * dt;
        let dy = m.vy * dt;
        let decay = (-dt / MOMENTUM_TAU_SEC).exp();
        m.vx *= decay;
        m.vy *= decay;
        m.last_tick_us = now_us;
        m.next_tick_us = now_us.saturating_add(MOMENTUM_STEP_US);

        let phase = if !m.started {
            m.started = true;
            ScrollPhase::MomentumBegan
        } else {
            ScrollPhase::Momentum
        };
        out.push(Action::Scroll { dx, dy, phase });

        if m.vx.hypot(m.vy) < MOMENTUM_STOP_PX_PER_SEC {
            out.push(Action::Scroll {
                dx: 0.0,
                dy: 0.0,
                phase: ScrollPhase::MomentumEnded,
            });
            self.momentum = None;
        } else {
            self.momentum = Some(m);
        }
    }

    pub fn stop_momentum(&mut self, out: &mut Vec<Action>) {
        if let Some(m) = self.momentum.take()
            && m.started
        {
            out.push(Action::Scroll {
                dx: 0.0,
                dy: 0.0,
                phase: ScrollPhase::MomentumEnded,
            });
        }
    }

    pub fn cancel(&mut self, time_us: u64, out: &mut Vec<Action>) {
        self.finish_all(true, time_us, time_us, out);
    }

    fn anchor_pending(
        &mut self,
        points: &[Contact],
        centroid: (f64, f64),
        span: f64,
        angle: f64,
        radius: f64,
        time_us: u64,
    ) {
        self.mode = Mode::Pending;
        self.start_count = points.len();
        self.start_centroid = centroid;
        self.start_span = span;
        self.start_angle = angle;
        self.start_radius = radius;
        self.pending_since_us = time_us;
        self.last_centroid = centroid;
        self.last_span = span;
        self.last_angle = angle;
        self.last_radius = radius;
        self.last_count = points.len();
        self.last_frame_us = time_us;
        self.last_motion_us = time_us;
        self.scroll_vx = 0.0;
        self.scroll_vy = 0.0;
        self.progress = 0.0;
        self.swipe_peak = 0.0;
        self.swipe_vel = 0.0;
        self.swipe_pending = 0.0;
        self.swipe_start_us = time_us;
        self.axis = None;
    }

    fn step(&mut self, points: &[Contact], frame: &Frame, now_us: u64, out: &mut Vec<Action>) {
        if self.mode == Mode::AwaitLift {
            self.last_frame_us = frame.time_us;
            return;
        }
        let centroid = centroid(points);
        let span = span(points);
        let angle = angle(points);
        let radius = mean_radius(points, centroid);

        if self.mode == Mode::Idle {
            if points.len() >= 2 {
                self.anchor_pending(points, centroid, span, angle, radius, frame.time_us);
            }
            return;
        }

        if self.mode == Mode::Pending {
            if points.len() < 2 {
                self.mode = Mode::Idle;
                return;
            }
            // Staggered finger arrival (2 -> 3 or 3 -> 4): re-anchor the baseline
            // so the centroid jump from the newly landed finger never biases axis or progress.
            if points.len() != self.start_count {
                self.anchor_pending(points, centroid, span, angle, radius, frame.time_us);
                return;
            }
            self.classify(points, centroid, span, angle, radius, frame, out);
            return;
        }

        let dt_us = frame.time_us.saturating_sub(self.last_frame_us);
        let dt = dt_us as f64 / 1_000_000.0;

        match self.mode {
            Mode::Scroll if points.len() == 2 => {
                // Rescue a slightly slanted early pinch that initially crossed
                // the scroll threshold before finger separation grew dominant.
                let early = frame.time_us.saturating_sub(self.scroll_started_us) <= SCROLL_PROMOTE_MAX_US
                    && self.scroll_total_px <= SCROLL_PROMOTE_MAX_PX;
                if early && self.start_span > 100.0 {
                    let total_travel = (centroid.0 - self.start_centroid.0).hypot(centroid.1 - self.start_centroid.1);
                    let pinch_dist = (span - self.start_span).abs();
                    let pinch_ratio = pinch_dist / self.start_span;
                    if pinch_dist >= 220.0 && pinch_ratio >= 0.075 && pinch_dist >= total_travel * 1.15 {
                        self.close_scroll(true, false, frame.time_us, now_us, out);
                        self.mode = Mode::Magnify;
                        self.gesture_open = true;
                        self.last_motion_us = frame.time_us;
                        out.push(Action::Gesture(Gesture::Magnify {
                            phase: GesturePhase::Began,
                            amount: span / self.start_span - 1.0,
                        }));
                        self.update_last(points.len(), centroid, span, angle, radius, frame.time_us);
                        return;
                    }
                }
                let raw_dx = centroid.0 - self.last_centroid.0;
                let raw_dy = centroid.1 - self.last_centroid.1;
                let (dx, dy) = scroll_pixels(raw_dx, raw_dy, dt);
                if dx != 0.0 || dy != 0.0 {
                    self.scroll_total_px += dx.hypot(dy);
                    self.update_scroll_velocity(dx, dy, dt, frame.time_us);
                    out.push(Action::Scroll {
                        dx,
                        dy,
                        phase: ScrollPhase::Changed,
                    });
                }
            }
            Mode::Scroll if points.len() >= 3 => {
                // If a 3rd/4th finger arrives shortly after a 2-finger start, promote
                // cleanly into Pending for a 3/4-finger swipe without wiping `slots`.
                let early = frame.time_us.saturating_sub(self.scroll_started_us) <= SCROLL_PROMOTE_MAX_US
                    && self.scroll_total_px <= SCROLL_PROMOTE_MAX_PX;
                self.close_scroll(early, false, frame.time_us, now_us, out);
                if early {
                    self.anchor_pending(points, centroid, span, angle, radius, frame.time_us);
                    return;
                } else {
                    self.mode = Mode::AwaitLift;
                    return;
                }
            }
            Mode::Magnify if points.len() == 2 && self.last_span > 1.0 => {
                let amount = span / self.last_span - 1.0;
                if amount.abs() > 0.0005 {
                    self.last_motion_us = frame.time_us;
                    out.push(Action::Gesture(Gesture::Magnify {
                        phase: GesturePhase::Changed,
                        amount,
                    }));
                }
            }
            Mode::Rotate if points.len() == 2 => {
                let degrees = wrap_deg(angle - self.last_angle);
                if degrees.abs() > 0.05 {
                    self.last_motion_us = frame.time_us;
                    out.push(Action::Gesture(Gesture::Rotate {
                        phase: GesturePhase::Changed,
                        degrees,
                    }));
                }
            }
            Mode::Swipe if points.len() >= 3 => {
                let axis = self.axis.unwrap_or(SwipeAxis::Horizontal);
                if points.len() != self.last_count {
                    // A 4th finger landed or lifted mid-swipe: rebase start so progress stays continuous.
                    self.start_centroid.0 += centroid.0 - self.last_centroid.0;
                    self.start_centroid.1 += centroid.1 - self.last_centroid.1;
                    if self.last_radius > 1.0 && radius > 1.0 {
                        self.start_radius *= radius / self.last_radius;
                    }
                }
                let progress = match axis {
                    SwipeAxis::Pinch => pinch_progress(self.start_radius, radius),
                    _ => swipe_progress(axis, self.start_centroid, centroid, frame),
                };
                if self.swipe_peak * progress < 0.0 || progress.abs() > self.swipe_peak.abs() {
                    self.swipe_peak = progress;
                }
                let delta = progress - self.progress;
                if delta.abs() > 1e-5 {
                    self.last_motion_us = frame.time_us;
                }
                self.swipe_pending += delta;
                if dt > 0.0005 && dt < 0.25 {
                    let inst = (self.swipe_pending / dt).clamp(-MAX_SWIPE_VELOCITY, MAX_SWIPE_VELOCITY);
                    self.swipe_pending = 0.0;
                    let age = frame.time_us.saturating_sub(self.swipe_start_us) as f64 / 1_000_000.0;
                    let a = momentum_alpha(dt, age, inst.abs() > self.swipe_vel.abs());
                    let next = a * self.swipe_vel + (1.0 - a) * inst;
                    // Do not let a tiny opposite-sign lift-off jitter flip an established swipe velocity.
                    self.swipe_vel = if self.swipe_vel != 0.0 && next * self.swipe_vel < 0.0 && delta.abs() < 0.02 {
                        0.0
                    } else {
                        next
                    };
                }
                self.progress = progress;
                // Match Apple MultitouchHID: omit stationary duplicate Changed frames.
                if delta.abs() > 1e-5 {
                    out.push(Action::Gesture(Gesture::DockSwipe {
                        axis,
                        phase: GesturePhase::Changed,
                        progress,
                        velocity: 0.0,
                    }));
                }
            }
            _ => {
                // Fingers dropped below the active gesture's count (e.g., 3 -> 2 -> 1 during lift).
                // Finish cleanly and wait for full lift instead of spawning a bogus gesture.
                self.close_active_touch(false, frame.time_us, now_us, out);
                self.mode = Mode::AwaitLift;
                self.last_frame_us = frame.time_us;
                return;
            }
        }
        self.last_centroid = centroid;
        self.last_span = span;
        self.last_angle = angle;
        self.last_radius = radius;
        self.last_count = points.len();
        self.last_frame_us = frame.time_us;
    }

    #[allow(clippy::too_many_arguments)]
    fn classify(
        &mut self,
        points: &[Contact],
        centroid: (f64, f64),
        span: f64,
        angle: f64,
        radius: f64,
        frame: &Frame,
        out: &mut Vec<Action>,
    ) {
        let start = self.start_centroid;
        let moved = (centroid.0 - start.0).hypot(centroid.1 - start.1);
        let start_span = self.start_span.max(1.0);
        let pinch_dist = (span - self.start_span).abs();
        let pinch = pinch_dist / start_span;
        let turned = wrap_deg(angle - self.start_angle).abs();
        let arc = turned.to_radians() * start_span / 2.0;
        let elapsed_us = frame.time_us.saturating_sub(self.pending_since_us);
        let elapsed_s = elapsed_us as f64 / 1_000_000.0;
        let dt = frame.time_us.saturating_sub(self.last_frame_us) as f64 / 1_000_000.0;

        if points.len() >= 3 {
            // Check 4-finger pinch/spread (Launchpad / Show Desktop) first when radial motion dominates.
            if points.len() >= 4 && self.start_radius >= FOUR_PINCH_MIN_RADIUS {
                let radial_delta = (radius - self.start_radius).abs();
                let radial_ratio = radial_delta / self.start_radius;
                if radial_ratio >= FOUR_PINCH_RATIO && radial_delta >= moved * 1.05 {
                    let progress = pinch_progress(self.start_radius, radius);
                    self.mode = Mode::Swipe;
                    self.axis = Some(SwipeAxis::Pinch);
                    self.gesture_open = true;
                    self.progress = progress;
                    self.swipe_peak = progress;
                    self.swipe_pending = 0.0;
                    self.swipe_start_us = self.pending_since_us;
                    self.swipe_vel = if elapsed_s > 0.0005 && elapsed_s < 0.25 {
                        (progress / elapsed_s).clamp(-MAX_SWIPE_VELOCITY, MAX_SWIPE_VELOCITY)
                    } else {
                        0.0
                    };
                    self.last_motion_us = frame.time_us;
                    out.push(Action::Gesture(Gesture::DockSwipe {
                        axis: SwipeAxis::Pinch,
                        phase: GesturePhase::Began,
                        progress,
                        velocity: 0.0,
                    }));
                    self.update_last(points.len(), centroid, span, angle, radius, frame.time_us);
                    return;
                }
            }
            if moved < START_MOVE_SWIPE {
                self.update_last(points.len(), centroid, span, angle, radius, frame.time_us);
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
            self.swipe_peak = self.progress;
            self.swipe_pending = 0.0;
            self.swipe_start_us = self.pending_since_us;
            self.swipe_vel = if elapsed_s > 0.0005 && elapsed_s < 0.25 {
                (self.progress / elapsed_s).clamp(-MAX_SWIPE_VELOCITY, MAX_SWIPE_VELOCITY)
            } else {
                0.0
            };
            self.last_motion_us = frame.time_us;
            out.push(Action::Gesture(Gesture::DockSwipe {
                axis,
                phase: GesturePhase::Began,
                progress: self.progress,
                velocity: 0.0,
            }));
        } else if points.len() == 2 {
            // Let staggered 3rd/4th fingers land before committing a 2-finger gesture,
            // unless the user already moved briskly past the fast threshold.
            if elapsed_us < TWO_FINGER_SETTLE_US
                && moved < FAST_MOVE_SCROLL
                && pinch_dist < FAST_MOVE_SCROLL
                && pinch < PINCH_RATIO * 1.5
            {
                self.update_last(points.len(), centroid, span, angle, radius, frame.time_us);
                return;
            }
            // Compare travel, pinch_dist, and arc in the same physical unit (himetric)
            // so a thumb-anchored pinch at 30-45 mm span is not stolen by Mode::Scroll.
            let pinch_ready = pinch_dist >= START_PINCH_DIST || (pinch >= PINCH_RATIO && pinch_dist >= 55.0);
            let rotate_ready = arc >= START_ROTATE_ARC || (turned >= ROTATE_DEG && arc >= 55.0);
            if pinch_ready && pinch_dist >= moved.max(arc) && self.start_span > 1.0 {
                self.mode = Mode::Magnify;
                self.gesture_open = true;
                self.last_motion_us = frame.time_us;
                out.push(Action::Gesture(Gesture::Magnify {
                    phase: GesturePhase::Began,
                    amount: span / start_span - 1.0,
                }));
            } else if rotate_ready && arc > moved && arc > pinch_dist {
                self.mode = Mode::Rotate;
                self.gesture_open = true;
                self.last_motion_us = frame.time_us;
                out.push(Action::Gesture(Gesture::Rotate {
                    phase: GesturePhase::Began,
                    degrees: wrap_deg(angle - self.start_angle),
                }));
            } else if moved >= START_MOVE_SCROLL
                && ((moved > pinch_dist * 1.15 && moved > arc * 1.15)
                    || (elapsed_us >= TWO_FINGER_SETTLE_US * 3 && moved >= pinch_dist && moved >= arc))
            {
                self.mode = Mode::Scroll;
                self.scroll_open = true;
                self.scroll_started_us = frame.time_us;
                self.scroll_total_px = 0.0;
                self.scroll_vx = 0.0;
                self.scroll_vy = 0.0;
                // Emit a zero-delta Began opener followed by the incremental step so
                // macOS never sees a sudden 20+ px teleport jump on scroll start.
                out.push(Action::Scroll {
                    dx: 0.0,
                    dy: 0.0,
                    phase: ScrollPhase::Began,
                });
                let (dx, dy) = scroll_pixels(centroid.0 - self.last_centroid.0, centroid.1 - self.last_centroid.1, dt);
                if dx != 0.0 || dy != 0.0 {
                    self.scroll_total_px += dx.hypot(dy);
                    self.update_scroll_velocity(dx, dy, dt, frame.time_us);
                    out.push(Action::Scroll {
                        dx,
                        dy,
                        phase: ScrollPhase::Changed,
                    });
                }
            } else {
                self.update_last(points.len(), centroid, span, angle, radius, frame.time_us);
                return;
            }
        } else {
            return;
        }
        self.update_last(points.len(), centroid, span, angle, radius, frame.time_us);
    }

    fn update_last(&mut self, count: usize, centroid: (f64, f64), span: f64, angle: f64, radius: f64, time_us: u64) {
        self.last_count = count;
        self.last_centroid = centroid;
        self.last_span = span;
        self.last_angle = angle;
        self.last_radius = radius;
        self.last_frame_us = time_us;
    }

    fn update_scroll_velocity(&mut self, dx: f64, dy: f64, dt: f64, time_us: u64) {
        self.last_motion_us = time_us;
        if dt > 0.0005 && dt < 0.15 {
            let vx = (dx / dt).clamp(-MOMENTUM_MAX_PX_PER_SEC, MOMENTUM_MAX_PX_PER_SEC);
            let vy = (dy / dt).clamp(-MOMENTUM_MAX_PX_PER_SEC, MOMENTUM_MAX_PX_PER_SEC);
            if self.scroll_vx == 0.0 && self.scroll_vy == 0.0 {
                self.scroll_vx = vx;
                self.scroll_vy = vy;
            } else {
                self.scroll_vx = self.scroll_vx * 0.55 + vx * 0.45;
                self.scroll_vy = self.scroll_vy * 0.55 + vy * 0.45;
            }
        }
    }

    fn close_scroll(&mut self, cancel: bool, allow_momentum: bool, time_us: u64, now_us: u64, out: &mut Vec<Action>) {
        if !self.scroll_open {
            return;
        }
        self.scroll_open = false;
        out.push(Action::Scroll {
            dx: 0.0,
            dy: 0.0,
            phase: if cancel {
                ScrollPhase::Cancelled
            } else {
                ScrollPhase::Ended
            },
        });
        let recent = time_us.saturating_sub(self.last_motion_us) <= PAUSE_ZERO_US;
        let speed = self.scroll_vx.hypot(self.scroll_vy);
        if !cancel && allow_momentum && recent && speed >= MOMENTUM_START_PX_PER_SEC {
            let scale = (MOMENTUM_MAX_PX_PER_SEC / speed).min(1.0);
            self.momentum = Some(Momentum {
                vx: self.scroll_vx * scale,
                vy: self.scroll_vy * scale,
                last_tick_us: now_us,
                next_tick_us: now_us.saturating_add(MOMENTUM_STEP_US),
                started: false,
            });
        }
        self.scroll_vx = 0.0;
        self.scroll_vy = 0.0;
    }

    fn close_active_touch(&mut self, cancel: bool, time_us: u64, now_us: u64, out: &mut Vec<Action>) {
        self.close_scroll(cancel, !cancel, time_us, now_us, out);
        if self.gesture_open {
            self.gesture_open = false;
            let gesture = match self.mode {
                Mode::Magnify => Gesture::Magnify {
                    phase: if cancel {
                        GesturePhase::Cancelled
                    } else {
                        GesturePhase::Ended
                    },
                    amount: 0.0,
                },
                Mode::Rotate => Gesture::Rotate {
                    phase: if cancel {
                        GesturePhase::Cancelled
                    } else {
                        GesturePhase::Ended
                    },
                    degrees: 0.0,
                },
                _ => {
                    let tail_dt = time_us.saturating_sub(self.last_frame_us) as f64 / 1_000_000.0;
                    let mut vel = self.swipe_vel;
                    if tail_dt > 0.0005 && tail_dt < 0.25 {
                        let age = time_us.saturating_sub(self.swipe_start_us) as f64 / 1_000_000.0;
                        vel *= momentum_alpha(tail_dt, age, false);
                    }
                    let paused = time_us.saturating_sub(self.last_motion_us) > SWIPE_PAUSE_ZERO_US;
                    let velocity = if cancel || paused {
                        0.0
                    } else {
                        vel.clamp(-MAX_SWIPE_VELOCITY, MAX_SWIPE_VELOCITY)
                    };
                    // Apple `hasSufficientFluidMomentum`: Dock commits only when
                    // predicted progress stays on-side, passes 0.5, and retains >= 80% of peak.
                    let predicted = self.progress + FLUID_INERTIA_SEC * velocity;
                    let completes = !cancel
                        && self.progress * predicted > 0.0
                        && predicted.abs() > FLUID_COMPLETE
                        && predicted.abs() >= FLUID_PEAK_KEEP * self.swipe_peak.abs();
                    Gesture::DockSwipe {
                        axis: self.axis.unwrap_or(SwipeAxis::Horizontal),
                        phase: if completes {
                            GesturePhase::Ended
                        } else {
                            GesturePhase::Cancelled
                        },
                        progress: self.progress,
                        velocity,
                    }
                }
            };
            out.push(Action::Gesture(gesture));
        }
        self.progress = 0.0;
        self.swipe_peak = 0.0;
        self.swipe_vel = 0.0;
        self.swipe_pending = 0.0;
        self.axis = None;
    }

    fn finish_all(&mut self, cancel: bool, time_us: u64, now_us: u64, out: &mut Vec<Action>) {
        self.stop_momentum(out);
        self.close_active_touch(cancel, time_us, now_us, out);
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
}

/// Natural scrolling pixel deltas with gentle speed-adaptive gain.
/// Windows PTP origin is top-left (+X right, +Y down). On macOS, positive scroll
/// deltas move content down/right (viewport up/left), so natural scrolling keeps
/// the sign of both axes (`+raw_dx`, `+raw_dy`).
fn scroll_pixels(raw_dx: f64, raw_dy: f64, dt: f64) -> (f64, f64) {
    let dist = raw_dx.hypot(raw_dy);
    if dist == 0.0 {
        return (0.0, 0.0);
    }
    let gain = if dt > 0.0005 && dt < 0.15 {
        // Speed in mm/s (100 himetric = 1 mm). Precision below 50 mm/s stays 1.0x;
        // brisk flicks ramp smoothly up to 2.0x like a Mac trackpad.
        let mm_per_s = (dist / 100.0) / dt;
        1.0 + ((mm_per_s - 50.0).max(0.0) / 180.0).min(1.0)
    } else {
        1.0
    };
    let k = PX_PER_HIMETRIC * gain;
    (raw_dx * k, raw_dy * k)
}

fn centroid(points: &[Contact]) -> (f64, f64) {
    let n = points.len().max(1) as f64;
    let x = points.iter().map(|p| f64::from(p.x)).sum::<f64>() / n;
    let y = points.iter().map(|p| f64::from(p.y)).sum::<f64>() / n;
    (x, y)
}

fn mean_radius(points: &[Contact], c: (f64, f64)) -> f64 {
    if points.is_empty() {
        return 0.0;
    }
    points
        .iter()
        .map(|p| (f64::from(p.x) - c.0).hypot(f64::from(p.y) - c.1))
        .sum::<f64>()
        / points.len() as f64
}

/// Apple `MTChordIntegrating::momentumFilterAlpha`: asymmetric exponential
/// smoothing factor kept across a report of duration `dt` seconds at chord `age`.
fn momentum_alpha(dt: f64, age: f64, rising: bool) -> f64 {
    let k = dt / DECAY_BASIS_SEC;
    if rising {
        let r = (age / FILTER_AGE_SEC).clamp(0.0, 1.0);
        let young = (-2.0 * k).exp2();
        young + (FILTER_RISING_OLD.powf(k) - young) * r
    } else {
        FILTER_FALLING.powf(k)
    }
}

fn ordered_pair(points: &[Contact]) -> Option<(Contact, Contact)> {
    if points.len() < 2 {
        return None;
    }
    let (a, b) = (points[0], points[1]);
    Some(if a.id <= b.id { (a, b) } else { (b, a) })
}

fn span(points: &[Contact]) -> f64 {
    let Some((a, b)) = ordered_pair(points) else {
        return 0.0;
    };
    (f64::from(a.x) - f64::from(b.x)).hypot(f64::from(a.y) - f64::from(b.y))
}

fn angle(points: &[Contact]) -> f64 {
    let Some((a, b)) = ordered_pair(points) else {
        return 0.0;
    };
    let dx = f64::from(b.x) - f64::from(a.x);
    let dy = f64::from(b.y) - f64::from(a.y);
    // Surface Y grows downward; negate so a positive delta is counter-clockwise.
    (-dy).atan2(dx).to_degrees()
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
        // Cap effective horizontal span against pad height so wide 16:9 Windows
        // laptop touchpads do not require ~1.6x longer physical travel sideways.
        SwipeAxis::Horizontal => (start.0 - now.0) / (width.min(height * 1.35) * SWIPE_SPAN),
        // Negative progress means fingers moved up (Mission Control).
        SwipeAxis::Vertical => (now.1 - start.1) / (height * SWIPE_SPAN),
        SwipeAxis::Pinch => 0.0,
    }
}

fn pinch_progress(start_radius: f64, radius: f64) -> f64 {
    if start_radius <= 1.0 {
        return 0.0;
    }
    // Negative = fingers pinched inward (Launchpad/Apps); positive = spread outward (Desktop).
    ((radius - start_radius) / (start_radius * FOUR_PINCH_SPAN)).clamp(-1.5, 1.5)
}

#[cfg(test)]
mod tests {
    use super::*;
    use oink_foundation::contacts::{Frame, Surface};

    fn sample(points: &[(u32, i32, i32)], time_us: u64) -> oink_foundation::contacts::Sample {
        let mut s = oink_foundation::contacts::Sample {
            device: 1,
            time_us,
            surface: Surface {
                width: 10_160,
                height: 6_985,
            },
            len: points.len() as u8,
            contacts: [Contact::default(); MAX_CONTACTS],
        };
        for (i, (id, x, y)) in points.iter().enumerate() {
            s.contacts[i] = Contact { id: *id, x: *x, y: *y };
        }
        s
    }

    fn begin(points: &[(u32, i32, i32)], time_us: u64) -> Frame {
        Frame::between(None, &sample(points, time_us))
    }

    fn moved(prev: &[(u32, i32, i32)], next: &[(u32, i32, i32)], prev_us: u64, time_us: u64) -> Frame {
        Frame::between(Some(&sample(prev, prev_us)), &sample(next, time_us))
    }

    #[test]
    fn two_finger_pan_uses_natural_scroll_smooth_onset_and_momentum() {
        let mut session = Session::default();
        let mut out = Vec::new();
        let p0 = [(1, 1000, 2000), (2, 1800, 2000)];
        let p1 = [(1, 1000, 2200), (2, 1800, 2200)]; // fingers move DOWN -> natural dy > 0
        let p2 = [(1, 1000, 2400), (2, 1800, 2400)];
        session.apply(&begin(&p0, 0), 100_000, &mut out);
        session.apply(&moved(&p0, &p1, 0, 8_000), 108_000, &mut out);
        // Zero-delta Began opener followed by positive natural Changed delta.
        assert!(matches!(
            out.first(),
            Some(Action::Scroll {
                phase: ScrollPhase::Began,
                dx,
                dy,
            }) if *dx == 0.0 && *dy == 0.0
        ));
        assert!(matches!(
            out.get(1),
            Some(Action::Scroll {
                phase: ScrollPhase::Changed,
                dy,
                ..
            }) if *dy > 0.0
        ));
        out.clear();
        session.apply(&moved(&p1, &p2, 8_000, 16_000), 116_000, &mut out);
        session.apply(&moved(&p2, &[], 16_000, 24_000), 124_000, &mut out);
        assert!(matches!(
            out.last(),
            Some(Action::Scroll {
                phase: ScrollPhase::Ended,
                ..
            })
        ));
        // Momentum is armed on receiver clock (124_000 + step).
        let due = session.next_deadline().expect("momentum armed");
        assert!(due > 124_000);
        out.clear();
        session.tick(due, &mut out);
        assert!(matches!(
            out.first(),
            Some(Action::Scroll {
                phase: ScrollPhase::MomentumBegan,
                dy,
                ..
            }) if *dy > 0.0
        ));
        // A new touch immediately stops momentum with MomentumEnded.
        out.clear();
        session.apply(&begin(&p0, 50_000), due + 4_000, &mut out);
        assert!(matches!(
            out.first(),
            Some(Action::Scroll {
                phase: ScrollPhase::MomentumEnded,
                ..
            })
        ));
        assert!(session.next_deadline().is_none());
    }

    #[test]
    fn pinch_becomes_magnify() {
        let mut session = Session::default();
        let mut out = Vec::new();
        let p0 = [(1, 2000, 2000), (2, 3000, 2000)];
        let p1 = [(1, 1700, 2000), (2, 3300, 2000)];
        session.apply(&begin(&p0, 0), 0, &mut out);
        session.apply(&moved(&p0, &p1, 0, 8_000), 8_000, &mut out);
        assert!(matches!(
            out.first(),
            Some(Action::Gesture(Gesture::Magnify {
                phase: GesturePhase::Began,
                amount,
            })) if *amount > 0.0
        ));
    }

    #[test]
    fn staggered_three_finger_landing_then_up_swipe_commits_vertical_not_horizontal() {
        let mut session = Session::default();
        let mut out = Vec::new();
        // Fingers 1 & 2 land first, 3rd lands 8ms later far to the right (+1600 himetric).
        let two = [(1, 2000, 3000), (2, 2800, 3000)];
        let three0 = [(1, 2000, 3000), (2, 2800, 3000), (3, 3600, 3000)];
        let three1 = [(1, 2000, 2800), (2, 2800, 2800), (3, 3600, 2800)];
        let three2 = [(1, 2000, 2200), (2, 2800, 2200), (3, 3600, 2200)];
        session.apply(&begin(&two, 0), 0, &mut out);
        session.apply(&moved(&two, &three0, 0, 8_000), 8_000, &mut out);
        // Landing the 3rd finger must NOT immediately fire a bogus Horizontal swipe!
        assert!(out.is_empty(), "expected re-anchor only, got {out:?}");
        session.apply(&moved(&three0, &three1, 8_000, 16_000), 16_000, &mut out);
        assert!(matches!(
            out.first(),
            Some(Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Vertical,
                phase: GesturePhase::Began,
                progress,
                ..
            })) if *progress < 0.0 && *progress > -0.2
        ));
        out.clear();
        session.apply(&moved(&three1, &three2, 16_000, 32_000), 32_000, &mut out);
        // Lifting 1 finger early (3 -> 2) finishes cleanly and does NOT start scroll.
        let two_lift = [(1, 2000, 2200), (2, 2800, 2200)];
        out.clear();
        session.apply(&moved(&three2, &two_lift, 32_000, 40_000), 40_000, &mut out);
        assert!(matches!(
            out.as_slice(),
            [Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Vertical,
                phase: GesturePhase::Ended,
                progress,
                velocity,
            })] if *progress < -0.3 && *velocity < 0.0 && velocity.abs() <= MAX_SWIPE_VELOCITY
        ));
        // Further movement of remaining lifting fingers is ignored until full lift.
        out.clear();
        let two_lift2 = [(1, 2000, 2600), (2, 2800, 2600)];
        session.apply(&moved(&two_lift, &two_lift2, 40_000, 48_000), 48_000, &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn early_two_finger_scroll_promotes_to_three_finger_swipe_without_wiping_slots() {
        let mut session = Session::default();
        let mut out = Vec::new();
        let p0 = [(1, 3000, 3000), (2, 3800, 3000)];
        let p1 = [(1, 3000, 3160), (2, 3800, 3160)]; // fast move starts scroll
        let p2 = [(1, 3000, 3160), (2, 3800, 3160), (3, 4600, 3160)]; // 3rd lands at 16ms
        let p3 = [(1, 2600, 3160), (2, 3400, 3160), (3, 4200, 3160)]; // swipe left
        session.apply(&begin(&p0, 0), 0, &mut out);
        session.apply(&moved(&p0, &p1, 0, 8_000), 8_000, &mut out);
        assert!(out.iter().any(|a| matches!(
            a,
            Action::Scroll {
                phase: ScrollPhase::Began,
                ..
            }
        )));
        out.clear();
        session.apply(&moved(&p1, &p2, 8_000, 16_000), 16_000, &mut out);
        assert!(matches!(
            out.as_slice(),
            [Action::Scroll {
                phase: ScrollPhase::Cancelled,
                ..
            }]
        ));
        out.clear();
        session.apply(&moved(&p2, &p3, 16_000, 24_000), 24_000, &mut out);
        assert!(matches!(
            out.as_slice(),
            [Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Horizontal,
                phase: GesturePhase::Began,
                progress,
                ..
            })] if *progress > 0.0 && *progress < 0.3
        ));
    }

    #[test]
    fn four_finger_pinch_emits_dock_pinch_gesture() {
        let mut session = Session::default();
        let mut out = Vec::new();
        let spread = [(1, 3000, 2000), (2, 5000, 2000), (3, 3000, 4000), (4, 5000, 4000)];
        let pinched = [(1, 3600, 2600), (2, 4400, 2600), (3, 3600, 3400), (4, 4400, 3400)];
        session.apply(&begin(&spread, 0), 0, &mut out);
        session.apply(&moved(&spread, &pinched, 0, 16_000), 16_000, &mut out);
        assert!(matches!(
            out.first(),
            Some(Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Pinch,
                phase: GesturePhase::Began,
                progress,
                ..
            })) if *progress < 0.0
        ));
    }

    #[test]
    fn thumb_anchored_two_finger_pinch_at_wide_span_commits_magnify_not_scroll() {
        let mut session = Session::default();
        let mut out = Vec::new();
        // Thumb anchored at x=2000, index 35 mm away at x=5500.
        // Index moves outward by 1.2 mm (120 himetric): centroid moves 0.6 mm (60 >= 55),
        // pinch ratio is only 0.034 (< 0.045), yet pinch_dist (120) is 2x travel (60).
        let p0 = [(1, 2000, 3000), (2, 5500, 3000)];
        let p1 = [(1, 2000, 3000), (2, 5560, 3000)];
        let p2 = [(1, 2000, 3000), (2, 5620, 3000)];
        let p3 = [(1, 2000, 3000), (2, 5900, 3000)];
        session.apply(&begin(&p0, 0), 0, &mut out);
        session.apply(&moved(&p0, &p1, 0, 16_000), 16_000, &mut out);
        session.apply(&moved(&p1, &p2, 16_000, 32_000), 32_000, &mut out);
        session.apply(&moved(&p2, &p3, 32_000, 48_000), 48_000, &mut out);
        assert!(
            out.iter().any(|a| matches!(
                a,
                Action::Gesture(Gesture::Magnify {
                    phase: GesturePhase::Began,
                    amount,
                }) if *amount > 0.0
            )),
            "expected Magnify::Began, got {out:?}"
        );
        assert!(
            !out.iter().any(|a| matches!(a, Action::Scroll { .. })),
            "thumb-anchored pinch must not be stolen by Scroll: {out:?}"
        );
    }

    #[test]
    fn swipe_retains_exit_velocity_across_stationary_liftoff_plateau() {
        let mut session = Session::default();
        let mut out = Vec::new();
        // Reproduces live Windows 5500.dseg: 3-finger horizontal swipe to ~-0.39 progress
        // followed by 4 identical stationary frames over 24 ms before lift.
        let mut prev = [(1, 3000, 3000), (2, 3800, 3000), (3, 4600, 3000)];
        session.apply(&begin(&prev, 0), 0, &mut out);
        let mut t = 0u64;
        for step in 1..=10 {
            let next = [
                (1, 3000 + step * 110, 3000),
                (2, 3800 + step * 110, 3000),
                (3, 4600 + step * 110, 3000),
            ];
            session.apply(&moved(&prev, &next, t, t + 8_000), t + 8_000, &mut out);
            prev = next;
            t += 8_000;
        }
        out.clear();
        for _ in 0..4 {
            session.apply(&moved(&prev, &prev, t, t + 6_000), t + 6_000, &mut out);
            t += 6_000;
        }
        assert!(out.is_empty(), "stationary frames should not emit duplicate Changed");
        session.apply(&moved(&prev, &[], t, t + 6_000), t + 6_000, &mut out);
        match out.as_slice() {
            [
                Action::Gesture(Gesture::DockSwipe {
                    axis: SwipeAxis::Horizontal,
                    phase,
                    progress,
                    velocity,
                }),
            ] => {
                assert_eq!(*phase, GesturePhase::Ended, "Dock swipe should commit, not bounce back");
                assert!(*progress < -0.35 && *velocity < -1.0, "prog={progress} vel={velocity}");
                assert!(
                    (progress + 0.5 * velocity).abs() > 0.5,
                    "predicted Dock progress must exceed 0.5"
                );
            }
            other => panic!("expected Ended DockSwipe, got {other:?}"),
        }
    }

    #[test]
    fn swipe_liftoff_wobble_does_not_reverse_velocity_and_retreat_cancels() {
        // 1) Swipe cleanly to +0.82, tiny 1-unit backward wobble at lift -> still Ended, velocity >= 0.
        let mut session = Session::default();
        let mut out = Vec::new();
        let mut prev = [(1, 6000, 3000), (2, 6800, 3000), (3, 7600, 3000)];
        session.apply(&begin(&prev, 0), 0, &mut out);
        let mut t = 0u64;
        for step in 1..=12 {
            let next = [
                (1, 6000 - step * 195, 3000),
                (2, 6800 - step * 195, 3000),
                (3, 7600 - step * 195, 3000),
            ];
            session.apply(&moved(&prev, &next, t, t + 10_000), t + 10_000, &mut out);
            prev = next;
            t += 10_000;
        }
        let wobble = [
            (1, prev[0].1 + 15, 3000),
            (2, prev[1].1 + 15, 3000),
            (3, prev[2].1 + 15, 3000),
        ];
        session.apply(&moved(&prev, &wobble, t, t + 8_000), t + 8_000, &mut out);
        t += 8_000;
        out.clear();
        session.apply(&moved(&wobble, &[], t, t + 8_000), t + 8_000, &mut out);
        assert!(matches!(
            out.as_slice(),
            [Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Horizontal,
                phase: GesturePhase::Ended,
                progress,
                velocity,
            })] if *progress > 0.7 && *velocity >= 0.0
        ));

        // 2) Swipe out and pull all the way back near origin -> Cancelled.
        let mut session = Session::default();
        out.clear();
        let start = [(1, 4000, 3000), (2, 4800, 3000), (3, 5600, 3000)];
        let mid = [(1, 3000, 3000), (2, 3800, 3000), (3, 4600, 3000)];
        let back = [(1, 3960, 3000), (2, 4760, 3000), (3, 5560, 3000)];
        session.apply(&begin(&start, 0), 0, &mut out);
        session.apply(&moved(&start, &mid, 0, 20_000), 20_000, &mut out);
        session.apply(&moved(&mid, &back, 20_000, 60_000), 60_000, &mut out);
        out.clear();
        session.apply(&moved(&back, &[], 60_000, 68_000), 68_000, &mut out);
        assert!(matches!(
            out.as_slice(),
            [Action::Gesture(Gesture::DockSwipe {
                axis: SwipeAxis::Horizontal,
                phase: GesturePhase::Cancelled,
                ..
            })]
        ));
    }
}
