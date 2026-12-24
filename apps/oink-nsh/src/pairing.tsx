import { computed, createMotion, effect, Image, signal, Text, View } from "nsh";
import { Button, Input, OtpInput, Tooltip } from "nsh/base";
import { Oink } from "oink-native";
import { call } from "./api";
import { language, tr } from "./i18n";
import { failedXIcon, osLogo, osLogoSize, requestMarkDot, uiIcon } from "./icons";
import { HostContextMenu, NearbyMenuItems, RequestMenuItems } from "./menu";
import { createSearchingDotMotion, DUR, enterDialog, enterPop, enterRise, playShake, spinStyle, trColors, trEase } from "./motion";
import { profileNameProblem } from "./present";
import {
  addressDevice, addressList, addressPending, addressProblem, blocked, fail, localIps, network, overview,
  profiles, refresh, requestId, saveMemberAddress, update,
} from "./state";
import { palette, withAlpha } from "./theme";

export function peerName(session: any) {
  return session?.peer?.verified?.name ?? session?.peer?.name ?? "";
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

export function DialogFrame(props: {
  width?: number;
  title: string;
  subtitle?: string;
  onClose?: () => void;
  children?: any;
}) {
  const p = palette();
  const { scrim, card } = enterDialog();
  return (
    <View
      class="absolute inset-0 z-50 items-center justify-center"
      style={{
        backgroundColor: p.scrim,
        backdropFilter: "blur(8px)",
        ...scrim.style,
      }}
      focusable
      onKeyDown={(event) => {
        if (event.key === "Escape") props.onClose?.();
      }}
      onPress={(event) => {
        if (event.position.x >= 0 && props.onClose) {
          // Backdrop click handled by inner card stop
        }
      }}
    >
      <View
        class="gap-3 rounded-[32px] p-6"
        style={{
          width: props.width ?? 400,
          maxWidth: "92%",
          backgroundColor: p.surface,
          borderWidth: 1,
          borderColor: p.line2,
          boxShadow: p.popupShadow,
          ...card.style,
        }}
        onPress={() => undefined}
      >
        <View class="gap-1.5">
          <Text class="text-[20px] font-bold" style={{ color: p.text }}>{props.title}</Text>
          {props.subtitle ? (
            <Text class="text-[14.5px] leading-[1.45]" style={{ color: p.text2 }}>{props.subtitle}</Text>
          ) : null}
        </View>
        {props.children}
      </View>
    </View>
  );
}

export function PillButton(props: {
  label: string;
  variant?: "secondary" | "accent" | "danger";
  disabled?: boolean;
  full?: boolean;
  flex?: boolean;
  onPress: () => void;
}) {
  const p = palette();
  const hovered = signal(false);
  const pressed = signal(false);
  const v = props.variant ?? "secondary";
  return (
    <Button
      class={`h-10 items-center justify-center rounded-full px-4 ${props.full ? "w-full" : ""} ${props.flex ? "flex-1" : ""}`}
      style={{
        backgroundColor: v === "accent"
          ? hovered() && !props.disabled ? p.accentFillHover : p.accentFill
          : v === "danger"
            ? hovered() && !props.disabled ? p.dangerSoft2 : p.dangerSoft
            : hovered() && !props.disabled ? p.fillHover : p.fill,
        opacity: props.disabled ? 0.5 : 1,
        transform: [{ scale: pressed() ? 0.97 : 1 }],
        ...trEase("background-color, opacity, transform", DUR[1], "out"),
      }}
      disabled={props.disabled}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onPress={props.onPress}
    >
      <Text class="text-[14.5px] font-medium" style={{ color: v === "accent" ? (p.dark ? p.onAccent : "#1B1C22") : v === "danger" ? p.dangerText : p.text }}>{props.label}</Text>
    </Button>
  );
}

export function SearchingDots() {
  const p = palette();
  const dots = [0, 1, 2].map((i) => createSearchingDotMotion(i));
  return (
    <View class="flex-row items-center gap-[5px]">
      {dots.map((motion) => (
        <View
          class="h-2 w-2 rounded-full"
          style={{ backgroundColor: p.accent, ...motion.style }}
        />
      ))}
    </View>
  );
}

export function RequestsGroup(props: {
  requests: any[];
  collapsed: boolean;
  onAccept: (req: any) => void;
  onReject: (req: any) => void;
}) {
  language();
  const p = palette();
  if (!props.requests.length) return null;
  return (
    <View class={props.collapsed ? "mb-2 items-center gap-1" : "mb-3 gap-1.5 px-1"}>
      {props.collapsed ? null : (
        <View class="flex-row items-center gap-1.5 px-1.5">
          <Text class="text-[12px] font-semibold" style={{ color: p.text3 }}>{tr("配对请求")}</Text>
          <Text class="font-mono text-[12px]" style={{ color: p.text3 }}>{props.requests.length}</Text>
        </View>
      )}
      {props.requests.map((request: any) => (
        <HostContextMenu
          id={`request:${request.id}`}
          trigger={
            props.collapsed ? (
              <View
                class="relative h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: p.wellHi }}
                tooltip={tip(request.peer?.name ?? request.id)}
              >
                <Image src={osLogo(request.peer?.os ?? "windows", p, { knock: p.wellHi })} style={osLogoSize(request.peer?.os ?? "windows")} />
                <Image src={requestMarkDot("accept", p, p.wellHi)} style={{ position: "absolute", width: 15, height: 15, right: -4, bottom: -4 }} />
              </View>
            ) : (
              <RequestRow request={request} onAccept={() => props.onAccept(request)} onReject={() => props.onReject(request)} />
            )
          }
        >
          <RequestMenuItems request={request} onAccept={() => props.onAccept(request)} onReject={() => props.onReject(request)} />
        </HostContextMenu>
      ))}
    </View>
  );
}

function RequestRow(props: { request: any; onAccept: () => void; onReject: () => void }) {
  const p = palette();
  const hovered = signal(false);
  const rejectHover = signal(false);
  const acceptHover = signal(false);
  const peer = props.request.peer ?? {};
  return (
    <View
      class="flex-row items-center gap-2.5 rounded-[12px] px-2.5 py-2.5"
      style={{
        backgroundColor: hovered() ? p.hover : p.wellHi,
        ...trColors(DUR[2]),
        ...enterRise(6, 0, DUR[3]).style,
      }}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
    >
      <View class="h-6 w-6 items-center justify-center" style={{ flexShrink: 0 }}>
        <Image src={osLogo(peer.os ?? "windows", p, { knock: p.wellHi })} style={osLogoSize(peer.os ?? "windows")} />
      </View>
      <View class="min-w-0 flex-1 gap-0.5">
        <Text class="line-clamp-1 text-[13px] font-semibold" style={{ color: p.text }}>
          {peer.name ?? props.request.id}
        </Text>
        {peer.ip ? (
          <Text class="line-clamp-1 font-mono text-[11px]" style={{ color: p.text3 }}>{peer.ip}</Text>
        ) : null}
      </View>
      <View class="flex-row items-center gap-1.5">
        <Button
          class="h-7 w-7 items-center justify-center rounded-full"
          style={{ backgroundColor: rejectHover() ? p.dangerSoft2 : p.dangerSoft }}
          accessibilityLabel={tr("拒绝")}
          tooltip={tip(tr("拒绝"))}
          onMouseEnter={() => rejectHover.set(true)}
          onMouseLeave={() => rejectHover.set(false)}
          onPress={props.onReject}
        >
          <Image src={uiIcon("x", p.dangerText, 14)} style={{ width: 14, height: 14 }} />
        </Button>
        <Button
          class="h-7 w-7 items-center justify-center rounded-full"
          style={{ backgroundColor: acceptHover() ? withAlpha(p.success, p.dark ? 0.34 : 0.26) : p.successSoft }}
          accessibilityLabel={tr("接受")}
          tooltip={tip(tr("接受"))}
          onMouseEnter={() => acceptHover.set(true)}
          onMouseLeave={() => acceptHover.set(false)}
          onPress={props.onAccept}
        >
          <Image src={uiIcon("check", p.successText, 14)} style={{ width: 14, height: 14 }} />
        </Button>
      </View>
    </View>
  );
}

export function RefreshButton(props: { spinning?: boolean; onPress: () => void }) {
  const p = palette();
  const hovered = signal(false);
  return (
    <Button
      class="h-7 w-7 items-center justify-center rounded-lg"
      style={{
        backgroundColor: hovered() ? p.hover : "transparent",
        opacity: props.spinning ? 0.65 : 1,
        ...trColors(DUR[2]),
      }}
      accessibilityLabel={tr("刷新附近设备")}
      tooltip={tip(tr("刷新附近设备"))}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={props.onPress}
    >
      <Image src={uiIcon("refresh", p.text2, 15)} style={{ width: 15, height: 15, ...spinStyle(!!props.spinning) }} />
    </Button>
  );
}

export function NearbyRow(props: { peer: any; busy?: boolean; onPair: () => void }) {
  const p = palette();
  const hovered = signal(false);
  const plusHover = signal(false);
  const incompatible = props.peer.compatible === false;
  const sub = incompatible
    ? tr("版本不兼容，请升级")
    : props.peer.ip && props.peer.port
      ? `${props.peer.ip}:${props.peer.port}`
      : props.peer.ip ?? "";
  return (
    <HostContextMenu
      id={`nearby:${props.peer.device ?? props.peer.id}`}
      trigger={
        <View style={enterRise(6, 0, DUR[3]).style}>
        <View
          class="min-h-[58px] flex-row items-center gap-3 rounded-[12px] px-2.5 py-2.5"
          style={{
            backgroundColor: hovered() && !incompatible ? p.hover : "transparent",
            opacity: incompatible ? 0.55 : 1,
            ...trColors(DUR[2]),
          }}
          onMouseEnter={() => hovered.set(true)}
          onMouseLeave={() => hovered.set(false)}
        >
          <View class="h-6 w-6 items-center justify-center" style={{ flexShrink: 0 }}>
            <Image src={osLogo(props.peer.os ?? "windows", p, { logo: props.peer.logo, offline: incompatible, knock: p.surface })} style={osLogoSize(props.peer.os ?? "windows", props.peer.logo, incompatible)} />
          </View>
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="line-clamp-1 text-[13px] font-semibold" style={{ color: p.text }}>{props.peer.name}</Text>
            <Text class="line-clamp-1 font-mono text-[11.5px]" style={{ color: p.text3 }}>{sub}</Text>
          </View>
          <Button
            class="h-7 w-7 items-center justify-center rounded-lg"
            style={{ backgroundColor: plusHover() && !incompatible ? p.fill : "transparent" }}
            disabled={incompatible || props.busy}
            accessibilityLabel={tr("连接 {0}", props.peer.name)}
            tooltip={tip(incompatible ? tr("版本不兼容") : tr("配对"))}
            onMouseEnter={() => plusHover.set(true)}
            onMouseLeave={() => plusHover.set(false)}
            onPress={props.onPair}
          >
            <Image src={uiIcon(props.busy ? "refresh" : "plus", incompatible ? p.text3 : p.text2, 16)} style={{ width: 16, height: 16 }} />
          </Button>
        </View>
        </View>
      }
    >
      <NearbyMenuItems peer={props.peer} onPair={props.onPair} />
    </HostContextMenu>
  );
}

export function SelfInfo(props: { onViewAllIps: () => void }) {
  const p = palette();
  const ips = computed(localIps);
  return (
    <View class="mx-2 mb-3 mt-5 gap-1.5 px-2.5">
      <View class="flex-row items-start justify-between gap-3">
        <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("本机 IP")}</Text>
        <View class="items-end gap-0.5">
          {ips().slice(0, 2).map((ip: string) => (
            <Text class="font-mono text-[12px]" style={{ color: p.text2 }}>{ip}</Text>
          ))}
          {!ips().length ? <Text class="font-mono text-[12px]" style={{ color: p.text2 }}>—</Text> : null}
          {ips().length > 2 ? (
            <Button class="flex-row items-center gap-0.5" accessibilityLabel={tr("查看全部{0}个", ips().length)} onPress={props.onViewAllIps}>
              <Text class="text-[12px] font-medium" style={{ color: p.accentText }}>{tr("查看全部{0}个", ips().length)}</Text>
              <Image src={uiIcon("chevron-right", p.accentText, 13)} style={{ width: 13, height: 13 }} />
            </Button>
          ) : null}
        </View>
      </View>
      <View class="flex-row items-center justify-between gap-3">
        <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("本机端口")}</Text>
        <Text class="font-mono text-[12px]" style={{ color: p.text2 }}>{String(network()?.port ?? "—")}</Text>
      </View>
      <View class="flex-row items-center justify-between gap-3">
        <Text class="text-[12px]" style={{ color: p.text3 }}>{tr("本机 ID")}</Text>
        <Text class="font-mono text-[12px]" style={{ color: p.text2 }}>{overview()?.this_device?.fingerprint ?? "—"}</Text>
      </View>
    </View>
  );
}

export function ManualSearch(props: {
  ip: string;
  port: string;
  error: string;
  errorField?: "ip" | "port" | null;
  busy?: boolean;
  found?: any | null;
  onIpChange: (value: string) => void;
  onPortChange: (value: string) => void;
  onSearch: () => void;
  onPairFound?: (peer: any) => void;
}) {
  const p = palette();
  const defaultPort = () => String(network()?.port ?? 47470);
  const ipErr = () => props.errorField === "ip" || (!!props.error && props.errorField !== "port");
  const portErr = () => props.errorField === "port";
  return (
    <View class="gap-2.5">
      <View class="flex-row items-end gap-2.5">
        <View class="min-w-0 flex-1 gap-1.5">
          <View class="flex-row items-center">
            <Text class="text-[13px] font-semibold" style={{ color: p.text2 }}>{tr("IP 地址")}</Text>
            <Text class="ml-[3px] text-[13px] font-semibold" style={{ color: p.dangerText }}>*</Text>
          </View>
          <Input
            class="h-10 rounded-[14px] px-3.5 text-[15px]"
            style={{
              backgroundColor: p.well,
              color: p.text,
              borderWidth: 1.5,
              borderColor: ipErr() ? p.danger : "transparent",
            }}
            focusStyle={{ backgroundColor: p.raised, borderColor: ipErr() ? p.danger : p.accent }}
            placeholder="192.168.1.20"
            value={props.ip}
            onChange={(event) => props.onIpChange(event.value.replace(/[^\d.:]/g, "").slice(0, 21))}
            onSubmit={props.onSearch}
          />
        </View>
        <View class="w-[92px] gap-1.5">
          <Text class="text-[13px] font-semibold" style={{ color: p.text2 }}>{tr("端口")}</Text>
          <Input
            class="h-10 rounded-[14px] px-3.5 text-[15px]"
            style={{
              backgroundColor: p.well,
              color: p.text,
              borderWidth: 1.5,
              borderColor: portErr() ? p.danger : "transparent",
            }}
            focusStyle={{ backgroundColor: p.raised, borderColor: portErr() ? p.danger : p.accent }}
            placeholder={defaultPort()}
            value={props.port}
            onChange={(event) => props.onPortChange(event.value.replace(/\D/g, "").slice(0, 5))}
            onSubmit={props.onSearch}
          />
        </View>
        <Button
          class="h-10 items-center justify-center rounded-[14px] px-4"
          style={{ backgroundColor: p.accentFill, opacity: props.busy ? 0.6 : 1 }}
          disabled={props.busy}
          onPress={props.onSearch}
        >
          <Text class="text-[15px] font-medium" style={{ color: p.dark ? p.onAccent : "#1B1C22" }}>
            {props.busy ? tr("搜索中…") : tr("搜索")}
          </Text>
        </Button>
      </View>

      {props.error ? (
        <View class="flex-row items-start gap-1.5">
          <Image src={uiIcon("alert", p.dangerText, 16)} style={{ width: 16, height: 16, marginTop: 1 }} />
          <Text class="flex-1 text-[13px] font-medium" style={{ color: p.dangerText }}>{props.error}</Text>
        </View>
      ) : null}

      {props.found ? (
        <View
          class="rounded-[14px] p-1"
          style={{ backgroundColor: p.card, borderWidth: 1, borderColor: p.line }}
        >
          <NearbyRow peer={props.found} onPair={() => props.onPairFound?.(props.found)} />
        </View>
      ) : null}
    </View>
  );
}

export function PairBody(props: {
  session: any;
  shownCode: string;
  code: string;
  verifying?: boolean;
  wrong?: boolean;
  failed?: string;
  onCodeChange: (value: string) => void;
  onSubmitCode: (value: string) => void;
}) {
  const p = palette();
  const incoming = () => {
    const s = props.session;
    return s?.direction === "incoming" || s?.direction === "in" || s?.dir === "in";
  };
  const success = () => {
    const phase = props.session?.phase ?? 0;
    return phase === 6 || phase === 7;
  };
  const wrongShake = createMotion();
  effect(() => { if (props.wrong) playShake(wrongShake); });

  return (
    <View>
      {props.failed ? (
        <View class="items-center gap-3 py-4" style={enterPop(0.6).style}>
          <View class="h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: p.dangerSoft }}>
            <Image src={failedXIcon(p.dangerText)} style={{ width: 22, height: 22 }} />
          </View>
          <Text class="text-center text-[14px] font-medium" style={{ color: p.dangerText }}>{props.failed}</Text>
        </View>
      ) : success() ? (
        <View class="items-center gap-3 py-4" style={enterPop(0.6).style}>
          <View class="h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: p.successSoft }}>
            <Image src={uiIcon("check", p.successText, 22)} style={{ width: 22, height: 22 }} />
          </View>
          <Text class="text-[14px] font-medium" style={{ color: p.successText }}>{tr("配对成功")}</Text>
        </View>
      ) : (
        <View class="items-center gap-4 pt-2">
          {incoming() ? (
            <View class="items-center gap-2.5" style={wrongShake.style}>
              <OtpInput
                length={6}
                value={props.code}
                disabled={props.verifying}
                accessibilityLabel={tr("6 位配对码")}
                class="flex-row gap-2"
                groupClass="flex-row gap-2"
                cellClass="h-12 w-12 items-center justify-center rounded-[14px]"
                cellStyle={{
                  backgroundColor: p.well,
                  borderWidth: 1.5,
                  borderColor: props.wrong ? p.danger : "transparent",
                  color: p.text,
                  fontSize: 20,
                  fontWeight: "600",
                }}
                focusStyle={{ borderColor: props.wrong ? p.danger : p.accent, backgroundColor: p.raised }}
                caretStyle={{ width: 2, height: 20, backgroundColor: p.accent, borderRadius: 1 }}
                onChange={(event) => props.onCodeChange(event.value)}
                onComplete={(event) => props.onSubmitCode(event.value)}
              />
              {props.verifying ? (
                <Text class="text-[12.5px]" style={{ color: p.text2 }}>{tr("正在验证…")}</Text>
              ) : props.wrong ? (
                <Text class="text-[12.5px] font-medium" style={{ color: p.dangerText }}>{tr("配对码不正确，请重试")}</Text>
              ) : null}
            </View>
          ) : (
            <View class="flex-row gap-2">
              {(props.shownCode || "······").split("").map((digit: string) => (
                <View
                  class="h-12 w-12 items-center justify-center rounded-[14px]"
                  style={{ backgroundColor: p.well, borderWidth: 1, borderColor: p.line }}
                >
                  <Text class="font-mono text-[24px] font-semibold" style={{ color: p.text }}>
                    {digit}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <View class="flex-row items-start justify-center gap-1.5 px-1">
            <Image src={uiIcon("info", p.text3, 16)} style={{ width: 16, height: 16, marginTop: 1 }} />
            <Text class="flex-1 text-center text-[12px] leading-[1.4]" style={{ color: p.text3 }}>
              {tr("完成配对后，对方可以远程操控本机，请确保信任此设备")}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

export function PairDialog(props: {
  open: boolean;
  manual: boolean;
  session: any;
  shownCode: string;
  ip: string;
  port: string;
  code: string;
  error: string;
  errorField?: "ip" | "port" | null;
  verifying?: boolean;
  wrong?: boolean;
  found?: any | null;
  searching?: boolean;
  onIpChange: (value: string) => void;
  onPortChange: (value: string) => void;
  onSearch: () => void;
  onPairFound: (peer: any) => void;
  onCodeChange: (value: string) => void;
  onSubmitCode: (value: string) => void;
  onClose: () => void;
}) {
  if (!props.open && !props.manual) return null;
  const isManual = () => props.manual && !props.session;
  return (
    <DialogFrame
      width={440}
      title={isManual() ? tr("输入 IP 配对") : tr("与 {0} 配对", peerName(props.session))}
      subtitle={isManual() ? undefined : (
        props.session?.direction === "incoming"
          ? tr("输入对方屏幕上显示的 6 位配对码")
          : tr("在对方的 Oink 里输入下面的配对码")
      )}
      onClose={props.onClose}
    >
      {isManual() ? (
        <ManualSearch
          ip={props.ip}
          port={props.port}
          error={props.error}
          errorField={props.errorField}
          busy={props.searching}
          found={props.found}
          onIpChange={props.onIpChange}
          onPortChange={props.onPortChange}
          onSearch={props.onSearch}
          onPairFound={props.onPairFound}
        />
      ) : (
        <PairBody
          session={props.session}
          shownCode={props.shownCode}
          code={props.code}
          verifying={props.verifying}
          wrong={props.wrong}
          onCodeChange={props.onCodeChange}
          onSubmitCode={props.onSubmitCode}
        />
      )}
      <View class="mt-2">
        <PillButton label={tr("取消")} full onPress={props.onClose} />
      </View>
    </DialogFrame>
  );
}

const editIp = signal("");
const editPort = signal("");
const editErr = signal<string | null>(null);

export function AddressDialog() {
  const device = addressDevice();
  if (!device) return null;
  const p = palette();
  const defaultPort = () => String(network()?.port ?? 47470);
  const current = () => editIp() || (addressList()[0]?.split(":")[0] ?? "");
  const currentPort = () => editPort() || (addressList()[0]?.includes(":") ? addressList()[0].split(":")[1] : defaultPort());

  const submit = () => {
    const ip = current().trim();
    const port = Number(currentPort() || defaultPort());
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      editErr.set(tr("请输入有效的 IPv4 地址，例如 192.168.1.20"));
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      editErr.set(tr("端口应在 1–65535 之间"));
      return;
    }
    editErr.set(null);
    void saveMemberAddress(device.device, ip, port).then(() => {
      editIp.set("");
      editPort.set("");
    });
  };

  return (
    <DialogFrame
      width={420}
      title={tr("编辑 {0} 的地址", device.name)}
      subtitle={tr("手动指定该设备的连接 IP 和端口")}
      onClose={() => { addressDevice.set(null); editIp.set(""); editPort.set(""); editErr.set(null); }}
    >
      <View class="flex-row gap-2.5">
        <View class="min-w-0 flex-1 gap-1.5">
          <Text class="text-[13px] font-semibold" style={{ color: p.text2 }}>{tr("IP 地址")}</Text>
          <Input
            class="h-10 rounded-[14px] px-3.5 text-[15px]"
            style={{ backgroundColor: p.well, color: p.text, borderWidth: 1.5, borderColor: editErr() ? p.danger : "transparent" }}
            focusStyle={{ backgroundColor: p.raised, borderColor: p.accent }}
            value={current()}
            onChange={(event) => { editIp.set(event.value.replace(/[^\d.]/g, "").slice(0, 15)); editErr.set(null); }}
            onSubmit={submit}
          />
        </View>
        <View class="w-[96px] gap-1.5">
          <Text class="text-[13px] font-semibold" style={{ color: p.text2 }}>{tr("端口")}</Text>
          <Input
            class="h-10 rounded-[14px] px-3.5 text-[15px]"
            style={{ backgroundColor: p.well, color: p.text, borderWidth: 1.5, borderColor: "transparent" }}
            focusStyle={{ backgroundColor: p.raised, borderColor: p.accent }}
            value={currentPort()}
            placeholder={defaultPort()}
            onChange={(event) => { editPort.set(event.value.replace(/\D/g, "").slice(0, 5)); editErr.set(null); }}
            onSubmit={submit}
          />
        </View>
      </View>
      {editErr() || addressProblem() ? (
        <Text class="text-[13px] font-medium" style={{ color: p.dangerText }}>{editErr() ?? addressProblem()}</Text>
      ) : null}
      <View class="mt-2 flex-row gap-2.5">
        <PillButton
          label={tr("取消")}
          flex
          onPress={() => { addressDevice.set(null); editIp.set(""); editPort.set(""); editErr.set(null); }}
        />
        <PillButton label={tr("保存")} variant="accent" flex disabled={addressPending()} onPress={submit} />
      </View>
    </DialogFrame>
  );
}

export function AllIpsDialog(props: { open: boolean; onClose: () => void }) {
  if (!props.open) return null;
  const p = palette();
  const ips = computed(localIps);
  return (
    <DialogFrame width={360} title={tr("本机 IP 地址")} onClose={props.onClose}>
      <View>
        {ips().map((ip: string, index: number) => (
          <View
            class="flex-row items-center justify-between py-2.5"
            style={{ borderBottomWidth: index === ips().length - 1 ? 0 : 1, borderBottomColor: p.line }}
          >
            <Text class="font-mono text-[13.5px] font-medium" style={{ color: p.text }}>{ip}</Text>
          </View>
        ))}
      </View>
      <View class="mt-2">
        <PillButton label={tr("关闭")} full onPress={props.onClose} />
      </View>
    </DialogFrame>
  );
}

export function CreateLayoutDialog(props: {
  open: boolean;
  name: string;
  onNameChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  if (!props.open) return null;
  const p = palette();
  const taken = computed(() =>
    (profiles()?.profiles ?? []).map((item: any) => (typeof item.name === "string" ? item.name : item.name?.value ?? "")).filter(Boolean),
  );
  const problem = computed(() => (props.name.length > 0 ? profileNameProblem(props.name, taken()) : null));
  return (
    <DialogFrame
      width={400}
      title={tr("新建布局")}
      subtitle={tr("保存当前排列为新布局，并切换到它")}
      onClose={props.onClose}
    >
      <View class="gap-1.5">
        <Text class="text-[13px] font-semibold" style={{ color: p.text2 }}>{tr("布局名称")}</Text>
        <Input
          class="h-10 rounded-[14px] px-3.5 text-[15px]"
          style={{ backgroundColor: p.well, color: p.text, borderWidth: 1.5, borderColor: problem() ? p.danger : "transparent" }}
          focusStyle={{ backgroundColor: p.raised, borderColor: problem() ? p.danger : p.accent }}
          placeholder={tr("例如：办公室")}
          value={props.name}
          onChange={(event) => props.onNameChange(event.value)}
          onSubmit={() => { if (!profileNameProblem(props.name, taken())) props.onSubmit(props.name.trim()); }}
        />
        {problem() ? <Text class="text-[12.5px] font-medium" style={{ color: p.dangerText }}>{problem()}</Text> : null}
      </View>
      <View class="mt-2 flex-row gap-2.5">
        <PillButton label={tr("取消")} flex onPress={props.onClose} />
        <PillButton
          label={tr("新建")}
          variant="accent"
          flex
          disabled={!!profileNameProblem(props.name, taken())}
          onPress={() => props.onSubmit(props.name.trim())}
        />
      </View>
    </DialogFrame>
  );
}

export function BlockListDialog(props: { open: boolean; onClose: () => void }) {
  if (!props.open) return null;
  const p = palette();
  return (
    <DialogFrame
      width={420}
      title={tr("屏蔽名单")}
      subtitle={tr("名单里的设备发来的配对请求会被自动拒绝，也不会出现在附近设备里。")}
      onClose={props.onClose}
    >
      <View class="gap-1">
        {blocked().map((item: any, index: number) => (
          <View
            class="flex-row items-center justify-between py-2.5"
            style={{ borderBottomWidth: index === blocked().length - 1 ? 0 : 1, borderBottomColor: p.line }}
          >
            <Text class="text-[14px]" style={{ color: p.text }}>{item.name ?? item.device ?? item.id}</Text>
            <Button
              class="h-8 items-center justify-center rounded-full px-3"
              style={{ backgroundColor: p.fill }}
              onPress={() => {
                void call("unblock", { operation_id: requestId(), device: item.device ?? item.id })
                  .then(() => call<any>("blocked_devices"))
                  .then((value) => blocked.set(value.devices ?? value.rows ?? []))
                  .then(() => refresh())
                  .catch(fail);
              }}
            >
              <Text class="text-[12.5px] font-medium" style={{ color: p.text }}>{tr("移除")}</Text>
            </Button>
          </View>
        ))}
        {!blocked().length ? (
          <Text class="py-3 text-center text-[13px]" style={{ color: p.text3 }}>{tr("没有屏蔽的设备")}</Text>
        ) : null}
      </View>
      <View class="mt-2">
        <PillButton label={tr("完成")} variant="accent" full onPress={props.onClose} />
      </View>
    </DialogFrame>
  );
}

export function LeaveDialog(props: {
  name: string;
  isSelf: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <DialogFrame
      width={360}
      title={props.isSelf ? tr("离开设备组") : tr("将 {0} 踢出设备组", props.name)}
      subtitle={props.isSelf ? tr("离开后，需要重新配对才能再次和其他设备共享。") : tr("踢出后，需要重新配对才能再次和它共享。")}
      onClose={props.onCancel}
    >
      <View class="mt-2 flex-row gap-2.5">
        <PillButton label={tr("取消")} flex onPress={props.onCancel} />
        <PillButton label={props.isSelf ? tr("离开") : tr("踢出")} variant="danger" flex onPress={props.onConfirm} />
      </View>
    </DialogFrame>
  );
}

export function QuitDialog(props: {
  open: boolean;
  pendingNote?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!props.open) return null;
  const p = palette();
  return (
    <DialogFrame
      width={360}
      title={tr("要退出 Oink 吗？")}
      subtitle={tr("本机与网络中的设备将无法控制彼此，也无法共享音频和剪贴板。")}
      onClose={props.onCancel}
    >
      {props.pendingNote ? (
        <Text class="text-[12.5px]" style={{ color: p.warningText }}>{props.pendingNote}</Text>
      ) : null}
      <View class="mt-2 flex-row gap-2.5">
        <PillButton label={tr("取消")} flex onPress={props.onCancel} />
        <PillButton label={tr("退出")} variant="danger" flex onPress={props.onConfirm} />
      </View>
    </DialogFrame>
  );
}

export function UpgradeDialog(props: { open: boolean; onClose: () => void }) {
  if (!props.open) return null;
  const p = palette();
  const info = () => update();
  const notes = () => info()?.release_notes ?? info()?.notes ?? "";
  const available = () => info()?.available_version ?? info()?.version ?? "";
  return (
    <DialogFrame
      width={440}
      title={available() ? tr("发现新版本 {0}", available()) : tr("更新 Oink")}
      subtitle={info()?.summary ?? tr("建议升级到最新版本以获得更好的体验和兼容性。")}
      onClose={props.onClose}
    >
      {notes() ? (
        <View class="max-h-[180px] rounded-[14px] p-3" style={{ backgroundColor: p.well }}>
          <Text class="text-[12.5px] leading-[1.45]" style={{ color: p.text2 }}>{String(notes())}</Text>
        </View>
      ) : null}
      <View class="mt-2 flex-row gap-2.5">
        <PillButton label={tr("稍后")} flex onPress={props.onClose} />
        <PillButton
          label={info()?.phase === "ready_to_install" ? tr("立即重启安装") : tr("前往下载")}
          variant="accent"
          flex
          onPress={() => {
            const cur = info();
            if (cur?.phase === "ready_to_install") {
              void call("update", { command: { type: "install" } }).catch(fail);
            } else if (cur?.download_url) {
              void Oink.openUrl(cur.download_url).catch(fail);
            } else {
              void call("update", { command: { type: "download" } }).then(() => refresh()).catch(fail);
            }
            props.onClose();
          }}
        />
      </View>
    </DialogFrame>
  );
}
