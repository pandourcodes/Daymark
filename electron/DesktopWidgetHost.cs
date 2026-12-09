using System;
using System.Globalization;
using System.Runtime.InteropServices;

internal static class DesktopWidgetHost
{
    private const int StyleIndex = -16;
    private const int Child = 0x40000000;
    private const int Popup = unchecked((int)0x80000000);
    private const uint NoSize = 0x0001, NoMove = 0x0002, NoActivate = 0x0010, FrameChanged = 0x0020, NoZOrder = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    private delegate bool WindowCallback(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] private static extern bool ScreenToClient(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr SetParent(IntPtr window, IntPtr parent);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", EntryPoint="SetWindowLongW")] private static extern int SetWindowLong(IntPtr window, int index, int value);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    private static IntPtr FindDesktopHost()
    {
        var shell = GetShellWindow();
        uint shellProcess;
        GetWindowThreadProcessId(shell, out shellProcess);
        if (shellProcess == 0) return IntPtr.Zero;

        var host = IntPtr.Zero;
        EnumWindows((window, parameter) =>
        {
            uint process;
            GetWindowThreadProcessId(window, out process);
            if (process != shellProcess || FindWindowEx(window, IntPtr.Zero, "SHELLDLL_DefView", null) == IntPtr.Zero) return true;
            host = window;
            return false;
        }, IntPtr.Zero);
        return host;
    }

    private static void MoveLoop(IntPtr window)
    {
        string line;
        while ((line = Console.ReadLine()) != null && IsWindow(window))
        {
            var parts = line.Split(' ');
            int x, y;
            if (parts.Length != 2 || !int.TryParse(parts[0], out x) || !int.TryParse(parts[1], out y)) continue;
            var point = new Point { X = x, Y = y };
            var parent = (GetWindowLong(window, StyleIndex) & Child) != 0 ? GetParent(window) : IntPtr.Zero;
            if (parent != IntPtr.Zero && !ScreenToClient(parent, ref point)) continue;
            SetWindowPos(window, IntPtr.Zero, point.X, point.Y, 0, 0, NoActivate | NoZOrder | NoSize);
        }
    }

    private static int Main(string[] args)
    {
        long handle;
        uint expectedProcess, actualProcess;
        if ((args.Length != 2 && (args.Length != 3 || args[2] != "move")) || !long.TryParse(args[0], NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out handle)
            || !uint.TryParse(args[1], out expectedProcess)) return 1;
        var window = new IntPtr(handle);
        if (!IsWindow(window) || GetWindowThreadProcessId(window, out actualProcess) == 0 || actualProcess != expectedProcess) return 1;
        try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }

        if (args.Length == 3) { MoveLoop(window); return 0; }

        var host = FindDesktopHost();
        Rect rect;
        if (host != IntPtr.Zero && GetParent(window) == host) return 0;
        if (host != IntPtr.Zero && GetWindowRect(window, out rect))
        {
            var point = new Point { X = rect.Left, Y = rect.Top };
            if (ScreenToClient(host, ref point))
            {
                int style = GetWindowLong(window, StyleIndex);
                SetWindowLong(window, StyleIndex, (style & ~Popup) | Child);
                SetParent(window, host);
                if (GetParent(window) == host &&
                    SetWindowPos(window, IntPtr.Zero, point.X, point.Y, rect.Right - rect.Left, rect.Bottom - rect.Top, NoActivate | FrameChanged))
                    return 0;

                SetParent(window, IntPtr.Zero);
                SetWindowLong(window, StyleIndex, style);
                return SetWindowPos(window, new IntPtr(1), rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top, NoActivate | FrameChanged) ? 2 : 1;
            }
        }
        return SetWindowPos(window, new IntPtr(1), 0, 0, 0, 0, NoActivate | NoMove | NoSize) ? 2 : 1;
    }
}
