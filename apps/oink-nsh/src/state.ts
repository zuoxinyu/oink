import { signal } from "nsh";
import { Oink } from "oink-native";
import { call, messageOf } from "./api";
import { setLanguageChoice } from "./i18n";
import type { InputTransform } from "./keymap";

export interface CardAction { kind: string; command?: string; token?: string; reason?: string }
export interface Card {
  device: string;
  name: string;
  os: string;
  isSelf: boolean;
  section: "this_device" | "online" | "offline";
  status: null | {
    screen: { configuredMode?: string; action: CardAction };
    mouse: { configuredMode?: string; action: CardAction };
    keyboard: { configuredMode?: string; action: CardAction };
    clipboard: { configuredMode?: string; action: CardAction };
    speaker: {
      configuredMode?: string;
      action: CardAction;
      makeExitAction: CardAction;
      forwardingControlsToken?: string | null;
      forwarding?: { volumePercent: number; muted: boolean } | null;
    };
    microphone: {
      mode: string;
      permissionGranted: boolean;
      virtualReady: boolean;
      shareAction: CardAction;
      localAction: CardAction;
      receiveAction: CardAction;
      controlsToken?: string | null;
      forwarding?: { volumePercent: number; muted: boolean } | null;
    };
    game: { preference?: string | null; actions: { auto: CardAction; on: CardAction; off: CardAction } };
    actions: Record<string, CardAction>;
  };
  pause: { paused: boolean; action: CardAction; canResume?: boolean } | null;
}

export interface Screen {
  key: { device: string; display: string };
  device_name: string;
  display: { name: string };
  size: { w: number; h: number };
  origin: { x: number; y: number };
  hidden: boolean;
  online: boolean;
  remote_gain?: number;
}

export const status = signal("正在连接服务…");
export const version = signal("");
export const cards = signal<Card[]>([]);
export const screens = signal<Screen[]>([]);
export const overview = signal<any>(null);
export const prefs = signal<any>(null);
export const input = signal<any>(null);
export const clipboard = signal<any>(null);
export const audio = signal<any>(null);
export const launch = signal<any>(null);
export const report = signal<any>(null);
export const update = signal<any>(null);
export const profiles = signal<any>(null);
export const transform = signal<InputTransform | null>(null);
export const selfId = signal("");
export const nearby = signal<any[]>([]);
export const requests = signal<any[]>([]);
export const pairings = signal<any>(null);
export const network = signal<any>(null);
export const blocked = signal<any>(null);
export const received = signal<any>(null);
export const cacheBytes = signal<number | null>(null);
export const autoUnlock = signal<any>(null);
export const micPlugin = signal<any>(null);
export const quality = signal<any>(null);
export const audioQuality = signal<any>(null);
export const onboarding = signal(false);

export async function refresh() {
  const view = await call<{ cards: Card[] }>("device_cards");
  cards.set(view.cards ?? []);
  const nextOverview = await call<any>("overview");
  overview.set(nextOverview);
  selfId.set(nextOverview?.this_device?.id ?? "");
  onboarding.set(nextOverview?.onboarding_done === false);
  const layout = await call<{ geometry: { screens: Screen[] } }>("layout");
  screens.set(layout.geometry?.screens ?? []);
  const local = await call<any>("ui_preferences");
  prefs.set(local);
  if (local?.ui_language) setLanguageChoice(local.ui_language);
  input.set(await call<any>("input_settings"));
  clipboard.set(await call<any>("clipboard_settings"));
  audio.set(await call<any>("audio_status"));
  launch.set(await call<any>("launch_at_login_status").catch(() => null));
  report.set(await call<any>("report_status").catch(() => null));
  update.set(await call<any>("query_update_status").catch(() => null));
  profiles.set(await call<any>("layout_profiles").catch(() => null));
  const group = await call<{ members?: { device: { id: string }; is_self?: boolean; input_transform?: InputTransform | null }[] }>("group").catch(() => null);
  const self = group?.members?.find((member) => member.is_self || member.device?.id === selfId());
  transform.set(self?.input_transform ?? null);
  const near = await call<{ rows?: any[]; devices?: any[] }>("nearby");
  nearby.set(near.rows ?? near.devices ?? []);
  const pairs = await call<any>("pairings");
  pairings.set(pairs);
  requests.set(pairs.requests ?? []);
  network.set(await call<any>("network_info").catch(() => null));
  blocked.set(await call<any>("blocked_devices").catch(() => null));
  status.set("");
}

export async function boot() {
  try {
    const info = JSON.parse(await Oink.start()) as { version?: string };
    version.set(info.version ?? "");
    await refresh();
  } catch (error) {
    status.set(messageOf(error));
  }
}

export async function savePrefs(patch: Record<string, unknown>) {
  await call("set_ui_preferences", { settings: patch });
  await refresh();
}

export async function saveInput(patch: Record<string, unknown>) {
  await call("set_input_settings", { settings: patch });
  await refresh();
}

export function fail(error: unknown) {
  status.set(messageOf(error));
}

export function requestId() {
  return `nsh-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}
