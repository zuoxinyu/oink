import { colorScheme, computed, reduceMotion, setColorScheme, signal } from "nsh";

export type ThemeMode = "system" | "light" | "dark";
export type AccentPreset = "pink" | "orange" | "amber" | "blue" | "violet";
export type MotionMode = "auto" | "reduced" | "full";

export const ACCENT_SWATCHES: ReadonlyArray<{
  value: AccentPreset;
  color: string;
  dark: string;
  deep: string;
  onAccent: string;
  label: string;
}> = [
  { value: "pink", color: "#FF6B8E", dark: "#FF6B8E", deep: "#D42E62", onAccent: "#1B1C22", label: "粉" },
  { value: "orange", color: "#FF7A2F", dark: "#FF7A2F", deep: "#C2470A", onAccent: "#1B1C22", label: "橙" },
  { value: "amber", color: "#FFBE3B", dark: "#FFBE3B", deep: "#96600A", onAccent: "#1B1C22", label: "琥珀" },
  { value: "blue", color: "#2E7BFF", dark: "#2E7BFF", deep: "#1D5FD1", onAccent: "#FFFFFF", label: "蓝" },
  { value: "violet", color: "#C77DFF", dark: "#C77DFF", deep: "#8B36D6", onAccent: "#1B1C22", label: "紫" },
];

export const themeModeSignal = signal<ThemeMode>("system");
export const accentHexSignal = signal<string>("#FF6B8E");
export const accentDarkHexSignal = signal<string>("#FF6B8E");

export function applyThemePrefs(mode?: string | null, accentLight?: string | null, accentDark?: string | null) {
  const nextMode: ThemeMode = mode === "light" || mode === "dark" ? mode : "system";
  if (themeModeSignal() !== nextMode) {
    themeModeSignal.set(nextMode);
    setColorScheme(nextMode);
  }
  if (accentLight) accentHexSignal.set(accentLight);
  if (accentDark) accentDarkHexSignal.set(accentDark);
  else if (accentLight) accentDarkHexSignal.set(accentLight);
}

export function isDark(): boolean {
  const mode = themeModeSignal();
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return colorScheme() === "dark";
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const full = clean.length === 3
    ? clean.split("").map((ch) => ch + ch).join("")
    : clean.slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [255, 107, 142];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function toHex(r: number, g: number, b: number, alpha?: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  const base = `#${clamp(r)}${clamp(g)}${clamp(b)}`;
  if (alpha === undefined) return base.toUpperCase();
  return `${base}${clamp(alpha * 255)}`.toUpperCase();
}

/** Matches CSS color-mix(in srgb, a pctA%, b). */
export function mixHex(a: string, b: string, weightA: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  const w = Math.max(0, Math.min(1, weightA));
  return toHex(ar * w + br * (1 - w), ag * w + bg * (1 - w), ab * w + bb * (1 - w));
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex(r, g, b, alpha);
}

export function accentPresetOf(hex?: string | null): AccentPreset | null {
  if (!hex) return "pink";
  const upper = hex.toUpperCase();
  return ACCENT_SWATCHES.find((item) => item.color.toUpperCase() === upper || item.dark.toUpperCase() === upper)?.value ?? null;
}

export interface Palette {
  dark: boolean;
  bg: string;
  surface: string;
  card: string;
  raised: string;
  well: string;
  well2: string;
  wellHi: string;
  fill: string;
  fillHover: string;
  hover: string;
  pop: string;
  thumb: string;
  line: string;
  line2: string;
  hi: string;
  scrim: string;
  text: string;
  text2: string;
  text3: string;
  inverse: string;
  inverseHover: string;
  onInverse: string;
  accent: string;
  accentFill: string;
  accentFillHover: string;
  accentDeep: string;
  accentText: string;
  accentSoft: string;
  accentTint: string;
  onAccent: string;
  volOn: string;
  success: string;
  successText: string;
  successSoft: string;
  warning: string;
  warningText: string;
  warningSoft: string;
  danger: string;
  dangerText: string;
  dangerSoft: string;
  dangerSoft2: string;
  info: string;
  infoText: string;
  winLogo: string;
  lockupInk: string;
  offlineBg: string;
  offlineInk: string;
  crown: string;
  crownEdge: string;
  doodleStroke: string;
  popupShadow: string;
  shellShadow: string;
  tipShadow: string;
  cardInset: string;
}

function computePalette(): Palette {
  const dark = isDark();
  const preset = accentPresetOf(accentHexSignal());
  const swatch = preset ? ACCENT_SWATCHES.find((item) => item.value === preset)! : null;
  const accent = (dark ? accentDarkHexSignal() : accentHexSignal()) || "#FF6B8E";
  const isBlue = preset === "blue";
  const isPink = preset === "pink";
  const accentDeep = swatch?.deep ?? mixHex(accent, "#1B1C22", 0.72);
  const onAccent = swatch?.onAccent ?? "#1B1C22";
  const accentFill = dark || isBlue ? accent : mixHex(accent, "#FFFFFF", 0.7);
  const accentFillHover = dark ? mixHex(accent, "#FFFFFF", 0.86) : isBlue ? mixHex(accent, "#1B1C22", 0.88) : mixHex(accentFill, "#1B1C22", 0.92);
  const accentText = dark ? mixHex(accent, "#FFFFFF", 0.78) : accentDeep;
  const accentSoft = dark ? mixHex(accent, "#2A2927", 0.16) : mixHex(accent, "#FFFFFF", 0.16);
  const accentTint = withAlpha(accent, dark ? 0.24 : 0.18);
  const volOn = isPink || dark ? "#FFFFFF" : onAccent;

  const success = "#2FBF71";
  const warning = "#F5A524";
  const danger = "#F04452";
  const info = "#3B82F6";

  if (dark) {
    return {
      dark: true,
      bg: "#1B1A18",
      surface: "#232220",
      card: "#2A2927",
      raised: "#3E3C38",
      well: "#181716",
      well2: "#383632",
      wellHi: "#2E2D2A",
      fill: "#33322E",
      fillHover: "#413F3A",
      hover: "#FFFFFF0E",
      pop: "#312F2C",
      thumb: "#EEEEF0",
      line: "#FFFFFF12",
      line2: "#FFFFFF26",
      hi: "#FFFFFF0D",
      scrim: "#0000008F",
      text: "#F4F4F6",
      text2: "#AEACA8",
      text3: "#7A7875",
      inverse: "#EEEEF0",
      inverseHover: "#F9F9F9",
      onInverse: "#1B1C22",
      accent,
      accentFill,
      accentFillHover,
      accentDeep,
      accentText,
      accentSoft,
      accentTint,
      onAccent,
      volOn,
      success,
      successText: "#5FD99A",
      successSoft: mixHex(success, "#2A2927", 0.16),
      warning,
      warningText: "#FFC35C",
      warningSoft: mixHex(warning, "#2A2927", 0.16),
      danger,
      dangerText: "#FF7C87",
      dangerSoft: mixHex(danger, "#2A2927", 0.14),
      dangerSoft2: mixHex(danger, "#2A2927", 0.24),
      info,
      infoText: "#7FB0FF",
      winLogo: "#4CA6EE",
      lockupInk: "#F2F3F5",
      offlineBg: "#232220",
      offlineInk: "#7A7875",
      crown: "#F5B400",
      crownEdge: "#F5B400",
      doodleStroke: "#7A78756B",
      popupShadow: "0 14px 36px rgba(0,0,0,0.44), 0 2px 8px rgba(0,0,0,0.28)",
      shellShadow: "0 10px 24px rgba(0,0,0,0.45), 0 2px 6px rgba(0,0,0,0.28)",
      tipShadow: "0 6px 18px rgba(0,0,0,0.38)",
      cardInset: "inset 0 1px 0 #FFFFFF0D",
    };
  }

  return {
    dark: false,
    bg: "#F9F9FB",
    surface: "#FDFDFE",
    card: "#FFFFFF",
    raised: "#FFFFFF",
    well: "#ECECEF",
    well2: "#E0E0E5",
    wellHi: "#F6F6F8",
    fill: "#ECECEF",
    fillHover: "#E0E0E5",
    hover: "#1B1C220E",
    pop: "#FFFFFF",
    thumb: "#FFFFFF",
    line: "#1B1C2212",
    line2: "#1B1C2224",
    hi: "#FFFFFFE6",
    scrim: "#11121661",
    text: "#1B1C22",
    text2: "#5F606A",
    text3: "#989AA4",
    inverse: "#1B1C22",
    inverseHover: "#2D2E36",
    onInverse: "#F4F4F6",
    accent,
    accentFill,
    accentFillHover,
    accentDeep,
    accentText,
    accentSoft,
    accentTint,
    onAccent,
    volOn,
    success,
    successText: "#17794D",
    successSoft: mixHex(success, "#FFFFFF", 0.16),
    warning,
    warningText: "#96600A",
    warningSoft: mixHex(warning, "#FFFFFF", 0.18),
    danger,
    dangerText: "#C7283A",
    dangerSoft: mixHex(danger, "#FFFFFF", 0.14),
    dangerSoft2: mixHex(danger, "#FFFFFF", 0.24),
    info,
    infoText: "#1D5FD1",
    winLogo: "#0078D4",
    lockupInk: "#1B1E28",
    offlineBg: "#171717",
    offlineInk: "#7B7B7B",
    crown: "#F0B400",
    crownEdge: "#A87500",
    doodleStroke: "#989AA46B",
    popupShadow: "0 14px 36px rgba(20,22,30,0.16), 0 2px 8px rgba(20,22,30,0.08)",
    shellShadow: "0 5px 12px rgba(20,22,30,0.18), 0 1px 3px rgba(20,22,30,0.08)",
    tipShadow: "0 6px 18px rgba(0,0,0,0.12)",
    cardInset: "inset 0 1.5px 0 #FFFFFFE6",
  };
}

const currentPalette = computed<Palette>(() => computePalette());

const PALETTE_KEYS: ReadonlyArray<keyof Palette> = [
  "dark", "bg", "surface", "card", "raised", "well", "well2", "wellHi",
  "fill", "fillHover", "hover", "pop", "thumb", "line", "line2", "hi", "scrim",
  "text", "text2", "text3", "inverse", "inverseHover", "onInverse",
  "accent", "accentFill", "accentFillHover", "accentDeep", "accentText", "accentSoft", "accentTint", "onAccent", "volOn",
  "success", "successText", "successSoft", "warning", "warningText", "warningSoft",
  "danger", "dangerText", "dangerSoft", "dangerSoft2", "info", "infoText",
  "winLogo", "lockupInk", "offlineBg", "offlineInk", "crown", "crownEdge", "doodleStroke",
  "popupShadow", "shellShadow", "tipShadow", "cardInset",
];

const livePalette = {} as Palette;
for (const key of PALETTE_KEYS) {
  Object.defineProperty(livePalette, key, {
    enumerable: true,
    get: () => currentPalette()[key],
  });
}

export function palette(): Palette {
  return livePalette;
}

export function motionScale(mode: MotionMode): number {
  if (mode === "reduced") return 0;
  if (mode === "full") return 1;
  return reduceMotion() ? 0 : 1;
}

export function switchStyles(p: Palette, checked = false, disabled = false, scaled = 1) {
  return {
    trackStyle: {
      width: 44,
      height: 26,
      borderRadius: 999,
      padding: 3,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "flex-start" as const,
      backgroundColor: checked ? p.accent : p.well2,
      opacity: disabled ? 0.45 : 1,
      transitionProperty: "background-color, opacity",
      transitionDuration: Math.round(240 * scaled),
      transitionTimingFunction: (scaled > 0 ? "cubic-bezier(0.22, 1, 0.36, 1)" : "linear") as "cubic-bezier(0.22, 1, 0.36, 1)" | "linear",
    },
    thumbStyle: {
      width: 26,
      height: 20,
      borderRadius: 999,
      backgroundColor: p.thumb,
      transform: [{ translateX: checked ? 12 : 0 }],
      boxShadow: p.dark ? "0 1px 2px rgba(0,0,0,0.35)" : "0 1px 2px rgba(20,22,30,0.14)",
      transitionProperty: "transform",
      transitionDuration: scaled > 0 ? undefined : 0,
      transitionTimingFunction: (scaled > 0 ? "spring(260, 24)" : "linear") as "spring(260, 24)" | "linear",
    },
  };
}

export function chartColors(p: Palette): string[] {
  return [p.info, p.success, p.warning, "#C77DFF", p.danger, "#14B8A6", "#FF7A2F"];
}
