import { isMac } from "./platform";

const hid = (usage: number) => (7 << 16) | usage;
const usage: Record<string, number> = {
  control: hid(224), ctrl: hid(224), shift: hid(225), option: hid(226), alt: hid(226),
  command: hid(227), win: hid(227), caps: hid(57), fn: 0xff0003, none: 0,
  rightCtrl: hid(228), rightShift: hid(229), rightAlt: hid(230), rightWin: hid(231),
};

export type KeyTarget = "macos" | "windows" | "android";
export type KeyPreset = "mac" | "win" | "android" | "custom";

export interface KeyMapping { from: number; to: number }
export interface KeyboardMapping {
  preset: "win_feel" | "mac_feel" | "custom" | "none";
  table: KeyMapping[];
  caps_tap_hold?: { tap: number; hold: number } | null;
  saved_custom?: { table: KeyMapping[]; caps_hold?: number | null; caps_split: boolean; allow_fn: boolean } | null;
}
export interface TargetTransform { reverse_wheel: boolean; keyboard: KeyboardMapping }
export interface InputTransform {
  macos: TargetTransform;
  windows: TargetTransform;
  android?: TargetTransform | null;
  overrides: { target: string; reverse_wheel: boolean | null; keyboard: KeyboardMapping | null }[];
}

const keyCode = (key: string) => usage[key] ?? Number(key.replace(/^hid:/, ""));

function hostSources() {
  return isMac ? ["control", "option", "command", "shift", "caps"] : ["ctrl", "win", "alt", "shift", "caps"];
}

/** Host-aware tables from original `feelMap` / `presetMap`. */
export function feelMap(target: KeyTarget, feel: Exclude<KeyPreset, "custom">): Record<string, string> {
  if (isMac) {
    if (feel !== "android" && target === "windows") {
      return feel === "mac"
        ? { control: "win", option: "alt", command: "ctrl", shift: "shift", caps: "caps" }
        : { control: "ctrl", option: "win", command: "alt", shift: "shift", caps: "caps" };
    }
    if (target === "android" && feel === "android") {
      return { control: "ctrl", option: "win", command: "alt", shift: "shift", caps: "caps" };
    }
    if (target === "android" && feel === "mac") {
      return { control: "win", option: "alt", command: "ctrl", shift: "shift", caps: "caps" };
    }
    const keys = target === "macos"
      ? { control: "control", option: "option", command: "command" }
      : { control: "ctrl", option: "alt", command: "win" };
    return { ...keys, shift: "shift", caps: "caps" };
  }
  if (feel !== "android" && target === "macos") {
    return feel === "win"
      ? { ctrl: "command", win: "control", alt: "option", shift: "shift", caps: "caps" }
      : { ctrl: "control", win: "option", alt: "command", shift: "shift", caps: "caps" };
  }
  const keys = target === "macos" ? { ctrl: "control", win: "command", alt: "option" } : { ctrl: "ctrl", win: "win", alt: "alt" };
  return { ...keys, shift: "shift", caps: "caps" };
}

export function feelChoices(target: KeyTarget): KeyPreset[] {
  const local: KeyPreset = isMac ? "mac" : "win";
  const dest: KeyPreset = target === "macos" ? "mac" : target === "windows" ? "win" : "android";
  return [...new Set<KeyPreset>([local, dest]), "custom"];
}

export function readPreset(transform: InputTransform | null, target: KeyTarget): KeyPreset {
  const preset = transform?.[target]?.keyboard.preset ?? transform?.macos.keyboard.preset;
  if (preset === "custom" || preset === "none") return "custom";
  if (preset === "mac_feel") return "mac";
  if (preset === "win_feel") return target === "android" ? "android" : "win";
  return isMac ? "mac" : "win";
}

export function readMap(transform: InputTransform | null, target: KeyTarget): Record<string, string> {
  const table = transform?.[target]?.keyboard.table ?? [];
  const names = target === "macos" ? ["control", "option", "command", "shift", "caps", "none"] : ["ctrl", "win", "alt", "shift", "caps", "none"];
  const name = (code: number) => names.find((item) => usage[item] === code) ?? `hid:${code}`;
  const sources = hostSources();
  return Object.fromEntries(sources.map((source) => {
    const found = table.find((item) => item.from === usage[source]);
    return [source, found ? name(found.to) : source];
  }));
}

export function writePreset(current: InputTransform, target: KeyTarget, preset: KeyPreset, custom: Record<string, string>): InputTransform {
  const row = current[target] ?? { reverse_wheel: current.macos.reverse_wheel, keyboard: { preset: "none", table: [], caps_tap_hold: null, saved_custom: null } };
  const entries = preset === "custom" ? Object.entries(custom) : Object.entries(feelMap(target, preset));
  const table = entries.flatMap(([from, to]) => {
    const mapped = { from: usage[from], to: keyCode(to) };
    if (mapped.from >= hid(224) && mapped.from <= hid(227) && mapped.to >= hid(224) && mapped.to <= hid(227)) {
      return [mapped, { from: mapped.from + 4, to: mapped.to + 4 }];
    }
    return [mapped];
  });
  const keyboard: KeyboardMapping = {
    preset: preset === "custom" ? "custom" : preset === "mac" ? "mac_feel" : "win_feel",
    table,
    caps_tap_hold: null,
    saved_custom: preset === "custom" ? { table, caps_hold: null, caps_split: false, allow_fn: false } : row.keyboard.saved_custom ?? null,
  };
  return { ...current, [target]: { ...row, keyboard } };
}

export function writeWheel(current: InputTransform, reverse: boolean): InputTransform {
  return {
    ...current,
    macos: { ...current.macos, reverse_wheel: reverse },
    windows: { ...current.windows, reverse_wheel: reverse },
    android: current.android ? { ...current.android, reverse_wheel: reverse } : current.android,
    overrides: current.overrides.filter((item) => item.keyboard !== null).map((item) => ({ ...item, reverse_wheel: null })),
  };
}
