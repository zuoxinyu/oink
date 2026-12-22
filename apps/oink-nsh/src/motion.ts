import { Animated, createMotion, effect, LayoutAnimation } from "nsh";
import { motionMode } from "./state";
import { motionScale } from "./theme";

/** Exact oink-ui 1.0.11 durations (ms). */
export const DUR = {
  1: 90,
  2: 150,
  3: 240,
  4: 360,
  5: 520,
  6: 800,
} as const;

/** Exact oink-ui 1.0.11 easing curves. */
export const EASE = {
  out: "cubic-bezier(0.22, 1, 0.36, 1)",
  in: "cubic-bezier(0.55, 0, 1, 0.45)",
  inOut: "cubic-bezier(0.65, 0, 0.35, 1)",
  sideClose: "cubic-bezier(0.25, 0.1, 0.25, 1)",
} as const;

/** Exact oink-ui spring physics strings for NSH transitionTimingFunction. */
export const SPRING = {
  soft: "spring(170, 26)",
  default: "spring(260, 24)",
  snappy: "spring(520, 34)",
  bouncy: "spring(300, 18)",
  wobbly: "spring(180, 9)",
} as const;

/** Exact oink-ui spring physics configs for createMotion / Animated.spring. */
export const SPRING_CFG = {
  soft: { stiffness: 170, damping: 26, mass: 1 },
  default: { stiffness: 260, damping: 24, mass: 1 },
  snappy: { stiffness: 520, damping: 34, mass: 1 },
  bouncy: { stiffness: 300, damping: 18, mass: 1 },
  wobbly: { stiffness: 180, damping: 9, mass: 1 },
} as const;

export type SpringKey = keyof typeof SPRING;
export type EaseKey = keyof typeof EASE;

export function useMotionEnabled(): boolean {
  return motionScale(motionMode()) > 0;
}

export function scaledDur(ms: number): number {
  return Math.round(ms * motionScale(motionMode()));
}

/** Native transition props for bezier easing; collapses to 0ms under reduced motion. */
export function trEase(property: string, ms: number, ease: EaseKey = "out", delay = 0) {
  const scale = motionScale(motionMode());
  if (scale <= 0) {
    return {
      transitionProperty: property,
      transitionDuration: 0,
      transitionDelay: 0,
      transitionTimingFunction: "linear" as const,
    };
  }
  return {
    transitionProperty: property,
    transitionDuration: Math.round(ms * scale),
    transitionDelay: Math.round(delay * scale),
    transitionTimingFunction: EASE[ease],
  };
}

/** Native transition props for spring physics; collapses to 0ms under reduced motion. */
export function trSpring(property: string, preset: SpringKey = "default", delay = 0) {
  const scale = motionScale(motionMode());
  if (scale <= 0) {
    return {
      transitionProperty: property,
      transitionDuration: 0,
      transitionDelay: 0,
      transitionTimingFunction: "linear" as const,
    };
  }
  return {
    transitionProperty: property,
    transitionDelay: Math.round(delay * scale),
    transitionTimingFunction: SPRING[preset],
  };
}

/** Exact oink-ui hover/color transition (150ms easeOut). */
export function trColors(ms: number = DUR[2]) {
  return trEase("background-color, border-color, color, opacity", ms, "out");
}

/** Exact oink-ui popup entrance/exit styles for Menu, ContextMenu, Select. */
export function popupAnimProps() {
  const enabled = useMotionEnabled();
  if (!enabled) {
    return {
      popupStartingStyle: undefined,
      popupEndingStyle: undefined,
      transition: {},
    };
  }
  return {
    popupStartingStyle: {
      opacity: 0,
      transform: [{ translateY: -4 }, { scale: 0.96 }],
    },
    popupEndingStyle: {
      opacity: 0,
      transform: [{ translateY: -2 }, { scale: 0.97 }],
    },
    transition: trEase("opacity, transform", DUR[2], "out"),
  };
}

/** Exact oink-ui tooltip entrance/exit styles (.ok-tip). */
export function tooltipAnimProps() {
  const enabled = useMotionEnabled();
  if (!enabled) return {};
  return trSpring("opacity, transform", "default");
}

/** Mount entrance matching @keyframes nav-in (slide on X + fade with soft spring). */
export function enterSlide(fromX: number, delay = 0) {
  const enabled = useMotionEnabled();
  const motion = createMotion({
    initial: enabled ? { opacity: 0, translateX: fromX } : undefined,
  });
  if (enabled) {
    void motion.play({
      keyframes: { opacity: [0, 1], translateX: [fromX, 0] },
      spring: SPRING_CFG.soft,
      delay,
    });
  }
  return motion;
}

/** Mount entrance matching @keyframes ob-rise / morph-in (rise on Y + fade). */
export function enterRise(fromY = 10, delay = 0, duration: number = DUR[5]) {
  const enabled = useMotionEnabled();
  const motion = createMotion({
    initial: enabled ? { opacity: 0, translateY: fromY } : undefined,
  });
  if (enabled) {
    void motion.play({
      keyframes: { opacity: [0, 1], translateY: [fromY, 0] },
      duration,
      delay,
      easing: [0.22, 1, 0.36, 1],
    });
  }
  return motion;
}

/** Mount entrance matching @keyframes ok-pop / ob-pop (scale + fade with bouncy spring). */
export function enterPop(fromScale = 0.6, delay = 0, preset: SpringKey = "bouncy") {
  const enabled = useMotionEnabled();
  const motion = createMotion({
    initial: enabled ? { opacity: 0, scale: fromScale } : undefined,
  });
  if (enabled) {
    void motion.play({
      keyframes: { opacity: [0, 1], scale: [fromScale, 1] },
      spring: SPRING_CFG[preset],
      delay,
    });
  }
  return motion;
}

/** Dialog entrance: scrim fades in over 240ms easeOut, card pops with default spring. */
export function enterDialog() {
  const enabled = useMotionEnabled();
  const scrim = createMotion({
    initial: enabled ? { opacity: 0 } : undefined,
  });
  const card = createMotion({
    initial: enabled ? { opacity: 0, scale: 0.94, translateY: 8 } : undefined,
  });
  if (enabled) {
    void scrim.play({
      keyframes: { opacity: [0, 1] },
      duration: DUR[3],
      easing: [0.22, 1, 0.36, 1],
    });
    void card.play({
      keyframes: { opacity: [0, 1], scale: [0.94, 1], translateY: [8, 0] },
      spring: SPRING_CFG.default,
    });
  }
  return { scrim, card };
}

/** Horizontal error shake matching @keyframes ok-shake. */
export function playShake(motion: ReturnType<typeof createMotion>) {
  if (!useMotionEnabled()) return;
  void motion.play({
    keyframes: {
      translateX: [0, -7, 6, -4, 2, 0],
    },
    duration: DUR[5],
    easing: [0.22, 1, 0.36, 1],
  });
}

/** Binds a looping 3-dot wave (translateY + opacity when full motion, fade-only when reduced). */
export function createSearchingDotMotion(index: number) {
  const motion = createMotion();
  effect(() => {
    const enabled = useMotionEnabled();
    motion.stop();
    motion.reset();
    const delay = index * 140;
    if (enabled) {
      const anim = Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          motion.animation({
            keyframes: {
              translateY: [0, -4, 0, 0],
              opacity: [0.45, 1, 0.45, 0.45],
            },
            duration: 1200,
            easing: [0.65, 0, 0.35, 1],
          }),
        ]),
      );
      void anim.start();
      return () => anim.stop();
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        motion.animation({
          keyframes: { opacity: [0.45, 1, 0.45, 0.45] },
          duration: 1200,
          ignoreReduceMotion: true,
          easing: [0.65, 0, 0.35, 1],
        }),
      ]),
    );
    void anim.start();
    return () => anim.stop();
  });
  return motion;
}

/** Schedules a native LayoutAnimation using exact oink-ui spring physics. */
export function animateLayoutSpring(preset: SpringKey = "soft") {
  if (!useMotionEnabled()) return;
  const cfg = SPRING_CFG[preset];
  LayoutAnimation.configureNext({
    duration: 450,
    update: { type: "spring", stiffness: cfg.stiffness, damping: cfg.damping, mass: cfg.mass },
    create: { type: "easeOut", property: "opacity", duration: DUR[3] },
    delete: { type: "easeIn", property: "opacity", duration: DUR[2] },
  });
}

/** Schedules a native LayoutAnimation using exact bezier easing (e.g. sidebar close 440ms). */
export function animateLayoutEase(duration: number, ease: EaseKey = "sideClose") {
  if (!useMotionEnabled()) return;
  const bezier = ease === "out"
    ? [0.22, 1, 0.36, 1]
    : ease === "in"
      ? [0.55, 0, 1, 0.45]
      : ease === "inOut"
        ? [0.65, 0, 0.35, 1]
        : [0.25, 0.1, 0.25, 1];
  LayoutAnimation.configureNext({
    duration: scaledDur(duration),
    update: { type: "bezier", bezier: bezier as [number, number, number, number], duration: scaledDur(duration) },
    create: { type: "easeOut", property: "opacity", duration: scaledDur(DUR[3]) },
    delete: { type: "easeIn", property: "opacity", duration: scaledDur(DUR[2]) },
  });
}

/** Native keyframe spin for refresh icons when active. */
export function spinStyle(active: boolean) {
  if (!active || !useMotionEnabled()) return {};
  return {
    animationName: "spin" as const,
    animationDuration: 720,
    animationTimingFunction: "linear" as const,
    animationIterationCount: "infinite" as const,
  };
}

/** Periodic subtle wobble for upgrade badge matching @keyframes upgrade-nudge. */
export function createUpgradeNudge() {
  const motion = createMotion();
  effect(() => {
    if (!useMotionEnabled()) {
      motion.stop();
      motion.reset();
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.delay(1000),
        motion.animation({
          keyframes: { rotate: [0, -8, 7, -5, 3, 0] },
          duration: 600,
          easing: [0.22, 1, 0.36, 1],
        }),
        Animated.delay(4400),
      ]),
    );
    void anim.start();
    return () => anim.stop();
  });
  return motion;
}
