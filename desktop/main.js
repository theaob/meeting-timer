// Windows app for the meeting timer. It shows the same page as the website,
// served from the repository root while developing and from the packaged
// copy in a build, and adds one thing the browser can't do: when a meeting
// starts, the window shrinks into a compact timer in the top-right corner
// that stays above every other window, including full-screen slide shows.
const { app, BrowserWindow, ipcMain, net, protocol, screen } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

const COMPACT = { width: 320, height: 210 };
const MARGIN = 16;

// The page's files: packaged next to the app in a build (see "extraResources"
// in package.json), or the repository root while developing.
const WEB_ROOT = app.isPackaged ? path.join(process.resourcesPath, "web") : path.join(__dirname, "..");

// Alerts must sound even if the last click was a while ago.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// The page uses JavaScript modules, which browsers won't load from file://
// URLs, so it is served from app://timer/ instead.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function serveWebRoot() {
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(WEB_ROOT, decodeURIComponent(pathname)));
    if (!file.startsWith(WEB_ROOT + path.sep)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

let win = null;
let normalBounds = null;

function createWindow() {
  win = new BrowserWindow({
    width: 900,
    height: 720,
    minWidth: 260,
    minHeight: 170,
    title: "Meeting Timer",
    backgroundColor: "#0d1117",
    icon: path.join(WEB_ROOT, "icons", "icon-512.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      // Keep the countdown and alerts running while minimised or covered.
      backgroundThrottling: false,
    },
  });
  win.loadURL("app://timer/index.html");
  // Links (none today) open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("closed", () => (win = null));
}

ipcMain.handle("set-compact", (_event, on) => {
  if (!win) return;
  if (on) {
    if (!win.isAlwaysOnTop()) normalBounds = win.getBounds();
    if (win.isMaximized()) win.unmaximize();
    if (win.isFullScreen()) win.setFullScreen(false);
    // "screen-saver" keeps it above full-screen apps such as slide shows.
    win.setAlwaysOnTop(true, "screen-saver");
    const { workArea } = screen.getDisplayMatching(win.getBounds());
    win.setBounds({
      x: workArea.x + workArea.width - COMPACT.width - MARGIN,
      y: workArea.y + MARGIN,
      ...COMPACT,
    });
  } else {
    win.setAlwaysOnTop(false);
    if (normalBounds) win.setBounds(normalBounds);
  }
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    serveWebRoot();
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
}
