import { expect, open, test } from "nsh/test";

test("device row opens the original context menu", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1040, height: 680 });
  await app.waitFor("Gensokyo-Mibook", { timeout: 8000 });
  await app.rightClick("Gensokyo-Mibook");
  const texts = app.texts().join("\n");
  console.log("AFTER", texts);
  expect(texts.includes("锁定指针") || texts.includes("Lock pointer") || texts.includes("隐藏全部屏幕") || texts.includes("Hide all screens")).toBe(true);
});
