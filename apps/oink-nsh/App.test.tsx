import { expect, open, test } from "nsh/test";

test("shows the original window actions", async () => {
  const app = await open("./App.tsx");
  const texts = app.texts().join("\n");
  expect(texts).toContain("Oink");
  expect(texts).toContain("添加设备");
  expect(texts).toContain("设置");
  expect(texts).toContain("退出");
});
