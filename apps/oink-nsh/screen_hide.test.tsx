import { expect, open, test } from "nsh/test";

test("hiding a single screen and hiding all screens can both be shown again from the device menu", async () => {
  let screenDisabled = false;
  let screenShared = true;
  let revision = 1;
  const commits: Array<Record<string, any>> = [];

  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    modules: {
      "oink-native": {
        "Oink.start": async () => JSON.stringify({ version: "0.5.0", build: "500007" }),
        "Oink.takeEvents": "[]",
        "Oink.setLiveViews": async () => undefined,
        "Oink.openUrl": async () => undefined,
        "Oink.attribution": async () => "",
        "Oink.call": async (requestJson: string) => {
          const req = requestJson ? JSON.parse(requestJson) : {};
          const method = req.method as string;
          const params = (req.params ?? {}) as Record<string, any>;
          const reply = (value: unknown) => JSON.stringify(value);
          switch (method) {
            case "device_cards":
              return reply({
                stream: "1",
                revision: String(revision),
                cards: [
                  {
                    device: "dev-self",
                    name: "Gensokyo-Mibook",
                    os: "windows",
                    isSelf: true,
                    section: "this_device",
                    status: {
                      screen: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      mouse: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      keyboard: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      clipboard: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      speaker: { configuredMode: "local", icon: "local", action: { kind: "available" }, makeExitAction: { kind: "available" } },
                      microphone: { mode: "local", permissionGranted: true, virtualReady: true, shareAction: { kind: "available" }, localAction: { kind: "available" }, receiveAction: { kind: "available" } },
                      game: { actions: { auto: { kind: "available" }, on: { kind: "available" }, off: { kind: "available" } } },
                      actions: {},
                    },
                    pause: { paused: false, canResume: true, reason: "none", action: { kind: "available" } },
                  },
                  {
                    device: "dev-mac",
                    name: "Mac.lan",
                    os: "macos",
                    isSelf: false,
                    section: "online",
                    connection: { kind: "direct", rttMs: 12 },
                    status: {
                      screen: {
                        configuredMode: screenShared ? "shared" : "local",
                        icon: screenShared ? "shared" : "disabled",
                        action: { kind: "available" },
                      },
                      mouse: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      keyboard: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      clipboard: { configuredMode: "shared", icon: "shared", action: { kind: "available" } },
                      speaker: { configuredMode: "local", icon: "local", action: { kind: "available" }, makeExitAction: { kind: "available" } },
                      microphone: { mode: "local", permissionGranted: true, virtualReady: true, shareAction: { kind: "available" }, localAction: { kind: "available" }, receiveAction: { kind: "available" } },
                      game: { actions: { auto: { kind: "available" }, on: { kind: "available" }, off: { kind: "available" } } },
                      actions: {},
                    },
                    pause: { paused: false, canResume: true, reason: "none", action: { kind: "available" } },
                  },
                ],
              });
            case "layout":
              return reply({
                geometry: {
                  screens: [
                    {
                      key: { device: "dev-self", display: "disp-self" },
                      device_name: "Gensokyo-Mibook",
                      os: "windows",
                      size: { w: 0.45, h: 0.3 },
                      origin: { x: 0, y: 0 },
                      hidden: false,
                      device_disabled: false,
                      online: true,
                      display: { pixel_width: 3120, pixel_height: 2080, bounds: { x: 0, y: 0, w: 3120, h: 2080 } },
                    },
                    {
                      key: { device: "dev-mac", display: "disp-mac" },
                      device_name: "Mac.lan",
                      os: "macos",
                      size: { w: 0.5, h: 0.3 },
                      origin: { x: 0.45, y: 0 },
                      hidden: screenDisabled,
                      device_disabled: !screenShared,
                      online: true,
                      display: { pixel_width: 2560, pixel_height: 1440, bounds: { x: 0, y: 0, w: 2560, h: 1440 } },
                    },
                  ],
                },
              });
            case "layout_profiles":
              return reply({
                token: `tok-${revision}`,
                profiles: [{ id: "p1", name: "默认布局", active: true }],
                devices: [],
                snapshot: {
                  placements: [
                    { device: "dev-self", origin: { x: 0, y: 0 }, scale: 1 },
                    { device: "dev-mac", origin: { x: 0.45, y: 0 }, scale: 1 },
                  ],
                  disabled: [
                    { screen: { device: "dev-self", display: "disp-self" }, disabled: false },
                    { screen: { device: "dev-mac", display: "disp-mac" }, disabled: screenDisabled },
                  ],
                  screen_shared: [
                    { device: "dev-self", shared: true },
                    { device: "dev-mac", shared: screenShared },
                  ],
                },
              });
            case "commit_arrangement": {
              commits.push(params);
              for (const entry of (params.disabled ?? []) as Array<{ screen: { device: string }; disabled: boolean }>) {
                if (entry.screen?.device === "dev-mac") screenDisabled = !!entry.disabled;
              }
              for (const entry of (params.screen_shared ?? []) as Array<{ device: string; shared: boolean }>) {
                if (entry.device === "dev-mac") screenShared = !!entry.shared;
              }
              revision += 1;
              return reply({ status: "applied" });
            }
            case "overview":
              return reply({ this_device: { id: "dev-self", app_version: "0.5.0" }, onboarding_done: true, alerts: [] });
            case "ui_preferences":
              return reply({ ui_language: "zh-Hans", theme_mode: "light", theme_accent: { light: "#FF6B8E", dark: "#FF6B8E" }, show_status_icon: true });
            default:
              return reply({});
          }
        },
      },
    },
  });

  // 1. Both screens start visible on the canvas.
  await app.waitFor("2560 × 1440", { timeout: 5000 });

  // 2. Right-click Mac.lan screen tile on canvas -> hide single screen.
  await app.rightClick("2560 × 1440");
  await app.waitFor("隐藏此屏幕", { timeout: 5000 });
  await app.press("隐藏此屏幕");
  await app.wait(100);

  expect(commits.length).toBe(1);
  expect(commits[0]!.disabled).toEqual([{ screen: { device: "dev-mac", display: "disp-mac" }, disabled: true }]);
  expect(app.shows("2560 × 1440")).toBe(false);

  // 3. Right-click Mac.lan in the device list -> menu reactively shows "显示全部屏幕" and unhides it!
  await app.rightClick("Mac.lan");
  await app.waitFor("显示全部屏幕", { timeout: 5000 });
  await app.press("显示全部屏幕");
  await app.waitFor("2560 × 1440", { timeout: 5000 });

  expect(commits.length).toBe(2);
  expect(commits[1]!.disabled).toEqual([{ screen: { device: "dev-mac", display: "disp-mac" }, disabled: false }]);
  expect(screenDisabled).toBe(false);

  // 4. Right-click Mac.lan -> "隐藏全部屏幕" -> "显示全部屏幕" restores screen_shared cleanly too.
  await app.rightClick("Mac.lan");
  await app.waitFor("隐藏全部屏幕", { timeout: 5000 });
  await app.press("隐藏全部屏幕");
  await app.wait(100);
  expect(screenShared).toBe(false);
  expect(app.shows("2560 × 1440")).toBe(false);

  await app.rightClick("Mac.lan");
  await app.waitFor("显示全部屏幕", { timeout: 5000 });
  await app.press("显示全部屏幕");
  await app.waitFor("2560 × 1440", { timeout: 5000 });
  expect(screenShared).toBe(true);
});
