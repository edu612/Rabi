using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;

namespace Rabi.Setup
{
    internal static class RemovalEngine
    {
        private const string Wrapper = "Rabi-Uninstall.exe";
        private const string NativeEngine = "uninstall.exe";
        private const string Prefix = "RabiRemoval-";

        internal static int Start(string[] args)
        {
            string current = Assembly.GetExecutingAssembly().Location;
            string location = InstallEngine.InstalledLocation();
            try
            {
                if (args.Length == 2 && args[0] == "--staged" && IsStage(current))
                {
                    int parent;
                    if (Int32.TryParse(args[1], out parent))
                    {
                        try
                        {
                            using (var launcher = Process.GetProcessById(parent))
                                if (!launcher.WaitForExit(10000)) return 2;
                        }
                        catch (ArgumentException) { }
                    }
                    ScheduleStageCleanup(current);
                    var view = new SetupView(CultureInfo.CurrentUICulture,
                        (progress, erase) => Task.Run(() => Remove(location, Path.GetDirectoryName(current), erase, false, progress)), true);
                    return new Application().Run(view.Window);
                }

                if (!String.Equals(Path.GetFullPath(current), Path.GetFullPath(Path.Combine(location, Wrapper)),
                    StringComparison.OrdinalIgnoreCase))
                    return 2;

                if (Array.Exists(args, argument => argument == "/S" || argument == "/P" || argument == "/UPDATE"))
                {
                    string engine = Path.Combine(location, NativeEngine);
                    bool update = Array.Exists(args, argument => argument == "/UPDATE");
                    using (var process = Process.Start(new ProcessStartInfo(engine, update ? "/S /UPDATE" : "/S")
                    {
                        WorkingDirectory = location,
                        UseShellExecute = false,
                        CreateNoWindow = true
                    }))
                    {
                        process.WaitForExit();
                        return process.ExitCode;
                    }
                }

                string stage = Path.Combine(Path.GetTempPath(), Prefix + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(stage);
                string staged = Path.Combine(stage, Wrapper);
                File.Copy(current, staged);
                using (var me = Process.GetCurrentProcess())
                using (Process.Start(new ProcessStartInfo(staged, "--staged " + me.Id.ToString(CultureInfo.InvariantCulture))
                {
                    UseShellExecute = false,
                    WorkingDirectory = stage
                })) { }
                return 0;
            }
            catch (IOException) { return 2; }
            catch (UnauthorizedAccessException) { return 2; }
            catch (Win32Exception) { return 2; }
        }

        private static bool IsStage(string executable)
        {
            var folder = new DirectoryInfo(Path.GetDirectoryName(Path.GetFullPath(executable)));
            Guid unique;
            return folder.Parent != null
                && String.Equals(folder.Parent.FullName.TrimEnd(Path.DirectorySeparatorChar),
                    Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase)
                && folder.Name.StartsWith(Prefix, StringComparison.Ordinal)
                && Guid.TryParseExact(folder.Name.Substring(Prefix.Length), "N", out unique)
                && String.Equals(Path.GetFileName(executable), Wrapper, StringComparison.OrdinalIgnoreCase)
                && (folder.Attributes & FileAttributes.ReparsePoint) == 0;
        }

        internal static InstallResult Remove(string location, string stage, bool erase, bool update, IProgress<string> progress)
        {
            try
            {
                using (var gate = new Mutex(false, "Local\\RabiSetup"))
                {
                    try
                    {
                        if (!gate.WaitOne(0)) return new InstallResult(null, "busy");
                    }
                    catch (AbandonedMutexException) { }
                    try
                    {
                        if (InstallEngine.RabiIsRunning()) return new InstallResult(null, "closeRabiForUninstall");
                        progress.Report("uninstalling");
                        string source = Path.Combine(location, NativeEngine);
                        string engine = Path.Combine(stage, "engine.exe");
                        if (File.Exists(source))
                        {
                            File.Copy(source, engine, true);
                            try
                            {
                                string switches = update ? "/S /UPDATE" : "/S";
                                // NSIS takes an unquoted absolute _?= directory as the last argument.
                                using (var child = Process.Start(new ProcessStartInfo(engine, switches + " _?=" + location)
                                {
                                    WorkingDirectory = stage,
                                    UseShellExecute = false,
                                    CreateNoWindow = true
                                }))
                                {
                                    child.WaitForExit();
                                    if (child.ExitCode != 0) return new InstallResult(null, "uninstallFailed");
                                }
                            }
                            finally { File.Delete(engine); }
                        }
                        if (File.Exists(Path.Combine(location, "rabi.exe")) || File.Exists(source))
                            return new InstallResult(null, "uninstallFailed");
                        if (erase)
                        {
                            try { DeleteUserData(); }
                            catch (IOException) { return new InstallResult(null, "dataRemovalFailed"); }
                            catch (UnauthorizedAccessException) { return new InstallResult(null, "dataRemovalFailed"); }
                        }
                        return new InstallResult(null, null);
                    }
                    finally { gate.ReleaseMutex(); }
                }
            }
            catch (IOException) { return new InstallResult(null, "uninstallFailed"); }
            catch (UnauthorizedAccessException) { return new InstallResult(null, "uninstallFailed"); }
            catch (Win32Exception) { return new InstallResult(null, "uninstallFailed"); }
        }

        private static void DeleteUserData()
        {
            foreach (var folder in new[] { Environment.SpecialFolder.ApplicationData, Environment.SpecialFolder.LocalApplicationData })
            {
                string parent = Environment.GetFolderPath(folder);
                if (String.IsNullOrEmpty(parent) || !Path.IsPathRooted(parent))
                    throw new IOException("Rabi's user data parent is unavailable.");
                var root = new DirectoryInfo(Path.Combine(Path.GetFullPath(parent), "app.rabi.desktop"));
                if (root.Exists) DeleteTree(root, root.FullName + Path.DirectorySeparatorChar);
            }
        }

        private static void DeleteTree(DirectoryInfo directory, string scope)
        {
            if (!(directory.FullName + Path.DirectorySeparatorChar).StartsWith(scope, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Uninstall data path escaped Rabi's folder.");
            if ((directory.Attributes & FileAttributes.ReparsePoint) == 0)
            {
                foreach (var file in directory.EnumerateFiles()) file.Delete();
                foreach (var child in directory.EnumerateDirectories()) DeleteTree(child, scope);
            }
            directory.Delete();
        }

        private static void ScheduleStageCleanup(string executable)
        {
            const string cleanup = @"
                $folder = Split-Path -LiteralPath $env:RABI_REMOVAL_STAGE
                if ((Split-Path -Leaf $folder) -notmatch '^RabiRemoval-[a-f0-9]{32}$') { exit }
                Wait-Process -Id ([int]$env:RABI_REMOVAL_PID) -ErrorAction SilentlyContinue
                Remove-Item -LiteralPath $env:RABI_REMOVAL_STAGE -ErrorAction SilentlyContinue
                if (-not (Get-ChildItem -LiteralPath $folder -Force -ErrorAction SilentlyContinue)) {
                    Remove-Item -LiteralPath $folder -ErrorAction SilentlyContinue
                }
            ";
            try
            {
                string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(cleanup));
                string shell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
                var start = new ProcessStartInfo(shell, "-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand " + encoded)
                {
                    WorkingDirectory = Path.GetTempPath(),
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                start.EnvironmentVariables["RABI_REMOVAL_STAGE"] = executable;
                using (var current = Process.GetCurrentProcess())
                    start.EnvironmentVariables["RABI_REMOVAL_PID"] = current.Id.ToString(CultureInfo.InvariantCulture);
                using (Process.Start(start)) { }
            }
            catch (Win32Exception) { }
        }
    }
}
