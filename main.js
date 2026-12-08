const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require("electron");
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const TABLE = "pontos";
const PAGE = 1000;
let client = null;

function loadEnvFiles() {
  for (const dir of [__dirname, app.getPath("userData")]) {
    try { process.loadEnvFile(path.join(dir, ".env")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  }
}

function loadConfig() {
  loadEnvFiles();
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Defina as variáveis de ambiente SUPABASE_URL e SUPABASE_SECRET_KEY (ou um arquivo .env).");
  return { url, key };
}

function db() {
  if (!client) {
    const { url, key } = loadConfig();
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}

function fail(error) {
  if (error) throw new Error(error.message);
}

function fromRow(r) {
  const p = { id: r.id, at: new Date(r.at).toISOString(), lat: r.lat, lon: r.lon };
  if (r.manual) p.manual = true;
  if (r.edited) p.edited = true;
  if (r.edited_from) p.editedFrom = new Date(r.edited_from).toISOString();
  return p;
}

async function loadPunches() {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db().from(TABLE).select("*").order("at", { ascending: true }).range(from, from + PAGE - 1);
    fail(error);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out.map(fromRow);
}

function checkAt(at) {
  const t = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(t)) throw new Error("Horário inválido");
  if (t > Date.now() + 60000) throw new Error("Horário no futuro");
  return new Date(t).toISOString();
}

async function addPunch(punch) {
  const { error } = await db().from(TABLE).insert({ at: checkAt(punch.at), lat: punch.lat ?? null, lon: punch.lon ?? null });
  fail(error);
  return loadPunches();
}

async function insertPunch(at) {
  const { error } = await db().from(TABLE).insert({ at: checkAt(at), lat: null, lon: null, manual: true });
  fail(error);
  return loadPunches();
}

async function updatePunch(id, at) {
  const next = checkAt(at);
  const { data, error } = await db().from(TABLE).select("*").eq("id", id).maybeSingle();
  fail(error);
  if (!data) throw new Error("Ponto não encontrado");
  const patch = { at: next };
  if (!data.manual) {
    patch.edited = true;
    if (!data.edited_from) patch.edited_from = data.at;
  }
  const res = await db().from(TABLE).update(patch).eq("id", id);
  fail(res.error);
  return loadPunches();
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
    try { db(); } catch (e) { dialog.showErrorBox("Ponto", e.message); }
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
}
