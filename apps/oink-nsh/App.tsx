import { effect, mount, Scroll, signal, Text, View } from "nsh";
import { Button, Input, Switch, TitleBar } from "nsh/base";
import { Application, currentWindow, Tray, Window } from "nsh/desktop";
import { Oink } from "oink-native";
import { call } from "./src/api";
import { language, tr } from "./src/i18n";
import { SettingsPage } from "./src/settings";
import {
  boot, cards, fail, nearby, network, onboarding, overview, pairings, prefs, refresh,
  requestId, requests, screens, status, version, type Card,
} from "./src/state";

type Nav = "devices" | "add" | "settings";

const nav = signal<Nav>("devices");
const navOpen = signal(true);
const query = signal("");
const selected = signal<string | null>(null);
const menuFor = signal<string | null>(null);
const quitAsk = signal(false);
const about = signal(false);
const blocklist = signal(false);
const blocked = signal<any[]>([]);
const manual = signal(false);
const pairIp = signal("");
const pairPort = signal("");
const pairCode = signal("");
const activePair = signal<any>(null);
const shownCode = signal("");
const canvas = signal({ w: 640, h: 420 });
const drag = signal<{ device: string; x: number; y: number; ox: number; oy: number } | null>(null);
const welcome = signal<"welcome" | "telemetry" | "connect">("welcome");
const reportOn = signal(false);
const leaveId = signal<string | null>(null);
const undoStack = signal<any[]>([]);
const redoStack = signal<any[]>([]);

function paused() {
  return !!cards().find((card) => card.isSelf)?.pause?.paused;
}

function groupLabel(section: Card["section"]) {
  if (section === "this_device") return tr("本机");
  if (section === "online") return tr("在线");
  return tr("离线");
}

function bounds() {
  const list = screens().filter((screen) => !screen.hidden);
  if (!list.length) return { minX: 0, minY: 0, scale: 1 };
  const minX = Math.min(...list.map((screen) => screen.origin.x));
  const minY = Math.min(...list.map((screen) => screen.origin.y));
  const maxX = Math.max(...list.map((screen) => screen.origin.x + screen.size.w));
  const maxY = Math.max(...list.map((screen) => screen.origin.y + screen.size.h));
  const pad = 48;
  const scale = Math.min((canvas().w - pad * 2) / Math.max(1, maxX - minX), (canvas().h - pad * 2) / Math.max(1, maxY - minY), 0.18);
  return { minX, minY, scale: Number.isFinite(scale) && scale > 0 ? scale : 0.08 };
}

async function invoke(action: { kind?: string; token?: string } | undefined) {
  if (!action || action.kind !== "invoke" || !action.token) return;
  await call("invoke_device_card_action", { requestId: requestId(), token: action.token });
  await refresh();
}

async function travel(direction: "undo" | "redo") {
  const stack = direction === "undo" ? undoStack() : redoStack();
  const target = stack[stack.length - 1];
  if (!target) return;
  try {
    const state = await call<any>("layout_profiles");
    await call("replay_arrangement", {
      request_id: requestId(),
      expected_token: state.token,
      from: state.snapshot,
      target,
      native_restore_devices: [],
      direction,
      original_kind: "edit",
    });
    if (direction === "undo") {
      undoStack.set(stack.slice(0, -1));
      if (state.snapshot) redoStack.set([...redoStack(), state.snapshot]);
    } else {
      redoStack.set(stack.slice(0, -1));
      if (state.snapshot) undoStack.set([...undoStack(), state.snapshot]);
    }
    await refresh();
  } catch (error) {
    fail(error);
  }
}

async function commitDrag() {
  const moving = drag();
  drag.set(null);
  if (!moving) return;
  try {
    const state = await call<any>("layout_profiles");
    const before = state.snapshot;
    const placements = (state.snapshot?.placements ?? []).map((placement: any) =>
      placement.device === moving.device ? { ...placement, origin: { x: moving.ox, y: moving.oy } } : placement,
    );
    await call("commit_arrangement", {
      request_id: requestId(),
      expected_token: state.token,
      placements,
      native_plan_tokens: [],
      disabled: state.snapshot?.disabled ?? [],
    });
    if (before) {
      undoStack.set([...undoStack(), before]);
      redoStack.set([]);
    }
    await refresh();
  } catch (error) {
    fail(error);
    await refresh().catch(fail);
  }
}

async function syncPairing() {
  const snapshot = await call<any>("pairings");
  pairings.set(snapshot);
  const session = snapshot.session ?? snapshot.active ?? (snapshot.sessions ?? [])[0] ?? null;
  activePair.set(session);
  if (session?.id || session?.pair_id) {
    const code = await call<{ six_digits: string }>("pairing_code", { pair_id: session.id ?? session.pair_id }).catch(() => null);
    shownCode.set(code?.six_digits ?? session.code ?? "");
  } else {
    shownCode.set("");
  }
}

function DeviceRow(card: Card) {
  const on = selected() === card.device;
  const open = navOpen();
  return (
    <View class={`mx-2 mb-1 rounded-xl px-3 py-2 ${on ? "bg-[#E8EEF9]" : "bg-transparent"}`} onContextMenu={() => { selected.set(card.device); menuFor.set(card.device); }}>
      <Button class="w-full" onPress={() => { selected.set(card.device); navOpen.set(true); menuFor.set(null); }}>
        <View class="flex-row items-center gap-3">
          <View class={`h-9 w-9 items-center justify-center rounded-lg ${card.section === "offline" ? "bg-[#E6E8EE]" : "bg-[#1B1E28]"}`}>
            <Text class="text-[11px] text-white">{card.os === "macos" ? "Mac" : card.os === "windows" ? "Win" : card.os.slice(0, 3)}</Text>
          </View>
          {open ? (
            <View class="flex-1">
              <Text class="text-[13px] font-semibold text-[#1B1E28]">{card.name}</Text>
              <Text class="text-[11px] text-[#6B7280]">{card.isSelf ? tr("本机") : card.section === "online" ? tr("在线") : tr("离线")}</Text>
            </View>
          ) : null}
        </View>
      </Button>
    </View>
  );
}

function DeviceMenu() {
  const card = cards().find((item) => item.device === menuFor());
  if (!card?.status) return null;
  const statusCard = card.status;
  return (
    <View class="absolute bottom-16 left-3 w-[280px] gap-1 rounded-xl bg-white p-3">
      <Text class="text-[13px] font-semibold">{card.name}</Text>
      <Button onPress={() => { void invoke(statusCard.actions.screen_shared?.kind === "invoke" ? statusCard.screen.action : statusCard.actions.screen_local).catch(fail); }}><Text>{tr("屏幕")}</Text></Button>
      <View class="flex-row gap-1">
        <Button onPress={() => { void invoke(statusCard.actions.keyboard_shared).catch(fail); }}><Text class="text-[12px]">{tr("键盘")} {tr("共享")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.actions.keyboard_local).catch(fail); }}><Text class="text-[12px]">{tr("本地")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.actions.keyboard_disabled).catch(fail); }}><Text class="text-[12px]">{tr("禁用")}</Text></Button>
      </View>
      <View class="flex-row gap-1">
        <Button onPress={() => { void invoke(statusCard.actions.mouse_shared).catch(fail); }}><Text class="text-[12px]">{tr("鼠标")} {tr("共享")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.actions.mouse_local).catch(fail); }}><Text class="text-[12px]">{tr("本地")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.actions.mouse_disabled).catch(fail); }}><Text class="text-[12px]">{tr("禁用")}</Text></Button>
      </View>
      <View class="flex-row gap-1">
        <Button onPress={() => { void invoke(statusCard.microphone.localAction).catch(fail); }}><Text class="text-[12px]">{tr("麦克风")} {tr("本地")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.microphone.receiveAction).catch(fail); }}><Text class="text-[12px]">{tr("接收")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.microphone.shareAction).catch(fail); }}><Text class="text-[12px]">{tr("发送")}</Text></Button>
      </View>
      <View class="flex-row gap-1">
        <Button onPress={() => { void invoke(statusCard.game.actions.auto).catch(fail); }}><Text class="text-[12px]">{tr("游戏模式")} {tr("自动")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.game.actions.on).catch(fail); }}><Text class="text-[12px]">{tr("开启")}</Text></Button>
        <Button onPress={() => { void invoke(statusCard.game.actions.off).catch(fail); }}><Text class="text-[12px]">{tr("state|关闭")}</Text></Button>
      </View>
      <Button onPress={() => { void invoke(statusCard.speaker.configuredMode === "receiver" ? statusCard.speaker.action : statusCard.speaker.makeExitAction).catch(fail); }}>
        <Text>{statusCard.speaker.configuredMode === "receiver" ? tr("关闭音频出口") : tr("设为音频出口")}</Text>
      </Button>
      {statusCard.speaker.forwardingControlsToken ? (
        <View class="flex-row items-center gap-2">
          <Text class="text-[12px]">{tr("音量")}</Text>
          <Button onPress={() => { void call("set_forwarding_controls", { requestId: requestId(), versionToken: statusCard.speaker.forwardingControlsToken, volumePercent: Math.max(0, (statusCard.speaker.forwarding?.volumePercent ?? 100) - 10), muted: !!statusCard.speaker.forwarding?.muted }).then(() => refresh()).catch(fail); }}><Text>-</Text></Button>
          <Text class="text-[12px]">{statusCard.speaker.forwarding?.volumePercent ?? 100}</Text>
          <Button onPress={() => { void call("set_forwarding_controls", { requestId: requestId(), versionToken: statusCard.speaker.forwardingControlsToken, volumePercent: Math.min(200, (statusCard.speaker.forwarding?.volumePercent ?? 100) + 10), muted: !!statusCard.speaker.forwarding?.muted }).then(() => refresh()).catch(fail); }}><Text>+</Text></Button>
        </View>
      ) : null}
      <Button onPress={() => {
        const action = card.pause?.action;
        if (card.isSelf) void call("set_local_paused", { requestId: requestId(), paused: !card.pause?.paused }).then(() => refresh()).catch(fail);
        else if (action?.token) void call("set_device_paused", { requestId: requestId(), token: action.token, paused: !card.pause?.paused }).then(() => refresh()).catch(fail);
      }}><Text>{card.pause?.paused ? tr("恢复共享") : tr("暂停共享")}</Text></Button>
      {!card.isSelf ? <Button onPress={() => { void call("lock_focus_to", { device: card.device }).then(() => refresh()).catch(fail); }}><Text>{tr("锁定指针")}</Text></Button> : null}
      <Button onPress={() => leaveId.set(card.device)}><Text>{card.isSelf ? tr("离开设备组") : tr("移除")}</Text></Button>
      <Button onPress={() => menuFor.set(null)}><Text>{tr("关闭")}</Text></Button>
    </View>
  );
}

function PairDialog() {
  const session = activePair();
  if (!manual() && !session) return null;
  const incoming = session?.direction === "in" || session?.dir === "in";
  return (
    <View class="absolute inset-0 items-center justify-center bg-[#1B1E2866]">
      <View class="w-[440px] gap-3 rounded-2xl bg-white p-5">
        <Text class="text-[16px] font-semibold">{manual() && !session ? tr("输入 IP 配对") : tr("与 {0} 配对", session?.peer?.name ?? "")}</Text>
        {manual() && !session ? (
          <View class="gap-2">
            <Input class="rounded-lg bg-[#F4F5F7] px-3 py-2" placeholder={tr("IP 地址")} value={pairIp()} onChange={(event) => pairIp.set(event.value)} />
            <Input class="rounded-lg bg-[#F4F5F7] px-3 py-2" placeholder={tr("端口")} value={pairPort()} onChange={(event) => pairPort.set(event.value)} />
            <Button class="self-start rounded-lg bg-[#1B1E28] px-3 py-2" onPress={() => {
              void call("query_pairing_address", { operation_id: requestId(), generation: "0", ip: pairIp(), port: pairPort() ? Number(pairPort()) : null }).then(() => syncPairing()).catch(fail);
            }}><Text class="text-white">{tr("连接")}</Text></Button>
          </View>
        ) : (
          <View class="gap-2">
            <Text class="text-[13px] text-[#6B7280]">{incoming ? tr("输入对方屏幕上显示的 6 位配对码") : tr("在对方的 Oink 里输入下面的配对码")}</Text>
            {incoming ? (
              <Input class="rounded-lg bg-[#F4F5F7] px-3 py-2" placeholder="000000" value={pairCode()} onChange={(event) => {
                const value = event.value.replace(/\D/g, "").slice(0, 6);
                pairCode.set(value);
                if (value.length === 6 && session) {
                  void call("submit_pairing_code", { pair_id: session.id ?? session.pair_id, expected_revision: session.revision, attempt: session.attempt ?? 1, code: value }).then(() => syncPairing()).catch(fail);
                }
              }} />
            ) : <Text class="text-[28px] font-semibold tracking-widest">{shownCode() || "······"}</Text>}
          </View>
        )}
        <Button class="self-end" onPress={() => {
          const sessionNow = activePair();
          manual.set(false);
          if (sessionNow) void call("cancel_pairing", { pair_id: sessionNow.id ?? sessionNow.pair_id, expected_revision: sessionNow.revision }).then(() => syncPairing()).catch(fail);
          activePair.set(null);
        }}><Text>{tr("取消")}</Text></Button>
      </View>
    </View>
  );
}

function Onboarding() {
  if (!onboarding()) return null;
  const ips = (network()?.addresses ?? []).map((item: any) => item.ip).join("、");
  return (
    <View class="absolute inset-0 bg-[#F7F8FA] p-8">
      {welcome() === "welcome" ? (
        <View class="flex-1 items-center justify-center gap-4">
          <Text class="text-[28px] font-semibold">{tr("欢迎使用 Oink")}</Text>
          <Text class="text-[14px] text-[#6B7280]">{tr("在设备之间共享键盘、鼠标和剪贴板")}</Text>
          <Button class="rounded-lg bg-[#1B1E28] px-4 py-2" onPress={() => welcome.set("telemetry")}><Text class="text-white">{tr("下一步")}</Text></Button>
        </View>
      ) : null}
      {welcome() === "telemetry" ? (
        <View class="flex-1 justify-center gap-4">
          <Text class="text-[24px] font-semibold">{tr("帮助我们改进 Oink")}</Text>
          <View class="flex-row items-center justify-between rounded-xl bg-white px-4 py-3">
            <Text class="flex-1 text-[13px]">{tr("上报崩溃记录和性能数据")}</Text>
            <Switch class="h-6 w-11" trackClass="h-6 w-11 rounded-full bg-[#D1D5DB] checked:bg-[#1B1E28]" thumbClass="h-5 w-5 rounded-full bg-white" checked={reportOn()} onChange={(event) => reportOn.set(event.checked)} />
          </View>
          <Button class="self-start rounded-lg bg-[#1B1E28] px-4 py-2" onPress={() => {
            const consent = overview();
            void call("report_status").then((report: any) => call("set_report_consent", { expected_generation: report.consent.generation, choice: reportOn() ? "granted" : "denied", policy_version: report.consent.policy_version })).then(() => welcome.set("connect")).catch(fail);
            void consent;
          }}><Text class="text-white">{tr("下一步")}</Text></Button>
        </View>
      ) : null}
      {welcome() === "connect" ? (
        <View class="flex-1 gap-3">
          <Text class="text-[24px] font-semibold">{tr("连接你的其他设备")}</Text>
          <Text class="text-[13px] text-[#6B7280]">{tr("在另一台电脑上启动 Oink 完成配对，搜索不到时，检查双方的网络和防火墙配置，或尝试手动输入 IP 连接")}</Text>
          {nearby().map((row: any) => (
            <Button class="rounded-xl bg-white px-3 py-2" onPress={() => { void call("start_pairing", { operation_id: requestId(), target: { type: "nearby_device", device: row.device ?? row.id } }).then(() => syncPairing()).catch(fail); }}>
              <Text>{row.name}</Text>
            </Button>
          ))}
          <Text class="text-[12px] text-[#6B7280]">{tr("或手动输入 IP")}</Text>
          <Input class="rounded-lg bg-white px-3 py-2" placeholder={tr("IP 地址")} value={pairIp()} onChange={(event) => pairIp.set(event.value)} />
          <Button class="self-start" onPress={() => { manual.set(true); }}><Text>{tr("输入 IP 配对")}</Text></Button>
          <Text class="text-[12px]">{tr("本机 IP")} {ips || "—"}</Text>
          <Text class="text-[12px]">{tr("本机 ID")} {overview()?.this_device?.fingerprint ?? "—"}</Text>
          <Button class="self-start" onPress={() => { void call("complete_onboarding").then(() => refresh()).catch(fail); }}><Text>{tr("跳过，稍后再连接")}</Text></Button>
        </View>
      ) : null}
    </View>
  );
}

function App() {
  language();
  const win = currentWindow();
  effect(() => {
    void boot().then(() => syncPairing().catch(() => undefined));
    const timer = setInterval(() => {
      const raw = Oink.takeEvents();
      const events = JSON.parse(raw) as string[];
      if (events.length) void refresh().then(() => syncPairing()).catch(fail);
    }, 500);
    return () => clearInterval(timer);
  });
  effect(() => {
    if (prefs()?.show_status_icon === false) {
      Tray.set(null);
      return;
    }
    Tray.set({
      tooltip: "Oink",
      onClick: () => win.show(),
      menu: [
        { label: tr("关于 Oink"), onSelect: () => { about.set(true); win.show(); } },
        { label: tr("打开 Oink"), onSelect: () => win.show() },
        { label: tr("退出"), onSelect: () => Application.quit() },
      ],
    });
  });

  const groups: Card["section"][] = ["this_device", "online", "offline"];
  const fit = bounds();
  const ips = (network()?.addresses ?? []).map((item: any) => item.ip);

  return (
    <View class="flex-1 bg-[#F4F5F7]">
      <TitleBar class="h-12 flex-row items-center bg-[#F4F5F7] px-3">
        {nav() !== "devices" ? (
          <Button class="h-8 flex-row items-center gap-2 rounded-lg px-2" accessibilityLabel={tr("返回设备列表")} onPress={() => nav.set("devices")}>
            <Text class="text-[16px]">←</Text>
            <Text class="text-[14px] font-semibold">{nav() === "add" ? tr("添加设备") : tr("设置")}</Text>
          </Button>
        ) : (
          <View class="flex-row items-center">
            <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={navOpen() ? tr("收起导航栏") : tr("展开导航栏")} onPress={() => navOpen.set(!navOpen())}>
              <Text class="text-[16px] text-[#1B1E28]">☰</Text>
            </Button>
            <Text class="ml-2 text-[15px] font-semibold text-[#1B1E28]">Oink</Text>
          </View>
        )}
        {paused() ? <Text class="ml-3 text-[12px] text-[#B45309]">{tr("共享已暂停")}</Text> : null}
        <View class="flex-1" />
        <Button class="mr-2 rounded-lg px-2 py-1" onPress={() => about.set(true)}><Text class="text-[12px] text-[#6B7280]">{version() ? `v${version()}` : ""}</Text></Button>
      </TitleBar>
      <View class="min-h-0 flex-1 flex-row">
        <View class={`flex-col pb-3 ${navOpen() ? "w-[272px]" : "w-[60px]"}`}>
          <Scroll class="flex-1">
            {requests().length && nav() !== "settings" ? (
              <View class="mb-2 px-3">
                <Text class="text-[12px] font-semibold text-[#6B7280]">{tr("配对请求")}</Text>
                {requests().map((request: any) => (
                  <View class="mt-1 rounded-xl bg-white px-3 py-2">
                    <Text class="text-[13px]">{request.peer?.name ?? request.id}</Text>
                    <View class="mt-1 flex-row gap-2">
                      <Button onPress={() => { void call("accept_pairing", { pair_id: request.id, expected_revision: request.revision }).then(() => syncPairing()).catch(fail); }}><Text>{tr("接受")}</Text></Button>
                      <Button onPress={() => { void call("decline_pairing", { pair_id: request.id, expected_revision: request.revision }).then(() => refresh()).catch(fail); }}><Text>{tr("拒绝")}</Text></Button>
                      <Button onPress={() => { void call("block", { operation_id: requestId(), device: request.peer?.device ?? request.device }).then(() => refresh()).catch(fail); }}><Text>{tr("屏蔽")}</Text></Button>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
            {nav() === "devices" ? groups.map((group) => {
              const rows = cards().filter((card) => card.section === group);
              if (!rows.length) return null;
              return (
                <View class="mb-3">
                  {navOpen() ? <Text class="px-4 pb-1 text-[12px] font-semibold text-[#6B7280]">{groupLabel(group)}</Text> : null}
                  {rows.map((card) => DeviceRow(card))}
                </View>
              );
            }) : null}
            {nav() === "devices" && !cards().length ? <Text class="px-4 text-[12px] text-[#6B7280]">{status() === "正在连接服务…" ? tr("正在连接") : status() || tr("正在连接")}</Text> : null}
            {nav() === "add" && navOpen() ? (
              <View class="gap-2 px-3">
                <View class="flex-row items-center justify-between">
                  <Text class="text-[12px] font-semibold text-[#6B7280]">{tr("附近设备")}</Text>
                  <View class="flex-row gap-1">
                    <Button accessibilityLabel={tr("输入 IP 配对")} onPress={() => manual.set(true)}><Text>{tr("输入 IP 配对")}</Text></Button>
                    <Button accessibilityLabel={tr("刷新附近设备")} onPress={() => { void call("refresh_nearby", { operation_id: requestId() }).then(() => refresh()).catch(fail); }}><Text>{tr("刷新")}</Text></Button>
                  </View>
                </View>
                {nearby().map((row: any) => (
                  <View class="rounded-xl bg-white px-3 py-2" onContextMenu={() => menuFor.set(row.device ?? row.id)}>
                    <Text class="text-[13px] text-[#1B1E28]">{row.name}</Text>
                    <Text class="text-[11px] text-[#6B7280]">{row.os}</Text>
                    <View class="mt-1 flex-row gap-2">
                      <Button onPress={() => { void call("start_pairing", { operation_id: requestId(), target: { type: "nearby_device", device: row.device ?? row.id } }).then(() => syncPairing()).catch(fail); }}><Text class="text-[#1D4ED8]">{tr("配对")}</Text></Button>
                      <Button onPress={() => { void call("block", { operation_id: requestId(), device: row.device ?? row.id }).then(() => refresh()).catch(fail); }}><Text>{tr("屏蔽")}</Text></Button>
                    </View>
                  </View>
                ))}
                {!nearby().length ? <Text class="text-[12px] text-[#6B7280]">{tr("正在搜索附近的设备")}</Text> : null}
                {manual() ? (
                  <View class="gap-2 rounded-xl bg-white px-3 py-2">
                    <Text class="text-[13px] font-semibold">{tr("输入 IP 配对")}</Text>
                    <Input class="rounded-lg bg-[#F4F5F7] px-3 py-2" placeholder={tr("IP 地址")} value={pairIp()} onChange={(event) => pairIp.set(event.value)} />
                    <Input class="rounded-lg bg-[#F4F5F7] px-3 py-2" placeholder={tr("端口")} value={pairPort()} onChange={(event) => pairPort.set(event.value)} />
                    <View class="flex-row gap-2">
                      <Button class="rounded-lg bg-[#1B1E28] px-3 py-1" onPress={() => { void call("query_pairing_address", { operation_id: requestId(), generation: "0", ip: pairIp(), port: pairPort() ? Number(pairPort()) : 47470 }).then(() => syncPairing()).catch(fail); }}><Text class="text-white">{tr("搜索")}</Text></Button>
                      <Button onPress={() => manual.set(false)}><Text>{tr("取消")}</Text></Button>
                    </View>
                  </View>
                ) : null}
                <View class="mt-2 gap-1">
                  <Text class="text-[12px] text-[#6B7280]">{tr("本机 IP")}</Text>
                  {ips.slice(0, 2).map((ip: string) => <Text class="text-[12px]">{ip}</Text>)}
                  <Text class="text-[12px] text-[#6B7280]">{tr("本机 ID")} {overview()?.this_device?.fingerprint ?? "—"}</Text>
                </View>
              </View>
            ) : null}
            {nav() === "settings" && navOpen() ? (
              <View class="gap-1 px-2">
                <Input class="mb-2 rounded-lg bg-white px-3 py-2" placeholder={tr("搜索设置")} value={query()} onChange={(event) => query.set(event.value)} />
                {[tr("通用"), tr("外观"), tr("布局"), tr("键鼠"), tr("剪贴板"), tr("音频"), tr("快捷键"), tr("工具"), tr("诊断")].filter((title) => !query() || title.includes(query())).map((title) => (
                  <Button class="rounded-lg px-3 py-2" onPress={() => query.set("")}><Text class="text-[13px] text-[#1B1E28]">{title}</Text></Button>
                ))}
              </View>
            ) : null}
          </Scroll>
          <View class={`mt-2 ${navOpen() ? "flex-row items-center px-2" : "flex-col items-center gap-2"}`}>
            <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("添加设备")} onPress={() => { nav.set(nav() === "add" ? "devices" : "add"); navOpen.set(true); }}>
              <Text class="text-[16px]">{nav() === "add" ? "←" : "+"}</Text>
            </Button>
            <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("设置")} onPress={() => { nav.set(nav() === "settings" ? "devices" : "settings"); navOpen.set(true); }}>
              <Text class="text-[16px]">⚙</Text>
            </Button>
            <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("退出")} onPress={() => { if (prefs()?.confirm_quit !== false) quitAsk.set(true); else Application.quit(); }}>
              <Text class="text-[16px]">⏻</Text>
            </Button>
            {navOpen() && version() ? <Text class="ml-auto text-[11px] text-[#6B7280]">v{version()}</Text> : null}
          </View>
        </View>
        <View class="mb-3 mr-3 min-w-0 flex-1 overflow-hidden rounded-2xl bg-[#EEF0F4]" onLayout={(event) => canvas.set({ w: event.bounds.size.width, h: event.bounds.size.height })}
          onMouseMove={(event) => {
            const moving = drag();
            if (!moving || event.pressedButton !== "left") return;
            const scale = bounds().scale;
            const dx = (event.pagePosition.x - moving.x) / scale;
            const dy = (event.pagePosition.y - moving.y) / scale;
            screens.set(screens().map((screen) => screen.key.device === moving.device ? { ...screen, origin: { x: moving.ox + dx, y: moving.oy + dy } } : screen));
          }}
          onMouseUp={() => { void commitDrag(); }}
        >
          {nav() === "settings" ? <Scroll class="flex-1 bg-[#F7F8FA]"><SettingsPage query={query()} onAbout={() => about.set(true)} onBlocklist={() => { blocklist.set(true); void call<any>("blocked_devices").then((value) => blocked.set(value.devices ?? value.rows ?? [])).catch(fail); }} onOnboarding={() => { onboarding.set(true); welcome.set("welcome"); }} /></Scroll> : (
            <View class="flex-1">
              <View class="absolute left-3 top-3 flex-row gap-2">
                <Button class="rounded-lg bg-white px-3 py-1" onPress={() => { void call("set_local_paused", { requestId: requestId(), paused: !paused() }).then(() => refresh()).catch(fail); }}>
                  <Text class="text-[12px]">{paused() ? tr("继续共享") : tr("暂停共享")}</Text>
                </Button>
                <Button class="rounded-lg bg-white px-3 py-1" accessibilityLabel={tr("撤销")} onPress={() => { void travel("undo"); }}><Text class="text-[12px]">{tr("撤销")}</Text></Button>
                <Button class="rounded-lg bg-white px-3 py-1" accessibilityLabel={tr("重做")} onPress={() => { void travel("redo"); }}><Text class="text-[12px]">{tr("重做")}</Text></Button>
              </View>
              {screens().filter((screen) => !screen.hidden).map((screen) => (
                <View
                  class={`absolute rounded-lg border ${selected() === screen.key.device ? "border-[#1D4ED8] bg-[#DBEAFE]" : "border-[#D1D5DB] bg-white"}`}
                  style={{
                    left: 48 + (screen.origin.x - fit.minX) * fit.scale,
                    top: 48 + (screen.origin.y - fit.minY) * fit.scale,
                    width: Math.max(72, screen.size.w * fit.scale),
                    height: Math.max(48, screen.size.h * fit.scale),
                  }}
                  onPressDown={(event) => {
                    selected.set(screen.key.device);
                    const placement = screens().find((item) => item.key.device === screen.key.device);
                    drag.set({ device: screen.key.device, x: event.pagePosition.x, y: event.pagePosition.y, ox: placement?.origin.x ?? screen.origin.x, oy: placement?.origin.y ?? screen.origin.y });
                  }}
                  onContextMenu={() => { selected.set(screen.key.device); menuFor.set(screen.key.device); }}
                >
                  <Text class="px-2 pt-2 text-[12px] font-semibold text-[#1B1E28]">{screen.display?.name || screen.device_name}</Text>
                  <Text class="px-2 text-[11px] text-[#6B7280]">{screen.device_name}</Text>
                </View>
              ))}
              {!screens().length ? (
                <View class="flex-1 items-center justify-center">
                  <Text class="text-[14px] text-[#6B7280]">{status() === "正在连接服务…" || !status() ? tr("没有可共享的屏幕") : status()}</Text>
                </View>
              ) : null}
              <DeviceMenu />
            </View>
          )}
        </View>
      </View>
      {status() && screens().length ? <Text class="px-4 pb-2 text-[12px] text-[#B45309]">{status()}</Text> : null}
      <PairDialog />
      <Onboarding />
      {about() ? (
        <View class="absolute inset-0 items-center justify-center bg-[#1B1E2866]">
          <View class="w-[360px] gap-2 rounded-2xl bg-white p-5">
            <Text class="text-[20px] font-semibold">Oink</Text>
            <Text class="text-[13px]">{tr("当前版本")} v{version() || "0.4.0"}</Text>
            <Text class="text-[12px] text-[#6B7280]">https://github.com/oinkvm/oink</Text>
            <Button class="self-end" onPress={() => about.set(false)}><Text>{tr("关闭")}</Text></Button>
          </View>
        </View>
      ) : null}
      {blocklist() ? (
        <View class="absolute inset-0 items-center justify-center bg-[#1B1E2866]">
          <View class="w-[360px] gap-2 rounded-2xl bg-white p-5">
            <Text class="text-[16px] font-semibold">{tr("屏蔽名单")}</Text>
            {blocked().map((item: any) => (
              <View class="flex-row items-center justify-between">
                <Text>{item.name ?? item.device ?? item.id}</Text>
                <Button onPress={() => { void call("unblock", { operation_id: requestId(), device: item.device ?? item.id }).then(() => call<any>("blocked_devices")).then((value) => blocked.set(value.devices ?? value.rows ?? [])).catch(fail); }}><Text>{tr("移除")}</Text></Button>
              </View>
            ))}
            {!blocked().length ? <Text class="text-[12px] text-[#6B7280]">{tr("没有屏蔽的设备")}</Text> : null}
            <Button class="self-end" onPress={() => blocklist.set(false)}><Text>{tr("关闭")}</Text></Button>
          </View>
        </View>
      ) : null}
      {leaveId() ? (
        <View class="absolute inset-0 items-center justify-center bg-[#1B1E2866]">
          <View class="w-[320px] gap-3 rounded-2xl bg-white p-5">
            <Text class="text-[16px] font-semibold">{tr("离开设备组？")}</Text>
            <View class="flex-row justify-end gap-2">
              <Button onPress={() => leaveId.set(null)}><Text>{tr("取消")}</Text></Button>
              <Button onPress={() => {
                const id = leaveId();
                const card = cards().find((item) => item.device === id);
                leaveId.set(null);
                menuFor.set(null);
                void (card?.isSelf ? call("leave_group") : call("remove_member", { device: id })).then(() => refresh()).catch(fail);
              }}><Text>{tr("离开")}</Text></Button>
            </View>
          </View>
        </View>
      ) : null}
      {quitAsk() ? (
        <View class="absolute inset-0 items-center justify-center bg-[#1B1E2866]">
          <View class="w-[360px] rounded-2xl bg-white p-5">
            <Text class="text-[16px] font-semibold text-[#1B1E28]">{tr("要退出 Oink 吗？")}</Text>
            <Text class="mt-2 text-[13px] text-[#6B7280]">{tr("本机与网络中的设备将无法控制彼此，也无法共享音频和剪贴板。")}</Text>
            <View class="mt-4 flex-row justify-end gap-2">
              <Button class="rounded-lg px-3 py-2" onPress={() => quitAsk.set(false)}><Text>{tr("取消")}</Text></Button>
              <Button class="rounded-lg bg-[#1B1E28] px-3 py-2" onPress={() => Application.quit()}><Text class="text-white">{tr("退出")}</Text></Button>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="Oink"
    titleBar={{ style: "hidden", height: 48 }}
    defaultSize={{ width: 1180, height: 760 }}
    minSize={{ width: 860, height: 560 }}
    closeOnPress={false}
    onClosePress={() => currentWindow().hide()}
  >
    <App />
  </Window>
));
