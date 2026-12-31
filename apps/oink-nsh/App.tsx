import { computed, effect, Image, mount, Scroll, signal, Text, View } from "nsh";
import { Button, Input, Menu, MenuItem, MenuSeparator, Switch, TitleBar, ToastStack, Tooltip } from "nsh/base";
import { Application, currentWindow, Menu as AppMenu, Tray, Window, type WindowRef } from "nsh/desktop";
import { Oink } from "oink-native";
import kofiIcon from "./kofi.svg";
import wechatIcon from "./wechat.svg";
import wechatQr from "./wechat-qr.png";
import { AboutView, resetAbout } from "./src/about";
import { call } from "./src/api";
import { ArrangementCanvas, visibleScreens } from "./src/canvas";
import { DeviceList } from "./src/devices";
import { language, languageChoice, LANGUAGES, setLanguageChoice, tr } from "./src/i18n";
import {
  clipboardNavIcon, coffeeIcon, githubIcon, keyboardNavIcon, lockupIcon, menuCheckIcon, paletteIcon, pauseMark, pulseNavIcon,
  quitIcon, speakerNavIcon, themeCard, uiIcon, welcomeMark, welcomeWord, winCloseIcon, winMaxIcon, winMinIcon, winRestoreIcon,
} from "./src/icons";
import { menuPopupStyle } from "./src/menu";
import { animateLayoutEase, animateLayoutSpring, createUpgradeNudge, DUR, enterPop, enterRise, enterSlide, popupAnimProps, trColors, trEase } from "./src/motion";
import {
  AddressDialog, AllIpsDialog, BlockListDialog, CreateLayoutDialog, DialogFrame, LeaveDialog, ManualSearch, NearbyRow, PairBody,
  PairDialog, peerName, PillButton, QuitDialog, RefreshButton, RequestsGroup, SearchingDots, SelfInfo, UpgradeDialog,
} from "./src/pairing";
import { ONBOARDING_PERMS, onboardingPermsDone, PermissionList } from "./src/permission-ui";
import { confirmFileProvider, filesAsk } from "./src/permissions";
import { isMac, titleBarHeight } from "./src/platform";
import { isMobileOs, microphoneMode } from "./src/present";
import { LayoutProjectionPreview, type ProjectionEvent } from "./src/projection";
import { revealSettingsSection, searchSettingsSections, SettingsPage, unlockAsk, UnlockDialog } from "./src/settings";
import {
  addressDevice, alreadyRunning, blocked, boot, cards, compactLayout, deviceAction, fail, handleAgentEvent, hideSponsor, localIps, motionMode, nearby, network, onboarding,
  launch, onboardingReplay, overview, pairings, prefs, profiles, refresh, refreshNetwork, requestId, requests, savePrefs, savePresentation,
  screens, setAlreadyRunningListener, setLiveViews, setMicrophoneVolume, setPairingListener, setShowWindowListener, setSpeakerVolume, status, update, upgradeOpen, version, wallpapers, invokeCardAction, type Card,
} from "./src/state";
import { ACCENT_SWATCHES, motionScale, palette, switchStyles } from "./src/theme";
import { dismissNewestToast, dismissToast, toasts } from "./src/toast";
import { buildTrayMenu } from "./src/tray";

let mainWin: WindowRef | null = null;
const projection = new LayoutProjectionPreview((gesture, placements, affected, ended) =>
  call("preview_layout_projection", { gesture, placements, affected, ended }),
);

function handleProjectionEvent(event: ProjectionEvent) {
  if (event.type === "update") projection.update(event.placements);
  else if (event.type === "linger") projection.linger();
  else projection.close();
}

type Nav = "devices" | "add" | "settings";

const nav = signal<Nav>("devices");
const navOpen = signal(true);
const maximized = signal(false);
const query = signal("");
const selected = signal<string | null>(null);
const quitAsk = signal(false);
const about = signal(false);
const blocklist = signal(false);
const manual = signal(false);
const pairIp = signal("");
const pairPort = signal("");
const pairCode = signal("");
const pairVerifying = signal(false);
const pairWrong = signal(false);
const pairSearching = signal(false);
const pairFound = signal<any | null>(null);
const activePair = signal<any>(null);
const shownCode = signal("");
const canvas = signal({ w: 640, h: 420 });
const welcome = signal<"welcome" | "perms" | "telemetry" | "connect">("welcome");
const launchDraft = signal<boolean | null>(null);
const skipPerms = signal(false);
const reportOn = signal(false);
const leaveId = signal<string | null>(null);
const undoStack = signal<any[]>([]);
const redoStack = signal<any[]>([]);
const sponsorQr = signal(false);
const allIps = signal(false);
const pairOpen = signal(false);
const pairError = signal("");
const pairErrorField = signal<"ip" | "port" | null>(null);
const settingsSection = signal("通用");
const createLayout = signal(false);
const layoutName = signal("");
const refreshingNearby = signal(false);

function settingsNav(): Array<{ title: string; icon: (color: string, size?: number) => string }> {
  return [
    { title: "通用", icon: (c, s = 20) => uiIcon("settings", c, s) },
    { title: "外观", icon: paletteIcon },
    { title: "布局", icon: (c, s = 20) => uiIcon("layout", c, s) },
    { title: "键鼠", icon: keyboardNavIcon },
    { title: "剪贴板", icon: clipboardNavIcon },
    { title: "音频", icon: speakerNavIcon },
    { title: "快捷键", icon: (c, s = 20) => uiIcon("command", c, s) },
    { title: "工具", icon: (c, s = 20) => uiIcon("settings", c, s) },
    ...(isMac ? [{ title: "权限", icon: (c: string, s = 20) => uiIcon("lock", c, s) }] : []),
    { title: "诊断", icon: pulseNavIcon },
  ];
}

function paused() {
  return !!cards().find((card) => card.isSelf)?.pause?.paused;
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

async function commitPlacements(placements: Array<{ device: string; origin: { x: number; y: number }; scale: number }>) {
  try {
    const state = await call<any>("layout_profiles");
    const before = state.snapshot;
    const merged = (state.snapshot?.placements ?? []).map((existing: any) => {
      const updated = placements.find((item) => item.device === existing.device);
      return updated ? { ...existing, origin: updated.origin, scale: updated.scale } : existing;
    });
    const reply = await call<any>("commit_arrangement", {
      request_id: requestId(),
      expected_token: state.token,
      placements: merged,
      native_plan_tokens: [],
      disabled: [],
    });
    if (reply && typeof reply === "object" && reply.status === "failed") {
      throw new Error(String(reply.error?.message || reply.error?.code || reply.error?.reason || reply.reason || tr("更新布局失败")));
    }
    if (before) {
      undoStack.set([...undoStack(), before]);
      redoStack.set([]);
    }
    await refresh();
  } catch (error) {
    fail(error);
    await refresh().catch(() => undefined);
  }
}

function applyPairingSnapshot(snapshot: any) {
  if (!snapshot) return;
  const sessions = snapshot.sessions ?? [];
  const current = sessions.find((item: any) => item.id === (activePair()?.id ?? activePair()?.pair_id) && item.phase < 7);
  const pending = sessions.find((item: any) => item.phase < 7);
  const incoming = sessions.find((item: any) => item.direction === "incoming" && item.phase === 2 && item.peer?.verified);
  const session = current ?? (pairOpen() ? pending : incoming) ?? null;
  if (session) {
    const prevId = activePair()?.id ?? activePair()?.pair_id;
    const prevPhase = activePair()?.phase;
    activePair.set(session);
    pairOpen.set(true);
    if (session.phase === 1) {
      if (prevId !== session.id || prevPhase !== 1 || !shownCode()) {
        void call<{ six_digits: string }>("pairing_code", { pair_id: session.id })
          .then((code) => shownCode.set(code?.six_digits ?? ""))
          .catch(() => shownCode.set(""));
      }
    } else {
      shownCode.set("");
    }
  } else if (!manual()) {
    activePair.set(null);
    pairOpen.set(false);
    shownCode.set("");
    pairCode.set("");
    pairWrong.set(false);
    pairVerifying.set(false);
  }
}

async function syncPairing() {
  const snapshot = await call<any>("pairings");
  pairings.set(snapshot);
  applyPairingSnapshot(snapshot);
}

function toggleShare(card: Card, kind: "mouse" | "keyboard") {
  const current = card.status?.[kind].icon ?? card.status?.[kind].configuredMode;
  const next = deviceAction(card, kind, current === "shared" ? "local" : "shared");
  void invokeCardAction(next).catch(fail);
}

function speakerClick(card: Card, mode: "single" | "double") {
  const sp = card.status?.speaker;
  if (!sp) return;
  const icon = sp.icon ?? sp.configuredMode;
  const active = icon === "exit" || icon === "forwarding" || icon === "shared";
  const mobile = isMobileOs(card.os);

  if (mode === "double") {
    if (active) {
      void invokeCardAction(deviceAction(card, "speaker", "local")).catch(fail);
    } else if (!mobile) {
      void invokeCardAction(deviceAction(card, "speaker", "exit")).catch(fail);
    }
    return;
  }

  // Single click
  if (active) {
    const vol = sp.forwarding?.volumePercent ?? sp.localOutput?.volumePercent ?? 0;
    const muted = sp.forwarding?.muted ?? sp.localOutput?.muted ?? false;
    void setSpeakerVolume(card, vol, !muted).catch(fail);
  } else if (!mobile) {
    void invokeCardAction(deviceAction(card, "speaker", "forwarding")).catch(fail);
  }
}

function microphoneClick(card: Card, mode: "single" | "double") {
  const mic = card.status?.microphone;
  if (!mic) return;
  const micMode = microphoneMode(card);
  const mobile = isMobileOs(card.os);

  if (mode === "double") {
    if (micMode === "source") {
      void invokeCardAction(deviceAction(card, "microphone", "local")).catch(fail);
    } else if (!mobile) {
      void invokeCardAction(deviceAction(card, "microphone", "shared")).catch(fail);
    }
    return;
  }

  if (micMode === "source") {
    const vol = mic.forwarding?.volumePercent ?? 0;
    const muted = !!mic.forwarding?.muted;
    void setMicrophoneVolume(card, vol, !muted).catch(fail);
  } else if (micMode === "receiver") {
    void invokeCardAction(deviceAction(card, "microphone", "local")).catch(fail);
  } else if (!mobile) {
    void invokeCardAction(deviceAction(card, "microphone_receive", "receive")).catch(fail);
  }
}

function closePair() {
  const sessionNow = activePair();
  manual.set(false);
  pairOpen.set(false);
  pairFound.set(null);
  pairError.set("");
  pairErrorField.set(null);
  pairCode.set("");
  pairWrong.set(false);
  pairVerifying.set(false);
  if (sessionNow && (sessionNow.phase ?? 0) < 7) {
    void call("cancel_pairing", { pair_id: sessionNow.id ?? sessionNow.pair_id, expected_revision: sessionNow.revision })
      .then(() => syncPairing())
      .catch(fail);
  }
  activePair.set(null);
}

function submitCode(value: string) {
  const session = activePair();
  if (!session || value.length !== 6) return;
  pairVerifying.set(true);
  pairWrong.set(false);
  void call("submit_pairing_code", {
    pair_id: session.id ?? session.pair_id,
    expected_revision: session.revision,
    attempt: session.attempt ?? 1,
    code: value,
  })
    .then(() => {
      pairVerifying.set(false);
      return syncPairing();
    })
    .catch(() => {
      pairVerifying.set(false);
      pairWrong.set(true);
      setTimeout(() => {
        pairCode.set("");
        pairWrong.set(false);
      }, 900);
    });
}

function searchManualAddress() {
  const raw = pairIp().trim();
  const [ipv, inlinePort, ...extra] = raw.split(":");
  const port = inlinePort ? Number(inlinePort) : pairPort() ? Number(pairPort()) : network()?.port ?? 47470;
  if (!ipv) {
    pairError.set(tr("请输入 IP 地址"));
    pairErrorField.set("ip");
    return;
  }
  if (extra.length || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ipv)) {
    pairError.set(tr("请输入有效的 IPv4 地址，例如 192.168.1.20"));
    pairErrorField.set("ip");
    return;
  }
  if ((inlinePort !== undefined && !inlinePort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    pairError.set(tr("端口应在 1–65535 之间"));
    pairErrorField.set(inlinePort !== undefined ? "ip" : "port");
    return;
  }
  pairError.set("");
  pairErrorField.set(null);
  pairSearching.set(true);
  pairFound.set(null);
  void call<any>("query_pairing_address", { operation_id: requestId(), generation: "0", ip: ipv, port })
    .then((result) => {
      pairSearching.set(false);
      if (result?.peer) pairFound.set(result.peer);
      return syncPairing();
    })
    .catch((error) => {
      pairSearching.set(false);
      pairError.set(error?.message ?? tr("未找到设备"));
      pairErrorField.set("ip");
    });
}

function initialLaunch(status: any): boolean | null {
  if (!status) return null;
  if (!status.configured && status.state === "disabled" && !status.problem) return true;
  return status.state === "enabled" || status.state === "requires_approval";
}

async function proceedFromPerms() {
  try {
    const status = launch() ?? await call<any>("launch_at_login_status");
    if (status?.state !== "unavailable") {
      await call("set_launch_at_login", { enabled: launchDraft() ?? initialLaunch(status) ?? true });
    }
    welcome.set("telemetry");
  } catch (error) {
    fail(error);
  }
}

function finishOnboarding() {
  void call("set_onboarding_connect", { active: false }).catch(() => undefined);
  void call("complete_onboarding")
    .then(() => {
      onboardingReplay.set(false);
      onboarding.set(false);
      return refresh();
    })
    .catch(fail);
}

function refreshNearbyList() {
  if (refreshingNearby()) return;
  refreshingNearby.set(true);
  void call("refresh_nearby", { operation_id: requestId() })
    .then(() => refresh())
    .catch(fail)
    .finally(() => setTimeout(() => refreshingNearby.set(false), 350));
}

function OnboardingLanguage() {
  const p = palette();
  const anim = computed(popupAnimProps);
  const current = computed(() =>
    languageChoice() === "auto"
      ? tr("跟随系统")
      : LANGUAGES.find((item) => item.id === languageChoice())?.autonym ?? languageChoice(),
  );
  return (
    <View class="mr-2 h-12 justify-center" style={enterRise(8, 220, DUR[5]).style}>
      <Menu
        offset={6}
        align="end"
        popupStyle={menuPopupStyle()}
        popupStartingStyle={anim().popupStartingStyle}
        popupEndingStyle={anim().popupEndingStyle}
        trigger={
          <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("语言：{0}", current())} tooltip={tip(current())}>
            <Image src={uiIcon("globe", p.text2, 16)} style={{ width: 16, height: 16 }} />
          </Button>
        }
      >
        <MenuItem
          class="h-9 flex-row items-center justify-between gap-4 rounded-[12px] px-2.5"
          onSelect={() => { setLanguageChoice("auto"); void savePrefs({ ui_language: "auto" }).catch(fail); }}
        >
          <Text class="text-[13.5px]" style={{ color: p.text }}>{tr("跟随系统")}</Text>
          {languageChoice() === "auto" ? <Image src={menuCheckIcon(p.accent)} style={{ width: 15, height: 15 }} /> : <View class="h-4 w-4" />}
        </MenuItem>
        <MenuSeparator style={{ height: 1, marginHorizontal: 10, marginVertical: 4, backgroundColor: p.line }} />
        {LANGUAGES.map((item) => (
          <MenuItem
            class="h-9 flex-row items-center justify-between gap-4 rounded-[12px] px-2.5"
            onSelect={() => { setLanguageChoice(item.id); void savePrefs({ ui_language: item.id }).catch(fail); }}
          >
            <Text class="text-[13.5px]" style={{ color: p.text }}>{item.autonym}</Text>
            {languageChoice() === item.id ? <Image src={menuCheckIcon(p.accent)} style={{ width: 15, height: 15 }} /> : <View class="h-4 w-4" />}
          </MenuItem>
        ))}
      </Menu>
    </View>
  );
}

function Onboarding() {
  if (!onboarding()) return null;
  language();
  const p = palette();
  const sw = computed(() => switchStyles(p, reportOn(), false, motionScale(motionMode())));
  const accent = () => ((prefs()?.theme_accent?.light ?? "#FF6B8E") as string).toUpperCase();
  const mode = () => prefs()?.theme_mode ?? "system";
  const themes: Array<{ value: "system" | "light" | "dark"; label: () => string }> = [
    { value: "system", label: () => tr("跟随系统") },
    { value: "light", label: () => tr("浅色") },
    { value: "dark", label: () => tr("深色") },
  ];
  const session = () => activePair();
  const pairingNow = () => welcome() === "connect" && !!session() && (pairOpen() || session().phase < 7);
  const incoming = () => session()?.direction === "incoming" || session()?.direction === "in" || session()?.dir === "in";

  return (
    <View class={`absolute bottom-0 left-0 right-0 z-40 ${isMac ? "top-11" : "top-12"}`} style={{ backgroundColor: p.surface }}>
      {welcome() === "welcome" ? (
        <View class="flex-1">
          <View class="flex-1 items-center justify-center gap-[18px] px-8 pt-2">
            <Image src={welcomeMark(p)} style={{ width: 84, height: 95, ...enterPop(0.72, 0, "default").style }} />
            <Image src={welcomeWord(p)} style={{ width: 112, height: 45, ...enterRise(8, 120, DUR[5]).style }} />
            <Text class="text-[12px]" style={{ color: p.text3, ...enterRise(6, 200, DUR[5]).style }}>v{version() || "0.5.0"}</Text>
          </View>
          <View class="items-center gap-[18px] px-8" style={enterRise(10, 180, DUR[5]).style}>
            <View class="items-center gap-2.5">
              <Text class="text-[12px] font-medium" style={{ color: p.text3 }}>{tr("主题色")}</Text>
              <View class="flex-row items-center gap-2.5">
                {ACCENT_SWATCHES.map((swatch) => (
                  <Button
                    class="h-[30px] w-[30px] items-center justify-center rounded-full"
                    style={{
                      backgroundColor: swatch.color,
                      borderWidth: accent() === swatch.color ? 2 : 0,
                      borderColor: accent() === swatch.color ? p.surface : "transparent",
                      boxShadow: accent() === swatch.color ? `0 0 0 2px ${swatch.color}` : "none",
                    }}
                    accessibilityLabel={tr(swatch.label)}
                    onPress={() => { void savePrefs({ theme_accent: { light: swatch.color, dark: swatch.dark } }).catch(fail); }}
                  >
                    {accent() === swatch.color ? <View class="h-2.5 w-2.5 rounded-full bg-white" /> : null}
                  </Button>
                ))}
              </View>
            </View>
            <View class="items-center gap-2.5">
              <Text class="text-[12px] font-medium" style={{ color: p.text3 }}>{tr("外观")}</Text>
              <View class="flex-row gap-3.5">
                {themes.map((item) => (
                  <Button
                    class="items-center gap-2"
                    accessibilityLabel={item.label()}
                    onPress={() => { void savePrefs({ theme_mode: item.value }).catch(fail); }}
                  >
                    <View class="rounded-[14px] p-[2px]" style={{ backgroundColor: mode() === item.value ? p.accent : "transparent" }}>
                      <View
                        class="overflow-hidden rounded-[12px]"
                        style={{
                          borderWidth: mode() === item.value ? 2 : 1,
                          borderColor: mode() === item.value ? p.surface : p.line2,
                        }}
                      >
                        <Image src={themeCard(item.value, p.accent)} style={{ width: 128, height: 88 }} />
                      </View>
                    </View>
                    <Text class={`text-[12.5px] ${mode() === item.value ? "font-semibold" : ""}`} style={{ color: mode() === item.value ? p.text : p.text2 }}>
                      {item.label()}
                    </Text>
                  </Button>
                ))}
              </View>
            </View>
          </View>
          <View class="items-center px-8 pb-[22px] pt-4">
            <Button
              class="h-10 min-w-[128px] flex-row items-center justify-center gap-1.5 rounded-full px-5"
              style={{ backgroundColor: p.accentFill }}
              onPress={() => welcome.set(isMac ? "perms" : "telemetry")}
            >
              <Text class="text-[14px] font-medium" style={{ color: p.dark ? p.onAccent : "#1B1C22" }}>{tr("下一步")}</Text>
              <Image src={uiIcon("arrow-right", p.dark ? p.onAccent : "#1B1C22", 16)} style={{ width: 16, height: 16 }} />
            </Button>
          </View>
        </View>
      ) : null}

      {welcome() === "perms" ? (
        <View class="flex-1">
          <View class="flex-1 items-center px-8 pt-8">
            <View class="w-full max-w-[560px]">
              <Text class="text-center text-[22px] font-semibold" style={{ color: p.text }}>{tr("授予必要的系统权限")}</Text>
              <Text class="mt-2 text-center text-[13.5px] leading-[1.6]" style={{ color: p.text2 }}>
                {tr("Oink 需要依靠系统权限来实现共享功能，缺少权限会影响部分功能可用性。")}
              </Text>
              <View class="mt-6">
                <View class="mb-3 min-h-[56px] flex-row items-center justify-between gap-4 rounded-[16px] px-5 py-3" style={{ backgroundColor: p.card, borderWidth: 1, borderColor: p.line }}>
                  <View class="min-w-0 flex-1">
                    <Text class="text-[14px]" style={{ color: p.text }}>{tr("开机自动启动")}</Text>
                    <Text class="mt-0.5 text-[12.5px]" style={{ color: p.text2 }}>{tr("开机后静默启动 Oink")}</Text>
                  </View>
                  <Switch
                    class="h-[26px] w-[44px]"
                    trackStyle={switchStyles(p, launchDraft() ?? false, false, motionScale(motionMode())).trackStyle}
                    thumbStyle={switchStyles(p, launchDraft() ?? false, false, motionScale(motionMode())).thumbStyle}
                    checked={launchDraft() ?? false}
                    disabled={launchDraft() === null || launch()?.state === "unavailable"}
                    onChange={(event) => launchDraft.set(event.checked)}
                  />
                </View>
                <PermissionList items={ONBOARDING_PERMS} compact />
              </View>
            </View>
          </View>
          <View class="items-center px-8 pb-[22px] pt-4">
            {onboardingPermsDone() ? (
              <View class="flex-row items-center gap-1.5">
                <Image src={uiIcon("check-circle", p.success, 16)} style={{ width: 16, height: 16 }} />
                <Text class="text-[13px]" style={{ color: p.text2 }}>{tr("已全部授权")}</Text>
              </View>
            ) : (
              <Button class="h-8 items-center justify-center px-2" onPress={() => skipPerms.set(true)}>
                <Text class="text-[13px]" style={{ color: p.text2 }}>{tr("跳过")}</Text>
              </Button>
            )}
          </View>
        </View>
      ) : null}

      {welcome() === "telemetry" ? (
        <View class="flex-1">
          <View class="flex-1 items-center justify-center px-8 pb-16">
            <View class="w-full max-w-[560px] items-center">
              <Text class="text-center text-[22px] font-semibold" style={{ color: p.text }}>{tr("帮助我们改进 Oink")}</Text>
              <View
                class="mt-6 w-full rounded-[24px] py-3"
                style={{ backgroundColor: p.card, borderWidth: 1, borderColor: p.line }}
              >
                <View class="min-h-[56px] flex-row items-center justify-between gap-4 px-5 py-3">
                  <View class="min-w-0 flex-1">
                    <Text class="text-[14px]" style={{ color: p.text }}>{tr("上报崩溃记录和性能数据")}</Text>
                    <Text class="mt-0.5 text-[12.5px] leading-[1.4]" style={{ color: p.text2 }}>
                      {tr("崩溃和性能报告发送至 Sentry（欧盟数据中心），不含您的按键和个人信息，{0}", "")}
                      <Text
                        class="text-[12.5px]"
                        style={{ color: p.accentText }}
                        onPress={() => { void Oink.openUrl("https://github.com/oinkvm/oink/blob/main/PRIVACY.md").catch(fail); }}
                      >{tr("查看隐私政策")}</Text>
                    </Text>
                  </View>
                  <Switch
                    class="h-[26px] w-[44px]"
                    trackStyle={sw().trackStyle}
                    thumbStyle={sw().thumbStyle}
                    checked={reportOn()}
                    onChange={(event) => reportOn.set(event.checked)}
                  />
                </View>
              </View>
            </View>
          </View>
          <View class="items-center px-8 pb-[22px] pt-4">
            <Button
              class="h-10 min-w-[128px] flex-row items-center justify-center gap-1.5 rounded-full px-5"
              style={{ backgroundColor: p.accentFill }}
              onPress={() => {
                void call("report_status")
                  .then((r: any) =>
                    call("set_report_consent", {
                      expected_generation: r.consent.generation,
                      choice: reportOn() ? "granted" : "denied",
                      policy_version: r.consent.policy_version,
                    }),
                  )
                  .then(() => {
                    welcome.set("connect");
                    void call("set_onboarding_connect", { active: true }).catch(() => undefined);
                  })
                  .catch(fail);
              }}
            >
              <Text class="text-[14px] font-medium" style={{ color: p.dark ? p.onAccent : "#1B1C22" }}>{tr("下一步")}</Text>
              <Image src={uiIcon("arrow-right", p.dark ? p.onAccent : "#1B1C22", 16)} style={{ width: 16, height: 16 }} />
            </Button>
          </View>
        </View>
      ) : null}

      {welcome() === "connect" ? (
        <View class="flex-1">
          <View class="flex-1 items-center px-8 pt-6">
            <View class="w-full max-w-[460px]">
              {pairingNow() ? (
                <View>
                  <View class="flex-row items-center gap-2">
                    <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("返回")} onPress={closePair}>
                      <Image src={uiIcon("arrow-left", p.text, 16)} style={{ width: 16, height: 16 }} />
                    </Button>
                    <Text class="text-[20px] font-semibold" style={{ color: p.text }}>{tr("与 {0} 配对", peerName(session()))}</Text>
                  </View>
                  <Text class="mt-1.5 text-[13.5px] leading-[1.6]" style={{ color: p.text2 }}>
                    {incoming() ? tr("输入对方屏幕上显示的 6 位配对码") : tr("在对方的 Oink 里输入下面的配对码")}
                  </Text>
                  <View class="mt-5">
                    <PairBody
                      session={session()}
                      shownCode={shownCode()}
                      code={pairCode()}
                      verifying={pairVerifying()}
                      wrong={pairWrong()}
                      onCodeChange={(v) => pairCode.set(v)}
                      onSubmitCode={submitCode}
                    />
                  </View>
                </View>
              ) : (
                <View>
                  <Text class="text-center text-[22px] font-semibold" style={{ color: p.text }}>{tr("连接你的其他设备")}</Text>
                  <Text class="mt-2 text-center text-[13.5px] leading-[1.6]" style={{ color: p.text2 }}>
                    {tr("在另一台电脑上启动 Oink 完成配对，搜索不到时，检查双方的网络和防火墙配置，或尝试手动输入 IP 连接")}
                  </Text>
                  <View class="mt-6 rounded-[16px] p-1.5" style={{ borderWidth: 1, borderColor: p.line }}>
                    <View class="h-[30px] flex-row items-center px-2.5">
                      <Text class="text-[12px] font-medium" style={{ color: p.text3 }}>{tr("附近设备")}</Text>
                      <Text class="ml-1.5 font-mono text-[12px]" style={{ color: p.text3 }}>{nearby().length || ""}</Text>
                      <View class="flex-1" />
                      <RefreshButton spinning={refreshingNearby()} onPress={refreshNearbyList} />
                    </View>
                    {nearby().length ? (
                      nearby().map((row: any) => (
                        <NearbyRow
                          peer={row}
                          onPair={() => {
                            pairOpen.set(true);
                            void call("start_pairing", { operation_id: requestId(), target: { type: "nearby_device", device: row.device ?? row.id } })
                              .then(() => syncPairing())
                              .catch(fail);
                          }}
                        />
                      ))
                    ) : (
                      <View class="flex-row items-center justify-center gap-2 px-2.5 py-3">
                        <SearchingDots />
                        <Text class="text-[12.5px]" style={{ color: p.text3 }}>{tr("正在搜索附近的设备")}</Text>
                      </View>
                    )}
                  </View>

                  <View class="mt-[22px] flex-row items-center gap-3">
                    <View class="h-px flex-1" style={{ backgroundColor: p.line }} />
                    <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("或手动输入 IP")}</Text>
                    <View class="h-px flex-1" style={{ backgroundColor: p.line }} />
                  </View>

                  <View class="mt-4">
                    <ManualSearch
                      ip={pairIp()}
                      port={pairPort()}
                      error={pairError()}
                      errorField={pairErrorField()}
                      busy={pairSearching()}
                      found={pairFound()}
                      onIpChange={(v) => { pairIp.set(v); if (pairError()) { pairError.set(""); pairErrorField.set(null); } }}
                      onPortChange={(v) => { pairPort.set(v); if (pairError()) { pairError.set(""); pairErrorField.set(null); } }}
                      onSearch={searchManualAddress}
                      onPairFound={(peer) => {
                        pairOpen.set(true);
                        void call("start_pairing", { operation_id: requestId(), target: { type: "nearby_device", device: peer.device ?? peer.id } })
                          .then(() => syncPairing())
                          .catch(fail);
                      }}
                    />
                  </View>
                </View>
              )}
            </View>
          </View>
          <View class="items-center gap-2 px-8 pb-[22px] pt-3.5">
            {pairingNow() ? (
              <Text class="text-[11.5px]" style={{ color: p.text3 }}>{tr("TIPS：遇到问题时，长按 ESC 5 秒可暂停共享")}</Text>
            ) : (
              <Button class="h-8 items-center justify-center px-2" onPress={finishOnboarding}>
                <Text class="text-[13px]" style={{ color: p.text2 }}>{tr("跳过，稍后再连接")}</Text>
              </Button>
            )}
            <View class="flex-row flex-wrap justify-center gap-x-4">
              <Text class="text-[11.5px]" style={{ color: p.text3 }}>
                {tr("本机 IP")} <Text class="font-mono text-[11.5px] font-medium" style={{ color: p.text2 }}>{localIps().join("、") || "—"}</Text>
              </Text>
              <Text class="text-[11.5px]" style={{ color: p.text3 }}>
                {tr("本机 ID")} <Text class="font-mono text-[11.5px] font-medium" style={{ color: p.text2 }}>{overview()?.this_device?.fingerprint ?? "—"}</Text>
              </Text>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function SidebarIconButton(props: {
  icon: string;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  const p = palette();
  const hovered = signal(false);
  const pressed = signal(false);
  return (
    <Button
      class="h-8 w-8 items-center justify-center rounded-lg"
      style={{
        backgroundColor: props.active ? p.accentSoft : hovered() ? p.hover : "transparent",
        transform: [{ scale: pressed() ? 0.92 : 1 }],
        ...trEase("background-color, transform", DUR[1], "out"),
      }}
      accessibilityLabel={props.label}
      tooltip={tip(props.label)}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onPress={props.onPress}
    >
      <Image src={props.icon} style={{ width: 16, height: 16 }} />
    </Button>
  );
}

function WindowCaptionButton(props: {
  icon: string;
  hoverIcon?: string;
  danger?: boolean;
  label: string;
  windowControl?: "minimize" | "maximize" | "close";
  onPress?: () => void;
}) {
  const p = palette();
  const hovered = signal(false);
  return (
    <Button
      class="h-12 w-[46px] items-center justify-center"
      style={{
        backgroundColor: hovered() ? (props.danger ? "#C42B1C" : p.hover) : "transparent",
        ...trEase("background-color", DUR[1], "out"),
      }}
      desktop={props.windowControl ? { windowControl: props.windowControl } : { windowDrag: false }}
      accessibilityLabel={props.label}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={props.onPress}
    >
      <Image src={hovered() && props.hoverIcon ? props.hoverIcon : props.icon} style={{ width: 10, height: 10 }} />
    </Button>
  );
}

function ToastOverlay() {
  const p = palette();
  return (
    <View class="pointer-events-none absolute bottom-4 right-4 z-[60] w-[360px] max-w-[90%]">
      {toasts().length ? (
      <ToastStack
        placement="bottomRight"
        closeOnEscape
        onCancel={dismissNewestToast}
      >
        {toasts().map((entry) => {
          const toneColor = entry.tone === "danger"
            ? p.danger
            : entry.tone === "warning"
              ? p.warning
              : entry.tone === "success"
                ? p.success
                : entry.tone === "info"
                  ? p.info
                  : p.text2;
          const iconName = entry.tone === "danger"
            ? "x-circle"
            : entry.tone === "warning"
              ? "alert"
              : entry.tone === "success"
                ? "check-circle"
                : "info";
          return (
            <View
              class="w-full flex-row items-start gap-3 rounded-[20px] p-4"
              style={{
                backgroundColor: p.pop,
                borderWidth: 1,
                borderColor: p.line2,
                boxShadow: p.popupShadow,
                ...enterRise(10, 0, DUR[3]).style,
              }}
            >
              <Image src={uiIcon(iconName, toneColor, 18)} style={{ width: 18, height: 18, marginTop: 1 }} />
              <View class="min-w-0 flex-1 gap-0.5">
                <Text class="text-[13.5px] font-semibold" style={{ color: p.text }}>{entry.title}</Text>
                {entry.description ? (
                  <Text class="text-[12.5px] leading-[1.4]" style={{ color: p.text2 }}>{entry.description}</Text>
                ) : null}
                {entry.action ? (
                  <Button class="mt-1.5 self-start rounded-full px-2.5 py-1" style={{ backgroundColor: p.fill }} onPress={entry.action.onPress}>
                    <Text class="text-[12px] font-medium" style={{ color: p.text }}>{entry.action.label}</Text>
                  </Button>
                ) : null}
              </View>
              <Button
                class="h-6 w-6 items-center justify-center rounded-full"
                accessibilityLabel={tr("关闭")}
                onPress={() => dismissToast(entry.id)}
              >
                <Image src={uiIcon("x", p.text3, 13)} style={{ width: 13, height: 13 }} />
              </Button>
            </View>
          );
        })}
      </ToastStack>
      ) : null}
    </View>
  );
}

function App() {
  language();
  const p = palette();
  const win = currentWindow();
  mainWin = win;
  const matchedNav = computed(() => searchSettingsSections(query()));
  const hasUpgrade = computed(() => update()?.phase === "available" || update()?.phase === "ready_to_install");
  const upgradeNudge = createUpgradeNudge();
  const toggleNavOpen = () => {
    const next = !navOpen();
    if (next) animateLayoutSpring("soft");
    else animateLayoutEase(440, "sideClose");
    navOpen.set(next);
  };

  effect(() => {
    setPairingListener(() => applyPairingSnapshot(pairings()));
    setShowWindowListener(() => {
      const target = mainWin ?? Window.get("main");
      target?.show();
      target?.focus();
    });
    setAlreadyRunningListener(() => {
      const target = mainWin ?? Window.get("main");
      target?.hide();
      Application.quit();
    });
    void boot().then(() => {
      if (!alreadyRunning()) applyPairingSnapshot(pairings());
    });
    const timer = setInterval(() => {
      if (alreadyRunning()) return;
      const raw = Oink.takeEvents();
      const events = JSON.parse(raw) as string[];
      for (const item of events) handleAgentEvent(item);
    }, 100);
    return () => {
      clearInterval(timer);
      setPairingListener(null);
      setShowWindowListener(null);
      setAlreadyRunningListener(null);
      projection.close();
    };
  });

  effect(() => {
    if (alreadyRunning()) return;
    const inSettings = nav() === "settings";
    if (inSettings) projection.close();
    void setLiveViews({
      stats: false,
      card_signals: true,
      group_quality: inSettings,
      audio_quality: inSettings,
      diagnostics: false,
    });
  });

  effect(() => {
    if (!isMac) return;
    language();
    AppMenu.setApplicationMenu([
      {
        label: "Oink",
        submenu: [
          { label: tr("关于 Oink"), onSelect: () => { about.set(true); } },
          { label: tr("打开 Oink 窗口"), onSelect: () => { win.show(); win.focus(); } },
          { type: "separator" },
          { role: "hide" },
          { role: "quit" },
        ],
      },
      {
        label: tr("编辑"),
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: tr("窗口"),
        submenu: [
          { role: "minimize" },
          { role: "close" },
        ],
      },
    ]);
  });

  effect(() => {
    if (!isMac || welcome() !== "perms") return;
    if (launchDraft() === null) launchDraft.set(initialLaunch(launch()));
    if (!onboardingPermsDone()) return;
    const timer = setTimeout(() => { void proceedFromPerms(); }, 900);
    return () => clearTimeout(timer);
  });

  effect(() => {
    if (alreadyRunning()) return;
    if (prefs()?.show_status_icon === false) {
      Tray.set(null);
      return;
    }
    Tray.set({
      tooltip: "Oink",
      menu: buildTrayMenu(cards(), {
        onShow: () => { win.show(); win.focus(); },
        onAbout: () => { about.set(true); win.show(); win.focus(); },
        onQuit: () => Application.quit(),
      }),
    });
  });

  const leaveCard = computed(() => (leaveId() ? cards().find((item) => item.device === leaveId()) ?? null : null));

  return (
    <View class={`flex-1 ${isMac || maximized() ? "" : "p-6"}`}>
      <View
        class={`relative flex-1 overflow-hidden ${isMac || maximized() ? "" : "rounded-[26px]"}`}
        style={{
          backgroundColor: p.surface,
          borderWidth: isMac || maximized() ? 0 : 1,
          borderColor: p.line2,
          boxShadow: isMac || maximized() ? "none" : p.shellShadow,
          ...trEase("border-radius", DUR[3], "out"),
        }}
      >
        <TitleBar class={`${isMac ? "h-11" : "h-12"} flex-row items-center`} style={{ backgroundColor: p.surface }}>
          <View class={`${isMac ? "h-11" : "h-12"} flex-1 flex-row items-center ${isMac ? "pl-2 pr-3" : "pl-3.5"}`}>
            {onboarding() ? (
              <View class="flex-1" />
            ) : isMac ? (
              <Button
                class="h-8 w-8 items-center justify-center rounded-lg"
                accessibilityLabel={navOpen() ? tr("收起导航栏") : tr("展开导航栏")}
                onPress={toggleNavOpen}
              >
                <Image src={uiIcon("sidebar", p.text, 16)} style={{ width: 16, height: 16 }} />
              </Button>
            ) : nav() !== "devices" ? (
              <View class="flex-row items-center gap-1.5" style={enterSlide(12).style}>
                <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("返回设备列表")} onPress={() => nav.set("devices")}>
                  <Image src={uiIcon("arrow-left", p.text, 16)} style={{ width: 16, height: 16 }} />
                </Button>
                <Text class="text-[14px] font-semibold" style={{ color: p.text }}>
                  {nav() === "add" ? tr("添加设备") : tr("设置")}
                </Text>
              </View>
            ) : (
              <View class="flex-row items-center">
                <Button
                  class="h-8 w-8 items-center justify-center rounded-lg"
                  accessibilityLabel={navOpen() ? tr("收起导航栏") : tr("展开导航栏")}
                  onPress={toggleNavOpen}
                >
                  <Image src={uiIcon("menu", p.text, 16)} style={{ width: 16, height: 16 }} />
                </Button>
                <Image src={lockupIcon(p)} style={{ width: 79, height: 28, marginLeft: -4, marginTop: 1 }} />
              </View>
            )}

            <View class="flex-1 items-center justify-center">
              {paused() && !onboarding() ? (
                <View class="flex-row items-center gap-1.5 rounded-full px-3 py-1" style={{ backgroundColor: p.dangerSoft, ...enterPop(0.92, 0, "default").style }}>
                  <Image src={pauseMark(p.danger)} style={{ width: 14, height: 14 }} />
                  <Text class="text-[12.5px] font-semibold" style={{ color: p.dangerText }}>{tr("共享已暂停")}</Text>
                </View>
              ) : null}
            </View>

            {onboarding() ? (
              <OnboardingLanguage />
            ) : (
              <View class="flex-row items-center gap-0.5">
                {hasUpgrade() ? (
                  <Button
                    class="mr-1 h-7 flex-row items-center justify-center gap-1.5 rounded-full px-2.5"
                    style={{ backgroundColor: p.warningSoft, ...enterPop(0.6, 0, "default").style, ...upgradeNudge.style }}
                    accessibilityLabel={tr("有新版本可用")}
                    onPress={() => upgradeOpen.set(true)}
                  >
                    <View class="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: p.warning }} />
                    <Text class="text-[12px] font-semibold" style={{ color: p.warningText }}>{tr("发现更新")}</Text>
                  </Button>
                ) : null}
                {hideSponsor() ? null : (
                  <Menu
                    offset={6}
                    align="end"
                    popupStyle={{ ...menuPopupStyle(), minWidth: 138 }}
                    popupStartingStyle={popupAnimProps().popupStartingStyle}
                    popupEndingStyle={popupAnimProps().popupEndingStyle}
                    trigger={
                      <Button class="h-8 flex-row items-center gap-1 rounded-lg px-2" accessibilityLabel={tr("赞助")}>
                        <Image src={coffeeIcon(p.text2)} style={{ width: 17, height: 17 }} />
                        <Text class="text-[12px]" style={{ color: p.text2 }}>{tr("赞助")}</Text>
                      </Button>
                    }
                  >
                    <MenuItem
                      class="h-9 flex-row items-center gap-2.5 rounded-[12px] px-2.5"
                      onSelect={() => { void Oink.openUrl("https://ko-fi.com/hachiwii").catch(fail); }}
                    >
                      <Image src={kofiIcon} style={{ width: 20, height: 20, borderRadius: 5 }} />
                      <Text class="text-[14px]" style={{ color: p.text }}>Ko-fi</Text>
                    </MenuItem>
                    <MenuItem
                      class="h-9 flex-row items-center gap-2.5 rounded-[12px] px-2.5"
                      onSelect={() => sponsorQr.set(true)}
                    >
                      <Image src={wechatIcon} style={{ width: 20, height: 20, borderRadius: 5 }} />
                      <Text class="text-[14px]" style={{ color: p.text }}>{tr("微信支付")}</Text>
                    </MenuItem>
                  </Menu>
                )}
                <Button
                  class="h-8 w-8 items-center justify-center rounded-lg"
                  accessibilityLabel="GitHub"
                  tooltip={tip("GitHub")}
                  onPress={() => { void Oink.openUrl("https://github.com/oinkvm/oink").catch(fail); }}
                >
                  <Image src={githubIcon(p.text2)} style={{ width: 17, height: 17 }} />
                </Button>
              </View>
            )}

            {isMac ? null : (
              <View class="ml-1 h-12 flex-row">
                <WindowCaptionButton icon={winMinIcon(p.text)} label={tr("最小化")} windowControl="minimize" />
                <WindowCaptionButton
                  icon={maximized() ? winRestoreIcon(p.text) : winMaxIcon(p.text)}
                  label={maximized() ? tr("向下还原") : tr("最大化")}
                  windowControl="maximize"
                />
                <WindowCaptionButton
                  icon={winCloseIcon(p.text)}
                  hoverIcon={winCloseIcon("#FFFFFF")}
                  danger
                  label={tr("关闭")}
                  onPress={() => { projection.close(); win.hide(); }}
                />
              </View>
            )}
          </View>
        </TitleBar>

        <View class="min-h-0 flex-1 flex-row">
          <View class="flex-col pb-3" style={{ width: navOpen() ? 272 : 60 }}>
            <Scroll class="flex-1 px-2">
              {isMac && nav() !== "devices" && navOpen() ? (
                <View class="mb-1 mt-1 h-8 flex-row items-center gap-1.5 px-1">
                  <Button class="h-8 w-8 items-center justify-center rounded-lg" accessibilityLabel={tr("返回设备列表")} onPress={() => nav.set("devices")}>
                    <Image src={uiIcon("arrow-left", p.text, 16)} style={{ width: 16, height: 16 }} />
                  </Button>
                  <Text class="text-[14px] font-semibold" style={{ color: p.text }}>
                    {nav() === "add" ? tr("添加设备") : tr("设置")}
                  </Text>
                </View>
              ) : null}
              {requests().length && nav() !== "settings" ? (
                <RequestsGroup
                  requests={requests()}
                  collapsed={!navOpen()}
                  onAccept={(req) => { void call("accept_pairing", { pair_id: req.id, expected_revision: req.revision }).then(() => syncPairing()).catch(fail); }}
                  onReject={(req) => { void call("decline_pairing", { pair_id: req.id, expected_revision: req.revision }).then(() => refresh()).catch(fail); }}
                />
              ) : null}

              {nav() === "devices" ? (
                <DeviceList
                  cards={cards()}
                  selected={selected()}
                  collapsed={!navOpen()}
                  onSelect={(id) => {
                    animateLayoutSpring("soft");
                    selected.set(selected() === id ? null : id);
                    if (!navOpen()) navOpen.set(true);
                  }}
                  onMenu={(id) => { selected.set(id); }}
                  onLeave={(id) => leaveId.set(id)}
                  onToggle={toggleShare}
                  onSpeaker={speakerClick}
                  onMicrophone={microphoneClick}
                  onOpenPermissions={() => {
                    nav.set("settings");
                    navOpen.set(true);
                    settingsSection.set(isMac ? "权限" : "通用");
                    revealSettingsSection(isMac ? "权限" : "通用");
                  }}
                />
              ) : null}

              {nav() === "devices" && !cards().length ? (
                <Text class="px-2.5 text-[12px]" style={{ color: p.text3 }}>
                  {status() === "正在连接服务…" ? tr("正在连接") : status() || tr("正在连接")}
                </Text>
              ) : null}

              {nav() === "add" && navOpen() ? (
                <View class="gap-1 px-1" style={enterSlide(28).style}>
                  <View class="h-[30px] flex-row items-center px-2.5">
                    <Text class="text-[12px] font-semibold" style={{ color: p.text3 }}>{tr("附近设备")}</Text>
                    {nearby().length ? <Text class="ml-1.5 font-mono text-[12px]" style={{ color: p.text3 }}>{nearby().length}</Text> : null}
                    <View class="flex-1" />
                    <Button
                      class="h-7 w-7 items-center justify-center rounded-lg"
                      accessibilityLabel={tr("输入 IP 配对")}
                      tooltip={tip(tr("输入 IP 配对"))}
                      onPress={() => { manual.set(true); pairOpen.set(true); }}
                    >
                      <Image src={uiIcon("plus", p.text2, 15)} style={{ width: 15, height: 15 }} />
                    </Button>
                    <RefreshButton spinning={refreshingNearby()} onPress={refreshNearbyList} />
                  </View>
                  {nearby().map((row: any) => (
                    <NearbyRow
                      peer={row}
                      onPair={() => {
                        pairOpen.set(true);
                        void call("start_pairing", { operation_id: requestId(), target: { type: "nearby_device", device: row.device ?? row.id } })
                          .then(() => syncPairing())
                          .catch(fail);
                      }}
                    />
                  ))}
                  {!nearby().length ? (
                    <View class="flex-row items-center justify-center gap-2 px-2.5 py-4">
                      <SearchingDots />
                      <Text class="text-[12.5px]" style={{ color: p.text3 }}>{tr("正在搜索附近的设备")}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {nav() === "settings" && navOpen() ? (
                <View class="gap-0.5 px-1" style={enterSlide(28).style}>
                  <View class="mb-2 mt-2 h-8 flex-row items-center gap-2 rounded-full px-3" style={{ backgroundColor: p.well }}>
                    <Image src={uiIcon("search", p.text3, 16)} style={{ width: 16, height: 16 }} />
                    <Input
                      class="flex-1 text-[13px]"
                      style={{ color: p.text }}
                      placeholder={tr("搜索设置")}
                      accessibilityLabel={tr("搜索设置")}
                      value={query()}
                      onChange={(event) => query.set(event.value)}
                    />
                    {query() ? (
                      <Button class="h-5 w-5 items-center justify-center rounded-full" accessibilityLabel={tr("清除搜索")} onPress={() => query.set("")}>
                        <Image src={uiIcon("x", p.text3, 12)} style={{ width: 12, height: 12 }} />
                      </Button>
                    ) : null}
                  </View>
                  {settingsNav().map((item) => {
                    const hit = () => matchedNav().has(item.title);
                    const active = () => settingsSection() === item.title && hit();
                    return (
                      <Button
                        class="h-10 flex-row items-center gap-3 rounded-[10px] px-3"
                        style={{
                          backgroundColor: active() ? p.wellHi : "transparent",
                          opacity: hit() ? 1 : 0.38,
                          ...trColors(DUR[2]),
                        }}
                        disabled={!hit()}
                        onPress={() => {
                          settingsSection.set(item.title);
                          query.set("");
                          revealSettingsSection(item.title);
                        }}
                      >
                        <Image src={item.icon(active() ? p.text : p.text2, 19)} style={{ width: 19, height: 19 }} />
                        <Text class={`text-[14px] ${active() ? "font-medium" : ""}`} style={{ color: active() ? p.text : p.text2 }}>
                          {tr(item.title)}
                        </Text>
                      </Button>
                    );
                  })}
                </View>
              ) : null}
            </Scroll>

            {nav() === "add" && navOpen() ? <SelfInfo onViewAllIps={() => allIps.set(true)} /> : null}

            <View class={`mt-2 ${navOpen() ? "h-8 flex-row items-center px-2" : "flex-col items-center gap-1.5"}`}>
              <SidebarIconButton
                icon={uiIcon("plus", nav() === "add" ? p.accentText : p.text2, 16)}
                label={tr("添加设备")}
                active={nav() === "add"}
                onPress={() => {
                  nav.set(nav() === "add" ? "devices" : "add");
                  navOpen.set(true);
                  void refreshNetwork().catch(() => undefined);
                }}
              />
              <SidebarIconButton
                icon={uiIcon("settings", nav() === "settings" ? p.accentText : p.text2, 16)}
                label={tr("设置")}
                active={nav() === "settings"}
                onPress={() => {
                  const next = nav() === "settings" ? "devices" : "settings";
                  nav.set(next);
                  navOpen.set(true);
                  if (next === "settings") settingsSection.set("通用");
                }}
              />
              <SidebarIconButton
                icon={quitIcon(p.text2, 16)}
                label={tr("退出")}
                onPress={() => { if (prefs()?.confirm_quit !== false) quitAsk.set(true); else Application.quit(); }}
              />
              {navOpen() && version() ? (
                <Text class="ml-auto font-mono text-[11.5px]" style={{ color: p.text3 }}>v{version()}</Text>
              ) : null}
            </View>
          </View>

          <View class="min-w-0 flex-1 pb-3 pl-1 pr-3">
            {nav() === "settings" ? (
              <Scroll class="flex-1" style={{ backgroundColor: p.surface }}>
                <SettingsPage
                  query={query()}
                  section={settingsSection()}
                  onAbout={() => about.set(true)}
                  onBlocklist={() => {
                    blocklist.set(true);
                    void call<any>("blocked_devices").then((value) => blocked.set(value.devices ?? value.rows ?? [])).catch(fail);
                  }}
                  onOnboarding={() => {
                    onboardingReplay.set(true);
                    onboarding.set(true);
                    welcome.set("welcome");
                    launchDraft.set(null);
                    skipPerms.set(false);
                  }}
                />
              </Scroll>
            ) : (
              <View class="relative flex-1" focusable onKeyDown={(event) => { if (event.key === "Escape") { selected.set(null); projection.close(); } }}>
                <ArrangementCanvas
                  screens={screens()}
                  cards={cards()}
                  wallpapers={wallpapers()}
                  profiles={profiles()}
                  compact={compactLayout()}
                  selected={selected()}
                  canvas={canvas()}
                  padding={navOpen() ? 24 : 48}
                  canUndo={undoStack().length > 0}
                  canRedo={redoStack().length > 0}
                  onLayout={(size) => canvas.set(size)}
                  onSelect={(id) => {
                    if (selected() !== id) {
                      animateLayoutSpring("soft");
                      selected.set(id);
                    }
                  }}
                  onProjection={handleProjectionEvent}
                  onCommitScreens={(_device, placements) => { animateLayoutSpring("soft"); void commitPlacements(placements); }}
                  onUndo={() => { animateLayoutSpring("soft"); void travel("undo"); }}
                  onRedo={() => { animateLayoutSpring("soft"); void travel("redo"); }}
                  onCreate={() => { layoutName.set(""); createLayout.set(true); }}
                  onLoad={(id) => {
                    void call("load_layout_profile", { request_id: requestId(), expected_token: profiles()?.token, profile_id: id })
                      .then(() => refresh())
                      .catch(fail);
                  }}
                  onManage={() => {
                    nav.set("settings");
                    navOpen.set(true);
                    settingsSection.set("布局");
                    revealSettingsSection("布局");
                  }}
                  onToggleCompact={() => savePresentation({ compact_layout: !compactLayout() })}
                />
              </View>
            )}
          </View>
        </View>

        <ToastOverlay />

        {sponsorQr() ? (
          <DialogFrame width={320} title={tr("微信支付")} onClose={() => sponsorQr.set(false)}>
            <View class="items-center gap-3 py-1">
              <Image src={wechatQr} style={{ width: 220, height: 220, borderRadius: 12 }} />
              <Text class="text-[12.5px]" style={{ color: p.text2 }}>{tr("打开微信，扫一扫")}</Text>
            </View>
            <PillButton label={tr("关闭")} full onPress={() => sponsorQr.set(false)} />
          </DialogFrame>
        ) : null}

        {allIps() ? <AllIpsDialog open onClose={() => allIps.set(false)} /> : null}
        {addressDevice() ? <AddressDialog /> : null}
        {unlockAsk() ? <UnlockDialog /> : null}
        {upgradeOpen() ? <UpgradeDialog open onClose={() => upgradeOpen.set(false)} /> : null}

        {!onboarding() && (pairOpen() || manual()) ? (
          <PairDialog
            open={pairOpen()}
            manual={manual()}
            session={activePair()}
            shownCode={shownCode()}
            ip={pairIp()}
            port={pairPort()}
            code={pairCode()}
            error={pairError()}
            errorField={pairErrorField()}
            verifying={pairVerifying()}
            wrong={pairWrong()}
            found={pairFound()}
            searching={pairSearching()}
            onIpChange={(v) => { pairIp.set(v); if (pairError()) { pairError.set(""); pairErrorField.set(null); } }}
            onPortChange={(v) => { pairPort.set(v); if (pairError()) { pairError.set(""); pairErrorField.set(null); } }}
            onSearch={searchManualAddress}
            onPairFound={(peer) => {
              pairOpen.set(true);
              void call("start_pairing", { operation_id: requestId(), target: { type: "nearby_device", device: peer.device ?? peer.id } })
                .then(() => syncPairing())
                .catch(fail);
            }}
            onCodeChange={(v) => pairCode.set(v)}
            onSubmitCode={submitCode}
            onClose={closePair}
          />
        ) : null}

        {onboarding() ? <Onboarding /> : null}

        {createLayout() ? (
          <CreateLayoutDialog
            open
            name={layoutName()}
            onNameChange={(v) => layoutName.set(v)}
            onClose={() => createLayout.set(false)}
            onSubmit={(name) => {
              createLayout.set(false);
              void call("create_layout_profile", { request_id: requestId(), expected_token: profiles()?.token, name })
                .then(() => refresh())
                .catch(fail);
            }}
          />
        ) : null}

        {blocklist() ? <BlockListDialog open onClose={() => blocklist.set(false)} /> : null}

        {leaveCard() ? (
          <LeaveDialog
            name={leaveCard()!.name}
            isSelf={leaveCard()!.isSelf}
            onCancel={() => leaveId.set(null)}
            onConfirm={() => {
              const card = leaveCard()!;
              const id = card.device;
              const isSelf = card.isSelf;
              leaveId.set(null);
              void (isSelf ? call("leave_group") : call("remove_member", { device: id }))
                .then(() => refresh())
                .catch(fail);
            }}
          />
        ) : null}

        {quitAsk() ? <QuitDialog open onCancel={() => quitAsk.set(false)} onConfirm={() => Application.quit()} /> : null}

        {skipPerms() ? (
          <DialogFrame width={360} title={tr("跳过剩余授权")} subtitle={tr("未授予权限的功能暂时无法使用，您可随时在 设置 › 权限 中进行授权。")} onClose={() => skipPerms.set(false)}>
            <View class="flex-row justify-end gap-2">
              <PillButton label={tr("取消")} onPress={() => skipPerms.set(false)} />
              <PillButton label={tr("确认")} variant="accent" onPress={() => { skipPerms.set(false); void proceedFromPerms(); }} />
            </View>
          </DialogFrame>
        ) : null}

        {filesAsk() ? (
          <DialogFrame width={360} title={tr("启用文件提供服务")} subtitle={tr("请在弹出的 Finder 窗口右上角点击“启用”")} onClose={() => filesAsk.set(false)}>
            <View class="flex-row justify-end gap-2">
              <PillButton label={tr("取消")} onPress={() => filesAsk.set(false)} />
              <PillButton label={tr("确定")} variant="accent" onPress={() => { void confirmFileProvider(); }} />
            </View>
          </DialogFrame>
        ) : null}
      </View>
    </View>
  );
}

mount(() => (
  <View class="flex-1">
    <Window
      id="main"
      title="Oink"
      defaultSize={{ width: 1088, height: 728 }}
      minSize={{ width: 868, height: 608 }}
      titleBar={{ style: "hidden", height: titleBarHeight, controls: isMac ? "system" : "app" }}
      transparent={!isMac}
      closeOnPress={false}
      shadow
      ref={(w) => { mainWin = w; }}
      onModeChange={(event) => { animateLayoutSpring("soft"); maximized.set(event.mode === "maximized"); }}
      onClosePress={() => { projection.close(); (mainWin ?? Window.get("main"))?.hide(); }}
    >
      <App />
    </Window>
    <Window
      id="about"
      title="Oink"
      open={about()}
      defaultSize={{ width: 360, height: 500 }}
      minSize={{ width: 360, height: 500 }}
      maximizable={false}
      minimizable={false}
      resizable={false}
      titleBar={isMac ? { style: "hidden", height: 32, controls: "system" } : undefined}
      parent="main"
      defaultPosition="parentCenter"
      shadow
      onOpenChange={(event) => { about.set(event.open); if (!event.open) resetAbout(); }}
    >
      <AboutView />
    </Window>
  </View>
));
