import { expect, open, test } from "nsh/test";

test("shows the original window actions", async () => {
  const app = await open("./App.tsx");
  const names = JSON.stringify(app.accessibility());
  expect(names.includes("Oink") || app.texts().join("\n").includes("Oink") || names.includes("赞助") || names.includes("Sponsor")).toBe(true);
  expect(names.includes("添加设备") || names.includes("Add device")).toBe(true);
  expect(names.includes("设置") || names.includes("Settings")).toBe(true);
  expect(names.includes("退出") || names.includes("Quit")).toBe(true);
});
