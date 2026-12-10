using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class DesktopForeground
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);

    private delegate bool WindowCallback(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

    private static long widgetHandle;

    private static bool HasVisibleApp(uint shellProcess)
    {
        bool found = false;
        var widget = new IntPtr(Interlocked.Read(ref widgetHandle));
        EnumWindows((window, data) =>
        {
            if (window == widget || !IsWindowVisible(window) || IsIconic(window)) return true;
            const int toolWindow = 0x80, noActivate = 0x08000000;
            if ((GetWindowLong(window, -20) & (toolWindow | noActivate)) != 0) return true;
            var owner = GetAncestor(window, 3);
            if (owner != IntPtr.Zero && owner != window) return true;
            uint process;
            GetWindowThreadProcessId(window, out process);
            if (process == shellProcess)
            {
                var name = new StringBuilder(128);
                GetClassName(window, name, name.Capacity);
                var type = name.ToString();
                if (type == "Progman" || type == "WorkerW" || type == "Shell_TrayWnd" ||
                    type == "Shell_SecondaryTrayWnd") return true;
            }
            const int cloakedAttribute = 14;
            int cloaked;
            if (DwmGetWindowAttribute(window, cloakedAttribute, out cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
            found = true;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    private static bool IsDesktop(IntPtr window, StringBuilder name)
    {
        var shell = GetShellWindow();
        if (shell == IntPtr.Zero) return false;
        if (window == shell || window == GetDesktopWindow()) return true;
        uint shellProcess;
        GetWindowThreadProcessId(shell, out shellProcess);
        if (window == IntPtr.Zero || IsIconic(window) || !IsWindowVisible(window))
            return !HasVisibleApp(shellProcess);
        uint process;
        GetWindowThreadProcessId(window, out process);
        if (process == 0 || process != shellProcess) return false;
        GetClassName(window, name, name.Capacity);
        var type = name.ToString();
        if (type == "WorkerW" || type == "Progman") return true;
        // Show desktop and Minimize all can leave focus on the Windows taskbar.
        return (type == "Shell_TrayWnd" || type == "Shell_SecondaryTrayWnd") && !HasVisibleApp(shellProcess);
    }

    private static void Main()
    {
        // The app keeps stdin open. This exits when the app closes or is killed.
        var lifetime = new Thread(() =>
        {
            try
            {
                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    long handle;
                    if (long.TryParse(line, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out handle))
                        Interlocked.Exchange(ref widgetHandle, handle);
                }
            }
            finally { Environment.Exit(0); }
        });
        lifetime.IsBackground = true;
        lifetime.Start();

        var name = new StringBuilder(128);
        IntPtr last = IntPtr.Zero;
        bool lastDesktop = false, first = true;
        while (true)
        {
            var foreground = GetForegroundWindow();
            var owner = GetAncestor(foreground, 3);
            if (owner == IntPtr.Zero) owner = foreground;
            bool desktop = IsDesktop(owner, name);
            if (first || owner != last || desktop != lastDesktop)
            {
                Console.WriteLine((desktop ? "desktop " : "window ") + unchecked((ulong)owner.ToInt64()).ToString("x"));
                Console.Out.Flush();
                last = owner;
                lastDesktop = desktop;
                first = false;
            }
            Thread.Sleep(80);
        }
    }
}
