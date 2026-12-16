/**
 * Platform tests: the window, native input, real rendering and desktop APIs.
 * These run headless in `bun run test` and on this machine's desktop host in
 * `bun run test:host`; every other test file is headless-only.
 */
import { type App, expect, open, type OpenOptions, test } from "nsh/test";
import { closeProjectWindow, projectWindowId, waitForProjectWindow } from "./test-support/windows";

/** Opens the composer of a seed node through search. */
const selectSeed = async (app: App, query: string, testId: string): Promise<void> => {
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("label:Search cards"));
  await app.type("label:Search cards", query);
  await app.waitUntil(() => app.shows(testId));
  // Enter opens the active result, as the palette's footer says. On the
  // test host the first synthetic pointer press is lost once the window is
  // taller than the display, and the palette's pointer path is covered by
  // "searches cards and reveals the chosen one"; these tests are about the
  // composer.
  await app.submit("label:Search cards");
};

/**
 * Opens the app with the probe a test reads the camera scale from. The real
 * host has a data directory, which now starts on the project list; these
 * tests cover the legacy single-document canvas, so they name its database.
 */
const openApp = (options: OpenOptions = {}): Promise<App> =>
  open("./App.tsx", {
    ...options,
    host: {
      ...options.host,
      params: {
        ...options.host?.params,
        databasePath: process.dataDir ? `${process.dataDir}/flow.db` : ":memory:",
        flowZoomProbe: 1,
        flowSelectionProbe: 1,
      },
    },
  });

/**
 * The composer always sits directly below its card and a revealed card is
 * centered, so its full sheet needs a stage taller than the default phone.
 */
const openTallApp = (): Promise<App> => openApp({ width: 900, height: 1300 });

const percentOf = (app: App): number => {
  const value = app.value("id:zoom-probe");
  return value ? Number(value) : Number.NaN;
};

const canvasState = (app: App): { selected: number; composing: boolean } => {
  const [selected = "0", composing = "0"] = (app.value("id:canvas-probe") ?? "").split(";");
  return { selected: Number(selected), composing: composing === "1" };
};

const selectedOf = (app: App): number => canvasState(app).selected;

const composingOf = (app: App): boolean => canvasState(app).composing;

test("renames the open project and updates the title bar", async () => {
  const root = `.nsh/projects-host-rename-${Date.now()}`;
  const app = await open("./App.tsx", {
    host: { params: { projectsRoot: root, flowZoomProbe: 1 } },
  });
  await app.waitUntil(() => app.shows("id:projects-page"));
  await app.press("id:new-project");
  await app.waitUntil(() => app.shows("id:project-title"));
  await app.type("id:project-title", "Before rename");
  await app.press("id:project-submit");
  await app.waitUntil(() => app.shows("id:rename-project"));
  // The app-drawn title bar exists only on a desktop host; the headless run
  // of this file cannot see it.
  if (!app.shows("id:title-bar")) return;
  // The title bar names the open project, then follows the live rename.
  await app.waitUntil(() => app.shows("text:Before rename"));
  await app.press("id:rename-project");
  await app.waitUntil(() => app.shows("id:project-rename-title"));
  await app.clear("id:project-rename-title");
  await app.type("id:project-rename-title", "After rename");
  await app.press("id:project-rename-submit");
  await app.waitUntil(() => !app.shows("id:project-rename-dialog"));
  await app.waitUntil(() => app.shows("text:After rename"));
  expect(app.texts()).not.toContain("Before rename");
});

test("a project dialog opens with the keyboard in its name field", async () => {
  const root = `.nsh/projects-host-focus-${Date.now()}`;
  const app = await open("./App.tsx", {
    host: { params: { projectsRoot: root, flowZoomProbe: 1 } },
  });
  await app.waitUntil(() => app.shows("id:projects-page"));
  await app.press("id:new-project");
  await app.waitUntil(() => app.shows("id:project-title"));

  // Only a real desktop host focuses its views; the headless run draws
  // nothing and rejects its screenshot.
  const drawsWindow = await app.screenshot().then(
    () => true,
    () => false,
  );
  if (!drawsWindow) return;

  // The dialog's `autoFocus` field has the keyboard as it opens, so a name
  // can be typed straight away. NSH leaves a dialog's focus to such a field;
  // without one it would move the focus to the dialog's first control.
  await app.keyboard.press("x");
  await app.waitUntil(() => app.value("id:project-title") === "x");
});

test("shows the flow canvas", async () => {
  const app = await openApp();
  await app.waitUntil(() => percentOf(app) > 0);
  expect(app.shows("id:flow-canvas")).toBe(true);
  const texts = app.texts();
  expect(texts).toContain("Flow");
  expect(texts).toContain("Native canvas · NSH");
  expect(app.shows("label:Fit")).toBe(true);
});

test("box-selects a card", async () => {
  const app = await openApp();
  await app.waitUntil(() => percentOf(app) > 0);
  const scale = percentOf(app) / 100;

  // Start off the connector that sits between the two cards: a press on it
  // selects the edge. Moving the flow with an arrow leaves the box-select on
  // empty canvas.
  await app.keyboard.press("down");

  await app.drag("id:flow-canvas", {
    x: -260 * scale,
    y: -100 * scale,
  });
  await app.waitUntil(() => selectedOf(app) === 1);
  expect(selectedOf(app)).toBe(1);
  // One card is a normal selection: no group frame around it.
  expect(app.shows("id:selection-frame")).toBe(false);
});

test("zooms with the platform modifier", async () => {
  // The headless default is Apple, where `mod` is Command; this is the
  // Windows/Linux Control mapping through the same binding.
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);
  const fitted = percentOf(app);

  await app.keyboard.press("mod+=");
  await app.waitUntil(() => percentOf(app) > fitted);
  expect(percentOf(app)).toBeGreaterThan(fitted);
});

test("drags a card through the canvas pointer surface", async () => {
  const app = await openApp();
  await app.waitUntil(() => percentOf(app) > 0);

  // Reveal and centre the seed text card, then close its composer so the
  // press lands on the card itself.
  await selectSeed(app, "Text", "id:search-result-seed-text");
  await app.waitUntil(() => app.shows("id:node-composer"));
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:node-composer"));

  // The revealed card sits at the canvas centre. Drag it far enough that the
  // old centre is empty: pressing there afterwards must select nothing, so
  // the move went through the native pointer surface and committed.
  await app.drag("id:flow-canvas", { x: 400, y: 260 });
  await app.waitUntil(() => selectedOf(app) === 1);
  // The press that started the drag landed on the selected card, which opens
  // its composer again; close the sheet so the canvas takes the next press.
  await app.waitUntil(() => composingOf(app));
  await app.keyboard.press("escape");
  await app.waitUntil(() => !composingOf(app));
  // A click on the now-empty centre clears the selection; the canvas's
  // pointer surface listens to touch and mouse events, not to `onPress`.
  await app.drag("id:flow-canvas", { x: 0, y: 0 });
  await app.waitUntil(() => selectedOf(app) === 0);
});

test("drags an upload card on the canvas", async () => {
  // The headless/host screen lays views out without the camera transform, so
  // the centred card needs a window wide enough for its world rectangle.
  const app = await openApp({ width: 900 });
  await app.waitUntil(() => percentOf(app) > 0);

  // The upload card's button layer sits above the canvas surface; a press on
  // the card body away from the button must still start a canvas drag.
  await app.press("id:add-upload-node");
  await app.waitUntil(() => selectedOf(app) === 1);
  await app.waitUntil(() => app.shows("id:upload-node-button"));

  await app.drag("id:flow-canvas", { x: 300, y: 200 });
  // The card left the centre, so a click there clears the selection: the
  // drag reached the native canvas through the button's layer.
  await app.drag("id:flow-canvas", { x: 0, y: 0 });
  await app.waitUntil(() => selectedOf(app) === 0);
});

test("searches cards and reveals the chosen one", async () => {
  const app = await openApp();
  await app.waitUntil(() => percentOf(app) > 0);

  // Move the flow off screen first: revealing the hit must pan back to it.
  // Each press is its own keydown/keyup, so they are sent one at a time.
  const panRight = async (remaining: number): Promise<void> => {
    if (remaining === 0) return;
    await app.keyboard.press("right");
    await panRight(remaining - 1);
  };
  await panRight(15);

  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("label:Search cards"));
  await app.type("label:Search cards", "Image");
  await app.waitUntil(() => app.shows("id:search-result-seed-image"));

  await app.press("id:search-filter-image");
  await app.waitUntil(() => app.shows("id:search-result-seed-image"));

  await app.press("id:search-result-seed-image");
  await app.waitUntil(() => selectedOf(app) === 1);
  expect(app.shows("label:Search cards")).toBe(false);
});

test("shows the desktop title bar instead of the brand card", async () => {
  // Headless iOS has no window; the desktop targets mount the title bar. The
  // Linux host has a title bar too, but no pin control (NSH cannot set a
  // window level there), so branch on the bar itself, not the pin label.
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);

  if (app.shows("id:title-bar")) {
    expect(app.shows("id:brand-card")).toBe(false);
    // One wordmark: the title bar replaced the floating brand card.
    expect(app.count("text:Flow")).toBe(1);

    // The bar survives the narrowest phone-sized and a wide desktop window.
    await app.setViewport(360, 640);
    expect(app.shows("id:title-bar")).toBe(true);
    await app.setViewport(1200, 800);
    expect(app.shows("id:title-bar")).toBe(true);
  } else {
    expect(app.shows("id:brand-card")).toBe(true);
  }
});

test("opens a managed project in a window of its own on this host", async () => {
  const root = `.nsh/projects-host-window-${Date.now()}`;
  const app = await open("./App.tsx", {
    platform: "windows",
    host: { params: { projectsRoot: root, flowZoomProbe: 1 } },
  });
  await app.waitUntil(() => app.shows("id:projects-page"));

  await app.press("id:new-project");
  await app.waitUntil(() => app.shows("id:project-title"));
  await app.type("id:project-title", "Host window");
  await app.press("id:project-submit");
  await waitForProjectWindow(app);
  await app.waitUntil(() => percentOf(app) > 0);
  // Projects left the desktop while the project's window took its place.
  await app.waitUntil(() => !app.shows("id:projects-page"));
  expect(app.shows("id:projects-page")).toBe(false);
  // The project's name is the window's title.
  if (app.shows("id:title-bar")) {
    await app.waitUntil(() => app.shows("text:Host window"));
    // The app's own bar hides the system one on this window too, not only on
    // the first window `nsh.json` configures.
    const id = projectWindowId(app);
    await app.waitUntil(() => {
      const state = id === null ? null : app.window(id)?.state();
      return state !== null && state.bounds.size.height - state.contentBounds.size.height < 15;
    });
  }

  await closeProjectWindow(app);
  await app.waitUntil(() => app.shows("id:projects-page"));
});

test("hides the system title bar under the app's own", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);

  // Headless and phone hosts draw no system window chrome.
  if (!app.shows("id:title-bar")) return;

  // A hidden title bar leaves only the window's resize border between its
  // frame and its content; a system title bar left showing (a denied
  // `titleBar` set, say) adds its caption height. Both are reported in
  // points, so the gap does not depend on the display's scale.
  await app.waitUntil(() => {
    const state = app.window("document").state();
    return state !== null && state.bounds.size.height - state.contentBounds.size.height < 15;
  });
});

test("keeps the window menu clear of the system caption buttons", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);

  if (!app.shows("id:window-menu")) return;
  // The headless run draws no window and reports no system controls, so only
  // the host shows that the bar steps aside for the caption buttons.
  const drawsWindow = await app.screenshot().then(
    () => true,
    () => false,
  );
  if (!drawsWindow) return;

  // Windows keeps three caption buttons, 46 points each, over the top right
  // corner of the app's content. The bar's `⋯` must end where they begin: a
  // bar laid out before the platform reported them sits underneath, where
  // the system takes its presses.
  const bar = app.layout("id:title-bar");
  const menu = app.layout("id:window-menu");
  const room = bar === null || menu === null ? 0 : bar.x + bar.width - (menu.x + menu.width);
  expect(room).toBeGreaterThanOrEqual(46 * 3 - 0.5);
});

test("opens the window menu from the title bar on this host", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);
  if (!app.shows("id:window-menu")) return;

  await app.press("id:window-menu");
  await app.waitUntil(() => app.menu() !== null);
  const labels = (app.menu() ?? []).map((item) => item.label);
  expect(labels).toContain("Settings…");
  await app.closeMenu();
  await app.waitUntil(() => app.menu() === null);
});

test("a title bar control keeps no highlight after a press", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);
  const pin = "label:Pin window on top";

  // A web host owns the window; the app has no pin control there.
  if (!app.shows(pin)) return;

  // Only a real desktop's press gives its control the keyboard focus, so
  // only there does the state the press leaves exist. The host draws the
  // window; a headless run draws nothing and rejects its screenshot.
  const drawsWindow = await app.screenshot().then(
    () => true,
    () => false,
  );
  if (!drawsWindow) return;

  // The bar's controls show the pointer's states and the keyboard's
  // focus-visible: state only, so the click leaves only the control's own
  // (pinned) paint, as the system's caption buttons keep no focus highlight.
  const idle = app.viewStyle("id:pin-window")?.backgroundColor ?? null;
  await app.press(pin);
  await app.waitUntil(() => app.shows("label:Unpin window"));
  // Moving the pointer off the control clears its hover. A selected button
  // keeps its own pinned paint; it is not a keyboard-focus highlight.
  await app.hover("id:title-bar");
  const pressed = app.viewStyle("id:pin-window")?.backgroundColor ?? null;
  // The separate test below checks keyboard focus. Do not infer that focus
  // from the selected background, or pin a platform's Tab traversal here.
  expect(pressed).not.toBe(idle);
  // Also isolate the unselected state: no pinned paint can hide a leftover
  // focus background here.
  await app.press("label:Unpin window");
  await app.waitUntil(() => app.shows(pin));
  await app.hover("id:title-bar");
  expect(app.viewStyle("id:pin-window")?.backgroundColor ?? null).toBe(idle);
});

test("a title bar control shows the keyboard's focus", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);
  const menu = "id:window-menu";

  // A web host owns the window; the app has no title bar there.
  if (!app.shows(menu)) return;

  // Tab reaches the bar's controls before the canvas: the pin, then the
  // window menu, which shows the keyboard's focus (focus-visible:).
  await app.keyboard.press("tab");
  await app.keyboard.press("tab");
  expect(app.viewStyle(menu)?.backgroundColor ?? null).not.toBeNull();
});

test("pins and unpins the desktop window", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);
  const pin = "label:Pin window on top";

  // A web host owns the window; the app has no pin control there.
  if (!app.shows(pin)) return;

  await app.press(pin);
  await app.waitUntil(() => app.shows("label:Unpin window"));
  expect(app.shows(pin)).toBe(false);

  await app.press("label:Unpin window");
  await app.waitUntil(() => app.shows(pin));
});

test("repaints when the system appearance changes", async () => {
  const app = await openApp();
  await app.waitUntil(() => percentOf(app) > 0);

  // Repaints the native scene through the same effect a user's system uses.
  await app.setColorScheme("dark");
  await app.setColorScheme("light");

  expect(percentOf(app)).toBeGreaterThan(0);
  expect(app.texts()).toContain("Flow");
});

test("opens the canvas menu with a secondary click", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);

  await app.rightClick("id:flow-canvas");
  await app.waitUntil(() => app.shows("id:canvas-menu"));
  await app.press("id:context-add-text");
  await app.waitUntil(() => selectedOf(app) === 1);
});

test("opens the canvas menu after a click on the canvas", async () => {
  const app = await openApp({ platform: "windows" });
  await app.waitUntil(() => percentOf(app) > 0);

  // The click's touch end (NSH reports a mouse press to `onTouch` listeners
  // too) must not swallow the secondary press that follows it.
  await app.drag("id:flow-canvas", { x: 0, y: 0 });
  await app.rightClick("id:flow-canvas");
  await app.waitUntil(() => app.shows("id:canvas-menu"));
});

test("runs the seeded image node and records its mock batch", async () => {
  const app = await openTallApp();
  await app.waitUntil(() => percentOf(app) > 0);

  await selectSeed(app, "Image", "id:search-result-seed-image");
  await app.waitUntil(() => app.shows("id:composer-run"));

  await app.press("id:composer-run");
  await app.waitUntil(() => app.texts().some((text) => text.endsWith("Done")));
  expect(app.texts().some((text) => text.endsWith("Done"))).toBe(true);
});

test("loads a blob image through the asset cache", async () => {
  const app = await openApp({
    width: 900,
    height: 1300,
    platform: "windows",
    host: { params: { flowImageLoadProbe: 1 } },
  });
  await app.waitUntil(() => percentOf(app) > 0);

  await selectSeed(app, "Image", "id:search-result-seed-image");
  await app.waitFor("id:composer-run");

  // Headless never loads images (no onLoad comes), so its run only proves
  // the probe exists and reported nothing; the Windows host proves the load.
  // A headless app still reports a desktop title bar for `platform:
  // "windows"`, so the missing screenshot platform is what tells the two
  // apart before the run: only a real platform draws the window.
  const picture = await app.screenshot().then(
    (png) => png,
    () => null,
  );
  if (picture === null) {
    expect(app.shows("id:composer-run")).toBe(true);
    await app.waitFor("id:image-load-probe");
    expect(app.value("id:image-load-probe")).toBe("");
    return;
  }
  expect(picture.length).toBeGreaterThan(0);

  await app.press("id:composer-run");
  await app.waitUntil(() => app.texts().some((text) => text.endsWith("Done")));
  await app.waitUntil(
    () => {
      const parts = (app.value("id:image-load-probe") ?? "").split(";");
      return (
        parts[0] === "load" &&
        parts[1] === "seed-image" &&
        (parts[2] ?? "").startsWith("blob:") &&
        Number(parts[3]) > 0 &&
        Number(parts[4]) > 0
      );
    },
    { timeout: 15000 },
  );

  const report = app.value("id:image-load-probe") ?? "";
  expect(report).not.toMatch(/^error;/);
  expect(report).not.toContain("error;seed-image");
  const parts = report.split(";");
  expect(parts).toHaveLength(6);
  expect(parts[0]).toBe("load");
  expect(parts[1]).toBe("seed-image");
  expect(new URL(parts[2] ?? "").protocol).toBe("blob:");
  expect(Number.isFinite(Number(parts[3]))).toBe(true);
  expect(Number.isFinite(Number(parts[4]))).toBe(true);
  expect(Number(parts[3])).toBeGreaterThan(0);
  expect(Number(parts[4])).toBeGreaterThan(0);
});
