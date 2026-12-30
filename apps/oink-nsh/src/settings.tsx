import { Canvas, computed, effect, Image, Scroll, signal, Text, View, type ViewRef } from "nsh";
import { Button, Input, Menu, MenuItem, Select, Slider, Switch, Tooltip } from "nsh/base";
import { Oink } from "oink-native";
import { call } from "./api";
import { language, LANGUAGES, tr } from "./i18n";
import { uiIcon } from "./icons";
import { feelChoices, feelMap, readMap, readPreset, writePreset, writeWheel, type KeyPreset, type KeyTarget } from "./keymap";
import { menuPopupStyle } from "./menu";
import { DUR, enterRise, popupAnimProps, trColors, trEase, useMotionEnabled } from "./motion";
import { DialogFrame, PillButton } from "./pairing";
import { PermissionList, SETTINGS_PERMS } from "./permission-ui";
import { isMac } from "./platform";
import { profileName, profileNameProblem } from "./present";
import {
  audio, audioQuality, autoUnlock, cacheBytes, cards, clipboard, diagnostics, fail, hideSponsor, input, keymapTarget, launch, micPlugin,
  motionMode, prefs, profiles, proxyCacheBytes, quality, received, refresh, report, requestId, saveInput, savePrefs, savePresentation,
  screens, selfId, transform, update, version,
} from "./state";
import { ACCENT_SWATCHES, accentHexSignal, chartColors, motionScale, palette, switchStyles, withAlpha } from "./theme";
import { toast } from "./toast";

export interface SettingsSectionMeta {
  title: string;
  only?: "mac" | "win";
  entries: Array<{ label: string; desc?: string; keywords?: string[]; only?: "mac" | "win" }>;
}

function visibleOnThisOs(only?: "mac" | "win") {
  if (only === "mac") return isMac;
  if (only === "win") return !isMac;
  return true;
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    title: "通用",
    entries: [
      { label: "开机自动启动", desc: "登录系统后自动打开 Oink，在后台保持连接", keywords: ["startup", "login", "autostart"] },
      { label: "在系统托盘展示", desc: "关掉窗口后，也能从任务栏右侧的托盘图标打开菜单和界面", keywords: ["tray", "statusbar", "菜单栏"] },
      { label: "卸载 Oink", desc: "移除 Oink 及其数据、权限和系统组件", keywords: ["uninstall"], only: "mac" },
      { label: "通知级别", desc: "选择本机显示的通知详细程度", keywords: ["notification", "toast", "alert"] },
      { label: "其他设备活动时，保持屏幕常亮", desc: "在其他设备上操作时，本机不会因为闲置而熄屏、锁屏", keywords: ["wake", "sleep", "awake"] },
      { label: "自动解锁本机", desc: "本机锁定时，从其它设备移入指针，自动解锁本机", keywords: ["unlock", "password", "hello"] },
      { label: "同步解锁其它设备", desc: "本机解锁后，同时解锁已开启“自动解锁本机”的其它设备", keywords: ["sync", "unlock"] },
      { label: "退出前确认", desc: "从主界面退出 Oink 时二次确认", keywords: ["quit", "confirm", "exit"] },
      { label: "长按 Esc 5 秒暂停设备组共享", desc: "Oink 故障或找不到指针时，强制暂停共享", keywords: ["esc", "emergency", "panic", "pause"] },
      { label: "屏蔽名单", desc: "名单里的设备发来的配对请求会被自动拒绝，也不会出现在附近设备里", keywords: ["block", "ban", "ignore"] },
      { label: "当前版本", keywords: ["version", "update", "检查更新"] },
      { label: "自动检查更新", desc: "在后台定时检查新版本并提示升级", keywords: ["update", "auto"] },
      { label: "更新频道", desc: "测试版会更早收到新版本，可能不够稳定", keywords: ["beta", "stable", "channel"] },
      { label: "关于 Oink", desc: "版本、项目主页、开源软件引用", keywords: ["about", "license", "oss"] },
    ],
  },
  {
    title: "外观",
    entries: [
      { label: "隐藏赞助按钮", desc: "隐藏标题栏的赞助按钮", keywords: ["sponsor", "coffee", "hide"] },
      { label: "语言", desc: "界面使用的语言", keywords: ["language", "locale", "i18n"] },
      { label: "主题色", desc: "按钮、选中状态等处的强调色", keywords: ["accent", "color", "theme"] },
      { label: "模式", desc: "浅色或深色外观", keywords: ["dark", "light", "system", "mode"] },
      { label: "减少动画效果", desc: "减少界面里的移动、缩放动画", keywords: ["motion", "animation", "reduce"] },
    ],
  },
  {
    title: "布局",
    entries: [
      { label: "保存的布局", desc: "调整排列会自动保存到当前布局；切换布局会恢复它保存的排列", keywords: ["profile", "layout", "preset", "rename", "delete"] },
      { label: "允许修改本机系统屏幕排列", desc: "本机有多个屏幕时，在布局页进行的调整同步到系统屏幕排列", keywords: ["sync", "display", "monitor"] },
      { label: "在系统中禁用隐藏的屏幕", desc: "隐藏屏幕会同时在系统设置中禁用它", keywords: ["disable", "hidden", "display"], only: "win" },
      { label: "被控时指针速度增益", desc: "其他设备控制本机时，指针移动速度的倍率", keywords: ["gain", "speed", "sensitivity", "pointer"] },
      { label: "每屏远程指针速度", desc: "仅在其他设备控制这块屏幕时生效", keywords: ["gain", "screen", "display", "speed"] },
    ],
  },
  {
    title: "键鼠",
    entries: [
      { label: "按键映射", desc: "用本机键盘控制其它设备时，修饰键怎么对应", keywords: ["keymap", "ctrl", "cmd", "alt", "caps", "option", "command"] },
      { label: "指针离开时接管前台", desc: "指针离开本机时，接管前台应用", keywords: ["foreground", "focus"], only: "win" },
      { label: "转发程序注入的输入", desc: "关闭时，本机其它程序注入的输入不转发至被控设备", keywords: ["injected", "ahk", "macro"], only: "win" },
      { label: "Quicker 兼容模式", desc: "使本机被控制时 Quicker 能正常使用", keywords: ["quicker", "compat"], only: "win" },
      { label: "指针事件频率上限", desc: "限制发给其他设备的指针移动事件频率", keywords: ["hz", "rate", "frequency", "125", "250", "500"] },
      { label: "鼠标滚轮反转", desc: "在使用本机鼠标时，反转滚轮滚动方向", keywords: ["wheel", "scroll", "reverse", "natural"] },
      { label: "按行转发滚轮事件", desc: "开启时，被控机一次滚动的行数与本机一致", keywords: ["wheel", "scroll", "lines"] },
      { label: "注入原生触摸板事件", desc: "关闭后，手势改用快捷键映射，双指滚动改用鼠标滚轮", keywords: ["touchpad", "trackpad", "gesture"], only: "win" },
      { label: "注入原生多指手势", desc: "关闭后，缩放和多指手势改用快捷键映射", keywords: ["gesture", "multifinger", "pinch"], only: "win" },
      { label: "模拟 Mac 触摸板滚动", desc: "被 Mac 的触摸板操控时，还原其双指滚动手感", keywords: ["mac", "scroll", "trackpad"], only: "win" },
      { label: "快速画圈显示指针尾迹", desc: "找不到指针时，快速画圈晃动鼠标，指针会拖出尾迹", keywords: ["trail", "shake", "find"] },
    ],
  },
  {
    title: "剪贴板",
    entries: [
      { label: "接收其它设备复制的内容", desc: "在其它设备上复制的内容，可以在本机粘贴", keywords: ["receive", "paste", "clipboard"] },
      { label: "同步复制的内容给其它设备", desc: "本机复制的内容，可以在其它设备上粘贴", keywords: ["send", "copy", "clipboard"] },
      { label: "剪贴板内容去重", desc: "连续复制相同内容时，只会同步一次", keywords: ["dedupe", "duplicate"] },
      { label: "收到的文件", desc: "从其它设备粘贴或拖拽到本机的文件", keywords: ["files", "received", "folder"] },
      { label: "自动清理收到的文件", desc: "释放磁盘空间", keywords: ["cleanup", "delete", "7", "30"] },
      { label: "缓存文件", desc: "Oink 为传输临时保存的数据", keywords: ["cache", "clear", "proxy"] },
      { label: "自动移除 .DS_Store", desc: "在向其它操作系统设备复制或拖拽文件夹时，移除其中的 .DS_Store", keywords: ["ds_store", "finder"], only: "mac" },
    ],
  },
  {
    title: "音频",
    entries: [
      { label: "音频质量", desc: "决定转发音频到其它设备时使用的编码参数", keywords: ["opus", "bitrate", "quality", "lossless", "smooth"] },
      { label: "音频输出设备", desc: "音频转发到本机时，用哪个设备播放", keywords: ["speaker", "output", "device"] },
      { label: "转发同时保持本机播放", desc: "音频发送到其他设备时，本机扬声器/耳机保持播放", keywords: ["local", "playback", "monitor"] },
      { label: "回声消除", desc: "消除麦克风录制的本机播放的音频", keywords: ["echo", "aec", "microphone"] },
      { label: "虚拟麦克风", desc: "VB-CABLE CABLE Output", keywords: ["virtual", "mic", "cable", "plugin"], only: "win" },
      { label: "共享的麦克风", desc: "选择本机共享到其他设备的麦克风", keywords: ["mic", "input", "microphone"] },
    ],
  },
  {
    title: "快捷键",
    entries: [
      { label: "打开 Oink 窗口", keywords: ["hotkey", "shortcut", "open"] },
      { label: "解除本机键盘和鼠标禁用", keywords: ["release", "unlock"] },
      { label: "锁定远程 Windows 计算机", keywords: ["win+l", "lock"] },
      { label: "召回指针到本机", keywords: ["home", "return", "pointer"] },
      { label: "锁定/解锁指针到当前设备", keywords: ["lock", "focus"] },
      { label: "指针锁定逃脱键", keywords: ["escape", "lock"] },
      { label: "暂停本机共享", keywords: ["pause", "toggle"] },
      { label: "暂停设备组共享", keywords: ["pause", "group", "all"] },
      { label: "静音共享麦克风", keywords: ["mute", "mic"] },
      { label: "切换游戏模式", keywords: ["game", "mode"] },
      { label: "切换指针位置", keywords: ["next", "switch", "device"] },
    ],
  },
  {
    title: "工具",
    entries: [
      { label: "在右键菜单添加“粘贴为文件”", desc: "复制图片、文本时，可在资源管理器中粘贴为文件", keywords: ["paste", "file", "context"] },
    ],
  },
  {
    title: "权限",
    only: "mac",
    entries: [
      { label: "辅助功能", desc: "用于向本机注入键鼠事件", keywords: ["permission"] },
      { label: "输入监控", desc: "用于控制其它设备", keywords: ["permission"] },
      { label: "本地网络", desc: "用于发现和连接局域网设备", keywords: ["permission"] },
      { label: "文件提供服务", desc: "用于向本机粘贴和拖拽文件", keywords: ["permission"] },
      { label: "麦克风", desc: "将本机麦克风共享给其他设备；仅在使用时采集", keywords: ["permission"] },
      { label: "系统音频录制", desc: "用于转发音频到其它设备", keywords: ["permission"] },
    ],
  },
  {
    title: "诊断",
    entries: [
      { label: "重新显示欢迎流程", keywords: ["onboarding", "welcome", "replay"] },
      { label: "日志级别", desc: "越详细，记下的信息越多，占用空间也越大", keywords: ["log", "level", "debug", "trace"] },
      { label: "日志总大小上限", desc: "超过后自动删除最旧的日志", keywords: ["log", "size", "mb", "limit"] },
      { label: "记录诊断信息", desc: "在本机记录连接、输入延迟等诊断数据", keywords: ["diagnostics", "metrics"] },
      { label: "保存诊断包", desc: "把日志和诊断信息打成一个包", keywords: ["export", "bundle", "folder"] },
      { label: "上报崩溃记录和性能数据", desc: "Sentry 隐私政策", keywords: ["sentry", "telemetry", "crash", "report"] },
      { label: "连接质量", desc: "最近 5 分钟每台在线设备的延迟", keywords: ["latency", "rtt", "ping", "chart"] },
      { label: "音频质量", desc: "最近 5 分钟各来源的缓冲、播放断续、补音和迟到包", keywords: ["buffer", "jitter", "audio", "chart"] },
    ],
  },
];

export function searchSettingsSections(query: string): Set<string> {
  const q = query.trim().toLowerCase();
  if (!q) return new Set(SETTINGS_SECTIONS.filter((s) => visibleOnThisOs(s.only)).map((s) => s.title));
  const hit = new Set<string>();
  for (const section of SETTINGS_SECTIONS) {
    if (!visibleOnThisOs(section.only)) continue;
    if (section.title.toLowerCase().includes(q) || tr(section.title).toLowerCase().includes(q)) {
      hit.add(section.title);
      continue;
    }
    for (const entry of section.entries) {
      if (!visibleOnThisOs(entry.only)) continue;
      const hay = [entry.label, tr(entry.label), entry.desc ?? "", entry.desc ? tr(entry.desc) : "", ...(entry.keywords ?? [])]
        .join(" ")
        .toLowerCase();
      if (hay.includes(q)) {
        hit.add(section.title);
        break;
      }
    }
  }
  return hit;
}

const customMap = signal<Record<string, string>>({});
const unlockPassword = signal("");
const unlockError = signal("");
export const unlockAsk = signal<"enable" | "change" | null>(null);
const logDraft = signal<string | null>(null);
const gainDraft = signal<string | null>(null);
const screenGainDrafts = signal<Record<string, string>>({});
const recording = signal<string | null>(null);
const recordingProfileId = signal<string | null>(null);
const chartSpan = signal<60 | 300>(300);
const audioSpan = signal<60 | 300>(300);
const latencyVisible = signal<string[] | null>(null);
const audioVisible = signal<string[] | null>(null);
const renameId = signal<string | null>(null);
const renameDraft = signal("");
const deleteProfileAsk = signal<{ id: string; name: string } | null>(null);
const restartMicAsk = signal(false);
const uninstallAsk = signal(false);
const screenGainOpen = signal(false);
const updateNote = signal<string | null>(null);

function seriesId(peer: any) {
  const kind = peer.kind as string | undefined;
  return kind ? `${peer.device}:${kind}` : String(peer.device ?? peer.name);
}

function shownIds(ids: string[], visible: string[] | null) {
  return visible == null ? ids : ids.filter((id) => visible.includes(id));
}

function toggleSeries(visible: typeof latencyVisible, ids: string[], id: string) {
  const next = new Set(visible() ?? ids);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  visible.set(ids.every((item) => next.has(item)) ? null : [...next]);
}

function soloSeries(visible: typeof latencyVisible, ids: string[], id: string) {
  const shown = shownIds(ids, visible());
  visible.set(shown.length === 1 && shown[0] === id ? null : [id]);
}

function niceMax(value: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((step) => step * power).find((step) => step >= value) ?? 10 * power;
}

const BUCKET_MS = 5000;

function chartMs(value: number | null | undefined) {
  return value == null ? "—" : `${Math.min(value, 999.99).toFixed(2)} ms`;
}

function formatTickMs(value: number) {
  return `${value.toFixed(2)} ms`;
}

function slotSeries(span: 60 | 300, audioFlag: boolean, now: number, samples: { at_ms: number; value: number | null; glitch?: boolean }[]) {
  const spanMs = span * 1000;
  const bucketed = span === 300;
  const tick = bucketed ? BUCKET_MS : audioFlag ? 250 : 1000;
  const slots = spanMs / tick;
  const values: (number | null)[] = Array.from({ length: slots + 1 }, () => null);
  const glitches: boolean[] = Array.from({ length: slots + 1 }, () => false);
  const lastBucket = Math.floor(now / BUCKET_MS);
  const inWindow = (at: number) => at <= now && now - at < spanMs;
  const slotStart = (index: number) => (bucketed ? (lastBucket - (slots - index)) * BUCKET_MS : now - (slots - index) * tick);
  for (const sample of samples) {
    if (!inWindow(sample.at_ms)) continue;
    const index = bucketed ? slots - (lastBucket - Math.floor(sample.at_ms / BUCKET_MS)) : slots - Math.round((now - sample.at_ms) / tick);
    if (index < 0 || index > slots) continue;
    if (bucketed && now - slotStart(index) >= spanMs) continue;
    if (sample.glitch) glitches[index] = true;
    if (sample.value != null) {
      values[index] = bucketed ? Math.max(values[index] ?? sample.value, sample.value) : sample.value;
    }
  }
  return { values, glitches, slots, slotStart };
}

function QualityChart(props: {
  span: 60 | 300;
  audio?: boolean;
  series: { name: string; color: string; samples: { at_ms: number; value: number | null; glitch?: boolean }[] }[];
  now: number;
  empty: string;
}) {
  const hoverX = signal<number | null>(null);
  const chartW = signal(560);
  const pad = { l: 68, r: 10, t: 12, b: 28 };
  const plotW = computed(() => Math.max(1, chartW() - pad.l - pad.r));
  const spanMs = computed(() => props.span * 1000);
  const plotted = computed(() =>
    props.series.map((item) => ({ ...item, ...slotSeries(props.span, !!props.audio, props.now, item.samples) })),
  );

  const tipData = computed(() => {
    const hx = hoverX();
    const list = plotted();
    const sMs = spanMs();
    if (hx === null || !list.length || hx < pad.l || hx > chartW() - pad.r) return null;
    const ratio = (hx - pad.l) / plotW();
    const targetAt = props.now - sMs * (1 - ratio);
    const secsAgo = Math.max(0, Math.round((props.now - targetAt) / 1000));
    const label = secsAgo < 2 ? tr("现在") : props.span === 300 && secsAgo >= 60 ? `${Math.floor(secsAgo / 60)}m ${secsAgo % 60}s` : tr("{0} 秒前", secsAgo);
    const rows = list.map((item) => {
      const idx = Math.max(0, Math.min(item.slots, Math.round(ratio * item.slots)));
      const val = item.values[idx];
      return { name: item.name, color: item.color, value: val == null ? "—" : chartMs(val) };
    });
    return { x: Math.min(chartW() - 180, Math.max(pad.l, hx + 12)), label, rows };
  });

  return (
    <View
      class="relative w-full"
      onLayout={(event) => { if (event.bounds.size.width > 0) chartW.set(event.bounds.size.width); }}
      onMouseMove={(event) => hoverX.set(event.position.x)}
      onMouseLeave={() => hoverX.set(null)}
    >
      <Canvas
        class="h-[156px] w-full"
        draw={(cx, { width, height }) => {
          const curP = palette();
          const list = plotted();
          const sMs = spanMs();
          const plotWidth = Math.max(1, width - pad.l - pad.r);
          const plotHeight = Math.max(1, height - pad.t - pad.b);
          const visible = list.flatMap((item) => item.values.filter((value): value is number => value != null));
          const max = Math.min(999.99, niceMax(Math.max(10, ...visible) * 1.1));
          cx.clearRect(0, 0, width, height);
          cx.strokeStyle = curP.line;
          cx.fillStyle = curP.text3;
          cx.font = "11px sans-serif";
          cx.lineWidth = 1;
          cx.textAlign = "right";
          for (const tick of [0, 0.5, 1]) {
            const y = pad.t + plotHeight * (1 - tick);
            cx.beginPath();
            cx.moveTo(pad.l, y);
            cx.lineTo(width - pad.r, y);
            cx.stroke();
            cx.fillText(formatTickMs(max * tick), pad.l - 8, y + 3.5);
          }
          const labels = props.span === 300 ? [300, 240, 180, 120, 60, 0] : [60, 45, 30, 15, 0];
          labels.forEach((seconds, index) => {
            const x = pad.l + plotWidth * (1 - (seconds * 1000) / sMs);
            const text = seconds === 0 ? tr("现在") : props.span === 300 ? tr("{0} 分钟前", seconds / 60) : tr("{0} 秒前", seconds);
            cx.textAlign = index === 0 ? "left" : index === labels.length - 1 ? "right" : "center";
            cx.fillText(text, x, height - 8);
          });
          cx.textAlign = "left";

          if (!list.length) {
            cx.fillStyle = curP.text3;
            cx.textAlign = "center";
            cx.fillText(props.empty, pad.l + plotWidth / 2, pad.t + plotHeight / 2);
            cx.textAlign = "left";
            return;
          }

          // Audio glitch dashed red vertical lines
          if (props.audio) {
            cx.save();
            cx.strokeStyle = withAlpha(curP.danger, 0.55);
            cx.lineWidth = 1;
            cx.setLineDash([3, 3]);
            for (const item of list) {
              item.glitches.forEach((isGlitch, index) => {
                if (!isGlitch) return;
                const x = pad.l + plotWidth * (1 - (props.now - item.slotStart(index)) / sMs);
                cx.beginPath();
                cx.moveTo(x, pad.t);
                cx.lineTo(x, pad.t + plotHeight);
                cx.stroke();
              });
            }
            cx.restore();
          }

          // Series lines
          list.forEach((item) => {
            cx.strokeStyle = item.color;
            cx.lineWidth = 1.8;
            cx.lineJoin = "round";
            cx.lineCap = "round";
            cx.beginPath();
            let started = false;
            item.values.forEach((value, index) => {
              if (value == null) {
                started = false;
                return;
              }
              const x = pad.l + plotWidth * (1 - (props.now - item.slotStart(index)) / sMs);
              const y = pad.t + plotHeight * (1 - Math.min(value, 999.99) / max);
              if (!started) {
                cx.moveTo(x, y);
                started = true;
              } else {
                cx.lineTo(x, y);
              }
            });
            if (started) cx.stroke();
          });

          // Hover crosshair
          const curX = hoverX();
          if (curX !== null && curX >= pad.l && curX <= width - pad.r) {
            cx.strokeStyle = curP.line2;
            cx.lineWidth = 1;
            cx.beginPath();
            cx.moveTo(curX, pad.t);
            cx.lineTo(curX, pad.t + plotHeight);
            cx.stroke();
          }
        }}
      />
      {tipData() ? (
        <View
          class="absolute top-2 z-20 min-w-[152px] gap-1 rounded-[12px] px-2.5 py-2"
          style={{
            left: tipData()!.x,
            backgroundColor: palette().pop,
            borderWidth: 1,
            borderColor: palette().line2,
            boxShadow: palette().tipShadow,
            pointerEvents: "none",
          }}
        >
          <Text class="text-[11px] font-semibold" style={{ color: palette().text3 }}>{tipData()!.label}</Text>
          {tipData()!.rows.map((row) => (
            <View class="flex-row items-center justify-between gap-3">
              <View class="flex-row items-center gap-1.5">
                <View class="h-2 w-2 rounded-full" style={{ backgroundColor: row.color }} />
                <Text class="max-w-[92px] line-clamp-1 text-[11.5px]" style={{ color: palette().text }}>{row.name}</Text>
              </View>
              <Text class="font-mono text-[11.5px]" style={{ color: palette().text2 }}>{row.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Cell(props: { width: number; align?: "left" | "right"; muted?: boolean; children: string }) {
  const p = palette();
  return (
    <View style={{ width: props.width, flexShrink: 0, paddingHorizontal: 8 }}>
      <Text
        class="font-mono line-clamp-1 text-[12px]"
        style={{
          color: props.muted ? p.text3 : p.text,
          textAlign: props.align === "left" ? "left" : "right",
        }}
      >
        {props.children}
      </Text>
    </View>
  );
}

function QualityTable(props: {
  audio?: boolean;
  span: 60 | 300;
  peers: any[];
  localOutput?: any;
  visible: string[] | null;
  onToggle: (id: string) => void;
  onSolo: (id: string) => void;
}) {
  const p = palette();
  const colors = computed(() => chartColors(p));
  const stats = (peer: any) => (props.span === 300 ? { ...peer, ...peer.stats_5m } : peer);
  const shown = computed(() => shownIds(props.peers.map(seriesId), props.visible));

  return (
    <View class="w-full">
      {(props.peers.length || props.localOutput) ? (
        <Scroll horizontal class="w-full">
          <View class="min-w-[620px]">
            <View class="flex-row items-center py-2" style={{ borderBottomWidth: 1, borderBottomColor: p.line }}>
              <View class="min-w-[160px] flex-1 pl-10">
                <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("设备名称")}</Text>
              </View>
              {props.audio ? (
                <>
                  <Cell width={78} muted>{tr("平均缓冲")}</Cell>
                  <Cell width={88} muted>{tr("编码码率")}</Cell>
                  <Cell width={52} muted>{tr("中断")}</Cell>
                  <Cell width={78} muted>{tr("补音时长")}</Cell>
                  <Cell width={60} muted>{tr("迟到包")}</Cell>
                  <Cell width={60} align="right" muted>{tr("不连续")}</Cell>
                </>
              ) : (
                <>
                  <Cell width={84} muted>{tr("当前延迟")}</Cell>
                  <Cell width={78} muted>P50</Cell>
                  <Cell width={78} muted>P90</Cell>
                  <Cell width={78} muted>P99</Cell>
                  <Cell width={116} align="left" muted>{tr("路径")}</Cell>
                </>
              )}
            </View>
            {props.peers.map((peer: any, index: number) => {
              const row = stats(peer);
              const kind = peer.kind as string | undefined;
              const id = seriesId(peer);
              const name = kind === "microphone" ? tr("{0} · 麦克风", peer.name) : kind === "speaker" ? tr("{0} · 扬声器", peer.name) : peer.name;
              const hidden = props.visible != null && !props.visible.includes(id);
              const solo = shown().length === 1 && shown()[0] === id;
              return (
                <View class="flex-row items-center py-2" style={{ borderBottomWidth: 1, borderBottomColor: p.line }}>
                  <View class="min-w-[160px] flex-1 flex-row items-center gap-2 pl-2">
                    <Button
                      class="h-7 w-7 items-center justify-center rounded-md"
                      style={{ backgroundColor: solo ? p.well2 : "transparent" }}
                      accessibilityLabel={solo ? tr("显示所有设备的曲线") : tr("只显示 {0} 的曲线", name)}
                      onPress={() => props.onSolo(id)}
                    >
                      <View class="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors()[index % colors().length], opacity: hidden ? 0.35 : 1 }} />
                    </Button>
                    <Button
                      class="min-w-0 flex-1 items-start"
                      accessibilityLabel={hidden ? tr("显示 {0} 的曲线", name) : tr("隐藏 {0} 的曲线", name)}
                      onPress={() => props.onToggle(id)}
                    >
                      <Text class="line-clamp-1 text-[12px]" style={{ color: p.text, opacity: hidden ? 0.4 : 1 }}>{name}</Text>
                    </Button>
                  </View>
                  {props.audio ? (
                    <>
                      <Cell width={78}>{chartMs(row.buffer_avg_ms)}</Cell>
                      <Cell width={88}>{row.bitrate_kbps == null ? "—" : `${Number(row.bitrate_kbps).toFixed(2)} kbps`}</Cell>
                      <Cell width={52}>{String(row.interruptions ?? 0)}</Cell>
                      <Cell width={78}>{row.concealed_ms == null ? "—" : `${Number(row.concealed_ms).toFixed(2)} ms`}</Cell>
                      <Cell width={60}>{String(row.late_packets ?? 0)}</Cell>
                      <Cell width={60} align="right">{String(row.discontinuities ?? 0)}</Cell>
                    </>
                  ) : (
                    <>
                      <Cell width={84}>{chartMs(peer.current_ms)}</Cell>
                      <Cell width={78}>{chartMs(row.p50_ms)}</Cell>
                      <Cell width={78}>{chartMs(row.p90_ms)}</Cell>
                      <Cell width={78}>{chartMs(row.p99_ms)}</Cell>
                      <Cell width={116} align="left">
                        {peer.path?.type === "relay" ? tr("经 {0} 中转", peer.path.via_name) : tr("直连")}
                      </Cell>
                    </>
                  )}
                </View>
              );
            })}
            {props.audio && props.localOutput ? (
              <View class="flex-row items-center py-2" style={{ borderBottomWidth: 1, borderBottomColor: p.line }}>
                <View class="min-w-[160px] flex-1 pl-10">
                  <Text class="text-[12px]" style={{ color: p.text2 }}>{tr("本机处理")}</Text>
                </View>
                <Cell width={78}>{chartMs(props.localOutput.buffer_avg_ms)}</Cell>
                <Cell width={88}>—</Cell>
                <Cell width={52}>{String(props.localOutput.interruptions ?? 0)}</Cell>
                <Cell width={78}>{props.localOutput.concealed_ms == null ? "—" : `${Number(props.localOutput.concealed_ms).toFixed(2)} ms`}</Cell>
                <Cell width={60}>—</Cell>
                <Cell width={60} align="right">{String(props.localOutput.discontinuities ?? 0)}</Cell>
              </View>
            ) : null}
          </View>
        </Scroll>
      ) : null}
    </View>
  );
}

function mappedName(value: string) {
  if (value === "none") return tr("mapping|无");
  if (keymapTarget() === "macos") {
    if (value === "caps") return "caps lock";
    if (value === "ctrl" || value === "control") return "control";
    if (value === "alt" || value === "option") return "option";
    if (value === "win" || value === "command") return "command";
    if (value === "shift") return "shift";
  }
  if (value === "caps") return "Caps Lock";
  if (value === "ctrl") return "Ctrl";
  if (value === "win") return keymapTarget() === "android" ? "Meta" : "Win";
  if (value === "alt") return "Alt";
  if (value === "shift") return "Shift";
  return value;
}

const sectionNodes: Record<string, ViewRef> = {};

const flashSection = signal<string | null>(null);

export function revealSettingsSection(title: string) {
  const go = () => (sectionNodes[title] ?? sectionNodes[tr(title)])?.reveal({ vertical: "start", animated: useMotionEnabled() });
  go();
  setTimeout(go, 40);
  setTimeout(go, 180);
  if (useMotionEnabled()) {
    flashSection.set(title);
    setTimeout(() => { if (flashSection() === title) flashSection.set(null); }, 1100);
  }
}

function tip(label: string) {
  const p = palette();
  return (
    <Tooltip
      placement="bottom"
      class="rounded-[10px] px-2.5 py-1.5"
      style={{ backgroundColor: p.inverse, boxShadow: p.tipShadow }}
    >
      <Text class="text-[12px]" style={{ color: p.onInverse }}>{label}</Text>
    </Tooltip>
  );
}

function HighlightText(props: { text: string; query: string; color: string; size?: number; weight?: string; lineHeight?: number }) {
  const p = palette();
  return (
    <Text
      style={{
        color: props.color,
        fontSize: props.size ?? 14,
        fontWeight: (props.weight ?? "400") as any,
        lineHeight: props.lineHeight,
      }}
    >
      {(() => {
        const q = props.query.trim();
        if (!q) return props.text;
        const idx = props.text.toLowerCase().indexOf(q.toLowerCase());
        if (idx < 0) return props.text;
        const before = props.text.slice(0, idx);
        const match = props.text.slice(idx, idx + q.length);
        const after = props.text.slice(idx + q.length);
        return (
          <>
            {before}
            <Text style={{ backgroundColor: p.accentTint, color: p.accentText }}>{match}</Text>
            {after}
          </>
        );
      })()}
    </Text>
  );
}

function SmallPill(props: { label: string; icon?: string; trailing?: string; disabled?: boolean; danger?: boolean; onPress?: () => void; tooltip?: string }) {
  const p = palette();
  const hovered = signal(false);
  const pressed = signal(false);
  return (
    <Button
      class="h-8 flex-row items-center justify-center gap-1.5 rounded-full px-3"
      style={{
        backgroundColor: props.danger
          ? (hovered() && !props.disabled ? p.dangerSoft2 : p.dangerSoft)
          : (hovered() && !props.disabled ? p.fillHover : p.fill),
        opacity: props.disabled ? 0.5 : 1,
        transform: [{ scale: pressed() ? 0.96 : 1 }],
        ...trEase("background-color, opacity, transform", DUR[1], "out"),
      }}
      disabled={props.disabled}
      tooltip={props.tooltip ? tip(props.tooltip) : undefined}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onPress={props.onPress}
    >
      {props.icon ? <Image src={props.icon} style={{ width: 15, height: 15 }} /> : null}
      <Text class="text-[12.5px] font-medium" style={{ color: props.danger ? p.dangerText : p.text }}>{props.label}</Text>
      {props.trailing ? <Image src={props.trailing} style={{ width: 12, height: 12 }} /> : null}
    </Button>
  );
}

function Row(props: { label: string; desc?: any; query?: string; indent?: boolean; last?: boolean; children?: any }) {
  const p = palette();
  return (
    <View
      class="min-h-[56px] flex-row items-center justify-between gap-4 py-3"
      style={{
        paddingLeft: props.indent ? 24 : 0,
        borderTopWidth: 1,
        borderTopColor: p.line,
      }}
    >
      <View class="min-w-0 flex-1">
        <HighlightText text={props.label} query={props.query ?? ""} color={p.text} size={14} />
        {typeof props.desc === "string" ? (
          <View class="mt-0.5">
            <HighlightText text={props.desc} query={props.query ?? ""} color={p.text2} size={12.5} lineHeight={18} />
          </View>
        ) : (
          props.desc ?? null
        )}
      </View>
      <View style={{ flexShrink: 0 }}>{props.children}</View>
    </View>
  );
}

function StackRow(props: { label: string; desc?: string; query?: string; children?: any }) {
  const p = palette();
  return (
    <View class="gap-3 py-3" style={{ borderTopWidth: 1, borderTopColor: p.line }}>
      <View class="min-w-0">
        <HighlightText text={props.label} query={props.query ?? ""} color={p.text} size={14} />
        {props.desc ? (
          <View class="mt-0.5">
            <HighlightText text={props.desc} query={props.query ?? ""} color={p.text2} size={12.5} lineHeight={18} />
          </View>
        ) : null}
      </View>
      {props.children}
    </View>
  );
}

function ThemedSwitch(props: { label?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  const p = palette();
  const s = computed(() => switchStyles(p, props.checked, !!props.disabled, motionScale(motionMode())));
  return (
    <Switch
      class="h-[26px] w-[44px]"
      trackStyle={s().trackStyle}
      thumbStyle={s().thumbStyle}
      accessibilityLabel={props.label}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.checked)}
    />
  );
}

function Toggle(props: { label: string; desc?: string; query?: string; indent?: boolean; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <Row label={props.label} desc={props.desc} query={props.query} indent={props.indent}>
      <ThemedSwitch label={props.label} checked={props.checked} disabled={props.disabled} onChange={props.onChange} />
    </Row>
  );
}

function Choice(props: {
  label: string;
  desc?: string;
  query?: string;
  value: string;
  items: { value: string; title: string }[];
  onChange: (value: string) => void;
}) {
  const p = palette();
  const anim = computed(popupAnimProps);
  const current = computed(() => props.items.find((item) => item.value === props.value)?.title ?? props.value);
  return (
    <Row label={props.label} desc={props.desc} query={props.query}>
      <Select
        class="h-8 min-w-[128px] flex-row items-center justify-center rounded-full"
        style={{ backgroundColor: p.fill, paddingLeft: 12, paddingRight: 10, ...trColors(DUR[2]) }}
        popupStyle={{
          minWidth: 160,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: p.line2,
          backgroundColor: p.pop,
          padding: 6,
          boxShadow: p.popupShadow,
          ...anim().transition,
        }}
        popupStartingStyle={anim().popupStartingStyle}
        popupEndingStyle={anim().popupEndingStyle}
        listStyle={{ gap: 2 }}
        itemClass="rounded-[12px]"
        itemStyle={{
          color: p.text,
          fontSize: 13.5,
          paddingHorizontal: 10,
          paddingVertical: 7,
        }}
        accessibilityLabel={props.label}
        value={props.value}
        empty={<Text class="px-3 py-2 text-[13px]" style={{ color: p.text3 }}>{tr("无选项")}</Text>}
        trigger={
          <View class="w-full flex-row items-center justify-between gap-2">
            <Text class="text-[13px]" style={{ color: p.text }}>{current()}</Text>
            <Image src={uiIcon("chevron-down", p.text2, 12)} style={{ width: 12, height: 12 }} />
          </View>
        }
        items={props.items}
        onChange={(event) => { if (event.value) props.onChange(event.value); }}
      />
    </Row>
  );
}

function Segmented(props: {
  label: string;
  desc?: string;
  query?: string;
  value: string;
  items: { value: string; title: string; icon?: (color: string) => string }[];
  onChange: (value: string) => void;
}) {
  const p = palette();
  return (
    <Row label={props.label} desc={props.desc} query={props.query}>
      <View class="flex-row rounded-full" style={{ backgroundColor: p.well, padding: 3 }}>
        {props.items.map((item) => {
          const pressed = signal(false);
          return (
            <Button
              class="h-[26px] flex-row items-center justify-center gap-1.5 rounded-full px-3"
              style={{
                backgroundColor: props.value === item.value ? p.raised : "transparent",
                borderWidth: props.value === item.value ? 1 : 0,
                borderColor: props.value === item.value ? p.line : "transparent",
                transform: [{ scale: pressed() ? 0.93 : 1 }],
                ...trEase("background-color, border-color, transform", DUR[2], "out"),
              }}
              onPressDown={() => pressed.set(true)}
              onPressUp={() => pressed.set(false)}
              onMouseLeave={() => pressed.set(false)}
              onPress={() => props.onChange(item.value)}
            >
              {item.icon ? <Image src={item.icon(props.value === item.value ? p.text : p.text2)} style={{ width: 15, height: 15 }} /> : null}
              <Text class="text-[13px]" style={{ color: props.value === item.value ? p.text : p.text2 }}>{item.title}</Text>
            </Button>
          );
        })}
      </View>
    </Row>
  );
}

function formatSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let value = bytes;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i++;
  }
  return `${i === 0 ? value : value.toFixed(1)} ${units[i]}`;
}

function Section(props: { title: string; children?: any }) {
  const p = palette();
  return (
    <View class="gap-2" ref={(node) => { sectionNodes[props.title] = node; sectionNodes[tr(props.title)] = node; }}>
      <Text class="mb-0.5 ml-1 text-[15px] font-semibold" style={{ color: p.text }}>{props.title}</Text>
      <View
        class="overflow-hidden rounded-[24px] px-5"
        style={{
          backgroundColor: p.card,
          borderWidth: 1,
          borderColor: flashSection() === props.title ? p.accent : p.line,
          boxShadow: flashSection() === props.title ? `0 0 0 3px ${p.accentTint}` : p.cardInset,
          ...trEase("border-color, box-shadow", DUR[4], "out"),
        }}
      >
        <View style={{ marginTop: -1 }}>{props.children}</View>
      </View>
    </View>
  );
}

function matches(query: string, ...parts: string[]) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return parts.some((part) => part.toLowerCase().includes(q));
}

function sortKeys(list: string[]) {
  const order = ["Meta", "Win", "Ctrl", "Control", "Alt", "Shift"];
  return [...order.filter((mod) => list.includes(mod)), ...list.filter((key) => !order.includes(key))];
}

function keyName(key: string) {
  if (key === "Meta" || key === "Super" || key === "Win") return "Win";
  if (key === "Control") return "Ctrl";
  return key;
}

function normalizeHotkeyEvent(event: { key: string; modifiers?: any }, single: boolean): string[] | null {
  const rawKey = event.key;
  if (!rawKey) return null;
  if (rawKey === "Escape") return [];
  const modOnly = rawKey === "Control" || rawKey === "Alt" || rawKey === "Shift" || rawKey === "Meta" || rawKey === "Super";
  if (single) {
    if (modOnly) return [keyName(rawKey)];
    return [rawKey.length === 1 ? rawKey.toUpperCase() : rawKey];
  }
  if (modOnly) return null;
  const parts: string[] = [];
  if (event.modifiers?.control) parts.push("Ctrl");
  if (event.modifiers?.alt) parts.push("Alt");
  if (event.modifiers?.shift) parts.push("Shift");
  if (event.modifiers?.platform) parts.push("Meta");
  parts.push(rawKey.length === 1 ? rawKey.toUpperCase() : rawKey);
  return parts;
}

async function loadExtras() {
  received.set(await call<any>("received_files_usage").catch(() => null));
  const rows = await call<any[]>("cache_usage", { device: null }).catch(() => []);
  const self = Array.isArray(rows) ? rows.find((row) => row.device === selfId()) : null;
  cacheBytes.set(self?.usage?.total_bytes ?? null);
  proxyCacheBytes.set(self?.usage?.proxy_bytes ?? 0);
  autoUnlock.set(await call<any>("auto_unlock_status").catch(() => null));
  micPlugin.set(await call<any>("microphone_plugin_status").catch(() => null));
  quality.set(await call<any>("connection_quality").catch(() => null));
  audioQuality.set(await call<any>("audio_quality").catch(() => null));
  customMap.set(readMap(transform(), keymapTarget()));
}

function GainControl(props: {
  value: number;
  label: string;
  draft: string | null;
  onDraft: (v: string | null) => void;
  onCommit: (v: number) => void;
}) {
  const p = palette();
  return (
    <View class="flex-row items-center gap-2.5">
      <Slider
        class="w-[149px]"
        min={0.1}
        max={5}
        step={0.05}
        value={props.value}
        trackClass="h-6 justify-center"
        indicatorStyle={{ height: 6, borderRadius: 999, backgroundColor: p.well2 }}
        rangeStyle={{ borderRadius: 999, backgroundColor: p.accent }}
        thumbStyle={{
          width: 18,
          height: 18,
          borderRadius: 999,
          backgroundColor: p.thumb,
          borderWidth: 1,
          borderColor: p.line2,
          boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
        }}
        accessibilityLabel={props.label}
        onChangeEnd={(event) => {
          const v = Array.isArray(event.value) ? event.value[0] : event.value;
          props.onDraft(null);
          props.onCommit(v);
        }}
      />
      <View class="h-8 w-[76px] flex-row items-center rounded-[14px] px-2.5" style={{ backgroundColor: p.well }}>
        <Input
          class="flex-1 font-mono text-[12px]"
          style={{ color: p.text }}
          value={props.draft ?? Number(props.value).toFixed(2)}
          onChange={(event) => props.onDraft(event.value.replace(/[^\d.]/g, ""))}
          onBlur={() => {
            const parsed = Number(props.draft);
            props.onDraft(null);
            if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 5) props.onCommit(parsed);
          }}
          onSubmit={() => {
            const parsed = Number(props.draft);
            props.onDraft(null);
            if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 5) props.onCommit(parsed);
          }}
        />
        <Text class="text-[12px]" style={{ color: p.text2 }}>x</Text>
      </View>
    </View>
  );
}

function KeyCapDropdown(props: {
  source: "ctrl" | "win" | "alt" | "shift" | "caps" | "control" | "option" | "command";
  label: string;
  mapped: string;
  width: number;
  custom: boolean;
  onPick: (value: string) => void;
}) {
  const p = palette();
  const anim = computed(popupAnimProps);
  const hovered = signal(false);
  const pressed = signal(false);
  const options = computed(() =>
    keymapTarget() === "macos"
      ? ["control", "option", "command", "shift", "caps", "none"]
      : ["ctrl", "win", "alt", "shift", "caps", "none"],
  );

  const renderCap = () => (
    <View
      class="h-[58px] justify-between rounded-[7px] px-2 py-1.5"
      style={{
        width: props.width,
        backgroundColor: p.raised,
        borderWidth: 1,
        borderColor: props.custom && hovered() ? p.accent : p.line,
        borderBottomWidth: 1.5,
        borderBottomColor: p.line2,
        transform: [{ translateY: props.custom && pressed() ? 1 : 0 }],
        ...trEase("background-color, border-color, transform", DUR[1], "out"),
      }}
    >
      <Text class="text-[12px] font-semibold" style={{ color: p.accentText }}>{mappedName(props.mapped)}</Text>
      <Text class="text-[11px]" style={{ color: p.text3 }}>{props.label}</Text>
    </View>
  );

  return (
    <View>
      {props.custom ? (
        <Menu
          offset={6}
          popupStyle={menuPopupStyle()}
          popupStartingStyle={anim().popupStartingStyle}
          popupEndingStyle={anim().popupEndingStyle}
          trigger={
            <Button
              class="rounded-[7px]"
              onMouseEnter={() => hovered.set(true)}
              onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
              onPressDown={() => pressed.set(true)}
              onPressUp={() => pressed.set(false)}
            >
              {renderCap()}
            </Button>
          }
        >
          {options().map((opt) => (
            <MenuItem
              class="h-8 flex-row items-center justify-between gap-3 rounded-[10px] px-2.5"
              onSelect={() => props.onPick(opt)}
            >
              <Text class="text-[13px]" style={{ color: p.text }}>{mappedName(opt)}</Text>
              {props.mapped === opt ? <Text style={{ color: p.accent }}>✓</Text> : null}
            </MenuItem>
          ))}
        </Menu>
      ) : renderCap()}
    </View>
  );
}

export function SettingsPage(props: { query: string; section?: string; onAbout: () => void; onBlocklist: () => void; onOnboarding: () => void }) {
  language();
  const p = palette();
  const colors = computed(() => chartColors(p));
  const q = () => props.query;
  const matchedSections = computed(() => searchSettingsSections(q()));
  const show = (title: string) => matchedSections().has(title);

  const local = () => prefs() ?? {};
  const keys = () => input() ?? {};
  const clip = () => clipboard() ?? {};
  const sound = () => audio() ?? {};
  const contacts = () => keys().contacts_injection_available === true;
  const arrangement = computed(() => profiles()?.devices?.find((item: any) => item.device === selfId()));
  const outputs = computed(() => sound().devices?.find(() => true)?.outputs ?? sound().outputs ?? []);
  const micInputs = computed(() => sound().microphone_inputs ?? []);
  const hotkeys = computed(() => keys().hotkeys ?? []);

  effect(() => {
    void loadExtras();
  });

  const shortcutRows = [
    ["open_window", "打开 Oink 窗口", "打开或切换到本机的 Oink 窗口"],
    ["keyboard_release", "解除本机键盘和鼠标禁用", "键盘或鼠标被禁用时，按住此组合键 1 秒即可恢复"],
    ["lock_remote_windows", "锁定远程 Windows 计算机", "按下此快捷键，锁定指针所在 Windows 计算机，Win+L 保持锁定自身"],
    ["return_pointer_home", "召回指针到本机", "把指针从其他设备拉回本机屏幕中央"],
    ["lock_focus", "锁定/解锁指针到当前设备", "把指针锁定在当前设备；再按一次解除"],
    ["lock_escape", "指针锁定逃脱键", "按住此键可临时将指针移出锁定的屏幕"],
    ["toggle_sharing", "暂停本机共享", "暂停 / 恢复本机的共享"],
    ["pause_all", "暂停设备组共享", "暂停设备组的共享"],
    ["toggle_microphone_mute", "静音共享麦克风", "切换设备组共享麦克风的静音状态"],
    ["toggle_game_mode", "切换游戏模式", "切换指针所在设备游戏模式开关"],
    ["move_pointer_next", "切换指针位置", "把指针移动到在线列表中的下一台设备"],
  ] as const;

  const deviceRows = computed(() =>
    hotkeys()
      .filter((item: any) => item.action === "move_pointer_to" && item.device)
      .map((item: any) => {
        const name = cards().find((card) => card.device === item.device)?.name ?? item.device;
        return { action: `move:${item.device}`, device: item.device, label: tr("将指针移动到 {0}", name), desc: tr("把指针移动到这台设备的屏幕"), hotkey: item };
      }),
  );

  const profileHotkeys = computed(() => hotkeys().filter((item: any) => item.action === "switch_layout_profile"));
  const allProfiles = computed(() => profiles()?.profiles ?? []);
  const takenProfileNames = (excludeId?: string) =>
    allProfiles()
      .filter((item: any) => item.id !== excludeId)
      .map((item: any) => (typeof item.name === "string" ? item.name : item.name?.value ?? ""))
      .filter(Boolean);

  const curPreset = computed(() => readPreset(transform(), keymapTarget()));
  const activeKeyMap = computed(() =>
    curPreset() === "custom" ? customMap() : feelMap(keymapTarget(), curPreset() as Exclude<KeyPreset, "custom">),
  );
  const micStatus = () => micPlugin();
  const autoUnlockInfo = () => autoUnlock();

  const noResults = () => matchedSections().size === 0;

  return (
    <View class="mx-auto w-full max-w-[680px] gap-7 px-4 pb-10 pt-2" style={enterRise(6, 0, DUR[4]).style}>
      {noResults() ? (
        <View class="items-center justify-center gap-2 py-20">
          <Image src={uiIcon("search", p.text3, 28)} style={{ width: 28, height: 28 }} />
          <Text class="text-[14px]" style={{ color: p.text3 }}>{tr("没有找到匹配的设置")}</Text>
        </View>
      ) : null}

      {show("通用") ? (
        <Section title={tr("通用")}>
          {matches(q(), "开机自动启动", "startup", "login") ? (
            <Toggle
              label={tr("开机自动启动")}
              desc={tr("登录系统后自动打开 Oink，在后台保持连接")}
              query={q()}
              checked={launch()?.state === "enabled" || launch()?.state === "requires_approval"}
              disabled={!launch() || launch()?.state === "unavailable"}
              onChange={(value) => { void call("set_launch_at_login", { enabled: value }).then(() => refresh()).catch(fail); }}
            />
          ) : null}
          {matches(q(), isMac ? "在菜单栏展示" : "在系统托盘展示", "tray", "菜单栏") ? (
            <Toggle
              label={tr(isMac ? "在菜单栏展示" : "在系统托盘展示")}
              desc={tr(isMac ? "关掉窗口后，也能从菜单栏的图标打开菜单和界面" : "关掉窗口后，也能从任务栏右侧的托盘图标打开菜单和界面")}
              query={q()}
              checked={local().show_status_icon !== false}
              onChange={(value) => { void savePrefs({ show_status_icon: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "通知级别", "notification") ? (
            <Choice
              label={tr("通知级别")}
              desc={tr("选择本机显示的通知详细程度")}
              query={q()}
              value={local().notification_level ?? "default"}
              items={[
                { value: "disabled", title: tr("notifications|禁用") },
                { value: "minimal", title: tr("notifications|精简") },
                { value: "default", title: tr("notifications|默认") },
                { value: "verbose", title: tr("notifications|详细") },
              ]}
              onChange={(value) => { void savePrefs({ notification_level: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "其他设备活动时，保持屏幕常亮", "wake", "sleep") ? (
            <Toggle
              label={tr("其他设备活动时，保持屏幕常亮")}
              desc={tr("在其他设备上操作时，本机不会因为闲置而熄屏、锁屏")}
              query={q()}
              checked={!!keys().wake_displays_on_input}
              onChange={(value) => { void saveInput({ wake_displays_on_input: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "自动解锁本机", "unlock", "password") ? (
            <Row
              label={tr("自动解锁本机")}
              query={q()}
              desc={
                <View class="mt-0.5 gap-1">
                  <Text class="text-[12.5px] leading-[1.4]" style={{ color: p.text2 }}>
                    {tr("本机锁定时，从其它设备移入指针，或其它设备开启“同步解锁其它设备”后被解锁时，自动解锁本机。需要输入登录密码，密码加密储存在本地。")}
                  </Text>
                  {autoUnlockInfo()?.enabled ? (
                    <View class="flex-row items-center gap-1">
                      <Image src={uiIcon("check-circle", p.success, 14)} style={{ width: 14, height: 14 }} />
                      <Text class="text-[12px] font-medium" style={{ color: p.successText }}>{tr("已启用")}</Text>
                    </View>
                  ) : autoUnlockInfo()?.last_error ? (
                    <View class="flex-row items-center gap-1">
                      <Image src={uiIcon("alert", p.danger, 14)} style={{ width: 14, height: 14 }} />
                      <Text class="text-[12px]" style={{ color: p.dangerText }}>{String(autoUnlockInfo().last_error)}</Text>
                    </View>
                  ) : null}
                </View>
              }
            >
              {autoUnlockInfo()?.enabled ? (
                <View class="flex-row items-center gap-2">
                  <SmallPill label={tr("修改密码")} onPress={() => unlockAsk.set("change")} />
                  <SmallPill label={tr("关闭")} onPress={() => { void call("disable_auto_unlock").then(() => loadExtras()).catch(fail); }} />
                </View>
              ) : (
                <SmallPill
                  label={tr("启用")}
                  disabled={autoUnlockInfo()?.hello_only}
                  tooltip={autoUnlockInfo()?.hello_only ? tr("当前账户仅启用了 Windows Hello，请先设置登录密码") : undefined}
                  onPress={() => unlockAsk.set("enable")}
                />
              )}
            </Row>
          ) : null}
          {matches(q(), "同步解锁其它设备", "sync", "unlock") ? (
            <Toggle
              label={tr("同步解锁其它设备")}
              desc={tr("本机解锁后，同时解锁已开启“自动解锁本机”的其它设备。")}
              query={q()}
              checked={!!keys().sync_unlock_others}
              onChange={(value) => { void saveInput({ sync_unlock_others: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "退出前确认", "quit", "exit") ? (
            <Toggle
              label={tr("退出前确认")}
              desc={tr("从主界面退出 Oink 时二次确认")}
              query={q()}
              checked={local().confirm_quit !== false}
              onChange={(value) => { void savePrefs({ confirm_quit: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "长按 Esc 5 秒暂停设备组共享", "esc", "emergency") ? (
            <Toggle
              label={tr("长按 Esc 5 秒暂停设备组共享")}
              desc={tr("Oink 故障或找不到指针时，强制暂停共享")}
              query={q()}
              checked={(keys().emergency_hold_ms ?? 0) > 0}
              onChange={(value) => { void saveInput({ emergency_hold_ms: value ? 5000 : 0 }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "屏蔽名单", "block") ? (
            <Row label={tr("屏蔽名单")} desc={tr("名单里的设备发来的配对请求会被自动拒绝，也不会出现在附近设备里")} query={q()}>
              <SmallPill label={tr("管理")} onPress={props.onBlocklist} />
            </Row>
          ) : null}
          {matches(q(), "当前版本", "version", "update", "检查更新") ? (
            <Row
              label={tr("当前版本")}
              desc={updateNote() ? `v${version() || "0.5.0"} · ${updateNote()}` : `v${version() || "0.5.0"}`}
              query={q()}
            >
              <SmallPill
                label={tr("检查更新")}
                onPress={() => {
                  updateNote.set(tr("正在检查…"));
                  void call<any>("update", { command: { type: "check" } })
                    .then(() => refresh())
                    .then(() => {
                      const info = update();
                      updateNote.set(
                        info?.phase === "available" || info?.phase === "ready_to_install"
                          ? tr("发现新版本 {0}", info.available_version ?? info.version ?? "")
                          : tr("已是最新版本"),
                      );
                    })
                    .catch((error) => { updateNote.set(null); fail(error); });
                }}
              />
            </Row>
          ) : null}
          {matches(q(), "自动检查更新", "update") && update() && update()?.phase !== "disabled" ? (
            <Toggle
              label={tr("自动检查更新")}
              desc={tr("在后台定时检查新版本并提示升级")}
              query={q()}
              checked={!!update()?.checks_enabled}
              disabled={!update()?.can_change_policy}
              onChange={(value) => {
                void call("update", { command: { type: "set_preferences", preferences: { checks_enabled: value, update_channel: update()?.channel ?? "stable" } } }).then(() => refresh()).catch(fail);
              }}
            />
          ) : null}
          {matches(q(), "更新频道", "beta", "stable") && update() && update()?.phase !== "disabled" ? (
            <Segmented
              label={tr("更新频道")}
              desc={tr("测试版会更早收到新版本，可能不够稳定")}
              query={q()}
              value={update()?.channel ?? "stable"}
              items={[
                { value: "stable", title: tr("正式版") },
                { value: "beta", title: tr("测试版") },
              ]}
              onChange={(value) => {
                void call("update", { command: { type: "set_preferences", preferences: { checks_enabled: !!update()?.checks_enabled, update_channel: value } } }).then(() => refresh()).catch(fail);
              }}
            />
          ) : null}
          {matches(q(), "关于 Oink", "about", "license") ? (
            <Row label={tr("关于 Oink")} desc={tr("版本、项目主页、开源软件引用")} query={q()}>
              <SmallPill label={tr("查看")} onPress={props.onAbout} />
            </Row>
          ) : null}
          {isMac && matches(q(), "卸载 Oink", "uninstall") ? (
            <Row label={tr("卸载 Oink")} desc={tr("移除 Oink 及其数据、权限和系统组件")} query={q()}>
              <SmallPill danger label={tr("卸载 Oink")} onPress={() => uninstallAsk.set(true)} />
            </Row>
          ) : null}
        </Section>
      ) : null}

      {show("外观") ? (
        <Section title={tr("外观")}>
          {matches(q(), "隐藏赞助按钮", "sponsor") ? (
            <Toggle
              label={tr("隐藏赞助按钮")}
              desc={tr("隐藏标题栏的赞助按钮")}
              query={q()}
              checked={hideSponsor()}
              onChange={(value) => savePresentation({ hide_sponsor: value })}
            />
          ) : null}
          {matches(q(), "语言", "language") ? (
            <Choice
              label={tr("语言")}
              desc={tr("界面使用的语言")}
              query={q()}
              value={local().ui_language ?? "auto"}
              items={[{ value: "auto", title: tr("自动") }, ...LANGUAGES.map((item) => ({ value: item.id, title: item.autonym }))]}
              onChange={(value) => { void savePrefs({ ui_language: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "主题色", "accent", "color") ? (
            <Row label={tr("主题色")} desc={tr("按钮、选中状态等处的强调色")} query={q()}>
              <View class="flex-row items-center gap-2">
                {ACCENT_SWATCHES.map((swatch) => {
                  const on = () => ((local().theme_accent?.light ?? accentHexSignal() ?? "#FF6B8E") as string).toUpperCase() === swatch.color;
                  return (
                    <Button
                      class="h-[24px] w-[24px] items-center justify-center rounded-full"
                      style={{
                        backgroundColor: swatch.color,
                        borderWidth: on() ? 2 : 0,
                        borderColor: on() ? p.surface : "transparent",
                        boxShadow: on() ? `0 0 0 2px ${swatch.color}` : "none",
                      }}
                      accessibilityLabel={tr(swatch.label)}
                      onPress={() => { void savePrefs({ theme_accent: { light: swatch.color, dark: swatch.dark } }).catch(fail); }}
                    >
                      {on() ? <View class="h-2 w-2 rounded-full bg-white" /> : null}
                    </Button>
                  );
                })}
              </View>
            </Row>
          ) : null}
          {matches(q(), "模式", "dark", "light", "system") ? (
            <Segmented
              label={tr("模式")}
              desc={tr("浅色或深色外观")}
              query={q()}
              value={local().theme_mode ?? "system"}
              items={[
                { value: "system", title: tr("跟随系统"), icon: (c) => uiIcon("monitor", c, 15) },
                { value: "light", title: tr("浅色"), icon: (c) => uiIcon("sun", c, 15) },
                { value: "dark", title: tr("深色"), icon: (c) => uiIcon("moon", c, 15) },
              ]}
              onChange={(value) => { void savePrefs({ theme_mode: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "减少动画效果", "motion") ? (
            <Segmented
              label={tr("减少动画效果")}
              desc={tr("减少界面里的移动、缩放动画")}
              query={q()}
              value={motionMode()}
              items={[
                { value: "auto", title: tr("跟随系统") },
                { value: "reduced", title: tr("开启") },
                { value: "full", title: tr("state|关闭") },
              ]}
              onChange={(value) => savePresentation({ motion: value as "auto" | "reduced" | "full" })}
            />
          ) : null}
        </Section>
      ) : null}

      {show("布局") ? (
        <Section title={tr("布局")}>
          {matches(q(), "保存的布局", "profile", "layout") ? (
            <StackRow label={tr("保存的布局")} desc={tr("调整排列会自动保存到当前布局；切换布局会恢复它保存的排列")} query={q()}>
              <View class="gap-0.5 rounded-[14px] p-1" style={{ borderWidth: 1, borderColor: p.line }}>
                {allProfiles().map((profile: any) => {
                  const pName = profileName(profile.name);
                  const problem = renameId() === profile.id ? profileNameProblem(renameDraft(), takenProfileNames(profile.id)) : null;
                  const hk = profileHotkeys().find((item: any) => item.profile_id === profile.id);
                  const hkKeys = sortKeys(hk?.keys ?? []);
                  const isRec = recordingProfileId() === profile.id;
                  const lastOne = allProfiles().length <= 1;
                  return (
                    <View class="min-h-[48px] flex-row items-center gap-1 rounded-[10px] py-1 pl-3 pr-1.5">
                      {renameId() === profile.id ? (
                        <View class="min-w-0 flex-1 gap-1">
                          <View class="flex-row items-center gap-1.5">
                            <Input
                              class="h-8 flex-1 rounded-[12px] px-2.5 text-[13.5px]"
                              style={{ backgroundColor: p.well, color: p.text, borderWidth: 1.5, borderColor: problem ? p.danger : p.accent }}
                              value={renameDraft()}
                              onChange={(event) => renameDraft.set(event.value)}
                            />
                            <Button class="h-8 items-center justify-center rounded-[10px] px-3" style={{ backgroundColor: p.fill }} onPress={() => renameId.set(null)}>
                              <Text class="text-[13px]" style={{ color: p.text }}>{tr("取消")}</Text>
                            </Button>
                            <Button
                              class="h-8 items-center justify-center rounded-[10px] px-3"
                              style={{ backgroundColor: p.accentFill, opacity: problem ? 0.5 : 1 }}
                              disabled={!!problem}
                              onPress={() => {
                                if (problem) return;
                                void call("rename_layout_profile", {
                                  request_id: requestId(),
                                  profile_id: profile.id,
                                  name: renameDraft().trim(),
                                  expected_catalog_token: profiles()?.catalog_token,
                                }).then(() => { renameId.set(null); return refresh(); }).catch(fail);
                              }}
                            >
                              <Text class="text-[13px] font-medium" style={{ color: p.dark ? p.onAccent : "#1B1C22" }}>{tr("保存")}</Text>
                            </Button>
                          </View>
                          {problem ? <Text class="text-[11.5px]" style={{ color: p.dangerText }}>{problem}</Text> : null}
                        </View>
                      ) : (
                        <>
                          <View class="mr-2 min-w-0 flex-1 gap-0.5">
                            <Text class="line-clamp-1 text-[14px]" style={{ color: p.text }}>{pName}</Text>
                            {profiles()?.active_profile_id === profile.id ? (
                              <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("当前布局")}</Text>
                            ) : null}
                          </View>
                          <View
                            class="mr-1 h-8 min-w-[144px] flex-row items-center justify-center gap-1 rounded-[12px] px-3"
                            style={{
                              backgroundColor: p.raised,
                              borderWidth: 1,
                              borderColor: isRec ? p.accent : p.line,
                            }}
                            focusable
                            onKeyDown={(event) => {
                              if (!isRec) return;
                              const parts = normalizeHotkeyEvent(event, false);
                              if (!parts) return;
                              recordingProfileId.set(null);
                              if (event.key === "Escape") return;
                              const nextKeys = event.key === "Backspace" ? [] : parts;
                              const curHotkeys = hotkeys();
                              const next = hk
                                ? curHotkeys.map((item: any) => (item.action === "switch_layout_profile" && item.profile_id === profile.id ? { ...item, keys: nextKeys, enabled: nextKeys.length > 0 } : item))
                                : [...curHotkeys, { action: "switch_layout_profile", profile_id: profile.id, keys: nextKeys, enabled: nextKeys.length > 0 }];
                              void saveInput({ hotkeys: next }).catch(fail);
                            }}
                          >
                            <Button
                              class="h-8 flex-row items-center justify-center gap-1"
                              onPress={() => recordingProfileId.set(isRec ? null : profile.id)}
                            >
                              {isRec ? (
                                <Text class="text-[12.5px] font-medium" style={{ color: p.accentText }}>{tr("按下组合键")}</Text>
                              ) : hkKeys.length ? (
                                hkKeys.map((k) => (
                                  <View class="h-5 min-w-[20px] items-center justify-center rounded-[6px] px-1.5" style={{ backgroundColor: p.well, borderWidth: 1, borderColor: p.line }}>
                                    <Text class="text-[11.5px] font-medium" style={{ color: p.text }}>{keyName(k)}</Text>
                                  </View>
                                ))
                              ) : (
                                <Text class="text-[12.5px] font-medium" style={{ color: p.text3 }}>{tr("设置快捷键")}</Text>
                              )}
                            </Button>
                          </View>
                          <Button
                            class="h-8 w-8 items-center justify-center rounded-lg"
                            accessibilityLabel={tr("重命名「{0}」", pName)}
                            onPress={() => { renameId.set(profile.id); renameDraft.set(pName); }}
                          >
                            <Image src={uiIcon("edit", p.text2, 16)} style={{ width: 16, height: 16 }} />
                          </Button>
                          <Button
                            class="h-8 w-8 items-center justify-center rounded-lg"
                            disabled={lastOne}
                            style={{ opacity: lastOne ? 0.35 : 1 }}
                            tooltip={lastOne ? tip(tr("至少保留一个布局")) : undefined}
                            accessibilityLabel={tr("删除「{0}」", pName)}
                            onPress={() => deleteProfileAsk.set({ id: profile.id, name: pName })}
                          >
                            <Image src={uiIcon("trash", lastOne ? p.text3 : p.text2, 16)} style={{ width: 16, height: 16 }} />
                          </Button>
                        </>
                      )}
                    </View>
                  );
                })}
              </View>
            </StackRow>
          ) : null}
          {arrangement()?.availability !== "unsupported" && matches(q(), "允许修改本机系统屏幕排列") ? (
            <Toggle
              label={tr("允许修改本机系统屏幕排列")}
              desc={tr("本机有多个屏幕时，在布局页进行的调整同步到系统屏幕排列")}
              query={q()}
              checked={arrangement()?.sync_system_arrangement ?? true}
              disabled={profiles()?.readiness !== "ready"}
              onChange={(value) => {
                void call("set_sync_system_arrangement", {
                  request_id: requestId(),
                  device: selfId(),
                  expected_preference_token: arrangement()?.preference_token,
                  enabled: value,
                }).then(() => refresh()).catch(fail);
              }}
            />
          ) : null}
          {!isMac && arrangement()?.availability !== "unsupported" && matches(q(), "在系统中禁用隐藏的屏幕") ? (
            <Toggle
              label={tr("在系统中禁用隐藏的屏幕")}
              desc={tr("隐藏屏幕会同时在系统设置中禁用它，每台设备最后一块屏幕不会被禁用")}
              query={q()}
              indent
              checked={!!arrangement()?.disable_hidden_displays}
              disabled={!arrangement()?.sync_system_arrangement}
              onChange={(value) => {
                void call("set_disable_hidden_displays", {
                  request_id: requestId(),
                  device: selfId(),
                  expected_preference_token: arrangement()?.preference_token,
                  enabled: value,
                }).then(() => refresh()).catch(fail);
              }}
            />
          ) : null}
          {matches(q(), "被控时指针速度增益", "gain", "speed") ? (
            <Row label={tr("被控时指针速度增益")} desc={tr("其他设备控制本机时，指针移动速度的倍率")} query={q()}>
              <GainControl
                label={tr("被控时指针速度增益")}
                value={keys().device_gain ?? 1}
                draft={gainDraft()}
                onDraft={(v) => gainDraft.set(v)}
                onCommit={(v) => { void saveInput({ device_gain: v }).catch(fail); }}
              />
            </Row>
          ) : null}
          {matches(q(), "每屏远程指针速度", "screen", "gain") ? (
            <View style={{ borderTopWidth: 1, borderTopColor: p.line }}>
              <Button
                class="min-h-[56px] w-full flex-row items-center justify-between gap-4 py-3"
                accessibilityLabel={tr("每屏远程指针速度")}
                onPress={() => screenGainOpen.set(!screenGainOpen())}
              >
                <View class="min-w-0 flex-1 items-start">
                  <Text class="text-[14px]" style={{ color: p.text }}>{tr("每屏远程指针速度")}</Text>
                  <Text class="mt-0.5 text-[12.5px] leading-[1.4]" style={{ color: p.text2 }}>
                    {tr("仅在其他设备控制这块屏幕时生效，与上方增益相乘；1 倍保持当前速度，不影响本机鼠标或触摸板")}
                  </Text>
                </View>
                <Image
                  src={uiIcon(screenGainOpen() ? "chevron-down" : "chevron-right", p.text3, 16)}
                  style={{ width: 16, height: 16 }}
                />
              </Button>
              {screenGainOpen()
                ? screens()
                    .filter((screen) => screen.key.device === selfId())
                    .map((screen) => {
                      const sKey = `${screen.key.device}:${screen.key.display}`;
                      return (
                        <View class="min-h-[56px] flex-row items-center justify-between gap-4 py-3" style={{ borderTopWidth: 1, borderTopColor: p.line, paddingLeft: 24 }}>
                          <Text class="min-w-0 flex-1 line-clamp-1 text-[14px]" style={{ color: p.text }}>
                            {screen.display?.name}
                          </Text>
                          <GainControl
                            label={tr("{0}的远程指针速度", screen.display?.name ?? "")}
                            value={screen.remote_gain ?? 1}
                            draft={screenGainDrafts()[sKey] ?? null}
                            onDraft={(v) => {
                              const next = { ...screenGainDrafts() };
                              if (v === null) delete next[sKey];
                              else next[sKey] = v;
                              screenGainDrafts.set(next);
                            }}
                            onCommit={(v) => {
                              void call("set_screen_remote_gain", { screen: screen.key, gain: v }).then(() => refresh()).catch(fail);
                            }}
                          />
                        </View>
                      );
                    })
                : null}
            </View>
          ) : null}
        </Section>
      ) : null}

      {show("键鼠") ? (
        <Section title={tr("键鼠")}>
          {matches(q(), "按键映射", "keymap", "ctrl", "cmd", "alt") ? (
            <StackRow label={tr("按键映射")} desc={tr("用本机键盘控制其它设备时，修饰键怎么对应")} query={q()}>
              <View class="w-full gap-3">
                <View class="flex-row flex-wrap gap-2">
                  <View class="flex-row rounded-full" style={{ backgroundColor: p.well, padding: 3 }}>
                    {(["macos", "windows", "android"] as KeyTarget[]).map((target) => (
                      <Button
                        class="h-[26px] items-center justify-center rounded-full px-3"
                        style={{ backgroundColor: keymapTarget() === target ? p.raised : "transparent", borderWidth: keymapTarget() === target ? 1 : 0, borderColor: keymapTarget() === target ? p.line : "transparent" }}
                        onPress={() => {
                          savePresentation({ keymap_target: target });
                          customMap.set(readMap(transform(), target));
                        }}
                      >
                        <Text class="text-[13px]" style={{ color: keymapTarget() === target ? p.text : p.text2 }}>
                          {target === "macos" ? "macOS" : target === "windows" ? "Windows" : "Android"}
                        </Text>
                      </Button>
                    ))}
                  </View>
                  <View class="flex-row rounded-full" style={{ backgroundColor: p.well, padding: 3 }}>
                    {feelChoices(keymapTarget()).map((preset) => (
                      <Button
                        class="h-[26px] items-center justify-center rounded-full px-3"
                        style={{ backgroundColor: curPreset() === preset ? p.raised : "transparent", borderWidth: curPreset() === preset ? 1 : 0, borderColor: curPreset() === preset ? p.line : "transparent" }}
                        onPress={() => {
                          const current = transform();
                          if (!current) return;
                          void call("set_input_transform", {
                            device: selfId(),
                            settings: writePreset(current, keymapTarget(), preset, customMap()),
                          }).then(() => refresh()).catch(fail);
                        }}
                      >
                        <Text class="text-[13px]" style={{ color: curPreset() === preset ? p.text : p.text2 }}>
                          {preset === "mac" ? tr("macOS 手感") : preset === "win" ? tr("Windows 手感") : preset === "android" ? tr("Android 手感") : tr("自定义")}
                        </Text>
                      </Button>
                    ))}
                  </View>
                </View>

                <View
                  class="relative w-full overflow-hidden rounded-[12px] p-3.5"
                  style={{
                    backgroundColor: p.well,
                    borderWidth: 1,
                    borderColor: p.line,
                  }}
                >
                  <View
                    class="w-full gap-1.5"
                    style={{
                      maskImage: "linear-gradient(to right, #000 84%, transparent 99%)",
                    }}
                  >
                    {(isMac ? [
                      [{ id: "caps" as const, label: "Caps Lock", w: 147 }, { ghost: "A", w: 84 }, { ghost: "S", w: 84 }, { ghost: "D", w: 84 }],
                      [{ id: "shift" as const, label: "Shift", w: 189 }, { ghost: "Z", w: 84 }, { ghost: "X", w: 84 }],
                      [{ ghost: "fn", w: 63 }, { id: "control" as const, label: "control", w: 84 }, { id: "option" as const, label: "option", w: 84 }, { id: "command" as const, label: "command", w: 105 }, { ghost: "", w: 189 }],
                    ] : [
                      [{ id: "caps" as const, label: "Caps Lock", w: 147 }, { ghost: "A", w: 84 }, { ghost: "S", w: 84 }, { ghost: "D", w: 84 }],
                      [{ id: "shift" as const, label: "Shift", w: 189 }, { ghost: "Z", w: 84 }, { ghost: "X", w: 84 }],
                      [{ id: "ctrl" as const, label: "Ctrl", w: 105 }, { id: "win" as const, label: "Win", w: 84 }, { id: "alt" as const, label: "Alt", w: 84 }, { ghost: "", w: 252 }],
                    ]).map((row) => (
                      <View class="flex-row gap-1.5">
                        {row.map((cap) =>
                          cap.id ? (
                            <KeyCapDropdown
                              source={cap.id as "ctrl" | "win" | "alt" | "shift" | "caps" | "control" | "option" | "command"}
                              label={cap.label}
                              mapped={activeKeyMap()[cap.id] ?? cap.id}
                              width={cap.w}
                              custom={curPreset() === "custom"}
                              onPick={(value) => {
                                const next = { ...customMap(), [cap.id!]: value };
                                customMap.set(next);
                                const current = transform();
                                if (!current) return;
                                void call("set_input_transform", {
                                  device: selfId(),
                                  settings: writePreset(current, keymapTarget(), "custom", next),
                                }).then(() => refresh()).catch(fail);
                              }}
                            />
                          ) : (
                            <View
                              class="h-[58px] items-center justify-center rounded-[7px]"
                              style={{ width: cap.w, backgroundColor: p.raised, opacity: 0.4 }}
                            >
                              <Text class="text-[14px] font-medium" style={{ color: p.text3 }}>{cap.ghost}</Text>
                            </View>
                          ),
                        )}
                      </View>
                    ))}
                  </View>
                </View>
                {curPreset() === "custom" ? (
                  <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("点击上方修饰键即可修改映射")}</Text>
                ) : null}
              </View>
            </StackRow>
          ) : null}
          {!isMac && matches(q(), "指针离开时接管前台") ? <Toggle label={tr("指针离开时接管前台")} desc={tr("指针离开本机时，接管前台应用，避免本机运行读取物理按键的应用时，按键同时在两边生效。若部分应用在指针离开后行为异常，可关闭此开关。")} query={q()} checked={!!keys().take_foreground_on_leave} onChange={(value) => { void saveInput({ take_foreground_on_leave: value }).catch(fail); }} /> : null}
          {!isMac && matches(q(), "转发程序注入的输入") ? <Toggle label={tr("转发程序注入的输入")} desc={tr("关闭时，用本机控制其它设备时，本机其它程序注入的输入不转发至被控设备")} query={q()} checked={keys().forward_injected_input !== false} onChange={(value) => { void saveInput({ forward_injected_input: value }).catch(fail); }} /> : null}
          {!isMac && matches(q(), "Quicker 兼容模式") ? <Toggle label={tr("Quicker 兼容模式")} desc={tr("使本机被控制时 Quicker 能正常使用")} query={q()} checked={!!keys().quicker_compat} onChange={(value) => { void saveInput({ quicker_compat: value }).catch(fail); }} /> : null}
          {matches(q(), "指针事件频率上限", "hz") ? (
            <Choice
              label={tr("指针事件频率上限")}
              desc={tr("限制发给其他设备的指针移动事件频率，降低网络和 CPU 占用")}
              query={q()}
              value={keys().event_frequency === "unlimited" ? "none" : String(keys().event_frequency ?? "hz125").replace("hz", "")}
              items={[
                { value: "125", title: "125 Hz" },
                { value: "250", title: "250 Hz" },
                { value: "500", title: "500 Hz" },
                { value: "none", title: tr("不限制") },
              ]}
              onChange={(value) => { void saveInput({ event_frequency: value === "none" ? "unlimited" : `hz${value}` }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "鼠标滚轮反转") ? (
            <Toggle
              label={tr("鼠标滚轮反转")}
              desc={tr("在使用本机鼠标时，反转滚轮滚动方向")}
              query={q()}
              checked={!!(isMac ? transform()?.macos?.reverse_wheel : transform()?.windows?.reverse_wheel)}
              onChange={(value) => {
                const current = transform();
                if (!current) return;
                void call("set_input_transform", { device: selfId(), settings: writeWheel(current, value) }).then(() => refresh()).catch(fail);
              }}
            />
          ) : null}
          {matches(q(), "按行转发滚轮事件") ? <Toggle label={tr("按行转发滚轮事件")} desc={tr("开启时，被控机一次滚动的行数与本机一致；关闭时，受被控机自身滚动设置影响。如部分应用滚动出现异常，请关闭此开关。")} query={q()} checked={keys().forward_wheel_by_lines !== false} onChange={(value) => { void saveInput({ forward_wheel_by_lines: value }).catch(fail); }} /> : null}
          {!isMac && matches(q(), "注入原生触摸板事件") ? <Toggle label={tr("注入原生触摸板事件")} desc={contacts() ? tr("关闭后，手势改用快捷键映射，双指滚动改用鼠标滚轮") : `${tr("关闭后，手势改用快捷键映射，双指滚动改用鼠标滚轮")} · ${tr("原生触摸板注入暂不可用")}`} query={q()} checked={!!keys().touchpad_injection_enabled || !!keys().accept_contacts} disabled={!contacts()} onChange={(value) => { void saveInput({ accept_contacts: value }).catch(fail); }} /> : null}
          {!isMac && matches(q(), "注入原生多指手势") ? <Toggle label={tr("注入原生多指手势")} desc={tr("关闭后，缩放和多指手势改用快捷键映射；不影响双指滚动")} query={q()} indent checked={!!keys().native_multifinger} disabled={!contacts() || !(keys().touchpad_injection_enabled || keys().accept_contacts)} onChange={(value) => { void saveInput({ native_multifinger: value }).catch(fail); }} /> : null}
          {!isMac && matches(q(), "模拟 Mac 触摸板滚动") ? <Toggle label={tr("模拟 Mac 触摸板滚动")} desc={tr("被 Mac 的触摸板操控时，还原其双指滚动手感")} query={q()} indent checked={!!keys().mac_scroll_feel} disabled={!contacts() || !(keys().touchpad_injection_enabled || keys().accept_contacts)} onChange={(value) => { void saveInput({ mac_scroll_feel: value }).catch(fail); }} /> : null}
          {matches(q(), "快速画圈显示指针尾迹") ? <Toggle label={tr("快速画圈显示指针尾迹")} desc={tr("找不到指针时，快速画圈晃动鼠标，指针会拖出尾迹")} query={q()} checked={!!keys().cursor_trail} onChange={(value) => { void saveInput({ cursor_trail: value }).catch(fail); }} /> : null}
        </Section>
      ) : null}

      {show("剪贴板") ? (
        <Section title={tr("剪贴板")}>
          {matches(q(), "接收其它设备复制的内容") ? <Toggle label={tr("接收其它设备复制的内容")} desc={tr("在其它设备上复制的内容，可以在本机粘贴")} query={q()} checked={clip().receive !== false} onChange={(value) => { clipboard.set({ ...clip(), receive: value }); void call("set_clipboard_settings", { settings: { receive: value } }).then(() => refresh()).catch(fail); }} /> : null}
          {matches(q(), "同步复制的内容给其它设备") ? <Toggle label={tr("同步复制的内容给其它设备")} desc={tr("本机复制的内容，可以在其它设备上粘贴")} query={q()} checked={clip().send !== false} onChange={(value) => { clipboard.set({ ...clip(), send: value }); void call("set_clipboard_settings", { settings: { send: value } }).then(() => refresh()).catch(fail); }} /> : null}
          {matches(q(), "剪贴板内容去重") ? <Toggle label={tr("剪贴板内容去重")} desc={tr("连续复制相同内容时，只会同步一次，可避免与其它同步工具产生冲突")} query={q()} checked={clip().dedupe !== false} onChange={(value) => { clipboard.set({ ...clip(), dedupe: value }); void call("set_clipboard_settings", { settings: { dedupe: value } }).then(() => refresh()).catch(fail); }} /> : null}
          {matches(q(), "收到的文件") ? (
            <Row label={tr("收到的文件")} desc={tr("从其它设备粘贴或拖拽到本机的文件")} query={q()}>
              <View class="flex-row items-center gap-2.5">
                <Text class="font-mono text-[12px]" style={{ color: p.text2 }}>
                  {received() ? `${received()?.truncated ? "≥ " : ""}${formatSize(received()?.materialized_bytes ?? 0)}` : "—"}
                </Text>
                <SmallPill icon={uiIcon("folder", p.text2, 15)} label={tr("管理")} onPress={() => { void call("open_received_files").catch(fail); }} />
              </View>
            </Row>
          ) : null}
          {matches(q(), "自动清理收到的文件") ? (
            <Choice
              label={tr("自动清理收到的文件")}
              desc={tr("释放磁盘空间。仍在原设备上的文件可以再次下载，其他文件会被删除")}
              query={q()}
              value={received()?.cleanup ?? "never"}
              items={[
                { value: "days7", title: tr("收到 7 天后") },
                { value: "days30", title: tr("收到 30 天后") },
                { value: "never", title: tr("从不") },
              ]}
              onChange={(value) => { void call("set_received_files_cleanup", { cleanup: value }).then(() => loadExtras()).catch(fail); }}
            />
          ) : null}
          {matches(q(), "缓存文件", "cache") ? (
            <Row
              label={tr("缓存文件")}
              desc={proxyCacheBytes() > 0 ? tr("Oink 为传输临时保存的数据（含 {0} 代理文件）", formatSize(proxyCacheBytes())) : tr("Oink 为传输临时保存的数据")}
              query={q()}
            >
              <View class="flex-row items-center gap-2.5">
                <Text class="font-mono text-[12px]" style={{ color: p.text2 }}>
                  {cacheBytes() === null ? "—" : cacheBytes() === 0 ? tr("没有缓存") : formatSize(cacheBytes() ?? 0)}
                </Text>
                <SmallPill label={tr("清空缓存")} onPress={() => { void call("clear_cache", { device: null }).then(() => { toast.success({ title: tr("缓存已清空") }); return loadExtras(); }).catch(fail); }} />
              </View>
            </Row>
          ) : null}
          {isMac && matches(q(), "自动移除 .DS_Store", "ds_store") ? (
            <Toggle
              label={tr("自动移除 .DS_Store")}
              desc={tr("在向其它操作系统设备复制或拖拽文件夹时，移除其中的 .DS_Store")}
              query={q()}
              checked={clip().remove_ds_store !== false}
              onChange={(value) => { clipboard.set({ ...clip(), remove_ds_store: value }); void call("set_clipboard_settings", { settings: { remove_ds_store: value } }).then(() => refresh()).catch(fail); }}
            />
          ) : null}
        </Section>
      ) : null}

      {show("音频") ? (
        <Section title={tr("音频")}>
          {matches(q(), "音频质量") ? (
            <Choice
              label={tr("音频质量")}
              desc={tr("决定转发音频到其它设备时使用的编码参数，更高质量可能引入更大延迟或带宽需求")}
              query={q()}
              value={sound().quality ?? sound().settings?.quality ?? "quality"}
              items={[
                { value: "smooth", title: tr("流畅") },
                { value: "quality", title: tr("质量") },
                { value: "lossless", title: tr("无损") },
              ]}
              onChange={(value) => { void call("set_audio_settings", { settings: { quality: value } }).then(() => refresh()).catch(fail); }}
            />
          ) : null}
          {matches(q(), "音频输出设备") ? (
            <Choice
              label={tr("音频输出设备")}
              desc={tr("音频转发到本机时，用哪个设备播放")}
              query={q()}
              value={sound().receive_output ?? sound().settings?.receive_output ?? "default"}
              items={[{ value: "default", title: tr("默认输出设备") }, ...outputs().map((item: any) => ({ value: item.id, title: item.name }))]}
              onChange={(value) => { void call("set_audio_settings", { settings: { receive_output: value === "default" ? null : value } }).then(() => refresh()).catch(fail); }}
            />
          ) : null}
          {matches(q(), "转发同时保持本机播放") ? <Toggle label={tr("转发同时保持本机播放")} desc={tr("音频发送到其他设备时，本机扬声器/耳机保持播放")} query={q()} checked={!!(sound().keep_local_playback ?? sound().settings?.keep_local_playback)} onChange={(value) => { const cur = sound(); audio.set({ ...cur, keep_local_playback: value, settings: cur.settings ? { ...cur.settings, keep_local_playback: value } : undefined }); void call("set_audio_settings", { settings: { keep_local_playback: value } }).then(() => refresh()).catch(fail); }} /> : null}
          {matches(q(), "回声消除") ? <Toggle label={tr("回声消除")} desc={tr("消除麦克风录制的本机播放的音频")} query={q()} checked={(sound().echo_cancellation ?? sound().settings?.echo_cancellation) !== false} onChange={(value) => { const cur = sound(); audio.set({ ...cur, echo_cancellation: value, settings: cur.settings ? { ...cur.settings, echo_cancellation: value } : undefined }); void call("set_audio_settings", { settings: { echo_cancellation: value } }).then(() => refresh()).catch(fail); }} /> : null}
          {!isMac && matches(q(), "虚拟麦克风") ? (
            <Row
              label={tr("虚拟麦克风")}
              query={q()}
              desc={
                <View class="mt-0.5 gap-0.5">
                  <Text class="text-[12.5px]" style={{ color: p.text2 }}>{tr("安装后，在应用中选择 {0}，即可使用其他设备共享的麦克风", "CABLE Output")}</Text>
                  <View class="flex-row flex-wrap items-center">
                    <Text class="text-[12.5px]" style={{ color: p.text2 }}>{tr("使用 VB-CABLE：访问")}</Text>
                    <Button class="px-1" onPress={() => { void Oink.openUrl("https://www.vb-cable.com/").catch(fail); }}>
                      <Text class="text-[12.5px]" style={{ color: p.infoText }}>{tr("官网")}</Text>
                    </Button>
                    <Text class="text-[12.5px]" style={{ color: p.text2 }}>{tr("查看许可证条款和捐赠")}</Text>
                  </View>
                  {micStatus()?.restart_required ? (
                    <Text class="text-[12px] font-medium" style={{ color: p.warningText }}>{tr("需要重启电脑以完成安装或卸载")}</Text>
                  ) : micStatus()?.unmanaged ? (
                    <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("检测到手动安装的 VB-CABLE")}</Text>
                  ) : null}
                </View>
              }
            >
              <SmallPill
                label={micStatus()?.restart_required ? tr("重启生效") : micStatus()?.installed ? tr("卸载") : tr("安装")}
                onPress={() => {
                  if (micStatus()?.restart_required) {
                    restartMicAsk.set(true);
                  } else {
                    void call("microphone_plugin_action", { action: micStatus()?.installed ? "uninstall" : "install" }).then(() => loadExtras()).catch(fail);
                  }
                }}
              />
            </Row>
          ) : null}
          {matches(q(), "共享的麦克风") ? (
            <Choice
              label={tr("共享的麦克风")}
              desc={tr("选择本机共享到其他设备的麦克风")}
              query={q()}
              value={sound().microphone_input ?? "default"}
              items={[{ value: "default", title: tr("跟随系统默认") }, ...micInputs().map((item: any) => ({ value: item.id, title: item.name }))]}
              onChange={(value) => { void call("set_microphone_input", { input: value === "default" ? null : value }).then(() => refresh()).catch(fail); }}
            />
          ) : null}
        </Section>
      ) : null}

      {show("快捷键") ? (
        <Section title={tr("快捷键")}>
          {[
            ...shortcutRows
              .filter((row) => matches(q(), row[1], row[2]))
              .map((row) => ({
                action: row[0],
                device: null as string | null,
                label: tr(row[1]),
                desc: tr(row[2]),
                hotkey: hotkeys().find((item: any) => item.action === row[0]),
                readOnly: row[0] === "keyboard_release",
                single: row[0] === "lock_escape",
              })),
            ...deviceRows().filter((row: any) => matches(q(), row.label, row.desc)).map((row: any) => ({ ...row, readOnly: false, single: false })),
          ].map((row) => {
            const keyList = sortKeys(row.readOnly ? (keys().keyboard_release_keys ?? []) : (row.hotkey?.keys ?? []));
            const enabled = row.readOnly ? true : !!row.hotkey?.enabled;
            const recordId = row.action;
            const isRec = recording() === recordId;
            return (
              <Row label={row.label} desc={row.desc} query={q()}>
                <View class="flex-row items-center gap-2.5">
                  <View
                    class="h-8 min-w-[140px] flex-row items-center justify-center rounded-[12px] px-3.5"
                    style={{
                      backgroundColor: p.raised,
                      borderWidth: 1,
                      borderColor: isRec ? p.accent : p.line,
                      opacity: enabled ? 1 : 0.5,
                    }}
                    focusable
                    onKeyDown={(event) => {
                      if (!isRec || row.readOnly || !enabled) return;
                      if (event.key === "Escape") {
                        recording.set(null);
                        return;
                      }
                      const nextKeys = event.key === "Backspace" ? [] : normalizeHotkeyEvent(event, row.single);
                      if (nextKeys === null) return;
                      const curHotkeys = hotkeys();
                      const conflict = nextKeys.length
                        ? curHotkeys.find((item: any) => item.action !== row.action && item.enabled && JSON.stringify(sortKeys(item.keys ?? [])) === JSON.stringify(sortKeys(nextKeys)))
                        : null;
                      if (conflict) {
                        toast.warning({ title: tr("快捷键冲突"), description: tr("该组合键已被其他操作占用") });
                        return;
                      }
                      const next = curHotkeys.map((item: any) =>
                        row.device
                          ? item.action === "move_pointer_to" && item.device === row.device ? { ...item, keys: nextKeys } : item
                          : item.action === row.action ? { ...item, keys: nextKeys } : item,
                      );
                      recording.set(null);
                      void saveInput({ hotkeys: next }).catch(fail);
                    }}
                  >
                    <Button
                      class="h-8 flex-row items-center justify-center gap-[5px]"
                      disabled={row.readOnly || !enabled}
                      onPress={() => { if (!row.readOnly && enabled) recording.set(isRec ? null : recordId); }}
                    >
                      {isRec ? (
                        <Text class="text-[13px] font-medium" style={{ color: p.accentText }}>
                          {tr(row.single ? "按下单个按键" : "按下组合键")}
                        </Text>
                      ) : keyList.length ? (
                        keyList.map((key: string) => (
                          <View
                            class="h-6 min-w-[24px] items-center justify-center rounded-[7px] px-[7px]"
                            style={{ backgroundColor: p.well, borderWidth: 1, borderColor: p.line, borderBottomWidth: 1.5, borderBottomColor: p.line2 }}
                          >
                            <Text class="text-[12.5px] font-medium" style={{ color: p.text }}>{keyName(key)}</Text>
                          </View>
                        ))
                      ) : (
                        <Text class="text-[13px] font-medium" style={{ color: p.text3 }}>{tr("未设置")}</Text>
                      )}
                    </Button>
                  </View>
                  <ThemedSwitch
                    disabled={row.readOnly}
                    checked={enabled}
                    onChange={(checked) => {
                      const next = hotkeys().map((item: any) =>
                        row.device
                          ? item.action === "move_pointer_to" && item.device === row.device ? { ...item, enabled: checked } : item
                          : item.action === row.action ? { ...item, enabled: checked } : item,
                      );
                      void saveInput({ hotkeys: next }).catch(fail);
                    }}
                  />
                </View>
              </Row>
            );
          })}
        </Section>
      ) : null}

      {show("工具") ? (
        <Section title={tr("工具")}>
          {matches(q(), "在右键菜单添加", "paste") ? (
            <Toggle
              label={tr("在右键菜单添加“粘贴为文件”")}
              desc={tr(isMac ? "复制图片、文本时，可在 Finder 中粘贴为文件" : "复制图片、文本时，可在资源管理器中粘贴为文件")}
              query={q()}
              checked={local().paste_as_file !== false}
              onChange={(value) => { void savePrefs({ paste_as_file: value }).catch(fail); }}
            />
          ) : null}
        </Section>
      ) : null}

      {isMac && show("权限") ? (
        <Section title={tr("权限")}>
          <Text class="mb-2 px-1 text-[12.5px] leading-[1.5]" style={{ color: p.text2 }}>{tr("Oink 需要这些系统权限。没有授权的，对应的共享功能不可用。")}</Text>
          <PermissionList items={SETTINGS_PERMS} />
        </Section>
      ) : null}

      {show("诊断") ? (
        <Section title={tr("诊断")}>
          {matches(q(), "重新显示欢迎流程", "onboarding") ? (
            <Row label={tr("重新显示欢迎流程")} query={q()}>
              <SmallPill label={tr("显示")} onPress={props.onOnboarding} />
            </Row>
          ) : null}
          {matches(q(), "日志级别", "log") ? (
            <Choice
              label={tr("日志级别")}
              desc={tr("越详细，记下的信息越多，占用空间也越大")}
              query={q()}
              value={local().log_level ?? "info"}
              items={[
                { value: "error", title: tr("错误") },
                { value: "warn", title: tr("警告") },
                { value: "info", title: tr("信息") },
                { value: "debug", title: tr("调试") },
                { value: "trace", title: tr("跟踪") },
              ]}
              onChange={(value) => { void savePrefs({ log_level: value }).catch(fail); }}
            />
          ) : null}
          {matches(q(), "日志总大小上限", "log", "mb") ? (
            <Row label={tr("日志总大小上限")} desc={tr("超过后自动删除最旧的日志")} query={q()}>
              <View class="h-8 flex-row items-center gap-2 rounded-[14px] px-3" style={{ backgroundColor: p.well }}>
                <Input
                  class="w-[64px] font-mono text-[12.5px]"
                  style={{ color: p.text }}
                  value={logDraft() ?? String(local().log_max_mb ?? 1024)}
                  onChange={(event) => logDraft.set(event.value.replace(/\D/g, ""))}
                  onBlur={() => {
                    const val = logDraft();
                    logDraft.set(null);
                    if (val && /^\d+$/.test(val) && Number(val) >= 1) void savePrefs({ log_max_mb: Number(val) }).catch(fail);
                  }}
                />
                <Text class="text-[12px]" style={{ color: p.text2 }}>MB</Text>
              </View>
            </Row>
          ) : null}
          {matches(q(), "记录诊断信息", "diagnostics") ? (
            <Toggle
              label={tr("记录诊断信息")}
              desc={tr("在本机记录连接、输入延迟等诊断数据；本地保存，不自动上传")}
              query={q()}
              checked={diagnostics()?.configured_enabled !== false}
              onChange={(value) => { void call("set_diagnostics_enabled", { enabled: value }).then(() => refresh()).catch(fail); }}
            />
          ) : null}
          {matches(q(), "保存诊断包", "export", "folder") ? (
            <Row label={tr("保存诊断包")} desc={tr("把日志和诊断信息打成一个包，反馈问题时附上")} query={q()}>
              <View class="flex-row items-center gap-2">
                <SmallPill
                  icon={uiIcon("folder", p.text2, 15)}
                  label={tr("打开")}
                  onPress={() => { void call("diagnostics_folder").catch(() => undefined); }}
                />
                <Menu
                  offset={6}
                  align="end"
                  popupStyle={menuPopupStyle()}
                  popupStartingStyle={popupAnimProps().popupStartingStyle}
                  popupEndingStyle={popupAnimProps().popupEndingStyle}
                  trigger={<SmallPill label={tr("保存")} trailing={uiIcon("chevron-down", p.text2, 12)} />}
                >
                  <MenuItem class="h-9 rounded-[12px] px-2.5" onSelect={() => { void call("export_diagnostics", { last_minutes: 30 }).then(() => toast.success({ title: tr("诊断包已保存") })).catch(fail); }}>
                    <Text class="text-[13.5px]" style={{ color: p.text }}>{tr("最近 30 分钟")}</Text>
                  </MenuItem>
                  <MenuItem class="h-9 rounded-[12px] px-2.5" onSelect={() => { void call("export_diagnostics", { last_minutes: 120 }).then(() => toast.success({ title: tr("诊断包已保存") })).catch(fail); }}>
                    <Text class="text-[13.5px]" style={{ color: p.text }}>{tr("最近 2 小时")}</Text>
                  </MenuItem>
                  <MenuItem class="h-9 rounded-[12px] px-2.5" onSelect={() => { void call("export_diagnostics", { last_minutes: null }).then(() => toast.success({ title: tr("诊断包已保存") })).catch(fail); }}>
                    <Text class="text-[13.5px]" style={{ color: p.text }}>{tr("全部")}</Text>
                  </MenuItem>
                </Menu>
              </View>
            </Row>
          ) : null}
          {matches(q(), "上报崩溃记录和性能数据", "sentry", "telemetry") ? (
            <Row
              label={tr("上报崩溃记录和性能数据")}
              query={q()}
              desc={
                <Text class="mt-0.5 text-[12.5px] leading-[1.4]" style={{ color: p.text2 }}>
                  {tr("发生崩溃或卡顿时发送技术信息，帮助改进 Oink；不包含屏幕内容、输入的文字和文件")}
                  {" "}
                  <Text
                    class="text-[12.5px]"
                    style={{ color: p.infoText, textDecorationLine: "underline" }}
                    onPress={() => { void Oink.openUrl("https://github.com/oinkvm/oink/blob/main/PRIVACY.md").catch(fail); }}
                  >
                    {tr("隐私政策")}
                  </Text>
                </Text>
              }
            >
              <ThemedSwitch
                label={tr("上报崩溃记录和性能数据")}
                checked={report()?.consent?.choice === "granted"}
                onChange={(checked) => {
                  void call("set_report_consent", {
                    expected_generation: report()?.consent?.generation ?? 0,
                    choice: checked ? "granted" : "denied",
                    policy_version: report()?.consent?.policy_version ?? 1,
                  }).then(() => refresh()).catch(fail);
                }}
              />
            </Row>
          ) : null}
          {matches(q(), "连接质量", "latency", "rtt") ? (
            <View class="gap-2 py-3" style={{ borderTopWidth: 1, borderTopColor: p.line }}>
              <View class="flex-row items-start justify-between gap-3">
                <View class="min-w-0 flex-1">
                  <Text class="text-[14px]" style={{ color: p.text }}>{tr("连接质量")}</Text>
                  <Text class="mt-0.5 text-[12.5px]" style={{ color: p.text2 }}>
                    {chartSpan() === 300 ? tr("最近 5 分钟每台在线设备的延迟") : tr("最近 1 分钟每台在线设备的延迟")}
                  </Text>
                </View>
                <View class="flex-row rounded-full" style={{ backgroundColor: p.well, padding: 3 }}>
                  <Button
                    class="h-[26px] items-center justify-center rounded-full px-3"
                    style={{ backgroundColor: chartSpan() === 60 ? p.raised : "transparent", borderWidth: chartSpan() === 60 ? 1 : 0, borderColor: chartSpan() === 60 ? p.line : "transparent" }}
                    onPress={() => chartSpan.set(60)}
                  >
                    <Text class="text-[13px]" style={{ color: chartSpan() === 60 ? p.text : p.text2 }}>{tr("1 分钟")}</Text>
                  </Button>
                  <Button
                    class="h-[26px] items-center justify-center rounded-full px-3"
                    style={{ backgroundColor: chartSpan() === 300 ? p.raised : "transparent", borderWidth: chartSpan() === 300 ? 1 : 0, borderColor: chartSpan() === 300 ? p.line : "transparent" }}
                    onPress={() => chartSpan.set(300)}
                  >
                    <Text class="text-[13px]" style={{ color: chartSpan() === 300 ? p.text : p.text2 }}>{tr("5 分钟")}</Text>
                  </Button>
                </View>
              </View>
              <QualityChart
                span={chartSpan()}
                now={quality()?.sampled_at_ms ?? Date.now()}
                empty={(quality()?.peers ?? []).length ? tr("没有显示的设备") : tr("没有在线设备")}
                series={(quality()?.peers ?? [])
                  .map((peer: any, index: number) => ({
                    id: seriesId(peer),
                    name: peer.name,
                    color: colors()[index % colors().length],
                    samples: (peer.samples ?? []).map((sample: any) => ({ at_ms: sample.at_ms, value: sample.rtt_ms })),
                  }))
                  .filter((item: { id: string }) => latencyVisible() == null || latencyVisible()!.includes(item.id))}
              />
              <QualityTable
                span={chartSpan()}
                peers={quality()?.peers ?? []}
                visible={latencyVisible()}
                onToggle={(id) => toggleSeries(latencyVisible, (quality()?.peers ?? []).map(seriesId), id)}
                onSolo={(id) => soloSeries(latencyVisible, (quality()?.peers ?? []).map(seriesId), id)}
              />
            </View>
          ) : null}
          {matches(q(), "音频质量", "buffer", "jitter") ? (
            <View class="gap-2 py-3" style={{ borderTopWidth: 1, borderTopColor: p.line }}>
              <View class="flex-row items-start justify-between gap-3">
                <View class="min-w-0 flex-1">
                  <Text class="text-[14px]" style={{ color: p.text }}>{tr("音频质量")}</Text>
                  <Text class="mt-0.5 text-[12.5px]" style={{ color: p.text2 }}>
                    {audioSpan() === 300 ? tr("最近 5 分钟各来源的缓冲、播放断续、补音和迟到包") : tr("最近 1 分钟各来源的缓冲、播放断续、补音和迟到包")}
                  </Text>
                </View>
                <View class="flex-row rounded-full" style={{ backgroundColor: p.well, padding: 3 }}>
                  <Button
                    class="h-[26px] items-center justify-center rounded-full px-3"
                    style={{ backgroundColor: audioSpan() === 60 ? p.raised : "transparent", borderWidth: audioSpan() === 60 ? 1 : 0, borderColor: audioSpan() === 60 ? p.line : "transparent" }}
                    onPress={() => audioSpan.set(60)}
                  >
                    <Text class="text-[13px]" style={{ color: audioSpan() === 60 ? p.text : p.text2 }}>{tr("1 分钟")}</Text>
                  </Button>
                  <Button
                    class="h-[26px] items-center justify-center rounded-full px-3"
                    style={{ backgroundColor: audioSpan() === 300 ? p.raised : "transparent", borderWidth: audioSpan() === 300 ? 1 : 0, borderColor: audioSpan() === 300 ? p.line : "transparent" }}
                    onPress={() => audioSpan.set(300)}
                  >
                    <Text class="text-[13px]" style={{ color: audioSpan() === 300 ? p.text : p.text2 }}>{tr("5 分钟")}</Text>
                  </Button>
                </View>
              </View>
              <QualityChart
                span={audioSpan()}
                audio
                now={audioQuality()?.sampled_at_ms ?? Date.now()}
                empty={(audioQuality()?.sources ?? []).length ? tr("没有显示的设备") : tr("尚未接收音频")}
                series={(audioQuality()?.sources ?? [])
                  .map((source: any, index: number) => ({
                    id: seriesId(source),
                    name: source.name,
                    color: colors()[index % colors().length],
                    samples: (source.samples ?? []).map((sample: any) => ({
                      at_ms: sample.at_ms,
                      value: sample.buffer_ms ?? null,
                      glitch: !!sample.interruption || !!sample.discontinuity,
                    })),
                  }))
                  .filter((item: { id: string }) => audioVisible() == null || audioVisible()!.includes(item.id))}
              />
              <QualityTable
                audio
                span={audioSpan()}
                peers={audioQuality()?.sources ?? []}
                localOutput={audioQuality()?.local_output}
                visible={audioVisible()}
                onToggle={(id) => toggleSeries(audioVisible, (audioQuality()?.sources ?? []).map(seriesId), id)}
                onSolo={(id) => soloSeries(audioVisible, (audioQuality()?.sources ?? []).map(seriesId), id)}
              />
            </View>
          ) : null}
        </Section>
      ) : null}

      {deleteProfileAsk() ? (
        <DialogFrame
          width={360}
          title={tr("删除布局「{0}」？", deleteProfileAsk()!.name)}
          subtitle={tr("删除后无法恢复该布局保存的屏幕排列。")}
          onClose={() => deleteProfileAsk.set(null)}
        >
          <View class="mt-2 flex-row gap-2.5">
            <PillButton label={tr("取消")} flex onPress={() => deleteProfileAsk.set(null)} />
            <PillButton
              label={tr("删除")}
              variant="danger"
              flex
              onPress={() => {
                const target = deleteProfileAsk()!;
                deleteProfileAsk.set(null);
                void call("delete_layout_profile", {
                  request_id: requestId(),
                  profile_id: target.id,
                  expected_catalog_token: profiles()?.catalog_token,
                }).then(() => refresh()).catch(fail);
              }}
            />
          </View>
        </DialogFrame>
      ) : null}

      {restartMicAsk() ? (
        <DialogFrame
          width={380}
          title={tr("需要重启电脑")}
          subtitle={tr("VB-CABLE 虚拟麦克风的更改需要重启 Windows 后生效。")}
          onClose={() => restartMicAsk.set(false)}
        >
          <View class="mt-2 flex-row gap-2.5">
            <PillButton label={tr("稍后")} flex onPress={() => restartMicAsk.set(false)} />
            <PillButton label={tr("知道了")} variant="accent" flex onPress={() => restartMicAsk.set(false)} />
          </View>
        </DialogFrame>
      ) : null}

      {uninstallAsk() ? (
        <DialogFrame
          width={440}
          title={tr("要卸载 Oink 吗？")}
          subtitle={tr("请从 /Applications 中已安装的 Oink 打开卸载功能。")}
          onClose={() => uninstallAsk.set(false)}
        >
          <View class="mt-2 flex-row gap-2.5">
            <PillButton label={tr("取消")} flex onPress={() => uninstallAsk.set(false)} />
            <PillButton label={tr("知道了")} variant="accent" flex onPress={() => uninstallAsk.set(false)} />
          </View>
        </DialogFrame>
      ) : null}
    </View>
  );
}

export function UnlockDialog() {
  if (!unlockAsk()) return null;
  const p = palette();
  return (
    <DialogFrame
      width={400}
      title={unlockAsk() === "change" ? tr("修改登录密码") : tr("自动解锁本机")}
      subtitle={tr("输入本机的登录密码。密码加密存储在本机，用于本机锁定时自动解锁。")}
      onClose={() => { unlockAsk.set(null); unlockPassword.set(""); unlockError.set(""); }}
    >
      <Input
        class="h-10 rounded-[14px] px-3.5 text-[15px]"
        style={{ backgroundColor: p.well, color: p.text, borderWidth: 1.5, borderColor: unlockError() ? p.danger : "transparent" }}
        focusStyle={{ backgroundColor: p.raised, borderColor: p.accent }}
        masked
        placeholder={tr("登录密码（非 PIN）")}
        value={unlockPassword()}
        onChange={(event) => { unlockPassword.set(event.value); unlockError.set(""); }}
      />
      {unlockError() ? <Text class="text-[12.5px] font-medium" style={{ color: p.dangerText }}>{unlockError()}</Text> : null}
      <View class="mt-2 flex-row gap-2.5">
        <PillButton
          label={tr("取消")}
          flex
          onPress={() => { unlockAsk.set(null); unlockPassword.set(""); unlockError.set(""); }}
        />
        <PillButton
          label={tr("保存")}
          variant="accent"
          flex
          disabled={!unlockPassword()}
          onPress={() => {
            void call("save_auto_unlock", { password: unlockPassword() })
              .then(() => { unlockPassword.set(""); unlockError.set(""); unlockAsk.set(null); return loadExtras(); })
              .catch((error) => unlockError.set(String(error)));
          }}
        />
      </View>
    </DialogFrame>
  );
}
