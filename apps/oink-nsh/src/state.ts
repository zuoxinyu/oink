import { platform, signal, Storage } from "nsh";
import { Oink } from "oink-native";
import { call, messageOf } from "./api";
import { setLanguageChoice, tr } from "./i18n";
import type { InputTransform, KeyTarget } from "./keymap";
import { applyThemePrefs, type MotionMode } from "./theme";
import { toast } from "./toast";

export interface CardAction { kind: string; command?: string; token?: string; reason?: string }
export interface ExitVolume {
  receiverDevice: string;
  versionToken: string;
  volumePercent: number | null;
  muted: boolean | null;
  canSet: boolean;
}
export interface EmergencyDelivery {
  recipients: Array<{ device: string; state: string; cleanupPending?: boolean }>;
}
export interface CardActions {
  screenShared?: CardAction;
  screenLocal?: CardAction;
  mouseDisabled?: CardAction;
  mouseLocal?: CardAction;
  mouseShared?: CardAction;
  keyboardDisabled?: CardAction;
  keyboardEnabled?: CardAction;
  keyboardLocal?: CardAction;
  keyboardShared?: CardAction;
  clipboardLocal?: CardAction;
  clipboardShared?: CardAction;
  forwardingEnabled?: CardAction;
  forwardingDisabled?: CardAction;
  [key: string]: CardAction | undefined;
}
export interface Card {
  device: string;
  name: string;
  os: string;
  logo?: string;
  isSelf: boolean;
  section: "this_device" | "online" | "offline";
  lastSeenMs?: number | null;
  connection?: {
    kind: string;
    reason?: string;
    signal?: { kind?: string; rttMs?: number | null; bars?: number; colour?: string };
  };
  status: null | {
    accessibilityGranted?: boolean | null;
    cursor?: { icon?: string; lockedDevice?: string | null; context?: string };
    screen: { configuredMode?: string; icon?: string; action: CardAction; fault?: { code?: string; problem?: { code?: string } | null } | null };
    mouse: { configuredMode?: string; icon?: string; action: CardAction; fault?: { code?: string; problem?: { code?: string } | null } | null };
    keyboard: { configuredMode?: string; icon?: string; disabled?: boolean; action: CardAction; fault?: { code?: string; problem?: { code?: string } | null } | null };
    clipboard: { configuredMode?: string; icon?: string; action: CardAction; fault?: { code?: string; problem?: { code?: string } | null } | null };
    speaker: {
      configuredMode?: string | null;
      icon?: string;
      forwardingEnabled?: boolean | null;
      activity?: string;
      receiverDevice?: string | null;
      action: CardAction;
      makeExitAction: CardAction;
      forwardingControlsToken?: string | null;
      forwarding?: { volumePercent: number; muted: boolean } | null;
      localOutput?: { volumePercent: number; muted: boolean } | null;
      fault?: { code?: string; problem?: { code?: string } | null } | null;
    };
    microphone: {
      mode: string;
      permissionGranted: boolean;
      virtualReady: boolean;
      muted?: boolean;
      sourceDevice?: string | null;
      shareAction: CardAction;
      localAction: CardAction;
      receiveAction: CardAction;
      controlsToken?: string | null;
      forwarding?: { volumePercent: number; muted: boolean } | null;
      fault?: { code?: string; problem?: { code?: string } | null } | null;
    };
    game: { preference?: string | null; active?: boolean | null; detected?: boolean | null; actions: { auto: CardAction; on: CardAction; off: CardAction } };
    actions: CardActions;
  };
  pause: { paused: boolean; reason?: string; action: CardAction; canResume?: boolean } | null;
}

export interface Screen {
  key: { device: string; display: string };
  device_name: string;
  display: { name: string; pixel_width?: number; pixel_height?: number; bounds?: { x?: number; y?: number; w: number; h: number } };
  size: { w: number; h: number };
  origin: { x: number; y: number };
  hidden: boolean;
  device_disabled?: boolean;
  online: boolean;
  os?: string;
  remote_gain?: number;
}

export const status = signal("正在连接服务…");
export const version = signal("");
export const build = signal<string | null>(null);
export const cards = signal<Card[]>([]);
export const cardRtts = signal<Record<string, number | null>>({});
export const exitVolume = signal<ExitVolume | null>(null);
export const emergencyDelivery = signal<EmergencyDelivery | null>(null);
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
export const blocked = signal<any[]>([]);
export const received = signal<any>(null);
export const cacheBytes = signal<number | null>(null);
export const proxyCacheBytes = signal<number>(0);
export const autoUnlock = signal<any>(null);
export const micPlugin = signal<any>(null);
export const quality = signal<any>(null);
export const audioQuality = signal<any>(null);
export const diagnostics = signal<any>(null);
export const permissions = signal<any[]>([]);
export const fileProvider = signal<any>(null);
export const routesMap = signal<Record<string, any>>({});
export const onboarding = signal(false);
export const onboardingReplay = signal(false);
export const wallpapers = signal<Record<string, string>>({});
export const compactLayout = signal(true);
export const hideSponsor = signal(false);
export const motionMode = signal<MotionMode>("auto");
export const keymapTarget = signal<KeyTarget>(platform.os === "macos" ? "windows" : "macos");
export const upgradeOpen = signal(false);
export const addressDevice = signal<Card | null>(null);
export const addressList = signal<string[]>([]);
export const addressPending = signal(false);
export const addressProblem = signal<string | null>(null);
export const localVolumeDraft = signal<Record<string, number>>({});

const PREFS_KEY = "oink:prefs";

export async function loadPresentationPrefs() {
  try {
    const raw = await Storage.getItem(PREFS_KEY);
    if (!raw) return;
    const stored = JSON.parse(raw) as Record<string, unknown>;
    if (stored.motion === "auto" || stored.motion === "reduced" || stored.motion === "full") motionMode.set(stored.motion);
    if (typeof stored.hide_sponsor === "boolean") hideSponsor.set(stored.hide_sponsor);
    if (typeof stored.compact_layout === "boolean") compactLayout.set(stored.compact_layout);
    if (stored.keymap_target === "macos" || stored.keymap_target === "windows" || stored.keymap_target === "android") {
      keymapTarget.set(stored.keymap_target);
    }
  } catch {
    // Ignore storage read failures in headless or restricted environments.
  }
}

export function savePresentation(patch: {
  motion?: MotionMode;
  hide_sponsor?: boolean;
  compact_layout?: boolean;
  keymap_target?: KeyTarget;
}) {
  if (patch.motion !== undefined) motionMode.set(patch.motion);
  if (patch.hide_sponsor !== undefined) hideSponsor.set(patch.hide_sponsor);
  if (patch.compact_layout !== undefined) compactLayout.set(patch.compact_layout);
  if (patch.keymap_target !== undefined) keymapTarget.set(patch.keymap_target);
  const payload = {
    motion: motionMode(),
    hide_sponsor: hideSponsor(),
    compact_layout: compactLayout(),
    keymap_target: keymapTarget(),
  };
  void Storage.setItem(PREFS_KEY, JSON.stringify(payload)).catch(() => undefined);
}

const noticeSignatures = new Map<string, string>();

function alertTitle(kind: any): string {
  switch (kind?.type) {
    case "display_info_unavailable":
    case "display_enumeration_failed":
      return tr("无法读取显示器信息");
    case "secure_input":
      return tr("安全输入已启用，键盘共享暂不可用");
    case "new_screen":
      return tr("检测到新屏幕，请检查排列");
    case "group_state_unreadable":
      return tr("无法读取设备组状态");
    case "peer_offline":
      return tr("设备已离线");
    case "emergency_stop":
      return tr("已收到暂停设备组共享指令");
    default:
      return tr("共享状态需要注意");
  }
}

export function syncStatusNotices() {
  const ov = overview();
  const cov = emergencyDelivery();
  const entries: Array<{ id: string; title: string; description?: string; tone: "info" | "warning" | "danger"; duration: number }> = [];
  for (const alert of ov?.alerts ?? []) {
    if (alert?.kind?.type === "permission_missing") continue;
    const displayDevice = alert?.kind?.type === "display_enumeration_failed"
      ? alert.kind.device
      : alert?.kind?.type === "display_info_unavailable"
        ? alert.kind.screen?.device
        : null;
    if (displayDevice != null && displayDevice !== ov?.this_device?.id) continue;
    entries.push({
      id: `status:${alert.id}`,
      title: alertTitle(alert.kind),
      description: alert.problem?.code ? tr(alert.problem.code) : undefined,
      tone: alert.level === "error" ? "danger" : alert.level === "warning" ? "warning" : "info",
      duration: alert.kind?.type === "group_state_unreadable" ? 0 : 5000,
    });
  }
  if (ov?.pause?.paused && ov.pause.reason === "input_backlog") {
    entries.push({
      id: "status:input-backlog",
      title: tr("输入积压超过 5 秒，已暂停共享"),
      description: tr("已丢弃积压的输入。准备好后可恢复本机共享。"),
      tone: "warning",
      duration: 0,
    });
  }
  if (cov) {
    const confirmed = cov.recipients.filter((r) => r.state === "confirmed").length;
    const unconfirmed = cov.recipients.filter((r) => r.state === "unreachable" || r.state === "unconfirmed").length;
    const parts = [tr("{0}/{1} 已确认", confirmed, cov.recipients.length), tr("{0} 未确认", unconfirmed)];
    if (cov.recipients.some((r) => r.cleanupPending)) parts.push(tr("清理未完成"));
    entries.push({
      id: "status:emergency-delivery",
      title: tr("暂停指令送达"),
      description: parts.join(" · "),
      tone: "info",
      duration: 4500,
    });
  }
  const activeIds = new Set(entries.map((entry) => entry.id));
  for (const id of noticeSignatures.keys()) {
    if (!activeIds.has(id)) {
      toast.dismiss(id);
      noticeSignatures.delete(id);
    }
  }
  for (const entry of entries) {
    const sig = JSON.stringify([entry.title, entry.description, entry.tone]);
    if (noticeSignatures.get(entry.id) === sig) continue;
    noticeSignatures.set(entry.id, sig);
    toast[entry.tone]({ id: entry.id, title: entry.title, description: entry.description, duration: entry.duration });
  }
}

let cardsStream: string | null = null;
let cardsRevision = "";
let signalsSampledAt = -1;
let pairingListener: (() => void) | null = null;
let showWindowListener: (() => void) | null = null;
let alreadyRunningListener: (() => void) | null = null;

export const alreadyRunning = signal(false);

export function setPairingListener(fn: (() => void) | null) {
  pairingListener = fn;
}

export function setShowWindowListener(fn: (() => void) | null) {
  showWindowListener = fn;
}

export function setAlreadyRunningListener(fn: (() => void) | null) {
  alreadyRunningListener = fn;
}

export function setLiveViews(views: {
  stats: boolean;
  card_signals: boolean;
  group_quality: boolean;
  audio_quality: boolean;
  diagnostics: boolean;
}) {
  return Oink.setLiveViews(JSON.stringify(views)).catch(() => undefined);
}

function acceptCardsSnapshot(view: any): boolean {
  if (!view || !Array.isArray(view.cards)) return false;
  const rev = typeof view.revision === "string" ? view.revision : "";
  const st = typeof view.stream === "string" ? view.stream : null;
  if (st !== null && cardsStream !== null && st !== cardsStream) return false;
  if (rev && cardsRevision && /^\d+$/.test(rev) && /^\d+$/.test(cardsRevision)) {
    if (st === cardsStream && BigInt(rev) <= BigInt(cardsRevision)) return false;
  }
  if (st !== cardsStream || rev !== cardsRevision) {
    cardsStream = st;
    cardsRevision = rev;
    signalsSampledAt = -1;
  }
  const seeded: Record<string, number | null> = {};
  for (const card of view.cards as Card[]) {
    seeded[card.device] = card.connection?.kind === "online" ? (card.connection.signal?.rttMs ?? null) : null;
  }
  cards.set(view.cards);
  cardRtts.set(seeded);
  exitVolume.set(view.exitVolume ?? null);
  emergencyDelivery.set(view.emergencyDelivery ?? null);
  return true;
}

function adoptQuality(
  target: typeof quality,
  next: any,
) {
  if (!next) return;
  const prev = target();
  if (
    !prev
    || next.revision > prev.revision
    || (next.revision === prev.revision && next.sampled_at_ms >= prev.sampled_at_ms)
  ) {
    target.set(next);
  }
}

function applyOverview(nextOverview: any) {
  if (!nextOverview) return;
  overview.set(nextOverview);
  selfId.set(nextOverview?.this_device?.id ?? "");
  if (nextOverview?.this_device?.app_version) version.set(nextOverview.this_device.app_version);
  if (!onboardingReplay()) onboarding.set(nextOverview?.onboarding_done === false);
}

function applyPrefs(local: any) {
  if (!local) return;
  prefs.set(local);
  if (local?.ui_language) setLanguageChoice(local.ui_language);
  applyThemePrefs(local?.theme_mode, local?.theme_accent?.light, local?.theme_accent?.dark);
}

function applyGroup(group: any) {
  if (!group) return;
  const self = group?.members?.find((member: any) => member.is_self || member.device?.id === selfId());
  if (self) transform.set(self.input_transform ?? null);
}

function applyCacheUsage(rows: any) {
  if (!Array.isArray(rows)) return;
  const self = rows.find((row: any) => row.device === selfId());
  if (self?.usage) {
    cacheBytes.set(self.usage.total_bytes ?? null);
    proxyCacheBytes.set(self.usage.proxy_bytes ?? 0);
  }
}

export function handleAgentEvent(raw: string) {
  let event: { type?: string; data?: any };
  try {
    event = JSON.parse(raw) as { type?: string; data?: any };
  } catch {
    return;
  }
  const { type, data } = event;
  switch (type) {
    case "__ipc_reconnected":
      void refresh().then(() => pairingListener?.()).catch(() => undefined);
      return;
    case "device_card_signals": {
      if (!data || data.stream !== cardsStream || data.revision !== cardsRevision) return;
      if (typeof data.sampledAtMs === "number" && data.sampledAtMs < signalsSampledAt) return;
      signalsSampledAt = data.sampledAtMs ?? signalsSampledAt;
      const next: Record<string, number | null> = {};
      for (const s of data.signals ?? []) {
        next[s.device] = s.rttMs ?? null;
      }
      const prev = cardRtts();
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      let changed = prevKeys.length !== nextKeys.length;
      if (!changed) {
        for (const k of nextKeys) {
          if (prev[k] !== next[k]) {
            changed = true;
            break;
          }
        }
      }
      if (changed) cardRtts.set(next);
      return;
    }
    case "connection_quality":
      adoptQuality(quality, data);
      return;
    case "audio_quality":
      adoptQuality(audioQuality, data);
      return;
    case "device_cards":
      if (acceptCardsSnapshot(data)) syncStatusNotices();
      return;
    case "blocked_devices":
      blocked.set(data?.snapshot?.devices ?? data?.devices ?? []);
      return;
    case "update_status_changed":
      update.set(data);
      return;
    case "report_status_changed": {
      const prev = report();
      if (prev?.consent?.generation != null && data?.consent?.generation < prev.consent.generation) return;
      report.set(data);
      return;
    }
    case "ui_preferences":
      applyPrefs(data);
      return;
    case "overview":
      applyOverview(data);
      syncStatusNotices();
      return;
    case "pause": {
      const ov = overview();
      if (ov) {
        overview.set({ ...ov, pause: data });
        syncStatusNotices();
      }
      return;
    }
    case "focus": {
      const ov = overview();
      if (ov) overview.set({ ...ov, focus: data });
      return;
    }
    case "group":
      applyGroup(data);
      return;
    case "layout": {
      const nextScreens = data?.geometry?.screens ?? data?.screens ?? [];
      if (Array.isArray(nextScreens) && (nextScreens.length || !screens().length)) {
        if (JSON.stringify(nextScreens) !== JSON.stringify(screens())) screens.set(nextScreens);
      }
      return;
    }
    case "nearby_snapshot":
      nearby.set(data?.rows ?? data?.devices ?? []);
      return;
    case "nearby_changed": {
      const current = nearby();
      const removed = new Set<string>(data?.removed ?? []);
      const upserts: any[] = data?.upserts ?? [];
      const kept = current.filter((row) => !removed.has(row.device) && !upserts.some((u) => u.device === row.device));
      const merged = [...kept, ...upserts].sort((a, b) => (a.device < b.device ? -1 : a.device > b.device ? 1 : 0));
      nearby.set(merged);
      return;
    }
    case "pairing_changed": {
      const prev = pairings() ?? { revision: "0", sessions: [], requests: [] };
      if (data?.revision && prev.revision && /^\d+$/.test(data.revision) && /^\d+$/.test(prev.revision)) {
        if (BigInt(data.revision) < BigInt(prev.revision)) return;
      }
      const nextView = data?.view;
      if (!nextView) return;
      const nextSessions = [...(prev.sessions ?? []).filter((p: any) => p.id !== nextView.id), nextView];
      pairings.set({ ...prev, revision: data.revision ?? prev.revision, sessions: nextSessions });
      pairingListener?.();
      return;
    }
    case "pairing_requests_changed": {
      const prev = pairings() ?? { revision: "0", sessions: [], requests: [] };
      if (data?.revision && prev.revision && /^\d+$/.test(data.revision) && /^\d+$/.test(prev.revision)) {
        if (BigInt(data.revision) < BigInt(prev.revision)) return;
      }
      const nextReqs = data?.requests ?? [];
      pairings.set({ ...prev, revision: data.revision ?? prev.revision, requests: nextReqs });
      requests.set(nextReqs);
      pairingListener?.();
      return;
    }
    case "pairing_completed":
    case "pairing_failed":
      void refresh().then(() => pairingListener?.()).catch(() => undefined);
      return;
    case "launch_at_login":
      launch.set(data);
      return;
    case "diagnostics_status":
      diagnostics.set(data);
      return;
    case "input_settings":
      input.set(data);
      return;
    case "clipboard_settings":
      clipboard.set(data);
      return;
    case "audio":
      audio.set(data);
      return;
    case "permissions":
      permissions.set(Array.isArray(data) ? data : []);
      return;
    case "received_files_usage":
      received.set(data);
      return;
    case "cache_usage":
      applyCacheUsage(data);
      return;
    case "layout_profiles": {
      const prev = profiles();
      if (
        prev
        && data
        && prev.epoch === data.epoch
        && /^\d+$/.test(String(data.sequence ?? ""))
        && /^\d+$/.test(String(prev.sequence ?? ""))
        && BigInt(data.sequence) <= BigInt(prev.sequence)
      ) {
        return;
      }
      profiles.set(data);
      return;
    }
    case "layout_profile_operation":
      if (data?.state) {
        const next = data.state;
        const prev = profiles();
        if (
          prev
          && prev.epoch === next.epoch
          && /^\d+$/.test(String(next.sequence ?? ""))
          && /^\d+$/.test(String(prev.sequence ?? ""))
          && BigInt(next.sequence) <= BigInt(prev.sequence)
        ) {
          return;
        }
        profiles.set(next);
      }
      return;
    case "wallpapers":
      void call<Array<{ key: { device: string; display: string }; image: string }>>("wallpapers", { refresh: false })
        .then((papers) => {
          wallpapers.set(Object.fromEntries((papers ?? []).map((item) => [`${item.key.device}:${item.key.display}`, item.image])));
        })
        .catch(() => undefined);
      return;
    case "no_shared_microphone":
      toast.info({ title: tr("当前没有设备共享麦克风") });
      return;
    case "emergency_stop":
      void refreshCardsOnly().catch(() => undefined);
      return;
    case "show_window":
      showWindowListener?.();
      return;
    default:
      return;
  }
}

export async function refreshCardsOnly() {
  const view = await call<{ cards: Card[]; exitVolume?: ExitVolume | null; emergencyDelivery?: EmergencyDelivery | null; stream?: string; revision?: string }>("device_cards");
  acceptCardsSnapshot(view);
}

let refreshInFlight: Promise<void> | null = null;

export async function refresh() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = refreshNow().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function refreshNow() {
  await refreshCardsOnly();
  const nextOverview = await call<any>("overview");
  applyOverview(nextOverview);
  try {
    const layout = await call<any>("layout");
    const nextScreens = layout?.geometry?.screens ?? layout?.screens ?? [];
    if (Array.isArray(nextScreens) && (nextScreens.length || !screens().length)) screens.set(nextScreens);
  } catch (error) {
    fail(error);
  }
  const local = await call<any>("ui_preferences");
  applyPrefs(local);
  const [nextInput, nextClip, nextAudio, nextLaunch, nextReport, nextDiag, nextUpdate, nextProfiles, group, near, pairs, blockedResp, perms, papers, files] = await Promise.all([
    call<any>("input_settings").catch(() => null),
    call<any>("clipboard_settings").catch(() => null),
    call<any>("audio_status").catch(() => null),
    call<any>("launch_at_login_status").catch(() => null),
    call<any>("report_status").catch(() => null),
    call<any>("diagnostics_status").catch(() => null),
    call<any>("query_update_status").catch(() => null),
    call<any>("layout_profiles").catch(() => null),
    call<{ members?: { device: { id: string }; is_self?: boolean; input_transform?: InputTransform | null }[] }>("group").catch(() => null),
    call<{ rows?: any[]; devices?: any[] }>("nearby").catch(() => ({ rows: [] })),
    call<any>("pairings").catch(() => ({ requests: [] })),
    call<any>("blocked_devices").catch(() => ({ devices: [] })),
    call<any[]>("permissions").catch(() => []),
    call<Array<{ key: { device: string; display: string }; image: string }>>("wallpapers", { refresh: false }).catch(() => []),
    call<any>("file_provider_status").catch(() => null),
  ]);
  if (nextInput) input.set(nextInput);
  if (nextClip) clipboard.set(nextClip);
  if (nextAudio) audio.set(nextAudio);
  launch.set(nextLaunch);
  report.set(nextReport);
  diagnostics.set(nextDiag);
  update.set(nextUpdate);
  profiles.set(nextProfiles);
  const self = group?.members?.find((member) => member.is_self || member.device?.id === selfId());
  transform.set(self?.input_transform ?? null);
  nearby.set(near?.rows ?? (near as { devices?: any[] } | null)?.devices ?? []);
  pairings.set(pairs);
  requests.set(pairs?.requests ?? []);
  await refreshNetwork();
  blocked.set(blockedResp?.devices ?? blockedResp?.rows ?? []);
  permissions.set(Array.isArray(perms) ? perms : []);
  fileProvider.set(files);
  wallpapers.set(Object.fromEntries((papers ?? []).map((item) => [`${item.key.device}:${item.key.display}`, item.image])));
  syncStatusNotices();
  status.set("");
}

export async function boot() {
  await loadPresentationPrefs();
  try {
    const info = JSON.parse(await Oink.start()) as {
      version?: string;
      build?: string | null;
      already_running?: boolean;
    };
    if (info.already_running) {
      alreadyRunning.set(true);
      alreadyRunningListener?.();
      return;
    }
    alreadyRunning.set(false);
    version.set(info.version ?? "");
    build.set(info.build ?? null);
    await refresh();
  } catch (error) {
    status.set(messageOf(error));
  }
}

export async function savePrefs(patch: Record<string, unknown>) {
  const prev = prefs();
  const next = { ...(prev ?? {}), ...patch };
  applyPrefs(next);
  try {
    const updated = await call<any>("set_ui_preferences", { settings: patch });
    if (updated) applyPrefs(updated);
    await refresh();
  } catch (error) {
    if (prev) applyPrefs(prev);
    throw error;
  }
}

export async function saveInput(patch: Record<string, unknown>) {
  const prev = input();
  const optimistic: Record<string, unknown> = { ...(prev ?? {}), ...patch };
  if ("accept_contacts" in patch) {
    optimistic.touchpad_injection_enabled = patch.accept_contacts;
  }
  input.set(optimistic);
  try {
    await call("set_input_settings", { settings: patch });
    await refresh();
  } catch (error) {
    if (prev) input.set(prev);
    throw error;
  }
}

export function friendlyError(error: unknown): string {
  const raw = messageOf(error);
  try {
    const parsed = JSON.parse(raw) as { problem?: { code?: string }; error?: { code?: string }; detail?: string };
    const code = parsed.problem?.code ?? parsed.error?.code;
    if (code) return tr(PROBLEM_TEXT[code] ?? code);
    if (parsed.detail) return parsed.detail;
  } catch {
    // Plain error message
  }
  return raw;
}

const PROBLEM_TEXT: Record<string, string> = {
  unavailable: "不可用",
  offline: "设备已离线",
  backend_failed: "后台服务异常",
  permission_required: "系统权限未授予",
  permission_denied: "系统权限被拒绝",
  stale_revision: "状态已变化，请重试",
  route_changed: "音频路由已变化",
  unsupported: "不支持此操作",
  persistence_failed: "无法保存到磁盘",
  invalid_address: "地址格式无效",
  timeout: "连接超时",
};

export function fail(error: unknown, title?: string) {
  const description = friendlyError(error);
  toast.danger({ title: title ?? tr("操作失败"), description });
}

function adoptNetwork(net: any) {
  if (!net) return;
  const payload = Array.isArray(net.addresses) || net.port != null ? net : net.data ?? net;
  if (payload && (Array.isArray(payload.addresses) || payload.port != null)) network.set(payload);
}

export async function refreshNetwork() {
  adoptNetwork(await call<any>("network_info").catch(() => null));
}

export function localIps() {
  const list = network()?.addresses;
  if (!Array.isArray(list)) return [] as string[];
  return list.map((item: any) => (typeof item === "string" ? item : String(item?.ip ?? item?.address ?? ""))).filter(Boolean);
}

export function requestId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof c?.getRandomValues === "function") {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function assertControlReply(reply: any) {
  if (reply?.type !== "device_control_completed") return;
  const outcome = reply.data?.result?.outcome;
  if (outcome === "failed" || outcome === "refused") {
    const reason = reply.data?.result?.reason ?? outcome;
    throw new Error(typeof reason === "string" ? reason : JSON.stringify(reason));
  }
}

/** Matches apps/oink/src/devices/project.ts resourceAction (camelCase contract keys). */
export function deviceAction(card: Card, resource: string, desired: string): CardAction | null {
  const s = card.status;
  if (resource === "pause") return card.pause?.action ?? null;
  if (!s) return null;
  const a = s.actions ?? {};
  switch (resource) {
    case "microphone":
      return desired === "shared" ? s.microphone?.shareAction ?? null : s.microphone?.localAction ?? null;
    case "microphone_receive":
      return s.microphone?.receiveAction ?? null;
    case "game":
      return s.game.actions[desired as "auto" | "on" | "off"] ?? null;
    case "screen":
      return desired === "shared" ? a.screenShared ?? null : a.screenLocal ?? null;
    case "mouse":
      return desired === "disabled" ? a.mouseDisabled ?? null : desired === "shared" ? a.mouseShared ?? null : a.mouseLocal ?? null;
    case "keyboard":
      return desired === "disabled"
        ? a.keyboardDisabled ?? null
        : s.keyboard.disabled
          ? a.keyboardEnabled ?? null
          : desired === "shared"
            ? a.keyboardShared ?? null
            : a.keyboardLocal ?? null;
    case "clipboard":
      return desired === "shared" ? a.clipboardShared ?? null : a.clipboardLocal ?? null;
    case "speaker":
      return desired === "exit"
        ? s.speaker.makeExitAction ?? null
        : desired === "forwarding"
          ? a.forwardingEnabled ?? null
          : s.speaker.configuredMode === "receiver"
            ? s.speaker.action ?? null
            : a.forwardingDisabled ?? null;
    default:
      return null;
  }
}

export async function invokeCardAction(action: CardAction | null | undefined) {
  if (!action || action.kind !== "invoke" || !action.token) return false;
  const reply = await call<any>("invoke_device_card_action", { requestId: requestId(), token: action.token });
  assertControlReply(reply);
  await refresh();
  return true;
}

export async function setSpeakerVolume(card: Card, volumePercent: number, muted: boolean, deferPersistence = false) {
  const s = card.status?.speaker;
  if (!s) return;
  const exit = exitVolume()?.receiverDevice === card.device ? exitVolume() : null;
  const isExit = s.icon === "exit" || s.configuredMode === "receiver";
  if (isExit && exit?.versionToken) {
    const reply = await call<any>("set_exit_volume", {
      requestId: requestId(),
      versionToken: exit.versionToken,
      volumePercent: Math.round(volumePercent),
      muted,
    });
    assertControlReply(reply);
    await refreshCardsOnly();
    return;
  }
  if (s.forwardingControlsToken) {
    const reply = await call<any>("set_forwarding_controls", {
      requestId: requestId(),
      versionToken: s.forwardingControlsToken,
      volumePercent: Math.round(volumePercent),
      muted,
      ...(deferPersistence ? { deferPersistence: true } : {}),
    });
    assertControlReply(reply);
    if (!deferPersistence) await refreshCardsOnly();
  }
}

export async function setMicrophoneVolume(card: Card, volumePercent: number, muted: boolean, deferPersistence = false) {
  const mic = card.status?.microphone;
  if (!mic?.controlsToken) return;
  const reply = await call<any>("set_forwarding_controls", {
    requestId: requestId(),
    versionToken: mic.controlsToken,
    volumePercent: Math.round(volumePercent),
    muted,
    ...(deferPersistence ? { deferPersistence: true } : {}),
  });
  assertControlReply(reply);
  if (!deferPersistence) await refreshCardsOnly();
}

export async function setDevicePause(card: Card, paused: boolean) {
  if (card.isSelf) {
    const reply = await call<any>("set_local_paused", { requestId: requestId(), paused });
    assertControlReply(reply);
  } else if (card.pause?.action?.token) {
    const reply = await call<any>("set_device_paused", { requestId: requestId(), token: card.pause.action.token, paused });
    assertControlReply(reply);
  }
  await refresh();
}

export async function fetchMemberRoutes(device: string) {
  try {
    const value = await call<any>("member_routes", { device });
    if (value) routesMap.set({ ...routesMap(), [device]: value });
  } catch {
    // Ignore transient route fetch errors on hover/open.
  }
}

export async function openAddressEditor(card: Card) {
  addressDevice.set(card);
  addressList.set([]);
  addressProblem.set(null);
  addressPending.set(true);
  try {
    const stored = await call<string[]>("member_addresses", { device: card.device });
    addressList.set(Array.isArray(stored) ? stored : []);
  } catch (error) {
    addressProblem.set(friendlyError(error));
  } finally {
    addressPending.set(false);
  }
}

export async function saveMemberAddress(device: string, ip: string, port: number) {
  addressPending.set(true);
  addressProblem.set(null);
  try {
    await call("set_member_address", { device, address: `${ip}:${port}` });
    addressDevice.set(null);
    await refresh();
  } catch (error) {
    addressProblem.set(friendlyError(error));
  } finally {
    addressPending.set(false);
  }
}

function assertArrangementCommit(reply: any) {
  if (reply && typeof reply === "object" && reply.status === "failed") {
    const detail = reply.error?.message || reply.error?.reason || reply.reason || tr("更新屏幕显示状态失败");
    throw new Error(String(detail));
  }
}

export async function hideScreen(screen: { device: string; display: string }) {
  const state = await call<any>("layout_profiles");
  if (!state?.snapshot || !state?.token) {
    await call("set_screen_hidden", { screen, hidden: true });
    await refresh();
    return;
  }
  const reply = await call<any>("commit_arrangement", {
    request_id: requestId(),
    expected_token: state.token,
    placements: state.snapshot.placements ?? [],
    native_plan_tokens: [],
    disabled: [{ screen, disabled: true }],
  });
  assertArrangementCommit(reply);
  await refresh();
}

export async function setDeviceScreensHidden(device: string, hidden: boolean) {
  const state = await call<any>("layout_profiles");
  if (!state?.snapshot || !state?.token) return;
  if (hidden) {
    const reply = await call<any>("commit_arrangement", {
      request_id: requestId(),
      expected_token: state.token,
      placements: state.snapshot.placements ?? [],
      native_plan_tokens: [],
      disabled: [],
      screen_shared: [{ device, shared: false }],
    });
    assertArrangementCommit(reply);
    await refresh();
    return;
  }
  const snapshotDisabled: Array<{ screen: { device: string; display: string }; disabled: boolean }> =
    Array.isArray(state.snapshot.disabled) ? state.snapshot.disabled : [];
  const disabledPatches = snapshotDisabled
    .filter((entry) => entry.screen?.device === device && entry.disabled)
    .map((entry) => ({ screen: entry.screen, disabled: false }));
  const screenSharedList: Array<{ device: string; shared: boolean }> =
    Array.isArray(state.snapshot.screen_shared) ? state.snapshot.screen_shared : [];
  const sharedEntry = screenSharedList.find((entry) => entry.device === device);
  const card = cards().find((item) => item.device === device);
  const sharedOff =
    sharedEntry?.shared === false
    || (sharedEntry === undefined && (card?.status?.screen.icon === "disabled" || card?.status?.screen.configuredMode === "local"));
  if (!disabledPatches.length && !sharedOff) return;
  const reply = await call<any>("commit_arrangement", {
    request_id: requestId(),
    expected_token: state.token,
    placements: state.snapshot.placements ?? [],
    native_plan_tokens: [],
    disabled: disabledPatches,
    ...(sharedOff ? { screen_shared: [{ device, shared: true }] } : {}),
  });
  assertArrangementCommit(reply);
  await refresh();
}
