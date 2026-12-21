import { effect, mount, Scroll, signal, Text, View } from "nsh";
import { Button, Input, Switch, TitleBar } from "nsh/base";
import { Application, currentWindow, Tray, Window } from "nsh/desktop";
import { Oink } from "oink-native";

type Nav = "devices" | "add" | "settings";
type Section = "general" | "appearance" | "layout" | "input" | "clipboard" | "audio" | "shortcuts" | "permissions" | "diagnostics";

interface Card {
  device: string;
  name: string;
  os: string;
  isSelf: boolean;
  section: "this_device" | "online" | "offline";
  status: {
    screen: { mode: string };
    mouse: { mode: string };
    keyboard: { mode: string };
    actions: Record<string, { token?: string; available?: boolean } | undefined>;
  } | null;
  pause: { paused: boolean; action: { token?: string } } | null;
}

interface Screen {
  key: { device: string; display: string };
  device_name: string;
  display: { name: string };
  size: { w: number; h: number };
  origin: { x: number; y: number };
  hidden: boolean;
  online: boolean;
}

interface Nearby {
  device: string;
  name: string;
  os: string;
  reachable: boolean;
}

interface PairRequest {
  id: string;
  revision: string;
  peer: { name: string };
}

const SECTIONS: { id: Section; title: string }[] = [
  { id: "general", title: "通用" },
  { id: "appearance", title: "外观" },
  { id: "layout", title: "布局" },
  { id: "input", title: "键鼠" },
  { id: "clipboard", title: "剪贴板" },
  { id: "audio", title: "音频" },
  { id: "shortcuts", title: "快捷键" },
  { id: "permissions", title: "权限" },
  { id: "diagnostics", title: "诊断" },
];

const nav = signal<Nav>("devices");
const navOpen = signal(true);
const section = signal<Section>("general");
const query = signal("");
const status = signal("正在连接服务…");
const version = signal("");
const cards = signal<Card[]>([]);
const screens = signal<Screen[]>([]);
const nearby = signal<Nearby[]>([]);
const requests = signal<PairRequest[]>([]);
const selected = signal<string | null>(null);
const paused = signal(false);
const language = signal("zh-Hans");
const theme = signal("system");
const confirmQuit = signal(true);
const showTray = signal(true);
const acceptContacts = signal(true);
const gestures = signal(true);
const quitAsk = signal(false);
const pairCode = signal("");
const canvas = signal({ w: 640, h: 420 });
const drag = signal<{ device: string; x: number; y: number; ox: number; oy: number } | null>(null);

function tr(zh: string, en: string) {
  return language() === "en" ? en : zh;
}

async function call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  const request = params ? { method, params } : { method };
  return JSON.parse(await Oink.call(JSON.stringify(request))) as T;
}

function fail(error: unknown) {
  status.set(error instanceof Error ? error.message : String(error));
}

async function refresh() {
  const view = await call<{ cards: Card[] }>("device_cards");
  cards.set(view.cards ?? []);
  const self = view.cards?.find((card) => card.isSelf);
  paused.set(!!self?.pause?.paused);
  const layout = await call<{ geometry: { screens: Screen[] } }>("layout");
  screens.set(layout.geometry?.screens ?? []);
  const near = await call<{ rows: Nearby[] }>("nearby");
  nearby.set(near.rows ?? []);
  const pairs = await call<{ requests: PairRequest[] }>("pairings");
  requests.set(pairs.requests ?? []);
  const prefs = await call<{ ui_language: string; theme_mode: string; confirm_quit: boolean; show_status_icon: boolean }>("ui_preferences");
  if (prefs.ui_language && prefs.ui_language !== "auto") language.set(prefs.ui_language);
  theme.set(prefs.theme_mode ?? "system");
  confirmQuit.set(!!prefs.confirm_quit);
  showTray.set(prefs.show_status_icon !== false);
  const input = await call<{ accept_contacts: boolean; gestures_enabled: boolean }>("input_settings");
  acceptContacts.set(!!input.accept_contacts);
  gestures.set(!!input.gestures_enabled);
  status.set("");
}

async function boot() {
  try {
    const info = JSON.parse(await Oink.start()) as { version: string };
    version.set(info.version ?? "");
    await refresh();
  } catch (error) {
    fail(error);
  }
}

function groupLabel(sectionName: Card["section"]) {
  if (sectionName === "this_device") return tr("本机", "This device");
  if (sectionName === "online") return tr("在线", "Online");
  return tr("离线", "Offline");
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

async function commitDrag() {
  const moving = drag();
  drag.set(null);
  if (!moving) return;
  try {
    const profiles = await call<{ token: string; snapshot: { placements: { device: string; origin: { x: number; y: number }; scale: number }[]; disabled: unknown[] } | null }>("layout_profiles");
    const placements = (profiles.snapshot?.placements ?? []).map((placement) =>
      placement.device === moving.device ? { ...placement, origin: { x: moving.ox, y: moving.oy } } : placement,
    );
    await call("commit_arrangement", {
      request_id: `nsh-${Date.now()}`,
      expected_token: profiles.token,
      placements,
      native_plan_tokens: [],
      disabled: profiles.snapshot?.disabled ?? [],
    });
    await refresh();
  } catch (error) {
    fail(error);
    await refresh().catch(fail);
  }
}

function DeviceRow(card: Card) {
  const on = selected() === card.device;
  return (
    <Button
      class={`mx-2 mb-1 rounded-xl px-3 py-2 ${on ? "bg-[#E8EEF9]" : "bg-transparent"}`}
      onPress={() => {
        selected.set(card.device);
        navOpen.set(true);
      }}
    >
      <View class="flex-row items-center gap-3">
        <View class={`h-9 w-9 items-center justify-center rounded-lg ${card.section === "offline" ? "bg-[#E6E8EE]" : "bg-[#1B1E28]"}`}>
          <Text class="text-[11px] text-white">{card.os === "macos" ? "Mac" : card.os === "windows" ? "Win" : card.os.slice(0, 3)}</Text>
        </View>
        {navOpen() ? (
          <View class="flex-1">
            <Text class="text-[13px] font-semibold text-[#1B1E28]">{card.name}</Text>
            <Text class="text-[11px] text-[#6B7280]">{card.isSelf ? tr("本机", "This device") : card.section === "online" ? tr("在线", "Online") : tr("离线", "Offline")}</Text>
          </View>
        ) : null}
      </View>
    </Button>
  );
}

function SettingsBody() {
  // Each section stays in the tree so the selected one can change.
  return (
    <View>
      {section() === "general" ? (
      <View class="gap-4 p-6">
        <Text class="text-[20px] font-semibold text-[#1B1E28]">{tr("通用", "General")}</Text>
        <View class="flex-row items-center justify-between rounded-xl bg-white px-4 py-3">
          <View>
            <Text class="text-[13px] text-[#1B1E28]">{tr("在系统托盘展示", "Show in the system tray")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("关掉窗口后，也能从任务栏右侧的托盘图标打开菜单和界面", "The tray icon can open the window after it is closed")}</Text>
          </View>
          <Switch class="h-6 w-11" trackClass="h-6 w-11 rounded-full bg-[#D1D5DB] checked:bg-[#1B1E28]" thumbClass="h-5 w-5 rounded-full bg-white" checked={showTray()} onChange={(event) => {
            showTray.set(event.checked);
            void call("set_ui_preferences", { settings: { show_status_icon: event.checked } }).catch(fail);
          }} />
        </View>
        <View class="flex-row items-center justify-between rounded-xl bg-white px-4 py-3">
          <View>
            <Text class="text-[13px] text-[#1B1E28]">{tr("退出前确认", "Confirm before quitting")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("从主界面退出 Oink 时二次确认", "Ask before quitting from the main window")}</Text>
          </View>
          <Switch class="h-6 w-11" trackClass="h-6 w-11 rounded-full bg-[#D1D5DB] checked:bg-[#1B1E28]" thumbClass="h-5 w-5 rounded-full bg-white" checked={confirmQuit()} onChange={(event) => {
            confirmQuit.set(event.checked);
            void call("set_ui_preferences", { settings: { confirm_quit: event.checked } }).catch(fail);
          }} />
        </View>
        <View class="rounded-xl bg-white px-4 py-3">
          <Text class="text-[13px] text-[#1B1E28]">{tr("当前版本", "Version")}</Text>
          <Text class="text-[12px] text-[#6B7280]">{version() || "0.4.0"}</Text>
        </View>
      </View>
      ) : null}
      {section() === "appearance" ? (
      <View class="gap-3 p-6">
        <Text class="text-[20px] font-semibold text-[#1B1E28]">{tr("外观", "Appearance")}</Text>
        <Text class="text-[13px] text-[#6B7280]">{tr("语言", "Language")}</Text>
        <View class="flex-row gap-2">
          {(["zh-Hans", "en"] as const).map((code) => (
            <Button class={`rounded-lg px-3 py-2 ${language() === code ? "bg-[#1B1E28]" : "bg-white"}`} onPress={() => {
              language.set(code);
              void call("set_ui_preferences", { settings: { ui_language: code } }).catch(fail);
            }}>
              <Text class={language() === code ? "text-white" : "text-[#1B1E28]"}>{code === "en" ? "English" : "简体中文"}</Text>
            </Button>
          ))}
        </View>
        <Text class="text-[13px] text-[#6B7280]">{tr("模式", "Theme")}</Text>
        <View class="flex-row gap-2">
          {(["system", "light", "dark"] as const).map((mode) => (
            <Button class={`rounded-lg px-3 py-2 ${theme() === mode ? "bg-[#1B1E28]" : "bg-white"}`} onPress={() => {
              theme.set(mode);
              void call("set_ui_preferences", { settings: { theme_mode: mode } }).catch(fail);
            }}>
              <Text class={theme() === mode ? "text-white" : "text-[#1B1E28]"}>{mode === "system" ? tr("跟随系统", "System") : mode === "light" ? tr("浅色", "Light") : tr("深色", "Dark")}</Text>
            </Button>
          ))}
        </View>
      </View>
      ) : null}
      {section() === "input" ? (
      <View class="gap-4 p-6">
        <Text class="text-[20px] font-semibold text-[#1B1E28]">{tr("键鼠", "Keyboard and mouse")}</Text>
        <View class="flex-row items-center justify-between rounded-xl bg-white px-4 py-3">
          <Text class="text-[13px] text-[#1B1E28]">{tr("接收触控板触点", "Accept touchpad contacts")}</Text>
          <Switch class="h-6 w-11" trackClass="h-6 w-11 rounded-full bg-[#D1D5DB] checked:bg-[#1B1E28]" thumbClass="h-5 w-5 rounded-full bg-white" checked={acceptContacts()} onChange={(event) => {
            acceptContacts.set(event.checked);
            void call("set_input_settings", { settings: { accept_contacts: event.checked } }).catch(fail);
          }} />
        </View>
        <View class="flex-row items-center justify-between rounded-xl bg-white px-4 py-3">
          <Text class="text-[13px] text-[#1B1E28]">{tr("手势", "Gestures")}</Text>
          <Switch class="h-6 w-11" trackClass="h-6 w-11 rounded-full bg-[#D1D5DB] checked:bg-[#1B1E28]" thumbClass="h-5 w-5 rounded-full bg-white" checked={gestures()} onChange={(event) => {
            gestures.set(event.checked);
            void call("set_input_settings", { settings: { gestures_enabled: event.checked } }).catch(fail);
          }} />
        </View>
      </View>
      ) : null}
      {section() === "layout" ? (
      <View class="gap-3 p-6">
        <Text class="text-[20px] font-semibold text-[#1B1E28]">{tr("布局", "Layout")}</Text>
        <Text class="text-[13px] text-[#6B7280]">{tr("调整排列会自动保存到当前布局；切换布局会恢复它保存的排列", "Arrangement changes are saved to the current layout")}</Text>
        <Button class="self-start rounded-lg bg-white px-3 py-2" onPress={() => { nav.set("devices"); }}>
          <Text class="text-[#1B1E28]">{tr("显示器排列", "Display arrangement")}</Text>
        </Button>
      </View>
      ) : null}
      {section() !== "general" && section() !== "appearance" && section() !== "input" && section() !== "layout" ? (
    <View class="gap-3 p-6">
      <Text class="text-[20px] font-semibold text-[#1B1E28]">{SECTIONS.find((item) => item.id === section())?.title}</Text>
      <Text class="text-[13px] text-[#6B7280]">{tr("这一页沿用原来的设置分组，当前先显示分组标题。", "This page keeps the original settings group.")}</Text>
    </View>
      ) : null}
    </View>
  );
}

function App() {
  const win = currentWindow();
  effect(() => {
    void boot();
    const timer = setInterval(() => {
      const raw = Oink.takeEvents();
      const events = JSON.parse(raw) as string[];
      if (events.length) void refresh().catch(fail);
    }, 500);
    return () => clearInterval(timer);
  });
  effect(() => {
    if (!showTray()) {
      Tray.set(null);
      return;
    }
    Tray.set({
      tooltip: "Oink",
      onClick: () => win.show(),
      menu: [
        { label: tr("打开 Oink", "Open Oink"), onSelect: () => win.show() },
        { label: tr("退出", "Quit"), onSelect: () => Application.quit() },
      ],
    });
  });

  const groups: Card["section"][] = ["this_device", "online", "offline"];
  const fit = bounds();
  const chosen = cards().find((card) => card.device === selected());

  return (
    <View class="flex-1 bg-[#F4F5F7]">
      <TitleBar class="h-12 flex-row items-center bg-[#F4F5F7] px-3">
        <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={navOpen() ? tr("收起导航栏", "Hide sidebar") : tr("展开导航栏", "Show sidebar")} onPress={() => navOpen.set(!navOpen())}>
          <Text class="text-[16px] text-[#1B1E28]">☰</Text>
        </Button>
        <Text class="ml-2 text-[15px] font-semibold text-[#1B1E28]">Oink</Text>
        {paused() ? <Text class="ml-3 text-[12px] text-[#B45309]">{tr("共享已暂停", "Sharing paused")}</Text> : null}
        <View class="flex-1" />
        <Text class="mr-3 text-[12px] text-[#6B7280]">{version()}</Text>
      </TitleBar>
      <View class="min-h-0 flex-1 flex-row">
        <View class={`flex-col pb-3 ${navOpen() ? "w-[272px]" : "w-[60px]"}`}>
          <Scroll class="flex-1">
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
            {nav() === "add" && navOpen() ? (
              <View class="gap-2 px-3">
                <Text class="text-[12px] font-semibold text-[#6B7280]">{tr("附近的设备", "Nearby devices")}</Text>
                <Button class="rounded-lg bg-white px-3 py-2" onPress={() => { void call("refresh_nearby", { operation_id: `nsh-${Date.now()}` }).then(() => refresh()).catch(fail); }}>
                  <Text>{tr("刷新", "Refresh")}</Text>
                </Button>
                <Input class="rounded-lg bg-white px-3 py-2" placeholder={tr("IP 地址", "IP address")} value={pairCode()} onChange={(event) => pairCode.set(event.value)} />
                <Button class="rounded-lg bg-[#1B1E28] px-3 py-2" onPress={() => {
                  void call("query_pairing_address", { operation_id: `nsh-${Date.now()}`, generation: "0", ip: pairCode(), port: null }).then(() => refresh()).catch(fail);
                }}>
                  <Text class="text-white">{tr("通过 IP 连接", "Connect by IP")}</Text>
                </Button>
                {nearby().map((row) => (
                  <View class="rounded-xl bg-white px-3 py-2">
                    <Text class="text-[13px] text-[#1B1E28]">{row.name}</Text>
                    <Text class="text-[11px] text-[#6B7280]">{row.os}</Text>
                    <Button class="mt-1 self-start" onPress={() => { void call("start_pairing", { operation_id: `nsh-${Date.now()}`, target: { type: "nearby_device", device: row.device } }).then(() => refresh()).catch(fail); }}>
                      <Text class="text-[#1D4ED8]">{tr("配对", "Pair")}</Text>
                    </Button>
                  </View>
                ))}
                {requests().map((request) => (
                  <View class="rounded-xl bg-white px-3 py-2">
                    <Text class="text-[13px]">{request.peer?.name ?? request.id}</Text>
                    <View class="mt-1 flex-row gap-2">
                      <Button onPress={() => { void call("accept_pairing", { pair_id: request.id, expected_revision: request.revision }).then(() => refresh()).catch(fail); }}><Text>{tr("接受", "Accept")}</Text></Button>
                      <Button onPress={() => { void call("decline_pairing", { pair_id: request.id, expected_revision: request.revision }).then(() => refresh()).catch(fail); }}><Text>{tr("拒绝", "Decline")}</Text></Button>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
            {nav() === "settings" && navOpen() ? (
              <View class="gap-1 px-2">
                <Input class="mb-2 rounded-lg bg-white px-3 py-2" placeholder={tr("搜索设置", "Search settings")} value={query()} onChange={(event) => query.set(event.value)} />
                {SECTIONS.filter((item) => !query() || item.title.includes(query())).map((item) => (
                  <Button class={`rounded-lg px-3 py-2 ${section() === item.id ? "bg-white" : ""}`} onPress={() => section.set(item.id)}>
                    <Text class="text-[13px] text-[#1B1E28]">{item.title}</Text>
                  </Button>
                ))}
              </View>
            ) : null}
          </Scroll>
          <View class={`mt-2 ${navOpen() ? "flex-row px-2" : "flex-col items-center gap-2"}`}>
            <Button class="h-8 items-center justify-center rounded-lg px-2" accessibilityLabel={tr("添加设备", "Add device")} onPress={() => { nav.set(nav() === "add" ? "devices" : "add"); navOpen.set(true); }}>
              <Text class="text-[13px] text-[#1B1E28]">{navOpen() ? tr("添加设备", "Add device") : "+"}</Text>
            </Button>
            <Button class="h-8 items-center justify-center rounded-lg px-2" accessibilityLabel={tr("设置", "Settings")} onPress={() => { nav.set(nav() === "settings" ? "devices" : "settings"); navOpen.set(true); }}>
              <Text class="text-[13px] text-[#1B1E28]">{navOpen() ? tr("设置", "Settings") : "⚙"}</Text>
            </Button>
            <Button class="h-8 items-center justify-center rounded-lg px-2" accessibilityLabel={tr("退出", "Quit")} onPress={() => { if (confirmQuit()) quitAsk.set(true); else Application.quit(); }}>
              <Text class="text-[13px] text-[#1B1E28]">{navOpen() ? tr("退出", "Quit") : "⏻"}</Text>
            </Button>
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
          {nav() === "settings" ? <Scroll class="flex-1 bg-[#F7F8FA]"><SettingsBody /></Scroll> : (
            <View class="flex-1">
              <View class="absolute left-3 top-3 flex-row gap-2">
                <Button class="rounded-lg bg-white px-3 py-1" onPress={() => { void call("set_local_paused", { requestId: `nsh-${Date.now()}`, paused: !paused() }).then(() => refresh()).catch(fail); }}>
                  <Text class="text-[12px]">{paused() ? tr("继续共享", "Resume sharing") : tr("暂停共享", "Pause sharing")}</Text>
                </Button>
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
                >
                  <Text class="px-2 pt-2 text-[12px] font-semibold text-[#1B1E28]">{screen.display?.name || screen.device_name}</Text>
                  <Text class="px-2 text-[11px] text-[#6B7280]">{screen.device_name}</Text>
                </View>
              ))}
              {!screens().length ? (
                <View class="flex-1 items-center justify-center">
                  <Text class="text-[14px] text-[#6B7280]">{status() || tr("还没有可排列的显示器", "No displays to arrange")}</Text>
                </View>
              ) : null}
              {chosen && navOpen() ? (
                <View class="absolute bottom-3 right-3 w-[220px] rounded-xl bg-white p-3">
                  <Text class="text-[13px] font-semibold text-[#1B1E28]">{chosen.name}</Text>
                  <Text class="text-[12px] text-[#6B7280]">{chosen.status ? `${tr("屏幕", "Screen")} ${chosen.status.screen.mode}` : tr("离线", "Offline")}</Text>
                </View>
              ) : null}
            </View>
          )}
        </View>
      </View>
      {status() && screens().length ? <Text class="px-4 pb-2 text-[12px] text-[#B45309]">{status()}</Text> : null}
      {quitAsk() ? (
        <View class="absolute inset-0 items-center justify-center bg-[#1B1E2866]">
          <View class="w-[320px] rounded-2xl bg-white p-5">
            <Text class="text-[16px] font-semibold text-[#1B1E28]">{tr("退出 Oink？", "Quit Oink?")}</Text>
            <Text class="mt-2 text-[13px] text-[#6B7280]">{tr("退出后，这台设备会停止共享。", "Quitting stops sharing on this device.")}</Text>
            <View class="mt-4 flex-row justify-end gap-2">
              <Button class="rounded-lg px-3 py-2" onPress={() => quitAsk.set(false)}><Text>{tr("取消", "Cancel")}</Text></Button>
              <Button class="rounded-lg bg-[#1B1E28] px-3 py-2" onPress={() => Application.quit()}><Text class="text-white">{tr("退出", "Quit")}</Text></Button>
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
