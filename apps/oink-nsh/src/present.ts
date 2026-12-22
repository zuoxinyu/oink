import { tr } from "./i18n";
import type { Palette } from "./theme";
import { exitVolume, type Card } from "./state";

export type Tone = "accent" | "muted" | "good" | "bad" | "warn";

export function toneColor(tone: Tone, p: Palette) {
  if (tone === "good") return p.success;
  if (tone === "bad") return p.danger;
  if (tone === "warn") return p.warning;
  if (tone === "accent") return p.accent;
  return p.text3;
}

export function shareTone(icon?: string): Tone {
  if (icon === "shared") return "good";
  if (icon === "disabled") return "bad";
  if (icon === "fault" || icon === "unknown") return "warn";
  return "muted";
}

export function isMobileOs(os: string) {
  return os === "android" || os === "ios";
}

export function volumeWaves(volume: number) {
  return volume <= 0 ? 0 : volume <= 33 ? 1 : volume <= 66 ? 2 : volume <= 100 ? 3 : 4;
}

export function latencyNumber(latency: number) {
  return Math.min(999, Math.round(latency));
}

export function signalLevel(latency: number): 1 | 2 | 3 {
  return latency < 20 ? 3 : latency <= 50 ? 2 : 1;
}

export function latencyTone(latency: number | null): "good" | "fair" | "poor" | "off" {
  if (latency === null) return "off";
  const level = signalLevel(latency);
  return level === 3 ? "good" : level === 2 ? "fair" : "poor";
}

export function cardLatency(card: Card) {
  const rtt = card.connection?.signal?.rttMs;
  return typeof rtt === "number" ? rtt : null;
}

export function formatLastSeen(t: number | null | undefined, now = Date.now()): string {
  if (t == null) return tr("未知");
  const diff = Math.max(0, now - t);
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  if (diff < MIN) return tr("刚刚");
  if (diff < HOUR) return tr("{0} 分钟前", Math.floor(diff / MIN));
  if (diff < DAY) return tr("{0} 小时前", Math.floor(diff / HOUR));
  return tr("{0} 天前", Math.floor(diff / DAY));
}

export function offlineReasonText(reason?: string): string {
  switch (reason) {
    case "connecting": return tr("正在连接");
    case "address_stale": return tr("设备地址已失效");
    case "protocol_incompatible": return tr("协议版本不兼容");
    default: return tr("设备已离线");
  }
}

const FAULT_TEXT: Record<string, string> = {
  permission_required: "系统权限未授予",
  permission_denied: "系统权限被拒绝",
  capture_unavailable: "共享功能不可用",
  injection_unavailable: "无法注入输入",
  secure_input: "安全输入已启用",
  device_unavailable: "设备不可用",
  cleanup_failed: "清理未完成",
  unsupported: "不支持此操作",
  backend_failed: "后台服务异常",
  resource_fault: "共享功能不可用",
};

export function faultReason(resource: { icon?: string; fault?: { code?: string; problem?: { code?: string } | null } | null } | undefined) {
  const pick = (code?: string) => (code && code !== "none" && code !== "unrecognized" && code !== "unspecified" ? code : null);
  const code = pick(resource?.fault?.code) ?? pick(resource?.fault?.problem?.code);
  if (!code) return tr("状态未知");
  return tr(FAULT_TEXT[code] ?? code);
}

export function microphoneMode(card: Card): "local" | "receiver" | "source" {
  const mic = card.status?.microphone;
  if (mic?.mode === "source") return "source";
  if (mic?.virtualReady && (mic.mode === "receiver" || mic.mode === "idle")) return "receiver";
  return "local";
}

export function speakerInfo(card: Card) {
  const sp = card.status?.speaker;
  const exit = exitVolume()?.receiverDevice === card.device ? exitVolume() : null;
  const mode = sp?.icon ?? "unused";
  const isExit = mode === "exit" || sp?.configuredMode === "receiver";
  const isForwarding = mode === "forwarding" || mode === "shared";
  const exitUnknown = sp?.configuredMode === "source" && sp?.activity === "unknown";
  const waitingForExit = exitUnknown || sp?.activity === "waiting_for_exit" || (sp?.configuredMode === "source" && sp?.activity === "idle" && !sp?.receiverDevice);
  const selectedExitUnavailable = sp?.activity === "waiting_for_exit" && !!sp?.receiverDevice;
  const volume = exit?.volumePercent ?? sp?.forwarding?.volumePercent ?? sp?.localOutput?.volumePercent ?? 0;
  const muted = exit?.muted ?? sp?.forwarding?.muted ?? sp?.localOutput?.muted ?? false;
  const volumeKnown = exit ? exit.volumePercent !== null : sp?.forwarding != null;
  const mutedKnown = exit ? exit.muted !== null : sp?.forwarding != null;
  const canSetVolume = exit ? exit.canSet : !!sp?.forwardingControlsToken;
  const max = isExit ? 100 : 200;
  return { mode, isExit, isForwarding, waitingForExit, exitUnknown, selectedExitUnavailable, volume, muted, volumeKnown, mutedKnown, canSetVolume, max };
}

export function hasSpeakerVolume(card: Card): boolean {
  const info = speakerInfo(card);
  return (info.isExit || info.isForwarding) && info.volumeKnown && info.mutedKnown && Number.isFinite(info.volume);
}

export function speakerView(card: Card, hasExit = true) {
  const sp = card.status?.speaker;
  const info = speakerInfo(card);
  const mode = info.mode;
  if (mode === "unknown" || mode === "fault") {
    return { tone: "warn" as Tone, waves: 0, muted: false, mark: "warning" as const, label: tr("音频输出：不可用") };
  }
  if (mode === "exit") {
    return {
      tone: "accent" as Tone,
      waves: info.volumeKnown ? volumeWaves(info.volume) : 0,
      muted: info.muted,
      mark: info.muted ? "mute" as const : "receive" as const,
      label: info.muted ? tr("音频输出：出口静音") : tr("音频输出：作为出口"),
    };
  }
  if (mode === "forwarding" || mode === "shared") {
    const waiting = info.waitingForExit || !hasExit;
    return {
      tone: "good" as Tone,
      waves: info.volumeKnown ? volumeWaves(info.volume) : 0,
      muted: info.muted,
      mark: waiting ? "warning" as const : info.muted ? "mute" as const : "send" as const,
      label: waiting
        ? tr("音频输出：{0}", info.exitUnknown ? tr("等待音频出口") : info.selectedExitUnavailable ? tr("所选出口不可用") : tr("无出口"))
        : info.muted ? tr("音频输出：转发静音") : tr("音频输出：正在转发"),
    };
  }
  const local = sp?.localOutput;
  return {
    tone: "muted" as Tone,
    waves: local ? Math.min(3, volumeWaves(local.volumePercent)) : 0,
    muted: !!local?.muted,
    mark: local?.muted ? "mute" as const : undefined,
    label: !local ? tr("音频输出：本地") : local.muted ? tr("音频输出：本地，已静音") : tr("音频输出：本地，音量 {0}", local.volumePercent),
  };
}

export function microphoneView(card: Card) {
  const mode = microphoneMode(card);
  const mic = card.status?.microphone;
  const faultCode = mic?.fault?.code && mic.fault.code !== "none" ? mic.fault.code : null;
  if (faultCode) {
    return { tone: "warn" as Tone, mark: "warning" as const, label: tr("不可用") };
  }
  if (mode === "source") {
    const muted = !!mic?.forwarding?.muted;
    return { tone: "accent" as Tone, mark: muted ? "mute" as const : "send" as const, label: muted ? tr("发送中，已静音") : tr("发送") };
  }
  if (mode === "receiver") {
    const waiting = mic?.mode === "idle" || mic?.sourceDevice === null;
    return { tone: "good" as Tone, mark: waiting ? "warning" as const : "receive" as const, label: waiting ? tr("当前没有设备共享麦克风") : tr("接收") };
  }
  return { tone: "muted" as Tone, mark: "mute" as const, label: tr("本地") };
}

export function audioTooltipLines(card: Card, kind: "speaker" | "microphone", exitName: string | null): string[] {
  if (isMobileOs(card.os)) {
    if (kind === "speaker") {
      const info = speakerInfo(card);
      const state = info.mode === "unknown" || info.mode === "fault"
        ? tr("扬声器：不可用，{0}", faultReason(card.status?.speaker))
        : info.mode === "exit"
          ? tr("扬声器：出口")
          : info.mode === "forwarding"
            ? exitName ? tr("扬声器：转发到 {0}", exitName) : tr("等待音频出口")
            : tr("扬声器：本地");
      const lines = [state];
      if ((info.isExit || info.isForwarding) && info.canSetVolume) lines.push(tr("单击：{0}", info.muted ? tr("取消静音") : tr("静音")));
      if (info.isExit || info.isForwarding) lines.push(tr("双击：{0}", tr("切回本地")));
      return lines;
    }
    const mode = microphoneMode(card);
    const lines = [mode === "source" ? tr("麦克风：发送") : tr("麦克风：本地")];
    if (mode === "source" && card.status?.microphone.controlsToken) {
      lines.push(tr("单击：{0}", card.status.microphone.forwarding?.muted ? tr("取消静音") : tr("静音")));
    }
    if (mode === "source") lines.push(tr("双击：{0}", tr("切回本地")));
    return lines;
  }

  if (kind === "speaker") {
    const info = speakerInfo(card);
    if (info.mode === "unknown" || info.mode === "fault") {
      return [tr("扬声器：不可用，{0}", faultReason(card.status?.speaker)), tr("单击：{0}", tr("选中设备"))];
    }
    if (info.mode === "exit") {
      return [tr("扬声器：出口"), tr("单击：{0}", info.muted ? tr("取消静音") : tr("静音")), tr("双击：{0}", tr("停止共享"))];
    }
    if (info.mode === "forwarding" || info.mode === "shared") {
      const state = exitName
        ? tr("扬声器：转发到 {0}", exitName)
        : tr("扬声器：不可用，{0}", info.selectedExitUnavailable ? tr("所选出口不可用") : info.exitUnknown ? tr("等待音频出口") : tr("无出口"));
      return [state, tr("单击：{0}", info.muted ? tr("取消静音") : tr("静音")), tr("双击：{0}", tr("停止共享"))];
    }
    return [tr("扬声器：本地"), tr("单击：{0}", tr("发送音频")), tr("双击：{0}", tr("设为音频出口"))];
  }

  const mic = card.status?.microphone;
  const mode = microphoneMode(card);
  const muted = mode === "source" && !!mic?.forwarding?.muted;
  const state = mode === "local" ? tr("麦克风：本地") : mode === "source" ? tr("麦克风：发送") : tr("麦克风：接收");
  const single = mode === "local" ? tr("接收其他设备共享的麦克风") : mode === "source" ? (muted ? tr("取消静音") : tr("静音")) : tr("停止接收");
  const dbl = mode === "source" ? tr("停止共享") : mode === "receiver" ? tr("改为发送") : tr("共享本机麦克风");
  const lines = [state, tr("单击：{0}", single), tr("双击：{0}", dbl)];
  if (mode === "receiver" && (mic?.mode === "idle" || mic?.sourceDevice === null)) {
    lines.push(tr("当前没有设备共享麦克风"));
  }
  return lines;
}

export function routeSummary(routes: any, peer: string): string | null {
  if (!routes?.available || routes.relayed) return null;
  const current = (routes.rows ?? []).find((row: any) => row.current);
  const route = routes.passive
    ? routes.peer_ip ? tr("{0}（{1}） 连入", peer, routes.peer_ip) : null
    : current?.ip;
  if (!route) return null;
  const latency = routes.current_rtt_ms == null ? null : `${latencyNumber(routes.current_rtt_ms)} ms`;
  return [tr("直连"), route, latency].filter(Boolean).join(" · ");
}

export function profileName(name: unknown) {
  if (!name) return tr("默认布局");
  if (typeof name === "string") return name === "Default layout" || name === "默认布局" ? tr("默认布局") : name;
  if (typeof name === "object" && name && "kind" in name) {
    const value = name as { kind?: string; value?: string };
    return value.kind === "default" ? tr("默认布局") : value.value ?? tr("默认布局");
  }
  return tr("默认布局");
}

export const NAME_LIMIT = 32;
export function profileNameProblem(raw: string, taken: readonly string[] = []): string | null {
  const name = raw.trim();
  if (!name) return tr("请输入布局名称");
  if ([...name].length > NAME_LIMIT) return tr("名称最多 {0} 个字符", NAME_LIMIT);
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(name)) return tr("名称不能包含控制字符");
  if (taken.some((t) => t.toLocaleLowerCase() === name.toLocaleLowerCase())) return tr("已有同名布局");
  return null;
}

export function screenPixels(screen: { display?: { pixel_width?: number; pixel_height?: number; bounds?: { w: number; h: number } } }) {
  const w = screen.display?.pixel_width || screen.display?.bounds?.w || 0;
  const h = screen.display?.pixel_height || screen.display?.bounds?.h || 0;
  return { w, h };
}
