import { Image, Text, View } from "nsh";
import { Button } from "nsh/base";
import { language, tr } from "./i18n";
import { uiIcon } from "./icons";
import { grantLabel, grantPermission, isGranted, isPending, permStates, type PermissionId, type PermState } from "./permissions";
import { palette } from "./theme";

export const ONBOARDING_PERMS: Array<{ id: PermissionId; label: string; desc: string }> = [
  { id: "accessibility", label: "辅助功能", desc: "用于向本机注入键鼠事件" },
  { id: "input", label: "输入监控", desc: "用于控制其它设备" },
  { id: "network", label: "本地网络", desc: "用于发现和连接局域网设备" },
  { id: "files", label: "文件提供服务", desc: "用于向本机粘贴和拖拽文件" },
  { id: "audio", label: "系统音频录制", desc: "用于转发音频到其它设备" },
];

export const SETTINGS_PERMS: Array<{ id: PermissionId; label: string; desc: string }> = [
  ...ONBOARDING_PERMS.slice(0, 4),
  { id: "microphone", label: "麦克风", desc: "将本机麦克风共享给其他设备；仅在使用时采集" },
  ONBOARDING_PERMS[4],
];

function note(id: PermissionId, state: PermState) {
  if (state === "restart_required") return id === "files" ? tr("文件服务不可用，请重新打开 Oink") : tr("已授权；输入尚未恢复，请重新打开 Oink");
  if (state === "unknown" && id !== "audio") return tr("不可用");
  if (state === "unsupported") return tr("此设备不支持");
  if (state === "not_required") return tr("无需授权");
  return null;
}

export function PermissionControl(props: { id: PermissionId; state: PermState }) {
  language();
  const p = palette();
  const message = note(props.id, props.state);
  if (message) return <Text class="text-[12.5px]" style={{ color: p.text3 }}>{message}</Text>;
  if (props.state === "granted") {
    return (
      <View class="flex-row items-center gap-1">
        <Image src={uiIcon("check-circle", p.success, 16)} style={{ width: 16, height: 16 }} />
        <Text class="text-[12.5px] font-medium" style={{ color: p.success }}>{tr("已授权")}</Text>
      </View>
    );
  }
  return (
    <Button
      class="h-8 items-center justify-center rounded-full px-3"
      style={{ backgroundColor: p.accentFill, opacity: isPending(props.id) ? 0.6 : 1 }}
      disabled={isPending(props.id)}
      onPress={() => { void grantPermission(props.id); }}
    >
      <Text class="text-[12.5px] font-medium" style={{ color: p.dark ? p.onAccent : "#1B1C22" }}>{tr(grantLabel(props.id, props.state))}</Text>
    </Button>
  );
}

export function PermissionList(props: { items: Array<{ id: PermissionId; label: string; desc: string }>; compact?: boolean }) {
  language();
  const p = palette();
  const states = permStates();
  return (
    <View class="w-full overflow-hidden rounded-[16px]" style={{ backgroundColor: p.card, borderWidth: 1, borderColor: p.line }}>
      {props.items.filter((item) => states[item.id] !== "not_required").map((item, index) => (
        <View
          class={`min-h-[56px] flex-row items-center justify-between gap-4 px-5 py-3 ${index ? "border-t" : ""}`}
          style={{ borderTopWidth: index ? 1 : 0, borderTopColor: p.line }}
        >
          <View class="min-w-0 flex-1">
            <Text class="text-[14px]" style={{ color: p.text }}>{tr(item.label)}</Text>
            <Text class="mt-0.5 text-[12.5px] leading-[1.4]" style={{ color: p.text2 }}>
              {item.id === "input" && states.accessibility === "granted" && states.input === "granted"
                ? tr("辅助功能已包含输入监控，无需重复授权")
                : item.id === "network" && !props.compact
                  ? tr("系统设置 › 隐私与安全性 › 本地网络")
                  : tr(item.desc)}
            </Text>
          </View>
          <PermissionControl id={item.id} state={states[item.id]} />
        </View>
      ))}
    </View>
  );
}

export function onboardingPermsDone() {
  const states = permStates();
  return ONBOARDING_PERMS.every((item) => isGranted(states[item.id]));
}
