import { signal, Text, View } from "nsh";
import { Button, Input, Select, Slider, Switch } from "nsh/base";
import { call } from "./api";
import { language, LANGUAGES, tr } from "./i18n";
import { readMap, readPreset, writePreset, writeWheel, type KeyPreset, type KeyTarget } from "./keymap";
import {
  audio, audioQuality, autoUnlock, cacheBytes, clipboard, fail, input, launch, micPlugin,
  overview, prefs, profiles, quality, received, refresh, report, saveInput, savePrefs,
  screens, selfId, transform, update, version,
} from "./state";

const SWITCH = {
  class: "h-6 w-11",
  trackClass: "h-6 w-11 rounded-full bg-[#D1D5DB] checked:bg-[#1B1E28]",
  thumbClass: "h-5 w-5 rounded-full bg-white",
};

const keymapTarget = signal<KeyTarget>("macos");
const customMap = signal<Record<string, string>>({});
const unlockPassword = signal("");
const unlockError = signal("");
const logDraft = signal("");
const recording = signal<string | null>(null);
const chartSpan = signal(5);

function Row(props: { label: string; desc?: string; children?: any }) {
  return (
    <View class="flex-row items-center justify-between gap-4 rounded-xl bg-white px-4 py-3">
      <View class="min-w-0 flex-1">
        <Text class="text-[13px] text-[#1B1E28]">{props.label}</Text>
        {props.desc ? <Text class="text-[12px] text-[#6B7280]">{props.desc}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

function Toggle(props: { label: string; desc?: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <Row label={props.label} desc={props.desc}>
      <Switch {...SWITCH} accessibilityLabel={props.label} checked={props.checked} disabled={props.disabled} onChange={(event) => props.onChange(event.checked)} />
    </Row>
  );
}

function Choice(props: { label: string; desc?: string; value: string; items: { value: string; title: string }[]; onChange: (value: string) => void }) {
  return (
    <Row label={props.label} desc={props.desc}>
      <View class="max-w-[280px] flex-row flex-wrap justify-end gap-1">
        {props.items.map((item) => (
          <Button class={`rounded-lg px-2 py-1 ${props.value === item.value ? "bg-[#1B1E28]" : "bg-[#F4F5F7]"}`} onPress={() => props.onChange(item.value)}>
            <Text class={`text-[12px] ${props.value === item.value ? "text-white" : "text-[#1B1E28]"}`}>{item.title}</Text>
          </Button>
        ))}
      </View>
    </Row>
  );
}

function Section(props: { title: string; children?: any }) {
  return (
    <View class="gap-2">
      <Text class="text-[20px] font-semibold text-[#1B1E28]">{props.title}</Text>
      {props.children}
    </View>
  );
}

function matches(query: string, ...parts: string[]) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return parts.some((part) => part.toLowerCase().includes(q));
}

async function loadExtras() {
  received.set(await call<any>("received_files_usage").catch(() => null));
  const rows = await call<any[]>("cache_usage", { device: null }).catch(() => []);
  const self = rows.find((row) => row.device === selfId());
  cacheBytes.set(self?.usage?.total_bytes ?? null);
  autoUnlock.set(await call<any>("auto_unlock_status").catch(() => null));
  micPlugin.set(await call<any>("microphone_plugin_status").catch(() => null));
  quality.set(await call<any>("connection_quality").catch(() => null));
  audioQuality.set(await call<any>("audio_quality").catch(() => null));
  logDraft.set(String(prefs()?.log_max_mb ?? 1024));
  customMap.set(readMap(transform(), keymapTarget()));
}

export function SettingsPage(props: { query: string; onAbout: () => void; onBlocklist: () => void; onOnboarding: () => void }) {
  language();
  const q = props.query;
  const local = prefs() ?? {};
  const keys = input() ?? {};
  const clip = clipboard() ?? {};
  const sound = audio() ?? {};
  const contacts = keys.contacts_injection_available === true;
  const arrangement = profiles()?.devices?.find((item: any) => item.device === selfId());
  const outputs = sound.devices?.find((item: any) => true)?.outputs ?? sound.outputs ?? [];
  const micInputs = sound.microphone_inputs ?? [];
  const hotkeys = keys.hotkeys ?? [];

  const shortcutRows = [
    ["open_window", "打开 Oink 窗口", "打开或切换到本机的 Oink 窗口"],
    ["keyboard_release", "解除本机键盘和鼠标禁用", "键盘或鼠标被禁用时，按住此组合键 1 秒即可恢复"],
    ["lock_remote_windows", "锁定远程 Windows 计算机", "按下此快捷键，锁定指针所在 Windows 计算机，Win+L 保持锁定自身"],
    ["return_pointer_home", "召回指针到本机", "把指针从其他设备拉回本机屏幕中央"],
    ["lock_focus", "锁定/解锁指针到当前设备", "把指针锁定在当前设备；再按一次解除"],
    ["lock_escape", "指针锁定逃脱键", "按住此键可临时将指针移出锁定的屏幕"],
    ["toggle_microphone_mute", "静音共享麦克风", "切换设备组共享麦克风的静音状态"],
    ["move_pointer_next", "切换指针位置", "把指针移动到在线列表中的下一台设备"],
    ["toggle_sharing", "暂停本机共享", "暂停 / 恢复本机的共享"],
    ["pause_all", "暂停设备组共享", "暂停设备组的共享"],
    ["toggle_game_mode", "切换游戏模式", "切换指针所在设备游戏模式开关"],
  ] as const;

  return (
    <View class="gap-6 p-6" onLayout={() => { void loadExtras(); }}>
      <Section title={tr("通用")}>
        {matches(q, "开机自动启动") ? <Toggle label={tr("开机自动启动")} desc={tr("登录系统后自动打开 Oink，在后台保持连接")} checked={launch()?.state === "enabled" || launch()?.state === "requires_approval"} disabled={!launch() || launch()?.state === "unavailable"} onChange={(value) => { void call("set_launch_at_login", { enabled: value }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "在系统托盘展示") ? <Toggle label={tr("在系统托盘展示")} desc={tr("关掉窗口后，也能从任务栏右侧的托盘图标打开菜单和界面")} checked={local.show_status_icon !== false} onChange={(value) => { void savePrefs({ show_status_icon: value }).catch(fail); }} /> : null}
        {matches(q, "通知级别") ? <Choice label={tr("通知级别")} desc={tr("选择本机显示的通知详细程度")} value={local.notification_level ?? "default"} items={[{ value: "disabled", title: tr("notifications|禁用") }, { value: "minimal", title: tr("notifications|精简") }, { value: "default", title: tr("notifications|默认") }, { value: "verbose", title: tr("notifications|详细") }]} onChange={(value) => { void savePrefs({ notification_level: value }).catch(fail); }} /> : null}
        {matches(q, "其他设备活动时，保持屏幕常亮") ? <Toggle label={tr("其他设备活动时，保持屏幕常亮")} desc={tr("在其他设备上操作时，本机不会因为闲置而熄屏、锁屏")} checked={!!keys.wake_displays_on_input} onChange={(value) => { void saveInput({ wake_displays_on_input: value }).catch(fail); }} /> : null}
        {matches(q, "自动解锁本机") ? (
          <Row label={tr("自动解锁本机")} desc={tr("本机锁定时，从其它设备移入指针，或其它设备开启“同步解锁其它设备”后被解锁时，自动解锁本机。需要输入登录密码，密码加密储存在本地。")}>
            <View class="flex-row items-center gap-2">
              {autoUnlock()?.enabled ? <Button class="rounded-lg px-2 py-1" onPress={() => { void call("disable_auto_unlock").then(() => loadExtras()).catch(fail); }}><Text>{tr("关闭")}</Text></Button> : null}
              <Input class="w-[140px] rounded-lg bg-[#F4F5F7] px-2 py-1" placeholder={tr("登录密码")} value={unlockPassword()} onChange={(event) => unlockPassword.set(event.value)} />
              <Button class="rounded-lg bg-[#1B1E28] px-2 py-1" onPress={() => {
                void call("save_auto_unlock", { password: unlockPassword() }).then(() => { unlockPassword.set(""); unlockError.set(""); return loadExtras(); }).catch((error) => unlockError.set(String(error)));
              }}><Text class="text-white">{autoUnlock()?.enabled ? tr("修改密码") : tr("启用")}</Text></Button>
            </View>
          </Row>
        ) : null}
        {unlockError() ? <Text class="text-[12px] text-[#B45309]">{unlockError()}</Text> : null}
        {matches(q, "同步解锁其它设备") ? <Toggle label={tr("同步解锁其它设备")} desc={tr("本机解锁后，同时解锁已开启“自动解锁本机”的其它设备。")} checked={!!keys.sync_unlock_others} onChange={(value) => { void saveInput({ sync_unlock_others: value }).catch(fail); }} /> : null}
        {matches(q, "退出前确认") ? <Toggle label={tr("退出前确认")} desc={tr("从主界面退出 Oink 时二次确认")} checked={local.confirm_quit !== false} onChange={(value) => { void savePrefs({ confirm_quit: value }).catch(fail); }} /> : null}
        {matches(q, "长按 Esc 5 秒暂停设备组共享") ? <Toggle label={tr("长按 Esc 5 秒暂停设备组共享")} desc={tr("Oink 故障或找不到指针时，强制暂停共享")} checked={(keys.emergency_hold_ms ?? 0) > 0} onChange={(value) => { void saveInput({ emergency_hold_ms: value ? 5000 : 0 }).catch(fail); }} /> : null}
        {matches(q, "屏蔽名单") ? <Row label={tr("屏蔽名单")} desc={tr("名单里的设备发来的配对请求会被自动拒绝，也不会出现在附近设备里")}><Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={props.onBlocklist}><Text>{tr("管理")}</Text></Button></Row> : null}
        {matches(q, "当前版本") ? (
          <Row label={tr("当前版本")} desc={`v${version() || "0.4.0"}`}>
            <Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={() => { void call("update", { command: { type: "check" } }).then(() => refresh()).catch(fail); }}><Text>{tr("检查更新")}</Text></Button>
          </Row>
        ) : null}
        {matches(q, "自动检查更新") && update() && update()?.phase !== "disabled" ? <Toggle label={tr("自动检查更新")} desc={tr("在后台定时检查新版本并提示升级")} checked={!!update()?.checks_enabled} disabled={!update()?.can_change_policy} onChange={(value) => { void call("update", { command: { type: "set_preferences", preferences: { checks_enabled: value, update_channel: update()?.channel ?? "stable" } } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "更新频道") && update() && update()?.phase !== "disabled" ? <Choice label={tr("更新频道")} desc={tr("测试版会更早收到新版本，可能不够稳定")} value={update()?.channel ?? "stable"} items={[{ value: "stable", title: tr("正式版") }, { value: "beta", title: tr("测试版") }]} onChange={(value) => { void call("update", { command: { type: "set_preferences", preferences: { checks_enabled: !!update()?.checks_enabled, update_channel: value } } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "关于 Oink") ? <Row label={tr("关于 Oink")} desc={tr("版本、项目主页、开源软件引用")}><Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={props.onAbout}><Text>{tr("查看")}</Text></Button></Row> : null}
      </Section>

      <Section title={tr("外观")}>
        {matches(q, "隐藏赞助按钮") ? <Toggle label={tr("隐藏赞助按钮")} desc={tr("隐藏标题栏的赞助按钮")} checked={false} onChange={() => {}} /> : null}
        {matches(q, "语言") ? <Choice label={tr("语言")} desc={tr("界面使用的语言")} value={local.ui_language ?? "auto"} items={[{ value: "auto", title: tr("自动") }, ...LANGUAGES.map((item) => ({ value: item.id, title: item.autonym }))]} onChange={(value) => { void savePrefs({ ui_language: value }).catch(fail); }} /> : null}
        {matches(q, "主题色") ? (
          <Row label={tr("主题色")} desc={tr("按钮、选中状态等处的强调色")}>
            <View class="flex-row gap-2">
              {[["#FF6B8E", "粉"], ["#FF7A2F", "橙"], ["#FFBE3B", "琥珀"], ["#2E7BFF", "蓝"], ["#C77DFF", "紫"]].map(([color, name]) => (
                <Button class="h-6 w-6 rounded-full" style={{ backgroundColor: color }} accessibilityLabel={tr(name)} onPress={() => { void savePrefs({ theme_accent: { light: color, dark: color } }).catch(fail); }} />
              ))}
            </View>
          </Row>
        ) : null}
        {matches(q, "模式") ? <Choice label={tr("模式")} desc={tr("浅色或深色外观")} value={local.theme_mode ?? "system"} items={[{ value: "system", title: tr("跟随系统") }, { value: "light", title: tr("浅色") }, { value: "dark", title: tr("深色") }]} onChange={(value) => { void savePrefs({ theme_mode: value }).catch(fail); }} /> : null}
        {matches(q, "减少动画效果") ? <Choice label={tr("减少动画效果")} desc={tr("减少界面里的移动、缩放动画")} value="auto" items={[{ value: "auto", title: tr("跟随系统") }, { value: "reduced", title: tr("开启") }, { value: "full", title: tr("state|关闭") }]} onChange={() => {}} /> : null}
      </Section>

      <Section title={tr("布局")}>
        {matches(q, "保存的布局") ? (
          <View class="gap-2 rounded-xl bg-white px-4 py-3">
            <Text class="text-[13px] text-[#1B1E28]">{tr("保存的布局")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("调整排列会自动保存到当前布局；切换布局会恢复它保存的排列")}</Text>
            {(profiles()?.profiles ?? []).map((profile: any) => (
              <View class="flex-row items-center justify-between">
                <Text class="text-[13px]">{profile.name}{profiles()?.active_profile_id === profile.id ? ` · ${tr("当前")}` : ""}</Text>
                <View class="flex-row gap-2">
                  <Button onPress={() => { void call("load_layout_profile", { request_id: `nsh-${Date.now()}`, profile_id: profile.id }).then(() => refresh()).catch(fail); }}><Text>{tr("切换")}</Text></Button>
                  <Button onPress={() => { void call("delete_layout_profile", { request_id: `nsh-${Date.now()}`, profile_id: profile.id, expected_catalog_token: profiles()?.catalog_token }).then(() => refresh()).catch(fail); }}><Text>{tr("删除")}</Text></Button>
                </View>
              </View>
            ))}
            <Button class="self-start rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={() => { void call("create_layout_profile", { request_id: `nsh-${Date.now()}`, expected_token: profiles()?.token, name: tr("新布局") }).then(() => refresh()).catch(fail); }}><Text>{tr("新建布局")}</Text></Button>
          </View>
        ) : null}
        {arrangement?.availability !== "unsupported" && matches(q, "允许修改本机系统屏幕排列") ? <Toggle label={tr("允许修改本机系统屏幕排列")} desc={tr("本机有多个屏幕时，在布局页进行的调整同步到系统屏幕排列")} checked={arrangement?.sync_system_arrangement ?? true} disabled={profiles()?.readiness !== "ready"} onChange={(value) => { void call("set_sync_system_arrangement", { request_id: `nsh-${Date.now()}`, device: selfId(), expected_preference_token: arrangement?.preference_token, enabled: value }).then(() => refresh()).catch(fail); }} /> : null}
        {arrangement?.availability !== "unsupported" && matches(q, "在系统中禁用隐藏的屏幕") ? <Toggle label={tr("在系统中禁用隐藏的屏幕")} desc={tr("隐藏屏幕会同时在系统设置中禁用它，每台设备最后一块屏幕不会被禁用")} checked={!!arrangement?.disable_hidden_displays} disabled={!arrangement?.sync_system_arrangement} onChange={(value) => { void call("set_disable_hidden_displays", { request_id: `nsh-${Date.now()}`, device: selfId(), expected_preference_token: arrangement?.preference_token, enabled: value }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "被控时指针速度增益") ? (
          <Row label={tr("被控时指针速度增益")} desc={tr("其他设备控制本机时，指针移动速度的倍率")}>
            <View class="w-[180px] flex-row items-center gap-2">
              <Slider class="flex-1" min={0.1} max={5} step={0.05} value={keys.device_gain ?? 1} trackClass="h-6 justify-center" onChangeEnd={(event) => { const value = Array.isArray(event.value) ? event.value[0] : event.value; void saveInput({ device_gain: value }).catch(fail); }} />
              <Text class="text-[12px]">{Number(keys.device_gain ?? 1).toFixed(2)}x</Text>
            </View>
          </Row>
        ) : null}
        {matches(q, "每屏远程指针速度") ? (
          <View class="gap-2 rounded-xl bg-white px-4 py-3">
            <Text class="text-[13px]">{tr("每屏远程指针速度")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("仅在其他设备控制这块屏幕时生效，与上方增益相乘；1 倍保持当前速度，不影响本机鼠标或触摸板")}</Text>
            {screens().filter((screen) => screen.key.device === selfId()).map((screen) => (
              <View class="flex-row items-center gap-2">
                <Text class="w-[120px] text-[12px]">{screen.display?.name}</Text>
                <Slider class="flex-1" min={0.1} max={5} step={0.05} value={screen.remote_gain ?? 1} onChangeEnd={(event) => { const value = Array.isArray(event.value) ? event.value[0] : event.value; void call("set_screen_remote_gain", { screen: screen.key, gain: value }).then(() => refresh()).catch(fail); }} />
              </View>
            ))}
          </View>
        ) : null}
      </Section>

      <Section title={tr("键鼠")}>
        {matches(q, "按键映射") ? (
          <View class="gap-2 rounded-xl bg-white px-4 py-3">
            <Text class="text-[13px]">{tr("按键映射")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("用本机键盘控制其它设备时，修饰键怎么对应")}</Text>
            <View class="flex-row gap-2">
              {(["macos", "windows", "android"] as KeyTarget[]).map((target) => (
                <Button class={`rounded-lg px-2 py-1 ${keymapTarget() === target ? "bg-[#1B1E28]" : "bg-[#F4F5F7]"}`} onPress={() => { keymapTarget.set(target); customMap.set(readMap(transform(), target)); }}>
                  <Text class={keymapTarget() === target ? "text-white" : "text-[#1B1E28]"}>{target === "macos" ? "macOS" : target === "windows" ? "Windows" : "Android"}</Text>
                </Button>
              ))}
            </View>
            <View class="flex-row gap-2">
              {(["mac", "win", "android", "custom"] as KeyPreset[]).map((preset) => (
                <Button class={`rounded-lg px-2 py-1 ${readPreset(transform(), keymapTarget()) === preset ? "bg-[#1B1E28]" : "bg-[#F4F5F7]"}`} onPress={() => {
                  const current = transform();
                  if (!current) return;
                  void call("set_input_transform", { device: selfId(), settings: writePreset(current, keymapTarget(), preset, customMap()) }).then(() => refresh()).catch(fail);
                }}>
                  <Text class={readPreset(transform(), keymapTarget()) === preset ? "text-white" : "text-[#1B1E28]"}>{preset === "mac" ? tr("macOS 手感") : preset === "win" ? tr("Windows 手感") : preset === "android" ? tr("Android 手感") : tr("自定义")}</Text>
                </Button>
              ))}
            </View>
            {(["ctrl", "win", "alt", "shift", "caps"] as const).map((source) => (
              <View class="flex-row items-center justify-between">
                <Text class="text-[12px]">{source}</Text>
                <Select class="min-w-[120px]" value={customMap()[source] ?? source} trigger={<Text class="text-[12px]">{customMap()[source] ?? source}</Text>} items={(keymapTarget() === "macos" ? ["control", "option", "command", "shift", "caps", "none"] : ["ctrl", "win", "alt", "shift", "caps", "none"]).map((item) => ({ value: item, title: item }))} onChange={(event) => {
                  if (!event.value) return;
                  const next = { ...customMap(), [source]: event.value };
                  customMap.set(next);
                  const current = transform();
                  if (!current) return;
                  void call("set_input_transform", { device: selfId(), settings: writePreset(current, keymapTarget(), "custom", next) }).then(() => refresh()).catch(fail);
                }} />
              </View>
            ))}
          </View>
        ) : null}
        {matches(q, "指针离开时接管前台") ? <Toggle label={tr("指针离开时接管前台")} desc={tr("指针离开本机时，接管前台应用，避免本机运行读取物理按键的应用时，按键同时在两边生效。若部分应用在指针离开后行为异常，可关闭此开关。")} checked={!!keys.take_foreground_on_leave} onChange={(value) => { void saveInput({ take_foreground_on_leave: value }).catch(fail); }} /> : null}
        {matches(q, "转发程序注入的输入") ? <Toggle label={tr("转发程序注入的输入")} desc={tr("关闭时，用本机控制其它设备时，本机其它程序注入的输入不转发至被控设备")} checked={keys.forward_injected_input !== false} onChange={(value) => { void saveInput({ forward_injected_input: value }).catch(fail); }} /> : null}
        {matches(q, "Quicker 兼容模式") ? <Toggle label={tr("Quicker 兼容模式")} desc={tr("使本机被控制时 Quicker 能正常使用")} checked={!!keys.quicker_compat} onChange={(value) => { void saveInput({ quicker_compat: value }).catch(fail); }} /> : null}
        {matches(q, "指针事件频率上限") ? <Choice label={tr("指针事件频率上限")} desc={tr("限制发给其他设备的指针移动事件频率，降低网络和 CPU 占用")} value={keys.event_frequency === "unlimited" ? "none" : String(keys.event_frequency ?? "hz125").replace("hz", "")} items={[{ value: "125", title: "125 Hz" }, { value: "250", title: "250 Hz" }, { value: "500", title: "500 Hz" }, { value: "none", title: tr("不限制") }]} onChange={(value) => { void saveInput({ event_frequency: value === "none" ? "unlimited" : `hz${value}` }).catch(fail); }} /> : null}
        {matches(q, "鼠标滚轮反转") ? <Toggle label={tr("鼠标滚轮反转")} desc={tr("在使用本机鼠标时，反转滚轮滚动方向")} checked={!!transform()?.windows?.reverse_wheel} onChange={(value) => { const current = transform(); if (!current) return; void call("set_input_transform", { device: selfId(), settings: writeWheel(current, value) }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "按行转发滚轮事件") ? <Toggle label={tr("按行转发滚轮事件")} desc={tr("开启时，被控机一次滚动的行数与本机一致；关闭时，受被控机自身滚动设置影响。如部分应用滚动出现异常，请关闭此开关。")} checked={keys.forward_wheel_by_lines !== false} onChange={(value) => { void saveInput({ forward_wheel_by_lines: value }).catch(fail); }} /> : null}
        {matches(q, "注入原生触摸板事件") ? <Toggle label={tr("注入原生触摸板事件")} desc={contacts ? tr("关闭后，手势改用快捷键映射，双指滚动改用鼠标滚轮") : `${tr("关闭后，手势改用快捷键映射，双指滚动改用鼠标滚轮")} · ${tr("原生触摸板注入暂不可用")}`} checked={!!keys.touchpad_injection_enabled || !!keys.accept_contacts} disabled={!contacts} onChange={(value) => { void saveInput({ accept_contacts: value }).catch(fail); }} /> : null}
        {matches(q, "注入原生多指手势") ? <Toggle label={tr("注入原生多指手势")} desc={tr("关闭后，缩放和多指手势改用快捷键映射；不影响双指滚动")} checked={!!keys.native_multifinger} disabled={!contacts || !keys.accept_contacts} onChange={(value) => { void saveInput({ native_multifinger: value }).catch(fail); }} /> : null}
        {matches(q, "模拟 Mac 触摸板滚动") ? <Toggle label={tr("模拟 Mac 触摸板滚动")} desc={tr("被 Mac 的触摸板操控时，还原其双指滚动手感")} checked={!!keys.mac_scroll_feel} disabled={!contacts || !keys.accept_contacts} onChange={(value) => { void saveInput({ mac_scroll_feel: value }).catch(fail); }} /> : null}
        {matches(q, "快速画圈显示指针尾迹") ? <Toggle label={tr("快速画圈显示指针尾迹")} desc={tr("找不到指针时，快速画圈晃动鼠标，指针会拖出尾迹")} checked={!!keys.cursor_trail} onChange={(value) => { void saveInput({ cursor_trail: value }).catch(fail); }} /> : null}
      </Section>

      <Section title={tr("剪贴板")}>
        {matches(q, "接收其它设备复制的内容") ? <Toggle label={tr("接收其它设备复制的内容")} desc={tr("在其它设备上复制的内容，可以在本机粘贴")} checked={clip.receive !== false} onChange={(value) => { void call("set_clipboard_settings", { settings: { receive: value } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "同步复制的内容给其它设备") ? <Toggle label={tr("同步复制的内容给其它设备")} desc={tr("本机复制的内容，可以在其它设备上粘贴")} checked={clip.send !== false} onChange={(value) => { void call("set_clipboard_settings", { settings: { send: value } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "剪贴板内容去重") ? <Toggle label={tr("剪贴板内容去重")} desc={tr("连续复制相同内容时，只会同步一次，可避免与其它同步工具产生冲突")} checked={clip.dedupe !== false} onChange={(value) => { void call("set_clipboard_settings", { settings: { dedupe: value } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "收到的文件") ? <Row label={tr("收到的文件")} desc={received() ? `${received()?.materialized_bytes ?? 0} B` : "—"}><Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={() => { void call("open_received_files").catch(fail); }}><Text>{tr("管理")}</Text></Button></Row> : null}
        {matches(q, "自动清理收到的文件") ? <Choice label={tr("自动清理收到的文件")} desc={tr("释放磁盘空间。仍在原设备上的文件可以再次下载，其他文件会被删除")} value={received()?.cleanup ?? "never"} items={[{ value: "days7", title: tr("收到 7 天后") }, { value: "days30", title: tr("收到 30 天后") }, { value: "never", title: tr("从不") }]} onChange={(value) => { void call("set_received_files_cleanup", { cleanup: value }).then(() => loadExtras()).catch(fail); }} /> : null}
        {matches(q, "缓存文件") ? <Row label={tr("缓存文件")} desc={cacheBytes() === null ? "—" : cacheBytes() === 0 ? tr("没有缓存") : `${cacheBytes()} B`}><Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={() => { void call("clear_cache", { device: null }).then(() => loadExtras()).catch(fail); }}><Text>{tr("清空缓存")}</Text></Button></Row> : null}
      </Section>

      <Section title={tr("音频")}>
        {matches(q, "音频质量") ? <Choice label={tr("音频质量")} desc={tr("决定转发音频到其它设备时使用的编码参数，更高质量可能引入更大延迟或带宽需求")} value={sound.quality ?? sound.settings?.quality ?? "quality"} items={[{ value: "smooth", title: tr("流畅") }, { value: "quality", title: tr("质量") }, { value: "lossless", title: tr("无损") }]} onChange={(value) => { void call("set_audio_settings", { settings: { quality: value } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "音频输出设备") ? <Choice label={tr("音频输出设备")} desc={tr("音频转发到本机时，用哪个设备播放")} value={sound.receive_output ?? sound.settings?.receive_output ?? "default"} items={[{ value: "default", title: tr("默认输出设备") }, ...outputs.map((item: any) => ({ value: item.id, title: item.name }))]} onChange={(value) => { void call("set_audio_settings", { settings: { receive_output: value === "default" ? null : value } }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "转发同时保持本机播放") ? <Toggle label={tr("转发同时保持本机播放")} desc={tr("音频发送到其他设备时，本机扬声器/耳机保持播放")} checked={!!(sound.keep_local_playback ?? sound.settings?.keep_local_playback)} onChange={(value) => { void call("set_audio_settings", { settings: { keep_local_playback: value } }).catch(fail); }} /> : null}
        {matches(q, "回声消除") ? <Toggle label={tr("回声消除")} desc={tr("消除麦克风录制的本机播放的音频")} checked={(sound.echo_cancellation ?? sound.settings?.echo_cancellation) !== false} onChange={(value) => { void call("set_audio_settings", { settings: { echo_cancellation: value } }).catch(fail); }} /> : null}
        {matches(q, "虚拟麦克风") ? (
          <Row label={tr("虚拟麦克风")} desc={tr("安装后，在应用中选择 {0}，即可使用其他设备共享的麦克风", "CABLE Output")}>
            <Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={() => { void call("microphone_plugin_action", { action: micPlugin()?.installed ? "uninstall" : "install" }).then(() => loadExtras()).catch(fail); }}>
              <Text>{micPlugin()?.installed ? tr("卸载") : tr("安装")}</Text>
            </Button>
          </Row>
        ) : null}
        {matches(q, "共享的麦克风") ? <Choice label={tr("共享的麦克风")} desc={tr("选择本机共享到其他设备的麦克风")} value={sound.microphone_input ?? "default"} items={[{ value: "default", title: tr("跟随系统默认") }, ...micInputs.map((item: any) => ({ value: item.id, title: item.name }))]} onChange={(value) => { void call("set_microphone_input", { input: value === "default" ? null : value }).then(() => refresh()).catch(fail); }} /> : null}
      </Section>

      <Section title={tr("快捷键")}>
        {shortcutRows.filter((row) => matches(q, row[1], row[2])).map((row) => {
          const hotkey = hotkeys.find((item: any) => item.action === row[0]);
          const readOnly = row[0] === "keyboard_release";
          const keysText = readOnly ? (keys.keyboard_release_keys ?? []).join("+") : (hotkey?.keys ?? []).join("+");
          return (
            <Row label={tr(row[1])} desc={tr(row[2])}>
              <View class="flex-row items-center gap-2">
                <View class="rounded-lg bg-[#F4F5F7] px-2 py-1" focusable onKeyDown={(event) => {
                  if (recording() !== row[0] || readOnly) return;
                  const parts = [event.modifiers?.control ? "Ctrl" : "", event.modifiers?.alt ? "Alt" : "", event.modifiers?.shift ? "Shift" : "", event.modifiers?.platform ? "Meta" : "", event.key.length === 1 ? event.key.toUpperCase() : event.key].filter(Boolean);
                  const next = hotkeys.map((item: any) => item.action === row[0] ? { ...item, keys: parts } : item);
                  recording.set(null);
                  void saveInput({ hotkeys: next }).catch(fail);
                }}>
                  <Button onPress={() => recording.set(row[0])}><Text class="text-[12px]">{recording() === row[0] ? tr("按下快捷键") : keysText || tr("未设置")}</Text></Button>
                </View>
                <Switch {...SWITCH} disabled={readOnly} checked={readOnly ? true : !!hotkey?.enabled} onChange={(event) => {
                  const next = hotkeys.map((item: any) => item.action === row[0] ? { ...item, enabled: event.checked } : item);
                  void saveInput({ hotkeys: next }).catch(fail);
                }} />
              </View>
            </Row>
          );
        })}
      </Section>

      <Section title={tr("工具")}>
        {matches(q, "在右键菜单添加") ? <Toggle label={tr("在右键菜单添加“粘贴为文件”")} desc={tr("复制图片、文本时，可在资源管理器中粘贴为文件")} checked={local.paste_as_file !== false} onChange={(value) => { void savePrefs({ paste_as_file: value }).catch(fail); }} /> : null}
      </Section>

      <Section title={tr("诊断")}>
        {matches(q, "重新显示欢迎流程") ? <Row label={tr("重新显示欢迎流程")}><Button class="rounded-lg bg-[#F4F5F7] px-3 py-1" onPress={props.onOnboarding}><Text>{tr("显示")}</Text></Button></Row> : null}
        {matches(q, "日志级别") ? <Choice label={tr("日志级别")} desc={tr("越详细，记下的信息越多，占用空间也越大")} value={local.log_level ?? "info"} items={[{ value: "error", title: tr("错误") }, { value: "warn", title: tr("警告") }, { value: "info", title: tr("信息") }, { value: "debug", title: tr("调试") }, { value: "trace", title: tr("跟踪") }]} onChange={(value) => { void savePrefs({ log_level: value }).catch(fail); }} /> : null}
        {matches(q, "日志总大小上限") ? <Row label={tr("日志总大小上限")} desc={tr("超过后自动删除最旧的日志")}><Input class="w-[100px] rounded-lg bg-[#F4F5F7] px-2 py-1" value={logDraft() || String(local.log_max_mb ?? 1024)} onChange={(event) => logDraft.set(event.value.replace(/\D/g, ""))} onBlur={() => { if (/^\d+$/.test(logDraft()) && Number(logDraft()) >= 1) void savePrefs({ log_max_mb: Number(logDraft()) }).catch(fail); }} /></Row> : null}
        {matches(q, "记录诊断信息") ? <Toggle label={tr("记录诊断信息")} desc={tr("在本机记录连接、输入延迟等诊断数据；本地保存，不自动上传")} checked={true} onChange={(value) => { void call("set_diagnostics_enabled", { enabled: value }).catch(fail); }} /> : null}
        {matches(q, "保存诊断包") ? (
          <Row label={tr("保存诊断包")} desc={tr("把日志和诊断信息打成一个包，反馈问题时附上")}>
            <View class="flex-row gap-2">
              <Button onPress={() => { void OinkOpen(); }}><Text>{tr("打开")}</Text></Button>
              <Button onPress={() => { void call("export_diagnostics", { last_minutes: 30 }).catch(fail); }}><Text>{tr("最近 30 分钟")}</Text></Button>
              <Button onPress={() => { void call("export_diagnostics", { last_minutes: 120 }).catch(fail); }}><Text>{tr("最近 2 小时")}</Text></Button>
              <Button onPress={() => { void call("export_diagnostics", { last_minutes: null }).catch(fail); }}><Text>{tr("全部")}</Text></Button>
            </View>
          </Row>
        ) : null}
        {matches(q, "上报崩溃记录和性能数据") ? <Toggle label={tr("上报崩溃记录和性能数据")} desc={tr("发生崩溃或卡顿时发送技术信息，帮助改进 Oink；不包含屏幕内容、输入的文字和文件")} checked={report()?.consent?.choice === "granted"} onChange={(value) => { void call("set_report_consent", { expected_generation: report()?.consent?.generation ?? 0, choice: value ? "granted" : "denied", policy_version: report()?.consent?.policy_version ?? 1 }).then(() => refresh()).catch(fail); }} /> : null}
        {matches(q, "连接质量") ? (
          <View class="gap-1 rounded-xl bg-white px-4 py-3">
            <Text class="text-[13px]">{tr("连接质量")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("最近 5 分钟每台在线设备的延迟")}</Text>
            {(quality()?.peers ?? []).map((peer: any) => <Text class="text-[12px]">{peer.name} · {peer.current_ms ?? "—"} ms · p50 {peer.p50_ms ?? "—"}</Text>)}
            {!(quality()?.peers ?? []).length ? <Text class="text-[12px] text-[#6B7280]">{tr("暂无数据")}</Text> : null}
          </View>
        ) : null}
        {matches(q, "音频质量") ? (
          <View class="gap-1 rounded-xl bg-white px-4 py-3">
            <Text class="text-[13px]">{tr("音频质量")}</Text>
            <Text class="text-[12px] text-[#6B7280]">{tr("最近 5 分钟各来源的缓冲、播放断续、补音和迟到包")}</Text>
            <Text class="text-[12px]">{JSON.stringify(audioQuality() ?? {}).slice(0, 240)}</Text>
          </View>
        ) : null}
      </Section>
    </View>
  );
}

function OinkOpen() {
  return call("diagnostics_folder").catch(() => undefined);
}
