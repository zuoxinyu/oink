import { expect, open, test } from "nsh/test";

function makeLayoutMock() {
  const calls: Array<{ method: string; params: Record<string, any> }> = [];
  const screenList = [
    {
      key: { device: "dev-local", display: "disp-1" },
      device_name: "Gensokyo-Mibook",
      display: { name: "Built-in", pixel_width: 2560, pixel_height: 1600, bounds: { x: 0, y: 0, w: 2560, h: 1600 } },
      size: { w: 1, h: 0.625 },
      origin: { x: 0, y: 0 },
      hidden: false,
      device_disabled: false,
      online: true,
      os: "windows",
    },
    {
      key: { device: "dev-remote", display: "disp-2" },
      device_name: "DesktopD",
      display: { name: "Monitor 2", pixel_width: 3840, pixel_height: 2160, bounds: { x: 0, y: 0, w: 3840, h: 2160 } },
      size: { w: 1.5, h: 0.84375 },
      origin: { x: 1, y: 0 },
      hidden: false,
      device_disabled: false,
      online: true,
      os: "windows",
    },
  ];
  const cardList = [
    {
      device: "dev-local",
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
      pause: { paused: false, action: { kind: "available" } },
    },
    {
      device: "dev-remote",
      name: "DesktopD",
      os: "windows",
      isSelf: false,
      section: "online",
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
      pause: { paused: false, action: { kind: "available" } },
    },
  ];

  return {
    calls,
    modules: {
      "oink-native": {
        "Oink.start": async () => JSON.stringify({ version: "0.5.0", build: "500004" }),
        "Oink.takeEvents": "[]",
        "Oink.setLiveViews": async () => undefined,
        "Oink.openUrl": async () => undefined,
        "Oink.attribution": async () => "",
        "Oink.call": async (requestJson: string) => {
          const req = requestJson ? JSON.parse(requestJson) : {};
          const method = req.method as string;
          const params = (req.params ?? {}) as Record<string, any>;
          calls.push({ method, params });
          const reply = (value: unknown) => JSON.stringify(value);
          switch (method) {
            case "device_cards":
              return reply({ cards: cardList, stream: "1", revision: "1" });
            case "overview":
              return reply({ this_device: { id: "dev-local", app_version: "0.5.0" }, onboarding_done: true, alerts: [] });
            case "layout":
              return reply({ geometry: { screens: screenList } });
            case "ui_preferences":
              return reply({
                ui_language: "zh-Hans",
                notification_level: "default",
                theme_mode: "light",
                theme_accent: { light: "#FF6B8E", dark: "#FF6B8E" },
                show_status_icon: true,
                confirm_quit: true,
                paste_as_file: true,
                log_level: "info",
                log_max_mb: 1024,
              });
            case "input_settings":
              return reply({ keyboard_release_keys: [], hotkeys: [] });
            case "clipboard_settings":
              return reply({ receive: true, send: true, dedupe: true });
            case "audio_status":
              return reply({ quality: "quality", outputs: [], microphone_inputs: [] });
            case "launch_at_login_status":
              return reply({ state: "disabled" });
            case "report_status":
              return reply({ consent: { choice: "denied", generation: 1, policy_version: 1 } });
            case "diagnostics_status":
              return reply({ configured_enabled: true });
            case "query_update_status":
              return reply({ phase: "disabled" });
            case "layout_profiles":
              return reply({
                token: "tok-1",
                active_profile_id: "default",
                profiles: [{ id: "default", name: "默认" }],
                devices: [
                  { device: "dev-local", availability: "ready" },
                  { device: "dev-remote", availability: "ready" },
                  { device: "dev-offline", availability: "offline" },
                ],
                snapshot: {
                  placements: [
                    { device: "dev-local", origin: { x: 0, y: 0 }, scale: 1 / 2560 },
                    { device: "dev-remote", origin: { x: 1, y: 0 }, scale: 1.5 / 3840 },
                    { device: "dev-offline", origin: { x: 2, y: 0 }, scale: 1 / 2560 },
                  ],
                  disabled: [
                    { screen: { device: "dev-local", display: "disp-1" }, disabled: false },
                    { screen: { device: "dev-remote", display: "disp-2" }, disabled: false },
                    { screen: { device: "dev-offline", display: "disp-off" }, disabled: true },
                  ],
                },
              });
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
              return reply({ status: "not_installed" });
            case "preview_layout_projection":
              return reply(null);
            case "commit_arrangement":
              return reply({ status: "ok" });
            default:
              return reply({});
          }
        },
      },
    },
  };
}

test("clicking a screen tile in layout preview projects on real monitors and lingers before ending", async () => {
  const mock = makeLayoutMock();
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    modules: mock.modules,
  });
  await app.waitFor("2560 × 1600", { timeout: 5000 });

  // Click the first screen tile in the layout canvas.
  await app.press("2560 × 1600");
  await app.wait(80);

  const startFrames = mock.calls.filter((c) => c.method === "preview_layout_projection" && c.params.ended === false);
  expect(startFrames.length).toBeGreaterThan(0);
  expect(startFrames[0]!.params.placements).toHaveLength(2);
  expect(startFrames[0]!.params.affected).toEqual([]);
  expect(mock.calls.some((c) => c.method === "commit_arrangement")).toBe(false);

  // Should still be lingering (not ended yet) immediately after click.
  const endedEarly = mock.calls.filter((c) => c.method === "preview_layout_projection" && c.params.ended === true);
  expect(endedEarly.length).toBe(0);

  // Switching to Settings immediately closes the active projection.
  await app.press("label:设置");
  await app.wait(80);

  const endedAfterNav = mock.calls.filter((c) => c.method === "preview_layout_projection" && c.params.ended === true);
  expect(endedAfterNav.length).toBeGreaterThan(0);
  expect(endedAfterNav[0]!.params.gesture).toBe(startFrames[0]!.params.gesture);
  expect(endedAfterNav[0]!.params.placements).toEqual([]);

  // Return to devices, click screen again, and verify natural 1200ms linger expiry.
  await app.press("label:返回设备列表");
  await app.waitFor("2560 × 1600", { timeout: 5000 });
  const beforeSecond = mock.calls.length;
  await app.press("2560 × 1600");
  await app.wait(80);
  const secondStarts = mock.calls.slice(beforeSecond).filter((c) => c.method === "preview_layout_projection" && c.params.ended === false);
  expect(secondStarts.length).toBeGreaterThan(0);
  await app.wait(1350);
  const secondEnds = mock.calls.slice(beforeSecond).filter((c) => c.method === "preview_layout_projection" && c.params.ended === true);
  expect(secondEnds.length).toBeGreaterThan(0);
  expect(secondEnds[0]!.params.gesture).toBe(secondStarts[0]!.params.gesture);

  // Drag-and-hold updates projection continuously with moved coordinates, and only commits on drop.
  const beforeDrag = mock.calls.length;
  await app.dragAndHold("2560 × 1600", { x: -120, y: 40 });
  await app.wait(80);
  const dragFrames = mock.calls.slice(beforeDrag).filter((c) => c.method === "preview_layout_projection" && c.params.ended === false);
  expect(dragFrames.length).toBeGreaterThan(0);
  const commitsBeforeDrop = mock.calls.slice(beforeDrag).filter((c) => c.method === "commit_arrangement");
  expect(commitsBeforeDrop.length).toBe(0);
  const lastDragPlacement = (dragFrames.at(-1)!.params.placements as Array<{ device: string; origin: { x: number; y: number } }>).find((p) => p.device === "dev-local")!;
  expect(lastDragPlacement.origin.x).toBeLessThan(-0.2);
  await app.drop();
  await app.wait(80);
  const dragCommits = mock.calls.slice(beforeDrag).filter((c) => c.method === "commit_arrangement");
  expect(dragCommits.length).toBe(1);
  expect(dragCommits[0]!.params.disabled).toEqual([]);
  const committedLocal = (dragCommits[0]!.params.placements as Array<{ device: string; origin: { x: number; y: number } }>).find((p) => p.device === "dev-local")!;
  expect(committedLocal.origin.y).toBeGreaterThan(0.05);
  expect(mock.calls.slice(beforeDrag).some((c) => c.method === "preview_layout_projection" && c.params.ended === true)).toBe(false);
  await app.wait(1350);
  expect(mock.calls.slice(beforeDrag).some((c) => c.method === "preview_layout_projection" && c.params.ended === true)).toBe(true);
});
