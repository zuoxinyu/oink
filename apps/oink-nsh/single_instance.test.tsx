import { expect, open, test } from "nsh/test";

test("second instance quits immediately without calling backend APIs when already_running is true", async () => {
  const calls: string[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    modules: {
      "oink-native": {
        "Oink.start": async () => JSON.stringify({ version: "0.5.0", build: null, backend: "already_running", already_running: true }),
        "Oink.takeEvents": "[]",
        "Oink.setLiveViews": async () => undefined,
        "Oink.openUrl": async () => undefined,
        "Oink.attribution": async () => "",
        "Oink.call": async (requestJson: string) => {
          calls.push(requestJson);
          return JSON.stringify({});
        },
      },
    },
  });

  await app.wait(100);
  expect(app.quit()).toBe(true);
  expect(calls).toEqual([]);
});

test("running instance shows its hidden main window when show_window event arrives", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    clock: {},
    modules: {
      "oink-native": {
        "Oink.start": async () => JSON.stringify({ version: "0.5.0", build: "500007", backend: "ipc", already_running: false }),
        "Oink.takeEvents": JSON.stringify([JSON.stringify({ type: "show_window", data: null })]),
        "Oink.setLiveViews": async () => undefined,
        "Oink.openUrl": async () => undefined,
        "Oink.attribution": async () => "",
        "Oink.call": async (requestJson: string) => {
          const req = requestJson ? JSON.parse(requestJson) : {};
          const reply = (value: unknown) => JSON.stringify(value);
          switch (req.method) {
            case "device_cards":
              return reply({ cards: [], stream: "1", revision: "1" });
            case "overview":
              return reply({ this_device: { id: "self", app_version: "0.5.0" }, onboarding_done: true, alerts: [] });
            case "layout":
              return reply({ geometry: { screens: [] } });
            case "ui_preferences":
              return reply({ ui_language: "zh-Hans", theme_mode: "light", theme_accent: { light: "#FF6B8E", dark: "#FF6B8E" }, show_status_icon: true });
            case "layout_profiles":
              return reply({ profiles: [], devices: [] });
            default:
              return reply({});
          }
        },
      },
    },
  });

  await app.waitFor("label:关闭", { timeout: 5000 });
  expect(app.window("main").state()?.visible).toBe(true);
  await app.press("label:关闭");
  expect(app.window("main").state()?.visible).toBe(false);

  // Advance manual clock past the 100ms event poll so show_window restores visibility.
  await app.wait(150);
  expect(app.window("main").state()?.visible).toBe(true);
});
