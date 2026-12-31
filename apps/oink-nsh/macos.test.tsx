import { expect, open, test } from "nsh/test";

function makeMockOink() {
  return {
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
          const reply = (value: unknown) => JSON.stringify(value);
          switch (method) {
            case "device_cards":
              return reply({ cards: [], stream: "1", revision: "1" });
            case "overview":
              return reply({ this_device: { id: "self", app_version: "0.5.0" }, onboarding_done: true, alerts: [] });
            case "layout":
              return reply({ screens: [] });
            case "ui_preferences":
              return reply({ ui_language: "zh-Hans", theme_mode: "light", show_status_icon: true, confirm_quit: true });
            case "input_settings":
              return reply({ event_frequency: "hz125", hotkeys: [] });
            case "clipboard_settings":
              return reply({ receive: true, send: true, dedupe: true, remove_ds_store: true });
            case "audio_status":
              return reply({ quality: "quality", outputs: [], microphone_inputs: [] });
            case "launch_at_login_status":
              return reply({ state: "disabled" });
            case "permissions":
              return reply([]);
            case "file_provider_status":
              return reply({ state: "disabled" });
            case "group":
              return reply({ members: [] });
            case "nearby":
              return reply({ rows: [] });
            case "pairings":
              return reply({ requests: [], sessions: [] });
            case "blocked_devices":
              return reply({ devices: [] });
            case "wallpapers":
              return reply([]);
            case "network_info":
              return reply({ addresses: ["127.0.0.1"], port: 47470 });
            default:
              return reply(null);
          }
        },
      },
    },
  };
}

test("macOS chrome uses the sidebar toggle and Mac settings copy", async () => {
  const mock = makeMockOink();
  const app = await open("./App.tsx", {
    platform: "macos",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    modules: mock.modules,
  });

  await app.waitFor("label:设置", { timeout: 5000 });
  expect(app.shows("label:关闭")).toBe(false);
  expect(app.shows("label:收起导航栏") || app.shows("label:展开导航栏")).toBe(true);
  await app.press("label:设置");
  await app.waitFor("text:权限", { timeout: 5000 });
  expect(app.shows("text:在菜单栏展示") || app.shows("label:在菜单栏展示")).toBe(true);
  expect(app.shows("text:在系统托盘展示")).toBe(false);
  await app.press("text:权限");
  await app.waitFor("text:辅助功能", { timeout: 5000 });
  expect(app.shows("text:辅助功能")).toBe(true);
});
