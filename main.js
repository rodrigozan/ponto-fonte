const { app, BrowserWindow, ipcMain, shell, Menu } = require("electron");
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const dataFile = () => path.join(app.getPath("userData"), "pontos.json");

function savePunches(list) {
  const tmp = dataFile() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), "utf8");
  fs.renameSync(tmp, dataFile());
}

function loadPunches() {
  let text;
  try { text = fs.readFileSync(dataFile(), "utf8"); }
  catch (e) { if (e.code === "ENOENT") return []; throw e; }
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error("Arquivo de pontos inválido");
  let changed = false;
  for (const p of list) if (!p.id) { p.id = randomUUID(); changed = true; }
  if (changed) savePunches(list);
  return list;
}

function checkAt(at) {
  const t = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(t)) throw new Error("Horário inválido");
  if (t > Date.now() + 60000) throw new Error("Horário no futuro");
  return new Date(t).toISOString();
}

function addPunch(punch) {
  const list = loadPunches();
  list.push({ id: randomUUID(), at: checkAt(punch.at), lat: punch.lat ?? null, lon: punch.lon ?? null });
  savePunches(list);
  return list;
}

function insertPunch(at) {
  const list = loadPunches();
  list.push({ id: randomUUID(), at: checkAt(at), lat: null, lon: null, manual: true });
  savePunches(list);
  return list;
}

function updatePunch(id, at) {
  const list = loadPunches();
  const p = list.find(x => x.id === id);
  if (!p) throw new Error("Ponto não encontrado");
  const next = checkAt(at);
  if (!p.manual && !p.editedFrom) p.editedFrom = p.at;
  if (!p.manual) p.edited = true;
  p.at = next;
  savePunches(list);
  return list;
}

const PS_LOCATION = [
  "Add-Type -AssemblyName System.Device",
  "$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High)",
  "$null = $w.TryStart($false, [TimeSpan]::FromSeconds(10))",
  "$i = 0",
  "while ($w.Position.Location.IsUnknown -and $w.Permission -ne 'Denied' -and $i -lt 50) { Start-Sleep -Milliseconds 200; $i++ }",
  "$l = $w.Position.Location",
  "if (-not $l.IsUnknown) { $c = [Globalization.CultureInfo]::InvariantCulture; [Console]::Out.Write($l.Latitude.ToString($c) + ';' + $l.Longitude.ToString($c)) }",
  "$w.Stop()"
].join("\n");

function getLocation() {
  return new Promise(resolve => {
    const encoded = Buffer.from(PS_LOCATION, "utf16le").toString("base64");
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true, timeout: 25000 }, (error, stdout) => {
        const m = String(stdout).trim().match(/^(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)$/);
        resolve(!error && m ? { latitude: Number(m[1]), longitude: Number(m[2]) } : null);
      });
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 440, height: 760, minWidth: 360, minHeight: 600,
    title: "Ponto", backgroundColor: "#f4f6f7", show: false,
    icon: path.join(__dirname, "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js") }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://www.google.com/maps")) shell.openExternal(url);
    return { action: "deny" };
  });
  win.once("ready-to-show", () => win.show());
  win.loadFile(path.join(__dirname, "index.html"));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    ipcMain.handle("punches:load", () => loadPunches());
    ipcMain.handle("punches:add", (_e, punch) => addPunch(punch));
    ipcMain.handle("punches:insert", (_e, at) => insertPunch(at));
    ipcMain.handle("punches:update", (_e, id, at) => updatePunch(id, at));
    ipcMain.handle("location:get", () => getLocation());
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
}
