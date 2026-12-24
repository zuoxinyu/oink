import { expect, open, test } from "nsh/test";

function makeMockOink() {
  const uiPrefs: Record<string, any> = {
    ui_language: "zh-Hans",
    notification_level: "default",
    theme_mode: "light",
    theme_accent: { light: "#FF6B8E", dark: "#FF6B8E" },
    show_status_icon: true,
    confirm_quit: true,
    paste_as_file: true,
    log_level: "info",
    log_max_mb: 1024,
  };
  const inputSettings: Record<string, any> = {
    keyboard_release_keys: [],
    event_frequency: "hz250",
    accept_contacts: true,
    touchpad_injection_enabled: true,
    native_multifinger: true,
    mac_scroll_feel: true,
    forward_injected_input: true,
    take_foreground_on_leave: false,
    quicker_compat: false,
    forward_wheel_by_lines: true,
    sync_unlock_others: false,
    contacts_injection_available: true,
    emergency_hold_ms: 0,
    wake_displays_on_input: false,
    cursor_trail: false,
    device_gain: 1,
    hotkeys: [],
  };
  const clipSettings: Record<string, any> = { receive: true, send: true, dedupe: true };
  const audioSettings: Record<string, any> = {
    quality: "quality",
    receive_output: null,
    keep_local_playback: false,
    echo_cancellation: true,
    outputs: [],
    microphone_inputs: [],
  };

  return {
    uiPrefs,
    inputSettings,
    clipSettings,
    audioSettings,
    modules: {
      "oink-native": {
        "Oink.start": async () => JSON.stringify({ version: "0.5.0", build: "500003" }),
        "Oink.takeEvents": "[]",
        "Oink.setLiveViews": async () => undefined,
        "Oink.openUrl": async () => undefined,
        "Oink.attribution": async () => "",
        "Oink.call": async (requestJson: string) => {
          const req = requestJson ? JSON.parse(requestJson) : {};
          const method = req.method as string;
          const args = (req.params ?? {}) as Record<string, any>;
          const reply = (value: unknown) => JSON.stringify(value);
          switch (method) {
            case "device_cards":
              return reply({ cards: [], stream: "1", revision: "1" });
            case "overview":
              return reply({ this_device: { id: "self", app_version: "0.5.0" }, onboarding_done: true, alerts: [] });
            case "layout":
              return reply({ screens: [] });
            case "ui_preferences":
              return reply({ ...uiPrefs });
            case "set_ui_preferences":
              Object.assign(uiPrefs, args.settings ?? {});
              return reply({ ...uiPrefs });
            case "input_settings":
              return reply({ ...inputSettings });
            case "set_input_settings":
              Object.assign(inputSettings, args.settings ?? {});
              if ("accept_contacts" in (args.settings ?? {})) {
                inputSettings.touchpad_injection_enabled = args.settings.accept_contacts;
              }
              return reply(null);
            case "clipboard_settings":
              return reply({ ...clipSettings });
            case "set_clipboard_settings":
              Object.assign(clipSettings, args.settings ?? {});
              return reply(null);
            case "audio_status":
              return reply({ ...audioSettings });
            case "set_audio_settings":
              Object.assign(audioSettings, args.settings ?? {});
              return reply(null);
            case "launch_at_login_status":
              return reply({ state: "disabled" });
            case "report_status":
              return reply({ consent: { choice: "denied", generation: 1, policy_version: 1 } });
            case "diagnostics_status":
              return reply({ configured_enabled: true });
            case "query_update_status":
              return reply({ phase: "disabled" });
            case "layout_profiles":
              return reply({ profiles: [], devices: [] });
            case "group":
              return reply({ members: [] });
            case "nearby":
              return reply({ rows: [] });
            case "pairings":
              return reply({ requests: [], sessions: [] });
            case "blocked_devices":
              return reply({ devices: [] });
            case "permissions":
              return reply([]);
            case "wallpapers":
              return reply([]);
            case "network_info":
              return reply({ addresses: ["127.0.0.1"], port: 47470 });
            case "received_files_usage":
              return reply({ materialized_bytes: 0, cleanup: "never" });
            case "cache_usage":
              return reply([]);
            case "auto_unlock_status":
              return reply({ enabled: false });
            case "microphone_plugin_status":
              return reply({ installed: false });
            case "connection_quality":
              return reply({ peers: [], sampled_at_ms: Date.now() });
            case "audio_quality":
              return reply({ sources: [], sampled_at_ms: Date.now() });
            default:
              return reply(null);
          }
        },
      },
    },
  };
}

test("settings toggles, accent color, color mode, and close button all respond live", async () => {
  const mock = makeMockOink();
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    modules: mock.modules,
  });

  await app.waitFor("label:设置", { timeout: 5000 });
  await app.press("label:设置");
  await app.waitFor("label:隐藏赞助按钮", { timeout: 5000 });

  // 1. Hide sponsor toggle: hides titlebar button AND syncs switch checked state
  expect(app.shows("label:赞助")).toBe(true);
  expect(app.accessibility("label:隐藏赞助按钮")?.checked).toBe("false");
  await app.press("label:隐藏赞助按钮");
  expect(app.shows("label:赞助")).toBe(false);
  expect(app.accessibility("label:隐藏赞助按钮")?.checked).toBe("true");
  await app.press("label:隐藏赞助按钮");
  expect(app.shows("label:赞助")).toBe(true);
  expect(app.accessibility("label:隐藏赞助按钮")?.checked).toBe("false");

  // 2. Backend-backed toggles update state and can toggle back
  expect(app.accessibility("label:退出前确认")?.checked).toBe("true");
  await app.press("label:退出前确认");
  expect(mock.uiPrefs.confirm_quit).toBe(false);
  expect(app.accessibility("label:退出前确认")?.checked).toBe("false");

  expect(app.accessibility("label:其他设备活动时，保持屏幕常亮")?.checked).toBe("false");
  await app.press("label:其他设备活动时，保持屏幕常亮");
  expect(mock.inputSettings.wake_displays_on_input).toBe(true);
  expect(app.accessibility("label:其他设备活动时，保持屏幕常亮")?.checked).toBe("true");

  expect(app.accessibility("label:接收其它设备复制的内容")?.checked).toBe("true");
  await app.press("label:接收其它设备复制的内容");
  expect(mock.clipSettings.receive).toBe(false);
  expect(app.accessibility("label:接收其它设备复制的内容")?.checked).toBe("false");

  expect(app.accessibility("label:转发同时保持本机播放")?.checked).toBe("false");
  await app.press("label:转发同时保持本机播放");
  expect(mock.audioSettings.keep_local_playback).toBe(true);
  expect(app.accessibility("label:转发同时保持本机播放")?.checked).toBe("true");

  // 3. Accent color switch updates theme_accent and visibly re-renders accent colors
  const accentBefore = app.spanStyle("text:command").color;
  const swatchBefore = app.viewStyle("label:蓝");
  await app.press("label:蓝");
  expect(mock.uiPrefs.theme_accent.light).toBe("#2E7BFF");
  const accentAfter = app.spanStyle("text:command").color;
  const swatchAfter = app.viewStyle("label:蓝");
  expect(accentBefore).toBe("#d42e62ff");
  expect(accentAfter).toBe("#1d5fd1ff");
  expect(swatchBefore?.borderWidths).toBeUndefined();
  expect(swatchAfter?.borderWidths).toEqual([2, 2, 2, 2]);

  // 4. Color mode switch updates theme_mode and visibly flips dark/light colors
  const lightLabelColor = app.spanStyle("text:隐藏赞助按钮").color;
  expect(lightLabelColor).toBe("#1b1c22ff");
  await app.press("深色");
  expect(mock.uiPrefs.theme_mode).toBe("dark");
  expect(app.spanStyle("text:隐藏赞助按钮").color).toBe("#f4f4f6ff");
  expect(app.viewStyle("label:蓝")?.borderColors).toEqual(["#232220ff", "#232220ff", "#232220ff", "#232220ff"]);
  await app.press("浅色");
  expect(mock.uiPrefs.theme_mode).toBe("light");
  expect(app.spanStyle("text:隐藏赞助按钮").color).toBe("#1b1c22ff");

  // 5. Close button hides the window without quitting the app (and Alt+F4 / pressClose also hides)
  expect(app.window("main").state()?.visible).toBe(true);
  await app.press("label:关闭");
  expect(app.window("main").state()?.visible).toBe(false);
  expect(app.quit()).toBe(false);
});
