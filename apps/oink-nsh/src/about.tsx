import { Image, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Oink } from "oink-native";
import licenses from "../licenses.json";
import { language, tr } from "./i18n";
import { aboutDoodleIcon, githubIcon, macAppIcon, uiIcon, winAppIcon, wordmarkIcon } from "./icons";
import { isMac } from "./platform";
import { DUR, enterRise, trColors, trEase } from "./motion";
import { build, fail, version } from "./state";
import { palette } from "./theme";

const page = signal<"main" | "licenses">("main");
const selected = signal<string | null>(null);
const terms = signal("");
const error = signal(false);

async function loadTerms(paths: string[], copyright: string[] = []) {
  error.set(false);
  terms.set("");
  try {
    const texts = await Promise.all(paths.map((path) => Oink.attribution(path)));
    terms.set([...copyright, ...texts].join("\n\n"));
  } catch {
    error.set(true);
  }
}

export function AboutView() {
  language();
  const p = palette();

  const goBack = () => {
    if (selected()) {
      selected.set(null);
      terms.set("");
      error.set(false);
    } else {
      page.set("main");
    }
  };

  return (
    <View
      class="flex-1"
      style={{ backgroundColor: p.surface }}
      focusable
      onKeyDown={(event) => {
        if (event.key === "Escape" && page() !== "main") goBack();
      }}
    >
      {page() !== "main" ? (
        <View class={`h-10 flex-row items-center gap-1 ${isMac ? "pl-[78px] pr-2" : "px-2"}`} style={{ borderBottomWidth: 1, borderBottomColor: p.line }}>
          <Button
            class="h-8 w-8 items-center justify-center rounded-lg"
            style={{ backgroundColor: "transparent" }}
            accessibilityLabel={tr("返回")}
            onPress={goBack}
          >
            <Image src={uiIcon("arrow-left", p.text, 16)} style={{ width: 16, height: 16 }} />
          </Button>
          <Text class="text-[13px] font-semibold" style={{ color: p.text }}>
            {selected() ? (selected() === "product" ? "GPL-3.0" : selected()!) : tr("开源软件引用")}
          </Text>
        </View>
      ) : (
        <View class="h-[18px]" />
      )}

      {page() === "main" ? (
        <View class="relative flex-1 items-center px-6" style={enterRise(8, 0, DUR[3]).style}>
          <Image src={aboutDoodleIcon(p)} style={{ position: "absolute", left: 0, right: 0, bottom: 6, width: "100%", height: 160 }} />
          <Image
            src={isMac ? macAppIcon(p.accent) : winAppIcon(p.accent)}
            style={{ width: 76, height: 76, filter: "drop-shadow(0 6px 14px rgba(20,22,30,0.22))" }}
          />
          <Image src={wordmarkIcon(p.lockupInk)} style={{ width: 82, height: 30, marginTop: 18 }} />
          <Text class="mt-2.5 font-mono text-[12.5px] font-medium" style={{ color: p.text2 }}>
            {build() == null ? tr("版本 {0}", version() || "0.5.0") : tr("版本 {0} ({1})", version() || "0.5.0", build()!)}
          </Text>
          <AboutLinkButton
            icon={githubIcon(p.text)}
            label="github.com/oinkvm/oink"
            color={p.text}
            onPress={() => { void Oink.openUrl("https://github.com/oinkvm/oink").catch(fail); }}
            style={{ marginTop: 18 }}
          />
          <AboutLinkButton
            label={tr("开源软件引用")}
            trailing={uiIcon("chevron-right", p.text3, 13)}
            color={p.text2}
            onPress={() => page.set("licenses")}
            style={{ marginTop: 2 }}
          />
          <AboutLinkButton
            label={`GPL-3.0 · ${tr("附加条款")}`}
            color={p.text2}
            onPress={() => {
              page.set("licenses");
              selected.set("product");
              void loadTerms(["LICENSE", "LICENSE-ADDITIONAL-TERMS.md"]);
            }}
          />
          <Text class="mt-2.5 text-[11.5px]" style={{ color: p.text3 }}>© 2026 Hachiwii</Text>
        </View>
      ) : selected() ? (
        <Scroll class="flex-1 px-4 py-3" style={enterRise(6, 0, DUR[3]).style}>
          {error() ? (
            <Text class="text-[12.5px]" style={{ color: p.dangerText }}>{tr("无法读取许可文件")}</Text>
          ) : (
            <Text class="font-mono text-[12px] leading-[1.5]" style={{ color: p.text2 }}>{terms() || tr("正在读取…")}</Text>
          )}
        </Scroll>
      ) : (
        <Scroll class="flex-1 px-4 py-3" style={enterRise(6, 0, DUR[3]).style}>
          <Text class="mb-3 px-1 text-[12.5px]" style={{ color: p.text2 }}>
            {tr("Oink 使用了以下开源软件，感谢它们的作者。")}
          </Text>
          {(licenses.components ?? []).map((row: any) => (
            <View
              class="mb-1.5 flex-row items-center gap-2 rounded-[12px] pr-2"
              style={{ backgroundColor: p.card, borderWidth: 1, borderColor: p.line }}
            >
              <Button
                class="min-w-0 flex-1 items-start gap-[3px] rounded-[12px] px-2.5 py-[9px]"
                onPress={() => {
                  selected.set(row.id);
                  void loadTerms((row.licenseFiles ?? []).map((file: any) => file.path), row.copyright ?? []);
                }}
              >
                <View class="flex-row flex-wrap items-baseline gap-1.5">
                  <Text class="text-[13px] font-semibold" style={{ color: p.text }}>{row.name}</Text>
                  <Text class="font-mono text-[11.5px]" style={{ color: p.text3 }}>{row.version}</Text>
                </View>
                <Text class="text-[12px]" style={{ color: p.text2 }}>
                  {`${(row.copyright ?? []).join(" · ") || row.name} · ${(row.scope ?? []).join(", ")}`}
                </Text>
              </Button>
              <View class="max-w-[35%] rounded-lg px-2 py-1.5" style={{ backgroundColor: p.well }}>
                <Text class="text-[12px] font-semibold" style={{ color: p.text2 }}>{row.licenseExpression}</Text>
              </View>
              {row.repository && /^https?:\/\//.test(row.repository) ? (
                <Button
                  class="h-8 w-8 items-center justify-center rounded-lg"
                  accessibilityLabel={tr("项目主页")}
                  onPress={() => { void Oink.openUrl(row.repository).catch(fail); }}
                >
                  <Image src={uiIcon("external", p.text2, 16)} style={{ width: 16, height: 16 }} />
                </Button>
              ) : null}
            </View>
          ))}
        </Scroll>
      )}
    </View>
  );
}

function AboutLinkButton(props: {
  icon?: string;
  trailing?: string;
  label: string;
  color: string;
  onPress: () => void;
  style?: any;
}) {
  const p = palette();
  const hovered = signal(false);
  const pressed = signal(false);
  return (
    <Button
      class="h-8 flex-row items-center gap-1.5 rounded-lg px-2.5"
      style={{
        ...props.style,
        backgroundColor: hovered() ? p.hover : "transparent",
        transform: [{ scale: pressed() ? 0.96 : 1 }],
        ...trColors(DUR[2]),
      }}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onPress={props.onPress}
    >
      {props.icon ? <Image src={props.icon} style={{ width: 15, height: 15 }} /> : null}
      <Text class="text-[13px]" style={{ color: props.color }}>{props.label}</Text>
      {props.trailing ? <Image src={props.trailing} style={{ width: 13, height: 13 }} /> : null}
    </Button>
  );
}

export function resetAbout() {
  page.set("main");
  selected.set(null);
  terms.set("");
  error.set(false);
}
