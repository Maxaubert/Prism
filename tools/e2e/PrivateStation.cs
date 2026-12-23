using System;
using System.Runtime.InteropServices;
using System.Text;
// A process on a window station of its own, which has a CLIPBOARD of its own:
// the e2e realClipboard uses the real Windows clipboard calls there and never
// the owner's clipboard. HiddenDesktop.cs is not enough for that: every desktop
// of one station shares the clipboard. Refuses to run on the caller's station.
public static class PrivateStation {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
    public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2;
    public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowStation(string name, int flags, uint access, IntPtr sa);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetProcessWindowStation(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll")] static extern bool CloseWindowStation(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool GetUserObjectInformation(IntPtr h, int index, StringBuilder s, int len, out int needed);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr d, IntPtr dm, int flags, uint access, IntPtr sa);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static string Name(IntPtr h) { var s = new StringBuilder(256); int n; GetUserObjectInformation(h, 2, s, 512, out n); return s.ToString(); }
  public static int Run(string cmdline, string cwd, uint timeoutMs) {
    IntPtr own = GetProcessWindowStation(); string ownName = Name(own);
    IntPtr w = CreateWindowStation(null, 0, 0x02000000u | 0x37Fu, IntPtr.Zero);
    if (w == IntPtr.Zero) throw new Exception("CreateWindowStation failed " + Marshal.GetLastWin32Error());
    string name = Name(w);
    if (name.Length == 0 || name == ownName) throw new Exception("no private window station (" + name + ")");
    if (!SetProcessWindowStation(w)) throw new Exception("SetProcessWindowStation failed " + Marshal.GetLastWin32Error());
    IntPtr d = CreateDesktop("Default", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000u, IntPtr.Zero);
    int derr = Marshal.GetLastWin32Error();
    SetProcessWindowStation(own);
    if (d == IntPtr.Zero) throw new Exception("CreateDesktop failed " + derr);
    var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(si); si.lpDesktop = name + "\\Default";
    PROCESS_INFORMATION pi;
    if (!CreateProcess(null, cmdline, IntPtr.Zero, IntPtr.Zero, false, 0x08000000u, IntPtr.Zero, cwd, ref si, out pi))
      throw new Exception("CreateProcess failed " + Marshal.GetLastWin32Error());
    if (WaitForSingleObject(pi.hProcess, timeoutMs) != 0) { TerminateProcess(pi.hProcess, 124); WaitForSingleObject(pi.hProcess, 5000); }
    uint code; GetExitCodeProcess(pi.hProcess, out code);
    CloseHandle(pi.hProcess); CloseHandle(pi.hThread); CloseDesktop(d); CloseWindowStation(w); return (int)code;
  }
}
