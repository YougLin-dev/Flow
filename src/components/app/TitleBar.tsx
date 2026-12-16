import { Button, TitleBar as Bar } from "nsh/base";
import { colorScheme, computed, Image, platform, signal, Text, View } from "nsh";
import { currentWindow, isAvailable, Menu as DesktopMenu, type MenuItem } from "nsh/desktop";
import appIcon from "../../assets/icons/32x32.png";
import pinLight from "../../assets/pin-light.png";
import pinDark from "../../assets/pin-dark.png";
import pinActive from "../../assets/pin-active.png";

/**
 * The app bar's height: `nsh.json`'s `window.titleBar.height`, which every
 * `<Window>` repeats. The bar is this tall from its first frame; the
 * official row grows it when the platform reports a taller area.
 */
const TITLEBAR_HEIGHT = 32;

export interface TitleBarProps {
  /** The open project's name; absent on the projects screen and legacy path. */
  title?: (() => string | undefined) | undefined;
  /** Shows the Projects window, when the app has a managed root. */
  onOpenProjects?: (() => void) | undefined;
  /** Creates a project from anywhere in the app. */
  onNewProject?: (() => void) | undefined;
  /** Shows the Settings window. */
  onOpenSettings?: (() => void) | undefined;
}

/**
 * The app-drawn title bar, one per window: NSH's `TitleBar` row, which drags
 * the window, double-clicks as the system's bar does and keeps its content
 * clear of the system window controls, holding Flow's own. `nsh.json` hides
 * the system bar before the first frame; the system keeps its window
 * controls (traffic lights on macOS, caption buttons on Windows and GTK).
 * The pin button keeps that window above the others, and its `⋯` opens the
 * app's small menu.
 */
export function TitleBar(props: TitleBarProps) {
  // Per window, as the level it sets is: one project's pin does not lift
  // another's window.
  const pinned = signal(false);
  // NSH sets a window level on macOS and Windows, not on Linux; do not offer
  // a control whose state the window manager would not honor.
  const pinnable = platform.os !== "linux";
  // Off the desktops (a phone, the web page) `<Window>` degrades to its
  // content in the one surface; there is no window to ask about.
  const win = isAvailable ? currentWindow() : null;
  // The window is captured while rendering; the core sends the level once and
  // again only when it changes.
  win?.set({ level: pinned() ? "floating" : "normal" });
  // Where the system keeps its controls on the right (Windows, GTK), the pin
  // and `⋯` lane ends exactly where they begin, so it reads as part of them.
  // Where it does not (macOS), the bar keeps its usual margin. The area
  // arrives after the first frame, so the style reads it through a `computed`.
  const trailingMargin = computed(() => ((win?.titleBar().right ?? 0) > 0 ? 0 : 8));

  const togglePinned = (): void => {
    if (!pinnable) return;
    const next = !pinned();
    pinned.set(next);
    win?.set({ level: next ? "floating" : "normal" });
  };

  const openMenu = (): void => {
    const items: MenuItem[] = [];
    if (props.onNewProject) {
      items.push({
        label: "New Project…",
        shortcut: "mod+n",
        onSelect: props.onNewProject,
      });
    }
    if (props.onOpenProjects) {
      items.push({
        label: "Open Projects",
        shortcut: "mod+shift+o",
        onSelect: props.onOpenProjects,
      });
    }
    if (props.onOpenSettings) {
      items.push({ label: "Settings…", shortcut: "mod+,", onSelect: props.onOpenSettings });
    }
    items.push({ type: "separator" }, { role: "quit" });
    void DesktopMenu.popup(items);
  };

  return (
    <Bar
      testID="title-bar"
      class="border-b border-border bg-card"
      style={{ height: TITLEBAR_HEIGHT }}
    >
      <View
        class="min-w-0 flex-1 flex-row items-center overflow-hidden"
        // The row steps aside for the system controls itself; this is the
        // app's own margin from the window's left edge.
        style={{ paddingLeft: 8 }}
      >
        <Image class="shrink-0" src={appIcon} style={{ width: 18, height: 18 }} />
        <Text class="ml-2 shrink-0 text-sm font-semibold text-card-foreground">Flow</Text>
        <Text
          class="ml-2 min-w-0 text-xs text-muted-foreground"
          style={{ numberOfLines: 1, textOverflow: "ellipsis" }}
        >
          {props.title?.() ?? "Native canvas · NSH"}
        </Text>
      </View>
      {pinnable && (
        <Button
          testID="pin-window"
          accessibilityLabel={pinned() ? "Unpin window" : "Pin window on top"}
          selected={pinned()}
          onPress={togglePinned}
          class="items-center justify-center hover:bg-titlebar-hover active:bg-titlebar-active focus-visible:bg-accent"
          classList={{ "bg-titlebar-pinned": pinned() }}
          // 46 points is the width of one Windows caption button, so the pin
          // lane reads as part of the system controls.
          style={{ width: 46, height: "100%" }}
        >
          <Image
            src={pinned() ? pinActive : colorScheme() === "dark" ? pinLight : pinDark}
            style={{ width: 15, height: 13, objectFit: "contain", objectPosition: "center" }}
          />
        </Button>
      )}
      <Button
        testID="window-menu"
        accessibilityLabel="Window menu"
        hasPopup
        onPress={openMenu}
        class="items-center justify-center hover:bg-titlebar-hover active:bg-titlebar-active focus-visible:bg-accent"
        style={{ width: 46, height: "100%", marginRight: trailingMargin() }}
      >
        <Text class="text-base text-card-foreground">⋯</Text>
      </Button>
    </Bar>
  );
}
