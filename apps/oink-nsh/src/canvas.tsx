import { Canvas, computed, Image, signal, Text, View } from "nsh";
import { Button, Menu, MenuItem, MenuSeparator, Tooltip } from "nsh/base";
import {
  bounds as rectBounds, compactUnits, cornerClearance, CORNERS, freeGroup, resizeFromCorner, snapGroup, snapGroupResize,
  type Corner, type Rect,
} from "./arrange";
import { language, tr } from "./i18n";
import {
  compactIcon, menuCheckIcon, offlineMonitorIcon, osLogo, redoIcon, uiIcon, undoIcon,
} from "./icons";
import { HostContextMenu, menuPopupStyle, ScreenMenuItems } from "./menu";
import { DUR, enterPop, enterRise, popupAnimProps, trColors, trEase, trSpring } from "./motion";
import { profileName, screenPixels } from "./present";
import type { Card, Screen } from "./state";
import { palette, withAlpha } from "./theme";

export interface CanvasDragState {
  device: string;
  mode: "move" | "resize";
  corner?: Corner;
  startX: number;
  startY: number;
  originBounds: Rect;
  members: Array<{ device: string; display: string; rect: Rect; scale: number }>;
  preview: Record<string, Rect>;
  overlap: boolean;
}

const SCREEN_R = 12;
const HANDLE_GAP = 7;

function tip(label: string) {
  const p = palette();
  return (
    <Tooltip
      placement="bottom"
      class="rounded-[10px] px-2.5 py-1.5"
      style={{ backgroundColor: p.inverse, boxShadow: p.tipShadow }}
    >
      <Text class="text-[12px]" style={{ color: p.onInverse }}>{label}</Text>
    </Tooltip>
  );
}

function Kbd(props: { label: string }) {
  const p = palette();
  return (
    <View
      class="h-5 min-w-[20px] items-center justify-center rounded-[7px] px-[5px]"
      style={{
        backgroundColor: p.well,
        borderWidth: 1,
        borderColor: p.line,
        borderBottomWidth: 1.5,
        borderBottomColor: p.line2,
      }}
    >
      <Text class="text-[11px] font-medium" style={{ color: p.text }}>{props.label}</Text>
    </View>
  );
}

function cornerArcSvg(corner: Corner, color: string) {
  // Smooth curved corner bracket matching original cornerArcPath.
  const paths: Record<Corner, string> = {
    nw: "M 3 15 L 3 10 Q 3 3 10 3 L 15 3",
    ne: "M 3 3 L 8 3 Q 15 3 15 10 L 15 15",
    sw: "M 3 3 L 3 8 Q 3 15 10 15 L 15 15",
    se: "M 15 3 L 15 8 Q 15 15 8 15 L 3 15",
  };
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="${paths[corner]}" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`)}`;
}

/** Original adapter.visibleScreens: accessibilityMissing, paused, hidden, and disabled screens stay off the canvas. */
export function visibleScreens(list: Screen[], cards: Card[]) {
  return list.filter((screen) => {
    const owner = cards.find((card) => card.device === screen.key.device);
    const sharing = owner?.status?.screen.configuredMode;
    const screenSharing = sharing == null ? null : sharing === "shared";
    const screenMode = owner?.status?.screen.icon === "fault" ? "fault" : sharing == null || !owner?.status ? "unknown" : sharing === "local" ? "disabled" : "shared";
    const accessibilityMissing = owner?.status?.accessibilityGranted === false;
    return !accessibilityMissing && !owner?.pause?.paused && screenSharing !== false && screenMode !== "disabled" && !screen.hidden && !screen.device_disabled;
  });
}

function screenRect(screen: Screen, preview?: Record<string, Rect>): Rect {
  const key = `${screen.key.device}:${screen.key.display}`;
  return preview?.[key] ?? { x: screen.origin.x, y: screen.origin.y, w: screen.size.w, h: screen.size.h };
}

function computeCornerRadii(rect: Rect, others: Rect[], base = SCREEN_R) {
  const clear = cornerClearance(rect, others);
  const r = (gap: number | null) => (gap !== null && gap < 0.002 ? 2 : base);
  return {
    borderTopLeftRadius: r(clear.nw),
    borderTopRightRadius: r(clear.ne),
    borderBottomLeftRadius: r(clear.sw),
    borderBottomRightRadius: r(clear.se),
  };
}

export function canvasBounds(list: Screen[], canvas: { w: number; h: number }, padding = 24, preview?: Record<string, Rect>) {
  if (!list.length) return { minX: 0, minY: 0, scale: 1, ox: 0, oy: 56, pad: padding };
  const rects = list.map((screen) => screenRect(screen, preview));
  const box = rectBounds(rects);
  const width = Math.max(0, canvas.w - 2 * padding);
  const height = Math.max(0, canvas.h - 56 - padding);
  const fitW = Math.max(0.01, box.w);
  const fitH = Math.max(0.01, box.h);
  const scale = width > 0 && height > 0 ? Math.min(width / fitW, height / fitH) : 0;
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 120;
  return {
    minX: box.x,
    minY: box.y,
    scale: zoom,
    ox: canvas.w / 2 - (box.x + fitW / 2) * zoom,
    oy: 56 + height / 2 - (box.y + fitH / 2) * zoom,
    pad: padding,
  };
}

export function ArrangementCanvas(props: {
  screens: Screen[];
  cards: Card[];
  wallpapers: Record<string, string>;
  profiles: any;
  compact: boolean;
  selected: string | null;
  canvas: { w: number; h: number };
  padding: number;
  canUndo: boolean;
  canRedo: boolean;
  onLayout: (size: { w: number; h: number }) => void;
  onSelect: (device: string | null) => void;
  onCommitScreens: (device: string, placements: Array<{ device: string; origin: { x: number; y: number }; scale: number }>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onCreate: () => void;
  onLoad: (id: string) => void;
  onManage: () => void;
  onToggleCompact: () => void;
}) {
  language();
  const p = palette();
  const dragState = signal<CanvasDragState | null>(null);
  const hoverCorner = signal<Corner | null>(null);
  const profileHovered = signal(false);
  const toolbarWidth = signal(290);

  const list = computed(() => visibleScreens(props.screens, props.cards));
  const activeDrag = () => dragState();
  const preview = () => activeDrag()?.preview;
  // Lock camera bounds during active drag/resize so tiles don't jump underneath the cursor.
  const lockedFit = signal<ReturnType<typeof canvasBounds> | null>(null);
  const fit = computed(() => lockedFit() ?? canvasBounds(list(), props.canvas, props.padding, preview()));

  const active = computed(() => props.profiles?.profiles?.find((item: any) => item.id === props.profiles?.active_profile_id));
  const name = computed(() => profileName(active()?.name));

  const allRects = computed(() =>
    list().map((screen) => ({ screen, key: `${screen.key.device}:${screen.key.display}`, rect: screenRect(screen, preview()) })),
  );

  // Compute group bounds for selected device (for 2-ring selection frame and 4 corner resize handles).
  const selectedMembers = computed(() =>
    props.selected ? allRects().filter((item) => item.screen.key.device === props.selected) : [],
  );
  const selectedGroupBox = computed(() =>
    selectedMembers().length ? rectBounds(selectedMembers().map((item) => item.rect)) : null,
  );

  // Hide keyboard hint bar if it would collide with the toolbar or top edge of any screen.
  const hintWidth = 310;
  const showHint = computed(() => {
    const f = fit();
    const hintTooNarrow = props.canvas.w - toolbarWidth() - 36 < hintWidth;
    const hintOverlapsScreen = allRects().some(({ rect }) => {
      const sx = f.ox + rect.x * f.scale;
      const sy = f.oy + rect.y * f.scale;
      return sx < 12 + hintWidth + 12 && sy < 44;
    });
    return !!selectedMembers().length && !hintTooNarrow && !hintOverlapsScreen;
  });

  const startDrag = (device: string, mode: "move" | "resize", x: number, y: number, corner?: Corner) => {
    const members = allRects().filter((item) => item.screen.key.device === device);
    if (!members.length) return;
    lockedFit.set(fit());
    const originBounds = rectBounds(members.map((item) => item.rect));
    dragState.set({
      device,
      mode,
      corner,
      startX: x,
      startY: y,
      originBounds,
      members: members.map((item) => {
        const nativeW = item.screen.display?.bounds?.w || item.screen.size.w || 1;
        return {
          device: item.screen.key.device,
          display: item.screen.key.display,
          rect: item.rect,
          scale: item.rect.w / nativeW,
        };
      }),
      preview: {},
      overlap: false,
    });
  };

  const updateDrag = (x: number, y: number, suppressSnap: boolean) => {
    const current = dragState();
    if (!current) return;
    const scale = fit().scale || 1;
    const dx = (x - current.startX) / scale;
    const dy = (y - current.startY) / scale;
    const others = allRects().filter((item) => item.screen.key.device !== current.device).map((item) => item.rect);
    const memberRects = current.members.map((m) => m.rect);
    const threshold = 10 / scale;

    let nextBox: Rect;
    if (current.mode === "move") {
      nextBox = { ...current.originBounds, x: current.originBounds.x + dx, y: current.originBounds.y + dy };
      if (!suppressSnap && others.length) {
        nextBox = snapGroup(memberRects, current.originBounds, nextBox, others, threshold);
      }
      if (others.length) {
        nextBox = freeGroup(memberRects, current.originBounds, nextBox, others);
      }
    } else {
      const corner = current.corner ?? "se";
      const targetPt = {
        x: (corner[1] === "e" ? current.originBounds.x + current.originBounds.w : current.originBounds.x) + dx,
        y: (corner[0] === "s" ? current.originBounds.y + current.originBounds.h : current.originBounds.y) + dy,
      };
      const minW = Math.max(0.15, current.originBounds.w * 0.4);
      nextBox = resizeFromCorner(current.originBounds, corner, targetPt, minW);
      if (!suppressSnap && others.length) {
        nextBox = snapGroupResize(memberRects, current.originBounds, nextBox, corner, others, threshold, minW);
      }
    }

    const k = current.originBounds.w > 0 ? nextBox.w / current.originBounds.w : 1;
    const nextPreview: Record<string, Rect> = {};
    for (const m of current.members) {
      nextPreview[`${m.device}:${m.display}`] = {
        x: nextBox.x + (m.rect.x - current.originBounds.x) * k,
        y: nextBox.y + (m.rect.y - current.originBounds.y) * k,
        w: m.rect.w * k,
        h: m.rect.h * k,
      };
    }
    dragState.set({ ...current, preview: nextPreview });
  };

  const finishDrag = () => {
    const current = dragState();
    dragState.set(null);
    lockedFit.set(null);
    if (!current || !Object.keys(current.preview).length) return;

    // Optional auto-compact using BigInt unit compaction.
    let finalPreview = current.preview;
    const curList = list();
    if (props.compact) {
      const devices = [...new Set(curList.map((screen) => screen.key.device))];
      const units = devices.map((device) => {
        const screensOfDevice = curList.filter((screen) => screen.key.device === device);
        const rects = screensOfDevice.map((screen) => finalPreview[`${screen.key.device}:${screen.key.display}`] ?? { x: screen.origin.x, y: screen.origin.y, w: screen.size.w, h: screen.size.h });
        return { device, rect: rectBounds(rects) };
      });
      const compacted = compactUnits(units, current.device);
      const next: Record<string, Rect> = { ...finalPreview };
      for (const unit of compacted) {
        const before = units.find((u) => u.device === unit.device);
        if (!before) continue;
        const ox = unit.rect.x - before.rect.x;
        const oy = unit.rect.y - before.rect.y;
        if (Math.abs(ox) < 1e-9 && Math.abs(oy) < 1e-9) continue;
        for (const screen of curList.filter((item) => item.key.device === unit.device)) {
          const key = `${screen.key.device}:${screen.key.display}`;
          const prevRect = next[key] ?? { x: screen.origin.x, y: screen.origin.y, w: screen.size.w, h: screen.size.h };
          next[key] = { ...prevRect, x: prevRect.x + ox, y: prevRect.y + oy };
        }
      }
      finalPreview = next;
    }

    const devices = [...new Set(curList.map((screen) => screen.key.device))];
    const placements = devices.map((device) => {
      const source = curList.find((item) => item.key.device === device)!;
      const key = `${source.key.device}:${source.key.display}`;
      const rect = finalPreview[key] ?? { x: source.origin.x, y: source.origin.y, w: source.size.w, h: source.size.h };
      const nativeW = source.display?.bounds?.w || source.size.w || 1;
      const nativeX = source.display?.bounds?.x ?? 0;
      const nativeY = source.display?.bounds?.y ?? 0;
      const scale = rect.w / nativeW;
      return {
        device,
        origin: { x: rect.x - nativeX * scale, y: rect.y - nativeY * scale },
        scale,
      };
    });
    props.onCommitScreens(current.device, placements);
  };

  return (
    <View
      class="relative min-h-0 flex-1 overflow-hidden rounded-[32px]"
      style={{
        backgroundColor: p.well,
        borderWidth: 1,
        borderColor: p.line,
      }}
      onLayout={(event) => props.onLayout({ w: event.bounds.size.width, h: event.bounds.size.height })}
      onPress={() => {
        if (!dragState()) props.onSelect(null);
      }}
      onMouseMove={(event) => {
        if (!dragState() || event.pressedButton !== "left") return;
        updateDrag(event.pagePosition.x, event.pagePosition.y, !!event.modifiers.shift);
      }}
      onMouseUp={finishDrag}
    >
      <Canvas
        class="absolute inset-0"
        draw={(cx, { width, height }) => {
          cx.fillStyle = p.well;
          cx.fillRect(0, 0, width, height);
          cx.fillStyle = p.dark ? "rgba(255,255,255,0.11)" : "rgba(27,28,34,0.14)";
          for (let y = 11; y < height; y += 22) {
            for (let x = 11; x < width; x += 22) {
              cx.beginPath();
              cx.arc(x, y, 1, 0, Math.PI * 2);
              cx.fill();
            }
          }
        }}
      />

      {/* Top-right floating toolbar */}
      <View
        class="absolute right-2.5 top-2.5 z-10 flex-row items-center rounded-full"
        style={{
          gap: 2,
          padding: 3,
          backgroundColor: p.raised,
          borderWidth: 1,
          borderColor: p.line,
          boxShadow: p.dark ? "0 4px 12px rgba(0,0,0,0.32)" : "0 2px 8px rgba(20,22,30,0.06)",
        }}
        onLayout={(event) => toolbarWidth.set(event.bounds.size.width)}
      >
        <Menu
          offset={6}
          popupStyle={menuPopupStyle()}
          popupStartingStyle={popupAnimProps().popupStartingStyle}
          popupEndingStyle={popupAnimProps().popupEndingStyle}
          trigger={
            <Button
              class="h-7 flex-row items-center justify-between gap-1 rounded-full px-2.5"
              style={{
                width: 132,
                backgroundColor: profileHovered() ? p.hover : "transparent",
                ...trColors(DUR[2]),
              }}
              accessibilityLabel={tr("当前布局：{0}", name())}
              tooltip={tip(tr("当前布局：{0}", name()))}
              onMouseEnter={() => profileHovered.set(true)}
              onMouseLeave={() => profileHovered.set(false)}
            >
              <Text class="min-w-0 flex-1 line-clamp-1 text-[12px] font-medium" style={{ color: p.text }}>
                {name()}
              </Text>
              <Image src={uiIcon("chevron-down", p.text2, 12)} style={{ width: 12, height: 12, flexShrink: 0 }} />
            </Button>
          }
        >
          <View style={{ paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 }}>
            <Text class="text-[11.5px] font-semibold" style={{ color: p.text3 }}>{tr("布局")}</Text>
          </View>
          {(props.profiles?.profiles ?? []).map((profile: any) => {
            const isActive = profile.id === props.profiles?.active_profile_id;
            return (
              <ToolbarMenuItem
                label={profileName(profile.name)}
                checked={isActive}
                onSelect={() => props.onLoad(profile.id)}
              />
            );
          })}
          <MenuSeparator style={{ height: 1, marginHorizontal: 10, marginVertical: 5, backgroundColor: p.line }} />
          <ToolbarMenuItem label={tr("管理布局…")} onSelect={props.onManage} />
        </Menu>

        <ToolbarIconButton
          icon={uiIcon("plus", p.text2, 16)}
          label={tr("新建布局")}
          onPress={props.onCreate}
        />
        <View style={{ width: 1, height: 16, marginHorizontal: 3, backgroundColor: p.line2 }} />
        <ToolbarIconButton
          icon={undoIcon(props.canUndo ? p.text2 : p.text3, 16)}
          label={tr("撤销")}
          disabled={!props.canUndo}
          onPress={props.onUndo}
        />
        <ToolbarIconButton
          icon={redoIcon(props.canRedo ? p.text2 : p.text3, 16)}
          label={tr("重做")}
          disabled={!props.canRedo}
          onPress={props.onRedo}
        />
        <View style={{ width: 1, height: 16, marginHorizontal: 3, backgroundColor: p.line2 }} />
        <ToolbarIconButton
          icon={compactIcon(props.compact ? p.text : p.text2, 16)}
          label={tr("自动靠拢")}
          active={props.compact}
          onPress={props.onToggleCompact}
        />
      </View>

      {/* Keyboard hint bar */}
      {showHint() ? (
        <View class="absolute left-3 top-2.5 z-10 h-7 flex-row items-center gap-1.5" style={enterRise(4, 0, DUR[3]).style}>
          <View class="flex-row items-center gap-0.5">
            <Kbd label="↑" />
            <Kbd label="↓" />
            <Kbd label="←" />
            <Kbd label="→" />
          </View>
          <Text class="text-[11px]" style={{ color: p.text2 }}>{tr("移动")}</Text>
          <Text class="text-[11px]" style={{ color: p.text3 }}>·</Text>
          <Kbd label="Ctrl" />
          <Text class="text-[11px]" style={{ color: p.text2 }}>{tr("缩放")}</Text>
          <Text class="text-[11px]" style={{ color: p.text3 }}>·</Text>
          <Kbd label="⇧" />
          <Text class="text-[11px]" style={{ color: p.text2 }}>{tr("微调")}</Text>
        </View>
      ) : null}

      {/* Screen tiles */}
      {allRects().map(({ screen, key, rect }) => {
        const curFit = fit();
        const owner = props.cards.find((card) => card.device === screen.key.device);
        const android = screen.os === "android" || owner?.os === "android";
        const offline = owner?.section === "offline" || (android && owner?.logo !== "android_privileged");
        const pixels = screenPixels(screen);
        const papers = props.wallpapers;
        const image = offline
          ? undefined
          : papers[key] ?? Object.entries(papers).find(([k]) => k.startsWith(`${screen.key.device}:`))?.[1];
        const selected = props.selected === screen.key.device;
        const others = allRects().filter((item) => item.key !== key).map((item) => item.rect);
        const radii = computeCornerRadii(rect, others, SCREEN_R);
        const width = Math.max(72, rect.w * curFit.scale);
        const height = Math.max(48, rect.h * curFit.scale);
        const left = curFit.ox + rect.x * curFit.scale;
        const top = curFit.oy + rect.y * curFit.scale;

        return (
          <View
            class="absolute"
            style={{
              left: selected ? left - 4.5 : left,
              top: selected ? top - 4.5 : top,
              width: selected ? width + 9 : width,
              height: selected ? height + 9 : height,
              zIndex: selected ? 4 : 2,
            }}
          >
            {selected ? (
              <View
                class="absolute inset-0"
                style={{
                  borderRadius: radii.borderTopLeftRadius + 4.5,
                  borderTopLeftRadius: radii.borderTopLeftRadius + 4.5,
                  borderTopRightRadius: radii.borderTopRightRadius + 4.5,
                  borderBottomLeftRadius: radii.borderBottomLeftRadius + 4.5,
                  borderBottomRightRadius: radii.borderBottomRightRadius + 4.5,
                  borderWidth: 2,
                  borderColor: p.accent,
                  backgroundColor: p.well,
                  ...enterPop(0.96, 0, "default").style,
                }}
              />
            ) : null}
            <View
              class="absolute overflow-hidden"
              style={{
                left: selected ? 4.5 : 0,
                top: selected ? 4.5 : 0,
                width,
                height,
                ...radii,
                borderWidth: selected ? 0 : 1,
                borderColor: offline ? p.line2 : withAlpha(p.text, p.dark ? 0.14 : 0.08),
                cursor: activeDrag()?.device === screen.key.device && activeDrag()?.mode === "move" ? "grabbing" : "grab",
                boxShadow: p.dark ? "0 4px 14px rgba(0,0,0,0.35)" : "0 4px 12px rgba(20,22,30,0.12)",
                ...(activeDrag() ? {} : trEase("border-radius, box-shadow", DUR[3], "out")),
              }}
              onPressDown={(event) => {
                props.onSelect(screen.key.device);
                startDrag(screen.key.device, "move", event.pagePosition.x, event.pagePosition.y);
              }}
            >
              <HostContextMenu
                id={`screen:${key}`}
                fill
                trigger={
                  <View class="flex-1">
                    {image ? (
                      <Image src={image} class="absolute inset-0" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <View class="absolute inset-0" style={{ backgroundColor: p.offlineBg }} />
                    )}
                    <View class="flex-1 items-center justify-center">
                      <View
                        class="flex-row items-center gap-2 rounded-[10px] px-2.5 py-[5px]"
                        style={{
                          backgroundColor: offline ? withAlpha(p.card, 0.92) : withAlpha(p.pop, p.dark ? 0.88 : 0.94),
                          borderWidth: 1,
                          borderColor: p.line,
                          boxShadow: "0 2px 8px rgba(0,0,0,0.14)",
                        }}
                      >
                        {offline ? (
                          <Image src={offlineMonitorIcon(p.text3)} style={{ width: 15, height: 15 }} />
                        ) : android ? (
                          <Image src={osLogo("android", p, { logo: owner?.logo, knock: p.pop })} style={{ width: 16, height: 12 }} />
                        ) : null}
                        <View class="items-center">
                          <Text class="line-clamp-1 text-[12px] font-semibold" style={{ color: offline ? p.text2 : p.text }}>
                            {owner?.name ?? screen.device_name}
                          </Text>
                          {pixels.w > 0 && pixels.h > 0 ? (
                            <Text class="font-mono text-[10.5px]" style={{ color: p.text2 }}>
                              {pixels.w} × {pixels.h}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  </View>
                }
              >
                <ScreenMenuItems screen={screen} />
              </HostContextMenu>
            </View>
          </View>
        );
      })}

      {/* 4 corner resize handles for selected computer */}
      {selectedGroupBox() && props.selected ? (
        CORNERS.map((corner) => {
          const box = selectedGroupBox()!;
          const curFit = fit();
          const left = curFit.ox + box.x * curFit.scale;
          const top = curFit.oy + box.y * curFit.scale;
          const width = box.w * curFit.scale;
          const height = box.h * curFit.scale;
          const hx = corner[1] === "e" ? left + width + HANDLE_GAP - 15 : left - HANDLE_GAP - 3;
          const hy = corner[0] === "s" ? top + height + HANDLE_GAP - 15 : top - HANDLE_GAP - 3;
          const activeHandle = activeDrag()?.mode === "resize" && activeDrag()?.corner === corner;
          const hot = hoverCorner() === corner || activeHandle;
          return (
            <View
              class="absolute z-20 items-center justify-center"
              style={{
                left: hx,
                top: hy,
                width: 18,
                height: 18,
                opacity: hot ? 1 : 0.45,
                transform: [{ scale: hot ? 1.08 : 1 }],
                cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
                ...(activeDrag() ? {} : trEase("opacity, transform", DUR[2], "out")),
              }}
              onMouseEnter={() => hoverCorner.set(corner)}
              onMouseLeave={() => { if (hoverCorner() === corner) hoverCorner.set(null); }}
              onPressDown={(event) => {
                startDrag(props.selected!, "resize", event.pagePosition.x, event.pagePosition.y, corner);
              }}
            >
              <Image src={cornerArcSvg(corner, hot ? p.accent : p.text3)} style={{ width: 18, height: 18 }} />
            </View>
          );
        })
      ) : null}

      {!list().length ? (
        <View class="flex-1 items-center justify-center">
          <Text class="text-[13px]" style={{ color: p.text3 }}>{tr("没有可共享的屏幕")}</Text>
        </View>
      ) : null}
    </View>
  );
}

function ToolbarIconButton(props: {
  icon: string;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const p = palette();
  const hovered = signal(false);
  const pressed = signal(false);
  return (
    <Button
      class="h-7 w-7 items-center justify-center rounded-full"
      style={{
        backgroundColor: props.active ? p.line2 : hovered() && !props.disabled ? p.hover : "transparent",
        opacity: props.disabled ? 0.38 : 1,
        transform: [{ scale: pressed() ? 0.9 : 1 }],
        ...trEase("background-color, opacity, transform", DUR[1], "out"),
      }}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      tooltip={tip(props.label)}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => { hovered.set(false); pressed.set(false); }}
      onPressDown={() => pressed.set(true)}
      onPressUp={() => pressed.set(false)}
      onPress={props.onPress}
    >
      <Image src={props.icon} style={{ width: 16, height: 16 }} />
    </Button>
  );
}

function ToolbarMenuItem(props: { label: string; checked?: boolean; onSelect: () => void }) {
  const p = palette();
  const hovered = signal(false);
  return (
    <MenuItem
      class="h-9 flex-row items-center justify-between gap-3 rounded-[12px] px-2.5"
      style={{
        backgroundColor: hovered() ? p.hover : "transparent",
        ...trEase("background-color", DUR[1], "out"),
      }}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onSelect={props.onSelect}
    >
      <Text class="text-[13.5px]" style={{ color: p.text }}>{props.label}</Text>
      {props.checked ? <Image src={menuCheckIcon(p.accent)} style={{ width: 15, height: 15 }} /> : <View class="h-3.5 w-3.5" />}
    </MenuItem>
  );
}
