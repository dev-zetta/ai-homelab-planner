param(
    [Parameter(Mandatory)][int]$ApplicationProcessId,
    [Parameter(Mandatory)][ValidateSet("Save", "Open")][string]$Mode,
    [Parameter(Mandatory)][string]$SelectedPath
)

$ErrorActionPreference = "Stop"
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class WindowsSmokeDialog
{
    private delegate bool VisitWindow(IntPtr window, IntPtr parameter);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(VisitWindow visit, IntPtr parameter);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr parent, VisitWindow visit, IntPtr parameter);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);

    [DllImport("user32.dll")]
    private static extern int GetDlgCtrlID(IntPtr window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wparam,
        string text, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wparam,
        StringBuilder text, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wparam,
        IntPtr lparam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);

    private static string WindowClass(IntPtr window)
    {
        var name = new StringBuilder(64);
        GetClassName(window, name, name.Capacity);
        return name.ToString();
    }

    public static bool SelectFile(int applicationProcessId, string path)
    {
        IntPtr dialog = IntPtr.Zero;
        EnumWindows((window, _) =>
        {
            GetWindowThreadProcessId(window, out int processId);
            if (processId != applicationProcessId || !IsWindowVisible(window) || WindowClass(window) != "#32770")
                return true;

            dialog = window;
            return false;
        }, IntPtr.Zero);
        if (dialog == IntPtr.Zero)
            return false;

        IntPtr fileName = IntPtr.Zero;
        IntPtr confirm = IntPtr.Zero;
        EnumChildWindows(dialog, (window, _) =>
        {
            int id = GetDlgCtrlID(window);
            string name = WindowClass(window);
            if (name == "Edit" && (id == 1001 || id == 1148) && IsWindowVisible(window))
                fileName = window;
            if (id == 1 && name == "Button" && IsWindowVisible(window))
                confirm = window;
            return true;
        }, IntPtr.Zero);
        if (fileName == IntPtr.Zero || confirm == IntPtr.Zero)
            return false;

        const uint setText = 0x000C;
        const uint getText = 0x000D;
        const uint buttonClick = 0x00F5;
        const uint setSelection = 0x00B1;
        const uint character = 0x0102;
        const uint abortIfHung = 0x0002;
        string prefix = path.Substring(0, path.Length - 1);
        if (SendMessageTimeout(fileName, setText, IntPtr.Zero, prefix, abortIfHung, 2000, out IntPtr result) == IntPtr.Zero
            || result == IntPtr.Zero)
            throw new InvalidOperationException("Could not enter the test path in the file name control.");
        var end = new IntPtr(prefix.Length);
        if (SendMessageTimeout(fileName, setSelection, end, end, abortIfHung, 2000, out _) == IntPtr.Zero
            || SendMessageTimeout(fileName, character, new IntPtr(path[path.Length - 1]), new IntPtr(1), abortIfHung, 2000, out _) == IntPtr.Zero)
            throw new InvalidOperationException("Could not complete the tested file name with a native edit event.");
        var enteredPath = new StringBuilder(path.Length + 16);
        if (SendMessageTimeout(fileName, getText, new IntPtr(enteredPath.Capacity), enteredPath, abortIfHung, 2000, out _) == IntPtr.Zero
            || enteredPath.ToString() != path)
            throw new InvalidOperationException("The native file name control did not retain the selected test path.");
        if (!PostMessage(confirm, buttonClick, IntPtr.Zero, IntPtr.Zero))
            throw new InvalidOperationException("Could not submit the native file dialog.");
        for (int attempt = 0; attempt < 60; attempt++)
        {
            if (!IsWindowVisible(dialog))
                return true;
            Thread.Sleep(100);
        }
        throw new InvalidOperationException("The native file dialog stayed open after submitting the test path.");
    }
}
'@

$wait = [System.Diagnostics.Stopwatch]::StartNew()
while ($wait.Elapsed.TotalSeconds -lt 20) {
    if ([WindowsSmokeDialog]::SelectFile($ApplicationProcessId, $SelectedPath)) {
        Write-Output "Selected the test file in the native Windows $Mode dialog."
        exit 0
    }
    Start-Sleep -Milliseconds 150
}
throw "Could not find the native Windows $Mode file dialog controls for the installed app."
