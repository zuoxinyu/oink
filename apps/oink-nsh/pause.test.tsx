import { expect, open, test } from "nsh/test";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test("resuming a paused local device sends a valid 36-char UUID requestId", async () => {
  let paused = true;
  let revision = 1;
  const pauseCalls: Array<Record<string, any>> = [];

  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1088,
    height: 728,
    locale: "zh-CN",
    colorScheme: "light",
    modules: {
      "oink-native": {
        "Oink.start": async () => JSON.stringify({ version: "0.5.0", build: "500005" }),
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
                    pause: {
                      paused,
                      canResume: true,
                      reason: paused ? "local_user" : "none",
                      action: { kind: "invoke", command: "set_device_paused", token: "tok-pause" },
                    },
                  },
                ],
              });
            case "set_local_paused": {
              pauseCalls.push(params);
              if (!UUID_V4.test(String(params.requestId ?? ""))) {
                return reply({
                  type: "device_control_completed",
                  data: { requestId: params.requestId, result: { outcome: "refused", reason: "invalid_value" } },
                });
              }
              paused = !!params.paused;
              revision += 1;
              return reply({ type: "device_control_accepted", data: { requestId: params.requestId } });
            }
            case "overview":
              return reply({ this_device: { id: "dev-self", app_version: "0.5.0" }, onboarding_done: true, alerts: [] });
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

  await app.waitFor("共享已暂停", { timeout: 5000 });
  await app.rightClick("Gensokyo-Mibook");
  await app.waitFor("恢复共享", { timeout: 5000 });
  await app.press("恢复共享");
  await app.wait(100);

  expect(pauseCalls.length).toBe(1);
  expect(pauseCalls[0]!.paused).toBe(false);
  expect(UUID_V4.test(String(pauseCalls[0]!.requestId))).toBe(true);
  expect(app.shows("共享已暂停")).toBe(false);
});
