// HomeOps desktop app. A small tray app built with Windows' own C# compiler
// (scripts/build-desktop-app.ps1; nothing is downloaded). It:
//   - starts the HomeOps server hidden (node scripts/serve.js on port 5180: this computer, and phones
//     on the same Wi-Fi after pairing with a code; see scripts/hub.js)
//   - opens HomeOps in its own app window (Edge app mode: no tabs, no address bar, its own profile)
//   - keeps a tray icon: Open HomeOps, server status, Open logs folder, Stop HomeOps and quit
//   - "HomeOps.exe --stop": closes the window, stops the server and quits the tray app
// Your records live in %LOCALAPPDATA%\HomeOps\data (homeops-data.json, plus daily copies in backups\),
// shared by the window and connected phones. The window's own profile is %LOCALAPPDATA%\HomeOps\window.
// Written for C# 5 (the compiler that ships with .NET Framework 4.x).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Management;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    public const string OpenEvent = "Local\\HomeOps-Open";
    public const string StopEvent = "Local\\HomeOps-Stop";

    [STAThread]
    static int Main(string[] args)
    {
        bool stop = Array.IndexOf(args, "--stop") >= 0;
        bool created;
        var mutex = new Mutex(true, "Local\\HomeOps-App", out created);
        var ctl = new Controller();
        if (!created)
        {
            // Already running. Open: bring the window forward (this click allows it), or ask the tray app to open one.
            if (!stop && Win.ActivateAppWindow(ctl.WindowProfile)) return 0;
            Win.AllowSetForegroundWindow(-1);
            try { EventWaitHandle.OpenExisting(stop ? StopEvent : OpenEvent).Set(); } catch { }
            return 0;
        }
        if (stop)
        {
            ctl.StopEverything(); // no tray app running: just make sure nothing is left behind
            return 0;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new TrayApp(ctl));
        GC.KeepAlive(mutex);
        return 0;
    }
}

// Finding the HomeOps window (an Edge app window using our own profile folder).
static class Win
{
    delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);

    // Edge processes started with our profile folder.
    public static List<int> ProfilePids(string profile)
    {
        var pids = new List<int>();
        try
        {
            using (var q = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='msedge.exe'"))
                foreach (ManagementObject o in q.Get())
                {
                    string cl = Convert.ToString(o["CommandLine"]) ?? "";
                    if (cl.IndexOf(profile, StringComparison.OrdinalIgnoreCase) >= 0) pids.Add(Convert.ToInt32(o["ProcessId"]));
                }
        }
        catch { }
        return pids;
    }

    static List<IntPtr> AppWindows(List<int> pids)
    {
        var found = new List<IntPtr>();
        if (pids.Count == 0) return found;
        EnumWindows((h, l) =>
        {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (!pids.Contains((int)pid) || !IsWindowVisible(h) || GetWindow(h, 4 /* GW_OWNER */) != IntPtr.Zero) return true;
            var cls = new StringBuilder(64);
            GetClassName(h, cls, 64);
            var title = new StringBuilder(256);
            GetWindowText(h, title, 256);
            if (cls.ToString().StartsWith("Chrome_WidgetWin") && title.Length > 0) found.Add(h);
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static bool ActivateAppWindow(string profile)
    {
        var windows = AppWindows(ProfilePids(profile));
        if (windows.Count == 0) return false;
        IntPtr w = windows[0];
        ShowWindow(w, IsIconic(w) ? 9 /* SW_RESTORE */ : 5 /* SW_SHOW */);
        SetForegroundWindow(w);
        return true;
    }

    // Ask the window to close like clicking its X, so the browser finishes saving; force it only if it won't.
    public static void CloseAppWindows(string profile, int waitMs)
    {
        foreach (var w in AppWindows(ProfilePids(profile))) PostMessage(w, 0x0010 /* WM_CLOSE */, IntPtr.Zero, IntPtr.Zero);
        var until = DateTime.Now.AddMilliseconds(waitMs);
        while (DateTime.Now < until && ProfilePids(profile).Count > 0) Thread.Sleep(300);
        foreach (int pid in ProfilePids(profile)) { try { Process.GetProcessById(pid).Kill(); } catch { } }
    }
}

// Starting / stopping the server and the app window.
class Controller
{
    public const int Port = 5180;
    public static readonly string Url = "http://127.0.0.1:" + Port + "/";
    public readonly string Root;     // the project folder (holds index.html and scripts/serve.js)
    public readonly string DataDir;  // %LOCALAPPDATA%\HomeOps: records (data), window profile, logs
    readonly string logs;
    Process server;
    volatile bool stopping;
    int quickCrashes;
    DateTime lastStart;
    public Action<string, bool> Notify = delegate { };

    public Controller()
    {
        Root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
        DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HomeOps");
        logs = Path.Combine(DataDir, "logs");
        Directory.CreateDirectory(logs);
    }

    public string LogsDir { get { return logs; } }
    public string WindowProfile { get { return Path.Combine(DataDir, "window"); } }

    public void Log(string line)
    {
        try { File.AppendAllText(Path.Combine(logs, "app.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + line + Environment.NewLine); } catch { }
    }

    // Is HomeOps answering on our port? (Checks the manifest, so another program on the port doesn't count.)
    public bool ServerUp()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Url + "manifest.webmanifest");
            req.Timeout = 2500;
            req.Proxy = null;
            using (var res = (HttpWebResponse)req.GetResponse())
            using (var r = new StreamReader(res.GetResponseStream()))
                return r.ReadToEnd().Contains("HomeOps");
        }
        catch { return false; }
    }

    static string NodeExe()
    {
        foreach (string dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try
            {
                string p = Path.Combine(dir.Trim().Trim('"'), "node.exe");
                if (dir.Trim().Length > 0 && File.Exists(p)) return p;
            }
            catch { }
        }
        string pf = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        return File.Exists(pf) ? pf : null;
    }

    public bool Start()
    {
        stopping = false;
        Log("start");
        StartServer();
        for (int i = 0; i < 40 && !ServerUp(); i++) Thread.Sleep(250);
        return ServerUp();
    }

    public void StartServer()
    {
        if (ServerUp()) { Log("server already running"); return; }
        string script = Path.Combine(Root, "scripts", "serve.js");
        if (!File.Exists(script)) { Notify("HomeOps files not found next to the app (" + script + ").", true); return; }
        string node = NodeExe();
        if (node == null) { Notify("Node.js is not installed, so HomeOps can't start. Install it from nodejs.org.", true); return; }
        string log = Path.Combine(logs, "server.log");
        try { if (File.Exists(log) && new FileInfo(log).Length > 2 * 1024 * 1024) { File.Copy(log, log + ".old", true); File.Delete(log); } } catch { }
        var psi = new ProcessStartInfo(node, "\"" + script + "\"")
        {
            WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
        };
        psi.EnvironmentVariables["PORT"] = Port.ToString();
        psi.EnvironmentVariables["HOST"] = "0.0.0.0"; // phones on the Wi-Fi too (they must pair first)
        psi.EnvironmentVariables["DATA_DIR"] = Path.Combine(DataDir, "data");
        try
        {
            var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
            DataReceivedEventHandler write = (s, e) => { if (e.Data != null) try { File.AppendAllText(log, e.Data + Environment.NewLine); } catch { } };
            p.OutputDataReceived += write;
            p.ErrorDataReceived += write;
            p.Exited += (s, e) => OnServerExit();
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            server = p;
            lastStart = DateTime.Now;
            Log("server started, pid " + p.Id);
        }
        catch (Exception e) { Log("server start: " + e.Message); Notify("Could not start the HomeOps server: " + e.Message, true); }
    }

    void OnServerExit()
    {
        if (stopping) return;
        quickCrashes = (DateTime.Now - lastStart).TotalSeconds < 30 ? quickCrashes + 1 : 0;
        Log("server stopped unexpectedly (quick crashes: " + quickCrashes + ")");
        if (quickCrashes >= 5) { Notify("The HomeOps server keeps stopping. Is port " + Port + " used by another program? See the logs (tray > Open logs folder).", true); return; }
        Thread.Sleep(3000);
        if (!stopping) StartServer();
    }

    static string EdgeExe()
    {
        string[] dirs = { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) };
        foreach (string d in dirs)
        {
            string p = Path.Combine(d, "Microsoft", "Edge", "Application", "msedge.exe");
            if (File.Exists(p)) return p;
        }
        return "msedge.exe";
    }

    // One window only: if it's already open, bring it to the front.
    public void OpenWindow()
    {
        if (Win.ActivateAppWindow(WindowProfile)) return;
        if (!ServerUp()) { Notify("HomeOps is still starting. Try again in a moment.", false); return; }
        try
        {
            string args = "--app=" + Url + " --user-data-dir=\"" + WindowProfile + "\" --no-first-run --no-default-browser-check --window-size=1280,860";
            Process.Start(new ProcessStartInfo(EdgeExe(), args) { UseShellExecute = false });
        }
        catch (Exception e) { Log("window: " + e.Message); Notify("Could not open the window: " + e.Message, true); }
    }

    // Our server, plus anything still listening on our port (e.g. left over from a crash).
    public void StopServer()
    {
        try { if (server != null && !server.HasExited) server.Kill(); } catch { }
        try
        {
            var psi = new ProcessStartInfo("netstat", "-ano -p TCP") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
            string text;
            using (var p = Process.Start(psi)) { text = p.StandardOutput.ReadToEnd(); p.WaitForExit(10000); }
            foreach (string line in text.Split('\n'))
            {
                string[] f = line.Trim().Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                int pid;
                if (f.Length >= 5 && (f[1] == "127.0.0.1:" + Port || f[1] == "0.0.0.0:" + Port) && f[3] == "LISTENING" && int.TryParse(f[4], out pid))
                {
                    try { var p = Process.GetProcessById(pid); if (p.ProcessName.Equals("node", StringComparison.OrdinalIgnoreCase)) p.Kill(); } catch { }
                }
            }
        }
        catch (Exception e) { Log("stop server: " + e.Message); }
        Log("server stopped");
    }

    public void StopEverything()
    {
        stopping = true;
        Log("stop");
        Win.CloseAppWindows(WindowProfile, 8000);
        StopServer();
        Log("stopped");
    }
}

// The tray icon and its menu.
class TrayApp : ApplicationContext
{
    readonly Controller ctl;
    readonly NotifyIcon tray;
    readonly SynchronizationContext ui;
    readonly ToolStripMenuItem serverItem = new ToolStripMenuItem("Server: …") { Enabled = false };
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 30000 };
    bool busy;

    public TrayApp(Controller controller)
    {
        ctl = controller;
        ui = new WindowsFormsSynchronizationContext();
        var menu = new ContextMenuStrip();
        menu.Items.Add(new ToolStripMenuItem("Open HomeOps", null, (s, e) => ctl.OpenWindow()) { Font = new Font(SystemFonts.MenuFont, FontStyle.Bold) });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(serverItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Open logs folder", null, (s, e) => Process.Start("explorer.exe", "\"" + ctl.LogsDir + "\"")));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Stop HomeOps and quit", null, (s, e) => StopAndQuit()));
        menu.Opening += (s, e) => Background(Refresh);

        Icon icon;
        try { icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { icon = SystemIcons.Application; }
        tray = new NotifyIcon { Icon = icon, Text = "HomeOps: starting…", ContextMenuStrip = menu, Visible = true };
        tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) ctl.OpenWindow(); };
        ctl.Notify = (msg, error) => Balloon(msg, error);

        // Other launches of the exe signal us: the HomeOps icon (open) or the Stop HomeOps icon.
        Listen(Program.OpenEvent, () => { if (!busy) ctl.OpenWindow(); });
        Listen(Program.StopEvent, StopAndQuit);

        timer.Tick += (s, e) => Background(Refresh);
        timer.Start();

        Background(() =>
        {
            busy = true;
            bool ok = ctl.Start();
            busy = false;
            Refresh();
            if (ok) ctl.OpenWindow();
        });
    }

    void Listen(string name, Action action)
    {
        var ev = new EventWaitHandle(false, EventResetMode.AutoReset, name);
        var t = new Thread(() => { while (true) { ev.WaitOne(); ui.Post(_ => action(), null); } }) { IsBackground = true };
        t.Start();
    }

    void Background(Action a) { ThreadPool.QueueUserWorkItem(_ => { try { a(); } catch (Exception e) { ctl.Log("error: " + e.Message); } }); }

    void Balloon(string msg, bool error)
    {
        ctl.Log((error ? "ERROR " : "") + msg);
        ui.Post(_ => { try { tray.ShowBalloonTip(4000, "HomeOps", msg, error ? ToolTipIcon.Warning : ToolTipIcon.Info); } catch { } }, null);
    }

    void Refresh()
    {
        bool up = ctl.ServerUp();
        ui.Post(_ =>
        {
            serverItem.Text = "Server: " + (up ? "running ✓" : busy ? "starting…" : "stopped");
            tray.Text = up ? "HomeOps: running" : busy ? "HomeOps: starting…" : "HomeOps: server stopped";
        }, null);
    }

    void StopAndQuit()
    {
        if (busy) return;
        busy = true;
        timer.Stop();
        ui.Post(_ => { tray.Text = "HomeOps: stopping…"; }, null);
        Background(() =>
        {
            ctl.StopEverything();
            ui.Post(_ => { tray.Visible = false; tray.Dispose(); ExitThread(); }, null);
        });
    }
}
