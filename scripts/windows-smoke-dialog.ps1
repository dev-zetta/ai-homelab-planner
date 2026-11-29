param(
    [Parameter(Mandatory)][int]$ApplicationProcessId,
    [Parameter(Mandatory)][ValidateSet("Save", "Open", "Confirm", "Cancel")][string]$Mode,
    [string]$SelectedPath
)

$ErrorActionPreference = "Stop"
Add-Type @'
using System;
using System.Collections.Generic;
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

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder title, int capacity);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr window, uint command);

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

    private static IntPtr FindDialog(int applicationProcessId, bool confirmation)
    {
        IntPtr dialog = IntPtr.Zero;
        EnumWindows((window, _) =>
        {
            GetWindowThreadProcessId(window, out int processId);
            if (processId != applicationProcessId || !IsWindowVisible(window))
                return true;
            if (confirmation)
            {
                var title = new StringBuilder(128);
                GetWindowText(window, title, title.Capacity);
                const uint owner = 4;
                if (title.ToString() != "AI Homelab Toolkit" || GetWindow(window, owner) == IntPtr.Zero)
                    return true;
            }
            else if (WindowClass(window) != "#32770")
                return true;

            dialog = window;
            return false;
        }, IntPtr.Zero);
        return dialog;
    }

    public static bool SelectFile(int applicationProcessId, string path)
    {
        IntPtr dialog = FindDialog(applicationProcessId, false);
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
        Submit(dialog, confirm);
        return true;
    }

    public static bool AnswerConfirmation(int applicationProcessId, bool accept)
    {
        IntPtr dialog = FindDialog(applicationProcessId, true);
        if (dialog == IntPtr.Zero)
            return false;

        const uint clickTaskDialogButton = 0x0400 + 102;
        if (!PostMessage(dialog, clickTaskDialogButton, new IntPtr(accept ? 1 : 2), IntPtr.Zero))
            throw new InvalidOperationException("Could not answer the native confirmation.");
        WaitForDismissal(dialog);
        return true;
    }

    public static string DescribeVisibleWindows(int applicationProcessId)
    {
        var visible = new List<string>();
        EnumWindows((window, _) =>
        {
            GetWindowThreadProcessId(window, out int processId);
            if (processId == applicationProcessId && IsWindowVisible(window))
            {
                var title = new StringBuilder(128);
                GetWindowText(window, title, title.Capacity);
                visible.Add(WindowClass(window) + " " + title.ToString());
            }
            return true;
        }, IntPtr.Zero);
        return string.Join(", ", visible);
    }

    private static void Submit(IntPtr dialog, IntPtr button)
    {
        const uint buttonClick = 0x00F5;
        if (!PostMessage(button, buttonClick, IntPtr.Zero, IntPtr.Zero))
            throw new InvalidOperationException("Could not submit the native dialog.");
        WaitForDismissal(dialog);
    }

    private static void WaitForDismissal(IntPtr dialog)
    {
        for (int attempt = 0; attempt < 60; attempt++)
        {
            if (!IsWindowVisible(dialog))
                return;
            Thread.Sleep(100);
        }
        throw new InvalidOperationException("The native dialog stayed open after submission.");
    }
}
'@

$wait = [System.Diagnostics.Stopwatch]::StartNew()
while ($wait.Elapsed.TotalSeconds -lt 20) {
    $completed = if ($Mode -in @("Confirm", "Cancel")) {
        [WindowsSmokeDialog]::AnswerConfirmation($ApplicationProcessId, $Mode -eq "Confirm")
    } else {
        [WindowsSmokeDialog]::SelectFile($ApplicationProcessId, $SelectedPath)
    }
    if ($completed) {
        Write-Output "Completed the native Windows $Mode dialog step."
        exit 0
    }
    Start-Sleep -Milliseconds 150
}
$visible = [WindowsSmokeDialog]::DescribeVisibleWindows($ApplicationProcessId)
throw "Could not find the native Windows $Mode dialog controls. Visible app windows [$visible]."
