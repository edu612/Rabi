using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using Forms = System.Windows.Forms;
using ShapePath = System.Windows.Shapes.Path;

namespace Rabi.Setup
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
#if UNINSTALLER
            Environment.ExitCode = RemovalEngine.Start(args);
#else
            if (Array.Exists(args, arg => String.Equals(arg, "/UPDATE", StringComparison.OrdinalIgnoreCase)))
            {
                var result = InstallEngine.Update(Array.Exists(args, arg => String.Equals(arg, "/R", StringComparison.OrdinalIgnoreCase)));
                if (result.Error != null)
                {
                    var strings = SetupView.LocalizedStrings(CultureInfo.CurrentUICulture);
                    MessageBox.Show(strings[result.Error], strings["title"], MessageBoxButton.OK, MessageBoxImage.Information);
                    Environment.ExitCode = 2;
                }
                return;
            }
            var setup = new SetupView(CultureInfo.CurrentUICulture, InstallEngine.RunAsync);
            new Application().Run(setup.Window);
#endif
        }
    }

    internal sealed class SetupView
    {
        private enum Screen { Welcome, Installing, Done, Error }

        private readonly IDictionary<string, string> strings;
        private readonly Func<IProgress<string>, bool, string, Task<InstallResult>> operation;
        private readonly bool uninstall;
        private readonly bool upgrading;
        private readonly bool animations = SystemParameters.ClientAreaAnimation;
        private Screen screen;
        private string installedPath;
        private string destination;

        internal Window Window { get; private set; }

        internal SetupView(CultureInfo culture, Func<IProgress<string>, string, Task<InstallResult>> install)
            : this(culture, (progress, removeData, path) => install(progress, path), false)
        {
        }

        internal SetupView(CultureInfo culture, Func<IProgress<string>, bool, Task<InstallResult>> operation, bool uninstall)
            : this(culture, (progress, removeData, path) => operation(progress, removeData), uninstall)
        {
        }

        private SetupView(CultureInfo culture, Func<IProgress<string>, bool, string, Task<InstallResult>> operation, bool uninstall)
        {
            this.operation = operation;
            this.uninstall = uninstall;
            strings = LocalizedStrings(culture);

            using (var layout = OpenResource("Setup.xaml"))
                Window = (Window)XamlReader.Load(layout);
            Window.Title = strings[uninstall ? "uninstallTitle" : "title"];
            using (var logo = OpenResource("Rabi.png"))
            {
                var bitmap = new BitmapImage();
                bitmap.BeginInit();
                bitmap.StreamSource = logo;
                bitmap.CacheOption = BitmapCacheOption.OnLoad;
                bitmap.EndInit();
                Get<Image>("Mark").Source = bitmap;
                Window.Icon = bitmap;
            }
            AutomationProperties.SetName(Get<Button>("CloseButton"), strings[uninstall ? "closeUninstaller" : "close"]);
            Get<CheckBox>("RemoveData").Content = strings["removeData"];
            Get<FrameworkElement>("Header").MouseLeftButtonDown += DragHeader;
            Get<Button>("CloseButton").Click += delegate { Window.Close(); };
            Get<Button>("Secondary").Click += delegate { Window.Close(); };
            Get<Button>("Primary").Click += OnPrimary;
            if (!uninstall)
            {
                destination = InstallEngine.FindInstalledLocation();
                upgrading = destination != null;
                destination = destination ?? InstallEngine.DefaultLocation();
                Get<TextBlock>("FolderLabel").Text = strings["installFolder"];
                var browse = Get<Button>("BrowseFolder");
                browse.Content = strings["chooseFolder"];
                browse.Visibility = upgrading ? Visibility.Collapsed : Visibility.Visible;
                browse.Click += ChooseFolder;
                UpdateFolderText();
            }
            Window.Closing += delegate(object sender, CancelEventArgs e) { e.Cancel = screen == Screen.Installing; };
            Window.PreviewKeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.Key == Key.Escape) Window.Close();
            };
            Window.Loaded += delegate
            {
                if (animations)
                {
                    var card = Get<Border>("Card");
                    card.BeginAnimation(UIElement.OpacityProperty, Motion(0, 1, 230));
                    var scale = (ScaleTransform)card.RenderTransform;
                    scale.BeginAnimation(ScaleTransform.ScaleXProperty, Motion(.96, 1, 300));
                    scale.BeginAnimation(ScaleTransform.ScaleYProperty, Motion(.96, 1, 300));
                    var gradient = (RadialGradientBrush)card.Background.Clone();
                    card.Background = gradient;
                    var drift = new PointAnimation(new Point(.19, .03), new Point(.77, .25), TimeSpan.FromSeconds(9))
                    {
                        AutoReverse = true,
                        RepeatBehavior = RepeatBehavior.Forever,
                        EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut }
                    };
                    gradient.BeginAnimation(RadialGradientBrush.CenterProperty, drift);
                    gradient.BeginAnimation(RadialGradientBrush.GradientOriginProperty, drift);
                }
                Get<Button>("Primary").Focus();
            };
            if (uninstall) Show(Screen.Welcome, "uninstallTitle", "uninstallIntro", "uninstall");
            else Show(Screen.Welcome, "welcome", upgrading ? "upgradeFolder" : "introduction", "install");
        }

        private sealed class FolderPickerOwner : Forms.IWin32Window
        {
            public IntPtr Handle { get; private set; }

            internal FolderPickerOwner(Window window)
            {
                Handle = new WindowInteropHelper(window).Handle;
            }
        }

        private void ChooseFolder(object sender, RoutedEventArgs e)
        {
            using (var picker = new Forms.FolderBrowserDialog())
            {
                picker.Description = strings["chooseFolderDescription"];
                var startingPath = destination;
                while (!String.IsNullOrEmpty(startingPath) && !Directory.Exists(startingPath))
                    startingPath = Path.GetDirectoryName(startingPath);
                if (startingPath != null) picker.SelectedPath = startingPath;
                picker.ShowNewFolderButton = true;
                if (picker.ShowDialog(new FolderPickerOwner(Window)) == Forms.DialogResult.OK)
                {
                    destination = InstallEngine.ChooseLocation(picker.SelectedPath);
                    UpdateFolderText();
                }
            }
        }

        private void UpdateFolderText()
        {
            var path = Get<TextBlock>("FolderPath");
            path.Text = destination;
            path.ToolTip = destination;
        }

        private static void DragHeader(object sender, MouseButtonEventArgs e)
        {
            var element = (FrameworkElement)sender;
            if (e.OriginalSource == element || e.OriginalSource is TextBlock)
                System.Windows.Window.GetWindow(element).DragMove();
        }

        private async void OnPrimary(object sender, RoutedEventArgs e)
        {
            if (screen == Screen.Done)
            {
                if (uninstall || InstallEngine.TryLaunch(installedPath))
                    Window.Close();
                else
                    Get<TextBlock>("Description").Text = strings["launchFailed"];
                return;
            }
            if (screen == Screen.Installing) return;
            var removeData = uninstall && Get<CheckBox>("RemoveData").IsChecked == true;
            Show(Screen.Installing, uninstall ? "uninstalling" : "preparing", uninstall ? "uninstallWorking" : "working", null);
            var progress = new Progress<string>(stage =>
            {
                if (screen == Screen.Installing) Get<TextBlock>("Heading").Text = strings[stage];
            });
            var result = await operation(progress, removeData, destination);
            installedPath = result.Executable;
            if (result.Error == null)
            {
                if (uninstall) Show(Screen.Done, "uninstalled", removeData ? "dataRemoved" : "dataKept", "finish");
                else Show(Screen.Done, "ready", "next", "open");
            }
            else
                Show(Screen.Error, uninstall ? "uninstallError" : "error", result.Error, "retry");
        }

        private void Show(Screen next, string title, string detail, string action)
        {
            screen = next;
            var busy = next == Screen.Installing;
            var done = next == Screen.Done;
            Get<TextBlock>("Heading").Text = strings[title];
            Get<TextBlock>("Description").Text = strings[detail];
            Get<TextBlock>("Step").Text = (done ? "3" : busy ? "2" : "1") + " / 3";
            Get<Border>("Progress").Width = done ? 48 : busy ? 32 : 16;
            Get<Button>("CloseButton").IsEnabled = !busy;
            Get<FrameworkElement>("InstallFolder").Visibility = !uninstall && !busy && !done ? Visibility.Visible : Visibility.Collapsed;
            Get<CheckBox>("RemoveData").Visibility = uninstall && !busy && !done ? Visibility.Visible : Visibility.Collapsed;
            var secondary = Get<Button>("Secondary");
            secondary.Content = strings[done ? "finish" : "cancel"];
            secondary.Visibility = busy || (uninstall && done) ? Visibility.Collapsed : Visibility.Visible;
            var primary = Get<Button>("Primary");
            primary.Visibility = busy ? Visibility.Collapsed : Visibility.Visible;
            Get<TextBlock>("ActionText").Text = action == null ? "" : strings[action];
            if (action != null) AutomationProperties.SetName(primary, strings[action]);
            Get<ShapePath>("Check").Visibility = done ? Visibility.Visible : Visibility.Collapsed;
            var signal = Get<StackPanel>("Signal");
            signal.Visibility = done ? Visibility.Collapsed : Visibility.Visible;
            if (!animations) return;

            var page = Get<FrameworkElement>("Page");
            if (Window.IsLoaded)
            {
                page.BeginAnimation(UIElement.OpacityProperty, Motion(0, 1, 240));
                ((TranslateTransform)page.RenderTransform).BeginAnimation(TranslateTransform.YProperty, Motion(8, 0, 300));
                var island = (ScaleTransform)Get<Border>("Island").RenderTransform;
                island.BeginAnimation(ScaleTransform.ScaleXProperty, Motion(.87, 1, 340));
            }
            int index = 0;
            foreach (UIElement bar in signal.Children)
            {
                var wave = Motion(.32, 1, 480);
                wave.AutoReverse = true;
                wave.RepeatBehavior = RepeatBehavior.Forever;
                wave.BeginTime = TimeSpan.FromMilliseconds(90 * index++);
                bar.BeginAnimation(UIElement.OpacityProperty, busy ? wave : null);
            }
            if (!busy && Window.IsLoaded) primary.Focus();
        }

        private T Get<T>(string name) where T : class
        {
            return (T)Window.FindName(name);
        }

        internal static Stream OpenResource(string name)
        {
            var stream = typeof(SetupView).Assembly.GetManifestResourceStream(name);
            if (stream == null) throw new InvalidOperationException("Missing setup resource " + name);
            return stream;
        }

        private static IDictionary<string, string> ReadStrings(string language)
        {
            using (var reader = new StreamReader(OpenResource(language + ".json")))
                return new JavaScriptSerializer().Deserialize<Dictionary<string, string>>(reader.ReadToEnd());
        }

        internal static IDictionary<string, string> LocalizedStrings(CultureInfo culture)
        {
            var strings = ReadStrings("en");
            if (culture.TwoLetterISOLanguageName == "es")
                foreach (var entry in ReadStrings("es")) strings[entry.Key] = entry.Value;
            return strings;
        }

        private static DoubleAnimation Motion(double from, double to, int milliseconds)
        {
            return new DoubleAnimation(from, to, TimeSpan.FromMilliseconds(milliseconds))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
            };
        }
    }

    internal sealed class InstallResult
    {
        internal string Executable { get; private set; }
        internal string Error { get; private set; }

        internal InstallResult(string executable, string error)
        {
            Executable = executable;
            Error = error;
        }
    }

    internal static class InstallEngine
    {
        internal static Task<InstallResult> RunAsync(IProgress<string> progress, string destination)
        {
            return Task.Run(() => Install(progress, destination, false, false));
        }

        internal static InstallResult Update(bool restart)
        {
            var deadline = Stopwatch.StartNew();
            while (RabiIsRunning() && deadline.Elapsed < TimeSpan.FromSeconds(10)) Thread.Sleep(100);
            return Install(new Progress<string>(), null, true, restart);
        }

        private static InstallResult Install(IProgress<string> progress, string destination, bool update, bool restart)
        {
            string folder = null;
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
                        if (RabiIsRunning()) return new InstallResult(null, "closeRabi");
                        var existing = FindInstallation();
                        if (update && existing == null) return new InstallResult(null, "failed");
                        var location = existing != null ? existing.Path : Path.GetFullPath(destination).TrimEnd(Path.DirectorySeparatorChar);
                        if (existing == null && !IsEmptyInstallFolder(location))
                            return new InstallResult(null, "folderUnavailable");
                        bool machine = existing != null ? existing.Machine : IsProgramFilesLocation(location);
                        folder = Path.Combine(Path.GetTempPath(), "RabiSetup-" + Guid.NewGuid().ToString("N"));
                        Directory.CreateDirectory(folder);
                        string payload = Path.Combine(folder, "install.exe");
                        using (var asset = SetupView.OpenResource(machine ? "MachineInstaller.exe" : "Installer.exe"))
                        using (var file = new FileStream(payload, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            asset.CopyTo(file);

                        progress.Report("installing");
                        // NSIS reads /D as the final, unquoted argument, including spaces in the path.
                        string arguments = (update ? "/S /UPDATE" : "/S") + (restart ? " /R" : "") + " /D=" + location;
                        var start = InstallerProcess(payload, arguments, folder, machine);
                        using (var child = Process.Start(start))
                        {
                            child.WaitForExit();
                            if (child.ExitCode != 0)
                                return new InstallResult(null, existing == null ? "installFolderFailed" : "failed");
                        }
                        string executable = Path.Combine(location, "rabi.exe");
                        if (File.Exists(executable) && File.Exists(Path.Combine(location, "uninstall.exe")))
                            return new InstallResult(executable, null);
                        return new InstallResult(null, "failed");
                    }
                    finally
                    {
                        gate.ReleaseMutex();
                    }
                }
            }
            catch (IOException) { return new InstallResult(null, "failed"); }
            catch (UnauthorizedAccessException) { return new InstallResult(null, "failed"); }
            catch (Win32Exception error) { return new InstallResult(null, error.NativeErrorCode == 1223 ? "elevationCancelled" : "failed"); }
            catch (System.Security.SecurityException) { return new InstallResult(null, "failed"); }
            finally
            {
                if (folder != null)
                {
                    try
                    {
                        File.Delete(Path.Combine(folder, "install.exe"));
                        Directory.Delete(folder);
                    }
                    catch (DirectoryNotFoundException) { }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
            }
        }

        internal static bool RabiIsRunning()
        {
            try
            {
                Mutex instance;
                if (!Mutex.TryOpenExisting("BloomSingleInstance", out instance)) return false;
                instance.Dispose();
                return true;
            }
            catch (UnauthorizedAccessException) { return true; }
        }

        internal static ProcessStartInfo InstallerProcess(string exe, string args, string directory, bool machine)
        {
            return new ProcessStartInfo(exe, args)
            {
                WorkingDirectory = directory,
                UseShellExecute = machine,
                Verb = machine ? "runas" : "",
                CreateNoWindow = !machine
            };
        }

        internal static string DefaultLocation()
        {
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            return !String.IsNullOrEmpty(programFiles)
                ? Path.Combine(programFiles, "Rabi")
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Rabi");
        }

        internal static string FindInstalledLocation()
        {
            var installation = FindInstallation();
            return installation == null ? null : installation.Path;
        }

        internal sealed class Installation
        {
            internal string Path { get; private set; }
            internal bool Machine { get; private set; }

            internal Installation(string path, bool machine) { Path = path; Machine = machine; }
        }

        internal static Installation FindInstallation(string matchPath = null)
        {
            const string key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Rabi";
            foreach (var scope in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
            foreach (var view in new[] { RegistryView.Registry32, RegistryView.Registry64 })
            {
                using (var hive = RegistryKey.OpenBaseKey(scope, view))
                using (var entry = hive.OpenSubKey(key))
                {
                    var location = entry == null ? null : entry.GetValue("InstallLocation") as string;
                    if (String.IsNullOrWhiteSpace(location)) continue;
                    location = location.Trim('"').TrimEnd(Path.DirectorySeparatorChar);
                    if (matchPath != null && !String.Equals(location, matchPath, StringComparison.OrdinalIgnoreCase)) continue;
                    if (Path.IsPathRooted(location) && File.Exists(Path.Combine(location, "rabi.exe")) &&
                        File.Exists(Path.Combine(location, "uninstall.exe")))
                        return new Installation(location, scope == RegistryHive.LocalMachine);
                }
            }
            return null;
        }

        private static bool IsProgramFilesLocation(string location)
        {
            foreach (var folder in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
            {
                string root = Environment.GetFolderPath(folder);
                if (!String.IsNullOrEmpty(root) && location.StartsWith(root.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar,
                    StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        internal static string ChooseLocation(string picked)
        {
            string path = Path.GetFullPath(picked);
            try { if (IsEmptyInstallFolder(path)) return path; }
            catch (UnauthorizedAccessException) { }
            return Path.Combine(path, "Rabi");
        }

        private static bool IsEmptyInstallFolder(string path)
        {
            if (path.Length <= Path.GetPathRoot(path).Length || File.Exists(path)) return false;
            if (!Directory.Exists(path)) return true;
            return (File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0 &&
                !Directory.EnumerateFileSystemEntries(path).Any();
        }

        internal static bool TryLaunch(string executable)
        {
            try
            {
                using (Process.Start(new ProcessStartInfo(executable) { UseShellExecute = true })) { }
                return true;
            }
            catch (Win32Exception) { return false; }
            catch (InvalidOperationException) { return false; }
        }
    }
}
