import type { MenuItem } from "nsh/desktop";
import { call } from "./api";
import { tr } from "./i18n";
import {
  exitVolume, fail, invokeCardAction, refresh, screens, setDevicePause, setDeviceScreensHidden,
  type Card, type CardAction,
} from "./state";

function invokable(action: CardAction | null | undefined): boolean {
  return action?.kind === "invoke" && !!action.token;
}

function actionItem(label: string, checked: boolean, action: CardAction | null | undefined): MenuItem {
  return {
    label,
    checked,
    disabled: !invokable(action),
    onSelect: () => {
      void invokeCardAction(action).catch(fail);
    },
  };
}

/**
 * Mirrors `crates/oink-agent/src/native_controls.rs` for the system tray menu.
 * Reads only `cards` (never `cardRtts`) so RTT updates do not rebuild native menus.
 */
export function buildTrayMenu(
  allCards: Card[],
  handlers: {
    onShow: () => void;
    onAbout: () => void;
    onQuit: () => void;
  },
): (MenuItem | null | false)[] {
  const self = allCards.find((item) => item.isSelf);
  const status = self?.status ?? null;
  const actions = status?.actions;

  const exitId = exitVolume()?.receiverDevice
    ?? allCards.find((item) => item.status?.speaker.configuredMode === "receiver")?.device
    ?? null;

  const audioItems: MenuItem[] = [
    actionItem(
      tr("本地"),
      status?.speaker.configuredMode === "unused",
      status?.speaker.configuredMode === "receiver" ? status.speaker.action : actions?.forwardingDisabled,
    ),
  ];
  if (exitId && exitId !== self?.device) {
    audioItems.push(
      actionItem(
        tr("转发"),
        status?.speaker.forwardingEnabled === true,
        actions?.forwardingEnabled,
      ),
    );
  }
  audioItems.push(
    actionItem(
      tr("出口"),
      status?.speaker.configuredMode === "receiver",
      status?.speaker.makeExitAction,
    ),
  );

  const locked = !!status?.cursor?.lockedDevice;
  const lockEnabled = !!status && status.cursor?.context !== "unknown" && status.cursor?.context !== "localPaused";

  const anyScreenHidden = !!self && screens().some((screen) => screen.key.device === self.device && screen.hidden);
  const hidden = status?.screen.configuredMode === "local" || status?.screen.icon === "disabled" || anyScreenHidden;
  const screenAction = hidden ? actions?.screenShared : actions?.screenLocal;

  const pause = self?.pause ?? null;
  const paused = !!pause?.paused;
  const pauseEnabled = invokable(pause?.action) && (!paused || !!pause?.canResume);

  return [
    {
      label: tr("键盘"),
      submenu: [
        actionItem(tr("禁用"), status?.keyboard.disabled === true, actions?.keyboardDisabled),
        actionItem(tr("本地"), status?.keyboard.disabled === false && status.keyboard.configuredMode === "local", actions?.keyboardLocal),
        actionItem(tr("共享"), status?.keyboard.disabled === false && status.keyboard.configuredMode === "shared", actions?.keyboardShared),
      ],
    },
    {
      label: tr("鼠标"),
      submenu: [
        actionItem(tr("禁用"), status?.mouse.configuredMode === "disabled", actions?.mouseDisabled),
        actionItem(tr("本地"), status?.mouse.configuredMode === "local", actions?.mouseLocal),
        actionItem(tr("共享"), status?.mouse.configuredMode === "shared", actions?.mouseShared),
      ],
    },
    {
      label: tr("游戏模式"),
      submenu: [
        actionItem(tr("自动"), status?.game.preference === "auto", status?.game.actions.auto),
        actionItem(tr("开启"), status?.game.preference === "on", status?.game.actions.on),
        actionItem(tr("关闭"), status?.game.preference === "off", status?.game.actions.off),
      ],
    },
    {
      label: tr("音频"),
      submenu: audioItems,
    },
    {
      label: tr("麦克风"),
      submenu: [
        actionItem(
          tr("本地"),
          !!status?.microphone.permissionGranted && status.microphone.mode !== "source",
          status?.microphone.localAction,
        ),
        actionItem(
          tr("共享"),
          status?.microphone.mode === "source",
          status?.microphone.shareAction,
        ),
      ],
    },
    { type: "separator" },
    {
      label: locked ? tr("解锁指针") : tr("锁定指针"),
      disabled: !lockEnabled || !self,
      onSelect: () => {
        if (!self) return;
        const req = locked
          ? call("set_focus_locked", { locked: false })
          : call("lock_focus_to", { device: self.device });
        void req.then(() => refresh()).catch(fail);
      },
    },
    {
      label: hidden ? tr("显示全部屏幕") : tr("隐藏全部屏幕"),
      disabled: !self && !invokable(screenAction),
      onSelect: () => {
        if (self) {
          void setDeviceScreensHidden(self.device, !hidden).catch(fail);
        } else {
          void invokeCardAction(screenAction).catch(fail);
        }
      },
    },
    {
      label: paused ? tr("恢复共享") : tr("暂停共享"),
      disabled: !pauseEnabled,
      onSelect: () => {
        if (self) void setDevicePause(self, !paused).catch(fail);
        else void invokeCardAction(pause?.action).catch(fail);
      },
    },
    { type: "separator" },
    { label: tr("显示主界面"), onSelect: handlers.onShow },
    { label: tr("关于 Oink"), onSelect: handlers.onAbout },
    { label: tr("退出 Oink"), onSelect: handlers.onQuit },
  ];
}
