import { computed, Image, signal, Text, View } from "nsh";
import { Button, ContextMenu, MenuItem, MenuSeparator, Submenu } from "nsh/base";
import { call } from "./api";
import { VolumeRow } from "./devices";
import { language, tr } from "./i18n";
import {
  blockMenuIcon, eyeOffMenuIcon, leaveMenuIcon, menuCheckIcon, menuGlyph, pauseMenuIcon, uiIcon, unlockIcon,
} from "./icons";
import { faultReason, isMobileOs, latencyNumber, latencyTone } from "./present";
import { DUR, popupAnimProps, trColors, trEase } from "./motion";
import {
  cards, deviceAction, fail, fetchMemberRoutes, hideScreen, invokeCardAction, openAddressEditor, refresh, requestId,
  routesMap, screens, setDevicePause, setDeviceScreensHidden, type Card,
} from "./state";
import { palette } from "./theme";
import { toast } from "./toast";

const openMenu = signal<string | null>(null);

export function menuPopupStyle() {
  const p = palette();
  const anim = popupAnimProps();
  return {
    minWidth: 220,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: p.line2,
    backgroundColor: p.pop,
    padding: 6,
    boxShadow: p.popupShadow,
    ...anim.transition,
  };
}

export function HostContextMenu(props: {
  id: string;
  trigger: any;
  children: any;
  onOpen?: () => void;
  fill?: boolean;
}) {
  const anim = computed(popupAnimProps);
  return (
    <ContextMenu
      class={props.fill ? "flex-1" : undefined}
      popupStyle={menuPopupStyle()}
      popupStartingStyle={anim().popupStartingStyle}
      popupEndingStyle={anim().popupEndingStyle}
      open={openMenu() === props.id}
      trigger={
        <View
          class={props.fill ? "flex-1" : undefined}
          onContextMenu={() => {
            props.onOpen?.();
            openMenu.set(props.id);
          }}
        >
          {props.trigger}
        </View>
      }
      onOpenChange={(event) => {
        if (event.open) {
          props.onOpen?.();
          openMenu.set(props.id);
        } else if (openMenu() === props.id) {
          openMenu.set(null);
        }
      }}
    >
      {props.children}
    </ContextMenu>
  );
}

function Row(props: {
  icon: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}) {
  const hovered = signal(false);
  return (
    <MenuItem
      class="h-9 flex-row items-center gap-2.5 rounded-[12px] px-2.5"
      style={{
        backgroundColor: hovered() && !props.disabled ? (props.danger ? palette().dangerSoft : palette().hover) : "transparent",
        opacity: props.disabled ? 0.5 : 1,
        ...trEase("background-color, opacity", DUR[1], "out"),
      }}
      disabled={props.disabled}
      checked={props.checked}
      destructive={props.danger}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onSelect={props.onSelect}
    >
      <Image src={props.icon} style={{ width: 17, height: 17 }} />
      <Text class="text-[14px]" style={{ color: props.disabled ? palette().text3 : props.danger ? palette().dangerText : palette().text }}>{props.label}</Text>
    </MenuItem>
  );
}

function Sep() {
  const p = palette();
  return <MenuSeparator style={{ height: 1, marginHorizontal: 10, marginVertical: 6, backgroundColor: p.line }} />;
}

function routeMeta(row: { state?: string; rtt_ms?: number | null }) {
  const p = palette();
  if (row.state === "unreachable") return { text: tr("无响应"), color: p.text3 };
  if (row.rtt_ms == null) return { text: tr("测量中…"), color: p.text3 };
  const tone = latencyTone(row.rtt_ms);
  return {
    text: `${latencyNumber(row.rtt_ms)} ms`,
    color: tone === "good" ? p.success : tone === "fair" ? p.warning : tone === "poor" ? p.danger : p.text3,
  };
}

function orderRouteRows(rows: any[]) {
  const group = (row: any) => (row.state === "unreachable" ? 1 : 0);
  const key = (ip: string) => ip.split(".").map(Number);
  return [...rows].sort((a, b) => {
    const diff = group(a) - group(b);
    if (diff) return diff;
    const left = key(a.ip), right = key(b.ip);
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const part = (left[i] ?? -1) - (right[i] ?? -1);
      if (part) return part;
    }
    return 0;
  });
}

function RadioRow(props: {
  label: string;
  hint?: string | null;
  meta?: string | null;
  metaColor?: string;
  mono?: boolean;
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const p = palette();
  const hovered = signal(false);
  return (
    <MenuItem
      class="w-full flex-row items-center rounded-[12px] px-2.5"
      style={{
        minHeight: 36,
        paddingVertical: props.hint ? 7 : 0,
        backgroundColor: hovered() && !props.disabled ? p.hover : "transparent",
        opacity: props.disabled ? 0.5 : 1,
        ...trEase("background-color, opacity", DUR[1], "out"),
      }}
      disabled={props.disabled}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onSelect={props.onSelect}
    >
      <View class="w-full flex-row items-center justify-between gap-3">
        <View class="min-w-0 flex-1" style={{ gap: 1 }}>
          <Text
            class={`${props.mono ? "font-mono" : ""} text-[14px]`}
            style={{ color: props.disabled ? p.text3 : p.text }}
          >
            {props.label}
          </Text>
          {props.hint ? (
            <Text class="line-clamp-1 text-[11.5px]" style={{ color: p.text3 }}>{props.hint}</Text>
          ) : null}
        </View>
        {props.meta ? (
          <Text class="font-mono text-[12px]" style={{ color: props.metaColor ?? p.text3 }}>
            {props.meta}
          </Text>
        ) : null}
        {props.checked ? (
          <Image src={menuCheckIcon(p.accent)} style={{ width: 16, height: 16 }} />
        ) : (
          <View class="h-4 w-4" />
        )}
      </View>
    </MenuItem>
  );
}

function Mode(props: { label: string; active: boolean; disabled?: boolean; onPress: () => void }) {
  const p = palette();
  const pressed = signal(false);
  return (
    <Button
      class="h-[26px] items-center justify-center rounded-full px-3"
      style={{
        backgroundColor: props.active ? p.raised : "transparent",
        borderWidth: props.active ? 1 : 0,
        borderColor: props.active ? p.line : "transparent",
        opacity: props.disabled ? 0.4 : 1,
        transform: [{ scale: pressed() ? 0.93 : 1 }],
        ...trColors(DUR[2]),
      }}
      disabled={props.disabled}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onMouseLeave={() => pressed.set(false)}
      onPress={props.onPress}
    >
      <Text class="text-[13px]" style={{ color: props.active ? p.text : p.text2 }}>{props.label}</Text>
    </Button>
  );
}

function ShareSeg(props: { children: any }) {
  const p = palette();
  return (
    <View class="flex-row rounded-full" style={{ backgroundColor: p.well, padding: 3 }}>
      {props.children}
    </View>
  );
}

function SubTrigger(props: { icon: string; label: string; onSelect?: () => void }) {
  const p = palette();
  const hovered = signal(false);
  return (
    <MenuItem
      class="h-9 w-full flex-row items-center rounded-[12px] px-2.5"
      style={{
        backgroundColor: hovered() ? p.hover : "transparent",
        ...trEase("background-color", DUR[1], "out"),
      }}
      closeOnSelect={false}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onSelect={props.onSelect}
    >
      <View class="w-full flex-row items-center justify-between">
        <View class="flex-row items-center gap-2.5">
          <Image src={props.icon} style={{ width: 17, height: 17 }} />
          <Text class="text-[14px]" style={{ color: p.text }}>{props.label}</Text>
        </View>
        <Image src={uiIcon("chevron-right", p.text3, 14)} style={{ width: 14, height: 14 }} />
      </View>
    </MenuItem>
  );
}

async function applyRoute(device: string, selection: { type: "auto" } | { type: "address"; ip: string }) {
  try {
    const ok = await call<boolean>("set_member_route", { device, selection });
    if (ok === false) {
      toast.danger({ title: tr("切换线路失败"), description: tr("目标线路当前不可用或已失效") });
    }
    await fetchMemberRoutes(device);
    await refresh();
  } catch (error) {
    fail(error, tr("切换线路失败"));
  }
}

export function DeviceMenuItems(props: { card: Card; onLeave: (id: string) => void }) {
  const liveCard = computed(() => cards().find((item) => item.device === props.card.device) ?? props.card);
  const status = computed(() => liveCard().status);
  const offline = computed(() => liveCard().section === "offline");
  const exitCard = computed(() =>
    cards().find((item) => item.section !== "offline" && (item.status?.speaker.icon === "exit" || item.status?.speaker.configuredMode === "receiver")),
  );
  const anyHidden = computed(() => {
    const c = liveCard();
    return (
      c.status?.screen.icon === "disabled"
      || c.status?.screen.configuredMode === "local"
      || screens().some((screen) => screen.key.device === c.device && screen.hidden)
    );
  });
  const mobile = computed(() => isMobileOs(liveCard().os));
  const locked = computed(() => status()?.cursor?.icon === "locked");
  const speakerExit = computed(() => status()?.speaker.icon === "exit" || status()?.speaker.configuredMode === "receiver");
  const speakerForwarding = computed(() => status()?.speaker.icon === "forwarding" || status()?.speaker.icon === "shared");
  const canDisableMouse = computed(() => deviceAction(liveCard(), "mouse", "disabled")?.kind === "invoke");
  const canDisableKeyboard = computed(() => deviceAction(liveCard(), "keyboard", "disabled")?.kind === "invoke");
  const unlockAction = computed(() => deviceAction(liveCard(), "screen", "shared"));
  const canUnlock = computed(() => locked() && unlockAction()?.kind === "invoke");
  const paused = computed(() => !!liveCard().pause?.paused);

  return (
    <View>
      {(() => {
        language();
        const p = palette();
        const card = liveCard();
        const st = status();
        const hiddenNow = anyHidden();

        if (offline()) {
          return (
            <View>
              <Row
                icon={hiddenNow ? uiIcon("eye", p.text2, 17) : eyeOffMenuIcon(p.text2, 17)}
                label={hiddenNow ? tr("显示全部屏幕") : tr("隐藏全部屏幕")}
                onSelect={() => { void setDeviceScreensHidden(card.device, !anyHidden()).catch(fail); }}
              />
              <Row
                icon={uiIcon("edit", p.text2, 17)}
                label={tr("编辑 IP")}
                onSelect={() => { void openAddressEditor(liveCard()); }}
              />
              <Sep />
              <Row
                icon={leaveMenuIcon(p.dangerText, 17)}
                label={card.isSelf ? tr("离开设备组") : tr("踢出设备组")}
                danger
                onSelect={() => props.onLeave(card.device)}
              />
            </View>
          );
        }

        if (!st) return null;
        const exit = exitCard();
        const isLocked = locked();
        const isSpeakerExit = speakerExit();
        const isSpeakerForwarding = speakerForwarding();
        const isPaused = paused();

        return (
          <View>
            {mobile() ? (
              <>
                {isSpeakerExit || isSpeakerForwarding ? (
                  <Row
                    icon={menuGlyph("speaker", p.text2)}
                    label={tr("停止共享音频")}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "speaker", "local")).catch(fail); }}
                  />
                ) : null}
                {st.microphone.mode === "source" ? (
                  <Row
                    icon={menuGlyph("microphone", p.text2)}
                    label={tr("停止共享麦克风")}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "microphone", "local")).catch(fail); }}
                  />
                ) : null}
                {exit && exit.device !== card.device && !isSpeakerForwarding && !isSpeakerExit ? (
                  <Row
                    icon={menuGlyph("speaker", p.text2)}
                    label={tr("转发音频到 {0}", exit.name)}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "speaker", "forwarding")).catch(fail); }}
                  />
                ) : null}
              </>
            ) : (
              <>
                <Row
                  icon={isLocked ? unlockIcon(p.text2, 17) : uiIcon("lock", p.text2, 17)}
                  label={isLocked ? tr("解锁指针") : tr("锁定指针")}
                  disabled={isLocked ? !canUnlock() : false}
                  onSelect={() => {
                    if (locked()) {
                      void invokeCardAction(unlockAction()).catch(fail);
                    } else {
                      void call("lock_focus_to", { device: card.device }).then(() => refresh()).catch(fail);
                    }
                  }}
                />
                <Row
                  icon={hiddenNow ? uiIcon("eye", p.text2, 17) : eyeOffMenuIcon(p.text2, 17)}
                  label={hiddenNow ? tr("显示全部屏幕") : tr("隐藏全部屏幕")}
                  onSelect={() => { void setDeviceScreensHidden(card.device, !anyHidden()).catch(fail); }}
                />
                <Submenu
                  trigger={<SubTrigger icon={menuGlyph("keyboard", p.text2)} label={tr("输入设备")} />}
                >
                  <View class="w-[292px]" style={{ paddingVertical: 2 }}>
                    <View class="min-h-[44px] flex-row items-center justify-between gap-4 px-2.5">
                      <View class="flex-row items-center gap-2">
                        <Image src={menuGlyph("keyboard", p.text2)} style={{ width: 16, height: 16 }} />
                        <Text class="text-[14px] font-medium" style={{ color: p.text }}>{tr("键盘")}</Text>
                      </View>
                      {st.keyboard.icon === "fault" ? (
                        <Text class="max-w-[168px] text-right text-[12.5px] font-medium" style={{ color: p.text3 }}>
                          {faultReason(st.keyboard)}
                        </Text>
                      ) : (
                        <ShareSeg>
                          <Mode
                            label={tr("禁用")}
                            active={st.keyboard.icon === "disabled"}
                            disabled={!canDisableKeyboard() && st.keyboard.icon !== "disabled"}
                            onPress={() => { void invokeCardAction(deviceAction(liveCard(), "keyboard", "disabled")).catch(fail); }}
                          />
                          <Mode
                            label={tr("本地")}
                            active={st.keyboard.icon === "local"}
                            onPress={() => { void invokeCardAction(deviceAction(liveCard(), "keyboard", "local")).catch(fail); }}
                          />
                          <Mode
                            label={tr("共享")}
                            active={st.keyboard.icon === "shared"}
                            onPress={() => { void invokeCardAction(deviceAction(liveCard(), "keyboard", "shared")).catch(fail); }}
                          />
                        </ShareSeg>
                      )}
                    </View>
                    <View class="min-h-[44px] flex-row items-center justify-between gap-4 px-2.5">
                      <View class="flex-row items-center gap-2">
                        <Image src={menuGlyph("mouse", p.text2)} style={{ width: 16, height: 16 }} />
                        <Text class="text-[14px] font-medium" style={{ color: p.text }}>{tr("鼠标")}</Text>
                      </View>
                      {st.mouse.icon === "fault" ? (
                        <Text class="max-w-[168px] text-right text-[12.5px] font-medium" style={{ color: p.text3 }}>
                          {faultReason(st.mouse)}
                        </Text>
                      ) : (
                        <ShareSeg>
                          <Mode
                            label={tr("禁用")}
                            active={st.mouse.icon === "disabled"}
                            disabled={!canDisableMouse() && st.mouse.icon !== "disabled"}
                            onPress={() => { void invokeCardAction(deviceAction(liveCard(), "mouse", "disabled")).catch(fail); }}
                          />
                          <Mode
                            label={tr("本地")}
                            active={st.mouse.icon === "local"}
                            onPress={() => { void invokeCardAction(deviceAction(liveCard(), "mouse", "local")).catch(fail); }}
                          />
                          <Mode
                            label={tr("共享")}
                            active={st.mouse.icon === "shared"}
                            onPress={() => { void invokeCardAction(deviceAction(liveCard(), "mouse", "shared")).catch(fail); }}
                          />
                        </ShareSeg>
                      )}
                    </View>
                    <View class="min-h-[44px] flex-row items-center justify-between gap-4 px-2.5">
                      <View class="flex-row items-center gap-2">
                        <Image src={menuGlyph("microphone", st.microphone.mode === "source" ? p.accent : p.text2)} style={{ width: 16, height: 16 }} />
                        <Text class="text-[14px] font-medium" style={{ color: st.microphone.mode === "source" ? p.accent : p.text }}>
                          {tr("麦克风")}
                        </Text>
                      </View>
                      <ShareSeg>
                        <Mode
                          label={tr("本地")}
                          active={st.microphone.mode !== "source" && st.microphone.mode !== "receiver"}
                          onPress={() => { void invokeCardAction(deviceAction(liveCard(), "microphone", "local")).catch(fail); }}
                        />
                        <Mode
                          label={tr("接收")}
                          active={st.microphone.mode === "receiver"}
                          disabled={!st.microphone.virtualReady}
                          onPress={() => { void invokeCardAction(deviceAction(liveCard(), "microphone_receive", "receive")).catch(fail); }}
                        />
                        <Mode
                          label={tr("发送")}
                          active={st.microphone.mode === "source"}
                          disabled={!st.microphone.permissionGranted}
                          onPress={() => { void invokeCardAction(deviceAction(liveCard(), "microphone", "shared")).catch(fail); }}
                        />
                      </ShareSeg>
                    </View>
                    {st.microphone.mode === "source" ? (
                      <View class="px-2.5">
                        <VolumeRow card={card} microphone compact />
                      </View>
                    ) : null}
                  </View>
                </Submenu>
                <Submenu
                  trigger={<SubTrigger icon={menuGlyph("game", p.text2)} label={tr("游戏模式")} />}
                >
                  <RadioRow
                    label={tr("自动")}
                    checked={st.game.preference === "auto" || !st.game.preference}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "game", "auto")).catch(fail); }}
                  />
                  <RadioRow
                    label={tr("开启")}
                    checked={st.game.preference === "on"}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "game", "on")).catch(fail); }}
                  />
                  <RadioRow
                    label={tr("state|关闭")}
                    checked={st.game.preference === "off"}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "game", "off")).catch(fail); }}
                  />
                </Submenu>
                <Row
                  icon={menuGlyph("speaker", p.text2)}
                  label={isSpeakerExit ? tr("关闭音频出口") : tr("设为音频出口")}
                  onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "speaker", speakerExit() ? "local" : "exit")).catch(fail); }}
                />
                {!isSpeakerExit && exit && exit.device !== card.device ? (
                  <Row
                    icon={isSpeakerForwarding ? menuCheckIcon(p.accent) : menuGlyph("speaker", p.text2)}
                    label={tr("转发音频到 {0}", exit.name)}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "speaker", speakerForwarding() ? "local" : "forwarding")).catch(fail); }}
                  />
                ) : isSpeakerForwarding ? (
                  <Row
                    icon={menuGlyph("speaker", p.text2)}
                    label={tr("停止共享")}
                    onSelect={() => { void invokeCardAction(deviceAction(liveCard(), "speaker", "local")).catch(fail); }}
                  />
                ) : null}
              </>
            )}

            {!card.isSelf ? (
              <>
                <Sep />
                <Submenu
                  trigger={
                    <SubTrigger
                      icon={uiIcon("link", p.text2, 17)}
                      label={tr("选择线路")}
                      onSelect={() => { void fetchMemberRoutes(card.device); }}
                    />
                  }
                >
                  {(() => {
                    const liveRoute = routesMap()[card.device];
                    const auto = !liveRoute || liveRoute.selection?.type === "auto";
                    const inUse = (liveRoute?.rows ?? []).find((row: any) => row.current);
                    const passiveLocked = !!liveRoute?.passive && !liveRoute?.can_replace;
                    const autoMeta = auto && liveRoute?.current_rtt_ms != null
                      ? routeMeta({ state: "reachable", rtt_ms: liveRoute.current_rtt_ms })
                      : null;
                    const autoHint = auto
                      ? liveRoute?.relayed
                        ? tr("经由中转连接")
                        : liveRoute?.passive && liveRoute?.peer_ip
                          ? tr("{0}（{1}） 连入", card.name, liveRoute.peer_ip)
                          : inUse?.ip ?? null
                      : null;
                    const ordered = orderRouteRows(liveRoute?.rows ?? []);
                    return (
                      <View class="min-w-[230px]">
                        <RadioRow
                          label={tr("自动")}
                          hint={autoHint}
                          meta={autoMeta?.text}
                          metaColor={autoMeta?.color}
                          checked={auto}
                          onSelect={() => { void applyRoute(card.device, { type: "auto" }); }}
                        />
                        {liveRoute?.relayed ? (
                          <RadioRow
                            label={tr("中转")}
                            hint={liveRoute.relay_label ?? tr("当前使用中转线路")}
                            checked={false}
                            disabled
                            onSelect={() => undefined}
                          />
                        ) : null}
                        {liveRoute?.remembered_ip && !ordered.some((row: any) => row.ip === liveRoute.remembered_ip) ? (
                          <RadioRow
                            label={liveRoute.remembered_ip}
                            mono
                            hint={tr("上次使用的地址")}
                            checked={liveRoute?.selection?.type === "address" && liveRoute.selection.ip === liveRoute.remembered_ip}
                            disabled={passiveLocked}
                            onSelect={() => { void applyRoute(card.device, { type: "address", ip: liveRoute.remembered_ip }); }}
                          />
                        ) : null}
                        {ordered.map((row: any) => {
                          const meta = routeMeta(row);
                          const disabled = row.state === "unreachable" || passiveLocked;
                          return (
                            <RadioRow
                              label={row.ip}
                              mono
                              hint={passiveLocked ? tr("对方连入时无法切换线路") : null}
                              meta={meta.text}
                              metaColor={meta.color}
                              checked={liveRoute?.selection?.type === "address" && liveRoute.selection.ip === row.ip}
                              disabled={disabled}
                              onSelect={() => { void applyRoute(card.device, { type: "address", ip: row.ip }); }}
                            />
                          );
                        })}
                      </View>
                    );
                  })()}
                </Submenu>
                <Row
                  icon={uiIcon("edit", p.text2, 17)}
                  label={tr("编辑 IP")}
                  onSelect={() => { void openAddressEditor(liveCard()); }}
                />
              </>
            ) : null}
            <Sep />
            <Row
              icon={isPaused ? uiIcon("play", p.text2, 17) : pauseMenuIcon(p.text2, 17)}
              label={isPaused ? tr("恢复共享") : tr("暂停共享")}
              onSelect={() => { void setDevicePause(liveCard(), !paused()).catch(fail); }}
            />
            <Row
              icon={leaveMenuIcon(p.dangerText, 17)}
              label={card.isSelf ? tr("离开设备组") : tr("踢出设备组")}
              danger
              onSelect={() => props.onLeave(card.device)}
            />
          </View>
        );
      })()}
    </View>
  );
}

export function ScreenMenuItems(props: { screen: { key: { device: string; display: string } } }) {
  return (
    <Row
      icon={eyeOffMenuIcon(palette().text2, 17)}
      label={tr("隐藏此屏幕")}
      onSelect={() => { void hideScreen(props.screen.key).catch(fail); }}
    />
  );
}

export function NearbyMenuItems(props: { peer: any; onPair: () => void }) {
  const p = palette();
  return (
    <View>
      <Row icon={uiIcon("plus", p.text2, 17)} label={tr("配对")} disabled={props.peer.compatible === false} onSelect={props.onPair} />
      <Sep />
      <Row
        icon={blockMenuIcon(p.dangerText, 17)}
        label={tr("屏蔽")}
        danger
        onSelect={() => { void call("block", { operation_id: requestId(), device: props.peer.device ?? props.peer.id }).then(() => refresh()).catch(fail); }}
      />
    </View>
  );
}

export function RequestMenuItems(props: { request: any; onAccept: () => void; onReject: () => void }) {
  const p = palette();
  return (
    <View>
      <Row icon={uiIcon("check", p.text2, 17)} label={tr("接受")} onSelect={props.onAccept} />
      <Row icon={uiIcon("x", p.text2, 17)} label={tr("拒绝")} onSelect={props.onReject} />
      <Sep />
      <Row
        icon={blockMenuIcon(p.dangerText, 17)}
        label={tr("屏蔽")}
        danger
        onSelect={() => { void call("block", { operation_id: requestId(), device: props.request.peer?.device ?? props.request.device }).then(() => refresh()).catch(fail); }}
      />
    </View>
  );
}

export function DeviceContext(props: { card: Card; onLeave: (id: string) => void; children: any }) {
  return (
    <HostContextMenu
      id={`device:${props.card.device}`}
      trigger={props.children}
      onOpen={() => {
        if (!props.card.isSelf) {
          void fetchMemberRoutes(props.card.device);
        }
      }}
    >
      <DeviceMenuItems card={cards().find((item) => item.device === props.card.device) ?? props.card} onLeave={props.onLeave} />
    </HostContextMenu>
  );
}
