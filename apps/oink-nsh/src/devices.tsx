import { computed, Image, signal, Text, View } from "nsh";
import { Button, Tooltip } from "nsh/base";
import { language, tr } from "./i18n";
import {
  accessibilityMissingIcon, badgeIcon, cursorIcon, gameMark, hiddenEyeIcon, keyboardGlyph, lockedCursorIcon, micGlyph, mouseGlyph, osLogo, osLogoSize,
  pauseMark, signalGlyph, speakerGlyph, upgradeMark, type BadgeName,
} from "./icons";
import { DeviceContext } from "./menu";
import { DUR, enterPop, enterRise, trColors, trEase, trSpring } from "./motion";
import {
  audioTooltipLines, cardLatency, formatLastSeen, hasSpeakerVolume, isMobileOs, latencyNumber, latencyTone, microphoneView,
  offlineReasonText, routeSummary, shareTone, signalLevel, speakerInfo, speakerView, toneColor,
} from "./present";
import {
  cardRtts, cards, fail, fetchMemberRoutes, localVolumeDraft, routesMap, screens, setMicrophoneVolume, setSpeakerVolume, type Card,
} from "./state";
import { palette, withAlpha } from "./theme";

function groupTitle(section: Card["section"], count: number) {
  if (section === "this_device") return tr("本机");
  if (section === "online") return `${tr("在线")} ${count}`;
  return `${tr("离线")} ${count}`;
}

function exitDeviceName(allCards: Card[], card: Card): string | null {
  const exitId = card.status?.speaker.receiverDevice;
  if (exitId) {
    const found = allCards.find((item) => item.device === exitId);
    if (found) return found.name;
  }
  const fallback = allCards.find((item) => item.status?.speaker.icon === "exit" || item.status?.speaker.configuredMode === "receiver");
  return fallback?.name ?? null;
}

function pointerVolume(raw: number, max: number): number {
  if (max === 200 && Math.abs(raw - 100) <= 3) return 100;
  return Math.max(0, Math.min(max, raw));
}

function tipBox(lines: string | string[]) {
  const p = palette();
  const list = Array.isArray(lines) ? lines : [lines];
  return (
    <Tooltip
      placement="bottom"
      class="rounded-[10px] px-2.5 py-1.5"
      style={{
        backgroundColor: p.inverse,
        boxShadow: p.tipShadow,
      }}
    >
      <View class="gap-0.5">
        {list.map((line) => (
          <Text class="text-[12px] leading-[1.35]" style={{ color: p.onInverse }}>{line}</Text>
        ))}
      </View>
    </Tooltip>
  );
}

function rightTipBox(text: string) {
  const p = palette();
  return (
    <Tooltip
      placement="right"
      class="rounded-[10px] px-2.5 py-1.5"
      style={{
        backgroundColor: p.inverse,
        boxShadow: p.tipShadow,
      }}
    >
      <Text class="text-[12px] leading-[1.35]" style={{ color: p.onInverse }}>{text}</Text>
    </Tooltip>
  );
}

export function DeviceList(props: {
  cards: Card[];
  selected: string | null;
  collapsed: boolean;
  onSelect: (id: string) => void;
  onMenu: (id: string) => void;
  onLeave: (id: string) => void;
  onToggle: (card: Card, kind: "mouse" | "keyboard") => void;
  onSpeaker: (card: Card, mode: "single" | "double") => void;
  onMicrophone: (card: Card, mode: "single" | "double") => void;
  onOpenPermissions?: () => void;
}) {
  language();
  const p = palette();
  const groups: Card["section"][] = ["this_device", "online", "offline"];
  const hasExit = computed(() =>
    props.cards.some(
      (card) => card.section !== "offline" && (card.status?.speaker.icon === "exit" || card.status?.speaker.configuredMode === "receiver"),
    ),
  );
  return (
    <View style={{ gap: props.collapsed ? 4 : 14, paddingBottom: 12 }}>
      {groups.map((group) => {
        const rows = props.cards.filter((card) => card.section === group);
        if (!rows.length) return null;
        if (props.collapsed && group === "offline") return null;
        return (
          <View style={{ gap: props.collapsed ? 2 : 4 }}>
            {props.collapsed ? null : (
              <Text
                class="px-2.5 text-[12px] font-semibold"
                style={{ color: p.text3, lineHeight: 22 }}
              >
                {groupTitle(group, rows.length)}
              </Text>
            )}
            <View style={{ gap: 4 }}>
              {rows.map((card) => (
                <DeviceContext card={card} onLeave={props.onLeave}>
                  <DeviceRow
                    card={card}
                    hasExit={hasExit()}
                    selected={props.selected === card.device}
                    collapsed={props.collapsed}
                    onSelect={() => props.onSelect(card.device)}
                    onMenu={() => props.onMenu(card.device)}
                    onToggle={(kind) => props.onToggle(card, kind)}
                    onSpeaker={(mode) => props.onSpeaker(card, mode)}
                    onMicrophone={(mode) => props.onMicrophone(card, mode)}
                    onOpenPermissions={props.onOpenPermissions}
                  />
                </DeviceContext>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function liveLatency(card: Card): number | null {
  const map = cardRtts();
  if (card.device in map) return map[card.device];
  return cardLatency(card);
}

function PopBadge(props: { src: string; width: number; height: number; right: number; bottom: number }) {
  const pop = enterPop(0.3, 0, "default");
  return (
    <Image
      src={props.src}
      style={{ position: "absolute", width: props.width, height: props.height, right: props.right, bottom: props.bottom, ...pop.style }}
    />
  );
}

function CollapsedSignalBadge(props: { card: Card; offline: boolean; knock: string }) {
  const pop = enterPop(0.3, 0, "default");
  const p = palette();
  const rtt = computed(() => (props.offline ? null : liveLatency(props.card)));
  const connLabel = computed(() => {
    if (props.offline) return offlineReasonText(props.card.connection?.reason);
    const val = rtt();
    return val === null ? tr("延迟未知") : tr("延迟 {0} 毫秒", latencyNumber(val));
  });
  const glyph = computed(() => {
    const val = rtt();
    return signalGlyph(
      val === null || props.offline ? 0 : signalLevel(val),
      props.offline ? "off" : latencyTone(val),
      p,
      props.offline,
    );
  });
  const route = computed(() => (props.offline ? null : routeSummary(routesMap()[props.card.device], props.card.name)));
  return (
    <View
      class="absolute rounded-[4px]"
      style={{ right: -8, bottom: -6, paddingHorizontal: 2, paddingVertical: 1.5, backgroundColor: props.knock, ...trColors(DUR[2]), ...pop.style }}
      tooltip={rightTipBox(props.offline ? connLabel() : route() ?? connLabel())}
    >
      <Image src={glyph()} style={{ width: 11, height: 10 }} />
    </View>
  );
}

function LatencyBadge(props: { card: Card; offline: boolean }) {
  const p = palette();
  const rtt = computed(() => (props.offline ? null : liveLatency(props.card)));
  const connLabel = computed(() => {
    if (props.offline) return offlineReasonText(props.card.connection?.reason);
    const val = rtt();
    return val === null ? tr("延迟未知") : tr("延迟 {0} 毫秒", latencyNumber(val));
  });
  const glyph = computed(() => {
    const val = rtt();
    return signalGlyph(
      val === null || props.offline ? 0 : signalLevel(val),
      props.offline ? "off" : latencyTone(val),
      p,
      props.offline,
    );
  });
  const route = computed(() => (props.offline ? null : routeSummary(routesMap()[props.card.device], props.card.name)));
  return (
    <View
      class="flex-row items-center gap-1"
      style={{ flexShrink: 0 }}
      onMouseEnter={() => { if (!props.offline) void fetchMemberRoutes(props.card.device); }}
      tooltip={props.offline ? undefined : tipBox(route() ?? connLabel())}
    >
      <Image src={glyph()} style={{ width: 14, height: 13 }} />
      {props.offline ? null : (
        <View class="flex-row items-baseline">
          <Text
            class="font-mono text-[11px] font-medium"
            style={{ color: p.text2, width: 22, textAlign: "center" }}
          >
            {rtt() === null ? "—" : String(latencyNumber(rtt()!))}
          </Text>
          {rtt() === null ? null : (
            <Text class="font-mono text-[9.5px]" style={{ color: p.text3, marginLeft: 1 }}>ms</Text>
          )}
        </View>
      )}
    </View>
  );
}

function RiseWrap(props: { marginTop: number; children: any }) {
  const rise = enterRise(6, 0, DUR[3]);
  return <View style={{ marginTop: props.marginTop, ...rise.style }}>{props.children}</View>;
}

function DeviceRow(props: {
  card: Card;
  hasExit: boolean;
  selected: boolean;
  collapsed: boolean;
  onSelect: () => void;
  onMenu: () => void;
  onToggle: (kind: "mouse" | "keyboard") => void;
  onSpeaker: (mode: "single" | "double") => void;
  onMicrophone: (mode: "single" | "double") => void;
  onOpenPermissions?: () => void;
}) {
  const hovered = signal(false);
  const p = palette();
  const card = props.card;
  const offline = card.section === "offline";
  const isSelected = () => props.selected && !props.collapsed;
  const knock = () => (isSelected() ? p.wellHi : p.surface);
  const mouse = shareTone(card.status?.mouse.icon ?? card.status?.mouse.configuredMode);
  const keyboard = shareTone(card.status?.keyboard.icon ?? card.status?.keyboard.configuredMode);
  const speaker = speakerView(card, props.hasExit);
  const mic = microphoneView(card);
  const cursor = card.status?.cursor?.icon;
  const game = !offline && !!card.status?.game?.active && (cursor === "local" || cursor === "locked");
  const incompatible = offline && card.connection?.reason === "protocol_incompatible";
  const inputBacklog = !offline && !!card.pause?.paused && card.pause.reason === "input_backlog";
  const hiddenScreens = () => !offline && (
    card.status?.screen.icon === "disabled"
    || screens().some((screen) => screen.key.device === card.device && screen.hidden)
  );
  const accessibilityMissing = !offline && card.status?.accessibilityGranted === false;
  const logo = osLogoSize(card.os, card.logo, offline);
  const mobile = isMobileOs(card.os);
  const exitName = () => exitDeviceName(cards(), card);
  const showSpeakerVol = () => isSelected() && !offline && hasSpeakerVolume(card);
  const showMicVol = () => isSelected() && !offline && card.status?.microphone.mode === "source";

  return (
    <View
      class="relative rounded-[12px]"
      style={{
        backgroundColor: props.selected && !props.collapsed ? p.wellHi : hovered() && !offline ? p.hover : "transparent",
        paddingHorizontal: 10,
        paddingVertical: 10,
        minHeight: 60,
        justifyContent: "center",
        ...trColors(DUR[2]),
      }}
      accessibilityLabel={card.name}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
    >
      <View
        class="flex-row items-center gap-3"
        onPress={offline ? undefined : props.onSelect}
      >
        <View class="relative h-6 w-6 items-center justify-center" style={{ flexShrink: 0 }}>
          <Image src={osLogo(card.os, p, { logo: card.logo, offline, knock: knock() })} style={logo} />
          {game ? (
            <Image src={gameMark(knock(), p.accent)} style={{ position: "absolute", width: 17, height: 17, right: -8, top: -8 }} />
          ) : cursor === "local" || cursor === "locked" ? (
            <Image src={cursor === "locked" ? lockedCursorIcon(knock(), p.accent) : cursorIcon(p.accent)} style={{ position: "absolute", width: 15, height: 15, right: -6, top: -6 }} />
          ) : null}
          {incompatible ? (
            <PopBadge src={upgradeMark(p, knock())} width={15} height={15} right={-8} bottom={-7} />
          ) : card.pause?.paused ? (
            <PopBadge src={pauseMark(p.danger, knock())} width={16} height={16} right={-7} bottom={-6} />
          ) : props.collapsed && !card.isSelf ? (
            <CollapsedSignalBadge card={card} offline={offline} knock={knock()} />
          ) : null}
        </View>

        {props.collapsed ? null : (
          <View class="min-w-0 flex-1" style={{ gap: 5 }}>
            <View class="min-w-0 flex-row items-center gap-1">
              <Text
                class="min-w-0 line-clamp-1 text-[13px] font-semibold"
                style={{ flexShrink: 1, color: offline ? p.text2 : hovered() ? p.text : p.text }}
              >
                {card.name}
              </Text>
              {hiddenScreens() ? (
                <View class="h-3.5 w-3.5 items-center justify-center" tooltip={tipBox(tr("已隐藏屏幕"))}>
                  <Image src={hiddenEyeIcon(p.text3)} style={{ width: 14, height: 14 }} />
                </View>
              ) : null}
              {accessibilityMissing ? (
                card.isSelf && props.onOpenPermissions ? (
                  <Button
                    class="h-[18px] w-[18px] items-center justify-center rounded-full"
                    accessibilityLabel={tr("辅助功能权限未授予")}
                    tooltip={tipBox(tr("辅助功能权限未授予，点击前往设置"))}
                    onPress={props.onOpenPermissions}
                  >
                    <Image src={accessibilityMissingIcon(p.danger)} style={{ width: 16, height: 16 }} />
                  </Button>
                ) : (
                  <View class="h-[18px] w-[18px] items-center justify-center" tooltip={tipBox(tr("辅助功能权限未授予"))}>
                    <Image src={accessibilityMissingIcon(p.danger)} style={{ width: 16, height: 16 }} />
                  </View>
                )
              ) : null}
            </View>

            {offline ? (
              <Text class="line-clamp-1 text-[11.5px]" style={{ color: p.text3 }}>
                {incompatible ? tr("版本过低，请升级") : tr("上次在线 {0}", formatLastSeen(card.lastSeenMs))}
              </Text>
            ) : inputBacklog ? (
              <Text class="line-clamp-1 text-[11.5px]" style={{ color: p.text3 }}>
                {tr("输入积压超过 5 秒，已暂停共享")}
              </Text>
            ) : (
              <View class="h-[26px] flex-row items-center" style={{ gap: 9, marginVertical: -4 }}>
                {mobile ? null : (
                  <>
                    <ShareGlyph
                      glyph={mouseGlyph(toneColor(mouse, p))}
                      color={toneColor(mouse, p)}
                      mark={mouse === "good" ? "wifi" : mouse === "bad" ? "ban" : mouse === "warn" ? "warning" : undefined}
                      knock={knock()}
                      label={tr("鼠标")}
                      tooltip={mouse === "good" ? tr("鼠标：共享") : mouse === "bad" ? tr("鼠标：禁用") : mouse === "warn" ? tr("鼠标：不可用") : tr("鼠标：本地")}
                      onSingle={mouse === "warn" ? undefined : () => props.onToggle("mouse")}
                    />
                    <ShareGlyph
                      glyph={keyboardGlyph(toneColor(keyboard, p))}
                      color={toneColor(keyboard, p)}
                      mark={keyboard === "good" ? "wifi" : keyboard === "bad" ? "ban" : keyboard === "warn" ? "warning" : undefined}
                      knock={knock()}
                      label={tr("键盘")}
                      tooltip={keyboard === "good" ? tr("键盘：共享") : keyboard === "bad" ? tr("键盘：禁用") : keyboard === "warn" ? tr("键盘：不可用") : tr("键盘：本地")}
                      onSingle={keyboard === "warn" ? undefined : () => props.onToggle("keyboard")}
                    />
                  </>
                )}
                <ShareGlyph
                  glyph={speakerGlyph(toneColor(speaker.tone, p), speaker.waves, speaker.muted)}
                  color={toneColor(speaker.tone, p)}
                  mark={speaker.mark}
                  knock={knock()}
                  label={speaker.label}
                  tooltip={audioTooltipLines(card, "speaker", exitName())}
                  allowDouble
                  onSingle={speaker.tone === "warn" ? undefined : () => props.onSpeaker("single")}
                  onDouble={speaker.tone === "warn" ? undefined : () => props.onSpeaker("double")}
                />
                <ShareGlyph
                  glyph={micGlyph(toneColor(mic.tone, p))}
                  color={toneColor(mic.tone, p)}
                  mark={mic.mark}
                  knock={knock()}
                  label={tr("麦克风：{0}", mic.label)}
                  tooltip={audioTooltipLines(card, "microphone", exitName())}
                  offsetX={-2.5}
                  allowDouble
                  onSingle={mic.tone === "warn" ? undefined : () => props.onMicrophone("single")}
                  onDouble={mic.tone === "warn" ? undefined : () => props.onMicrophone("double")}
                />
              </View>
            )}
          </View>
        )}

        {!props.collapsed && !card.isSelf ? (
          <LatencyBadge card={card} offline={offline} />
        ) : null}
      </View>

      {showSpeakerVol() ? (
        <RiseWrap marginTop={12}>
          <VolumeRow card={card} />
        </RiseWrap>
      ) : null}
      {showMicVol() ? (
        <RiseWrap marginTop={10}>
          <VolumeRow card={card} microphone />
        </RiseWrap>
      ) : null}
    </View>
  );
}

function ShareGlyph(props: {
  glyph: string;
  color: string;
  mark?: BadgeName;
  knock: string;
  label: string;
  tooltip: string | string[];
  offsetX?: number;
  allowDouble?: boolean;
  onSingle?: () => void;
  onDouble?: () => void;
}) {
  const p = palette();
  const hovered = signal(false);
  const pressed = signal(false);
  let lastClickAt = 0;

  const body = (
    <>
      <Image src={props.glyph} style={{ width: 16, height: 16, position: "absolute", left: 0, top: 0 }} />
      {props.mark ? (
        <Image
          src={badgeIcon(props.mark, props.color, props.knock, p)}
          style={{ position: "absolute", width: 10, height: 10, right: 0, bottom: 0 }}
        />
      ) : null}
    </>
  );

  const baseStyle = () => ({
    width: 18,
    height: 18,
    transform: [
      ...(props.offsetX ? [{ translateX: props.offsetX }] : []),
      { scale: pressed() ? 0.9 : 1 },
    ],
    ...trEase("transform", DUR[1], "out"),
  });

  if (!props.onSingle) {
    return (
      <View
        class="relative"
        style={baseStyle()}
        accessibilityLabel={props.label}
        tooltip={tipBox(props.tooltip)}
      >
        {body}
      </View>
    );
  }

  return (
    <Button
      class="relative items-center justify-center rounded-full"
      style={baseStyle()}
      accessibilityLabel={props.label}
      tooltip={tipBox(props.tooltip)}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onPress={() => {
        if (props.allowDouble && props.onDouble) {
          const now = Date.now();
          if (now - lastClickAt <= 340) {
            lastClickAt = 0;
            props.onDouble();
          } else {
            lastClickAt = now;
            props.onSingle?.();
          }
        } else {
          props.onSingle?.();
        }
      }}
    >
      <View
        class="absolute rounded-full"
        style={{
          left: -4,
          top: -4,
          right: -4,
          bottom: -4,
          backgroundColor: hovered() ? p.hover : "transparent",
          ...trEase("background-color", DUR[2], "out"),
        }}
      />
      {body}
    </Button>
  );
}

export function VolumeRow(props: {
  card: Card;
  microphone?: boolean;
  compact?: boolean;
  disabled?: boolean;
}) {
  const p = palette();
  const card = props.card;
  const isMic = !!props.microphone;
  const sp = speakerInfo(card);
  const mic = card.status?.microphone;

  const draftKey = `${card.device}:${isMic ? "mic" : "spk"}`;
  const liveDraft = () => localVolumeDraft()[draftKey];

  const volume = isMic ? (mic?.forwarding?.volumePercent ?? 0) : sp.volume;
  const muted = isMic ? !!mic?.forwarding?.muted : sp.muted;
  const canSet = isMic ? !!mic?.controlsToken : sp.canSetVolume;
  const max = isMic ? 200 : sp.max;
  const accentTone = isMic || sp.isExit;
  const fillColor = () => (accentTone ? p.accent : p.success);
  const fillActive = () => (accentTone ? withAlpha(p.accent, 0.86) : withAlpha(p.success, 0.86));
  const onColor = () => (accentTone ? p.volOn : "#FFFFFF");
  const disabled = !!props.disabled || !canSet;

  const shownVolume = () => Math.max(0, Math.min(max, liveDraft() ?? volume));
  const ratio = () => (max > 0 ? shownVolume() / max : 0);

  const widthSig = signal(180);
  const dragging = signal(false);

  const setDraft = (value: number | null) => {
    const current = { ...localVolumeDraft() };
    if (value === null) delete current[draftKey];
    else current[draftKey] = value;
    localVolumeDraft.set(current);
  };

  const applyAtX = (x: number, final: boolean, deferPersistence: boolean) => {
    const width = Math.max(1, widthSig());
    const raw = Math.round(Math.max(0, Math.min(1, x / width)) * max);
    const next = pointerVolume(raw, max);
    setDraft(final ? null : next);
    const callPromise = isMic
      ? setMicrophoneVolume(card, next, muted, deferPersistence)
      : setSpeakerVolume(card, next, muted, deferPersistence);
    void callPromise.catch(fail);
  };

  const toggleMute = () => {
    if (disabled) return;
    const callPromise = isMic
      ? setMicrophoneVolume(card, shownVolume(), !muted)
      : setSpeakerVolume(card, shownVolume(), !muted);
    void callPromise.catch(fail);
  };

  const iconSize = props.compact ? 16 : 22;
  const btnSize = props.compact ? 20 : 26;

  return (
    <View
      class="flex-row items-center"
      style={{ gap: props.compact ? 8 : 6, height: props.compact ? 46 : 28 }}
    >
      <Button
        class="items-center justify-center rounded-full"
        style={{ width: btnSize, height: btnSize, flexShrink: 0 }}
        disabled={disabled}
        accessibilityLabel={muted ? tr("取消静音") : tr("静音")}
        tooltip={tipBox(muted ? tr("取消静音") : tr("静音"))}
        onPress={toggleMute}
      >
        <View class="relative" style={{ width: iconSize, height: iconSize }}>
          <Image
            src={isMic ? micGlyph(muted ? p.text2 : fillColor(), iconSize) : speakerGlyph(muted ? p.text2 : fillColor(), 3, muted, iconSize)}
            style={{ width: iconSize, height: iconSize }}
          />
          {muted ? (
            <Image
              src={badgeIcon("mute", p.text2, props.compact ? p.pop : p.wellHi, p)}
              style={{ position: "absolute", width: props.compact ? 9 : 12, height: props.compact ? 9 : 12, right: 0, bottom: 0 }}
            />
          ) : null}
        </View>
      </Button>

      <View
        class="relative flex-1 overflow-hidden rounded-full"
        style={{
          height: 24,
          backgroundColor: p.well,
          opacity: disabled ? 0.5 : 1,
          cursor: disabled ? "default" : "pointer",
        }}
        focusable={!disabled}
        accessibilityLabel={tr("音量")}
        onLayout={(event) => {
          if (event.bounds.size.width > 0) widthSig.set(event.bounds.size.width);
        }}
        onPressDown={(event) => {
          if (disabled) return;
          dragging.set(true);
          applyAtX(event.position.x, false, true);
        }}
        onMouseMove={(event) => {
          if (!dragging() || disabled || event.pressedButton !== "left") return;
          applyAtX(event.position.x, false, true);
        }}
        onMouseUp={(event) => {
          if (!dragging()) return;
          dragging.set(false);
          applyAtX(event.position.x, true, false);
        }}
        onWheel={(event) => {
          if (disabled) return;
          const delta = -(Math.abs(event.delta.y) >= Math.abs(event.delta.x) ? event.delta.y : event.delta.x);
          if (!delta) return;
          const step = event.modifiers.shift ? 10 : 1;
          const next = Math.max(0, Math.min(max, shownVolume() + Math.sign(delta) * step));
          setDraft(null);
          void (isMic ? setMicrophoneVolume(card, next, muted) : setSpeakerVolume(card, next, muted)).catch(fail);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          const step = event.modifiers.shift ? 10 : 1;
          const map: Record<string, number> = {
            ArrowRight: shownVolume() + step,
            ArrowUp: shownVolume() + step,
            ArrowLeft: shownVolume() - step,
            ArrowDown: shownVolume() - step,
            PageUp: shownVolume() + 10,
            PageDown: shownVolume() - 10,
            Home: 0,
            End: max,
          };
          if (!(event.key in map)) return;
          const next = Math.max(0, Math.min(max, map[event.key]));
          setDraft(null);
          void (isMic ? setMicrophoneVolume(card, next, muted) : setSpeakerVolume(card, next, muted)).catch(fail);
        }}
      >
        <View
          class="absolute inset-0"
          style={{
            backgroundColor: muted ? p.well2 : dragging() ? fillActive() : fillColor(),
            borderRadius: 999,
            clipPath: `inset(0 ${Math.max(0, 100 - ratio() * 100).toFixed(2)}% 0 0 round 999px)`,
            ...(dragging() ? {} : trSpring("clip-path", "default")),
          }}
        />
        <View class="absolute inset-0 justify-center" style={{ paddingLeft: 10 }}>
          <Text class="font-mono text-[12px] font-medium" style={{ color: p.text2 }}>
            {shownVolume()}%
          </Text>
        </View>
        {!muted && ratio() > 0 ? (
          <View
            class="absolute inset-0 justify-center"
            style={{
              paddingLeft: 10,
              clipPath: `inset(0 ${Math.max(0, 100 - ratio() * 100).toFixed(2)}% 0 0)`,
              ...(dragging() ? {} : trSpring("clip-path", "default")),
            }}
          >
            <Text class="font-mono text-[12px] font-medium" style={{ color: onColor() }}>
              {shownVolume()}%
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
