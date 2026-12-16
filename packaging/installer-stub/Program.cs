using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace JCGameSetup
{
    /// <summary>安装包尾部携带的配置与数据偏移。</summary>
    internal sealed class Envelope
    {
        public long PayloadOffset;
        public long PayloadLength;
        public long ConfigOffset;
        public long ConfigLength;
        public Dictionary<string, object> Config = new Dictionary<string, object>();

        public string Str(string key, string fallback = "")
        {
            object v;
            if (!Config.TryGetValue(key, out v) || v == null) return fallback;
            return Convert.ToString(v);
        }

        public byte[] Bytes(string key)
        {
            var s = Str(key);
            if (string.IsNullOrEmpty(s)) return new byte[0];
            try { return Convert.FromBase64String(s); } catch { return new byte[0]; }
        }
    }

    internal static class SetupUtil
    {
        public const string FooterMagic = "JCGINST1";
        public const int FooterSize = 44; // magic(8) + payloadOff(8) + payloadLen(8) + configOff(8) + configLen(8)
        public const string MarkerFile = ".jcgame-install";

        public static Envelope ReadEnvelope(string exePath)
        {
            using (var fs = new FileStream(exePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                if (fs.Length < FooterSize) return null;
                fs.Seek(-FooterSize, SeekOrigin.End);
                var foot = new byte[FooterSize];
                ReadExact(fs, foot, FooterSize);
                if (Encoding.ASCII.GetString(foot, 0, 8) != FooterMagic) return null;

                var env = new Envelope
                {
                    PayloadOffset = BitConverter.ToInt64(foot, 8),
                    PayloadLength = BitConverter.ToInt64(foot, 16),
                    ConfigOffset = BitConverter.ToInt64(foot, 24),
                    ConfigLength = BitConverter.ToInt64(foot, 32),
                };
                if (env.ConfigLength <= 0 || env.ConfigOffset < 0 || env.ConfigOffset + env.ConfigLength > fs.Length) return null;
                fs.Seek(env.ConfigOffset, SeekOrigin.Begin);
                var cbuf = new byte[env.ConfigLength];
                ReadExact(fs, cbuf, (int)env.ConfigLength);
                var json = Encoding.UTF8.GetString(cbuf);
                var ser = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
                env.Config = ser.Deserialize<Dictionary<string, object>>(json) ?? new Dictionary<string, object>();
                return env;
            }
        }

        public static void ReadExact(Stream s, byte[] buf, int count)
        {
            int off = 0;
            while (off < count)
            {
                int n = s.Read(buf, off, count - off);
                if (n <= 0) throw new EndOfStreamException();
                off += n;
            }
        }

        public static string SafeName(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "游戏";
            var invalid = Path.GetInvalidFileNameChars();
            var sb = new StringBuilder();
            foreach (var ch in raw.Trim())
            {
                sb.Append(Array.IndexOf(invalid, ch) >= 0 ? '_' : ch);
            }
            var name = sb.ToString().TrimEnd('.', ' ');
            if (name.Length > 60) name = name.Substring(0, 60).Trim();
            return name.Length == 0 ? "游戏" : name;
        }

        public static string SafeId(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "game";
            var sb = new StringBuilder();
            foreach (var ch in raw.Trim().ToLowerInvariant())
            {
                if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_') sb.Append(ch);
            }
            var s = sb.ToString().Trim('-', '_');
            return s.Length == 0 ? "game" : (s.Length > 48 ? s.Substring(0, 48) : s);
        }

        public static string DesktopDir(string overrideDir)
        {
            if (!string.IsNullOrEmpty(overrideDir)) return overrideDir;
            return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        }

        public static string StartMenuRoot(string overrideDir)
        {
            if (!string.IsNullOrEmpty(overrideDir)) return overrideDir;
            return Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        }

        /// <summary>用 WScript.Shell 建快捷方式（目标、工作目录、图标都显式指定）。</summary>
        public static void CreateShortcut(string lnkPath, string target, string workDir, string iconPath, string description)
        {
            var dir = Path.GetDirectoryName(lnkPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) throw new InvalidOperationException("系统缺少 WScript.Shell，无法创建快捷方式");
            object shell = Activator.CreateInstance(shellType);
            try
            {
                object sc = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                try
                {
                    var st = sc.GetType();
                    st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { target });
                    st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc, new object[] { workDir });
                    st.InvokeMember("IconLocation", BindingFlags.SetProperty, null, sc, new object[] { iconPath + ",0" });
                    st.InvokeMember("Description", BindingFlags.SetProperty, null, sc, new object[] { description ?? "" });
                    st.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
                }
                finally
                {
                    if (Marshal.IsComObject(sc)) Marshal.FinalReleaseComObject(sc);
                }
            }
            finally
            {
                if (Marshal.IsComObject(shell)) Marshal.FinalReleaseComObject(shell);
            }
        }

        public static void CopyRange(Stream src, Stream dst, long offset, long length, Action<long, long> onProgress = null)
        {
            src.Seek(offset, SeekOrigin.Begin);
            var buf = new byte[262144];
            long done = 0;
            while (done < length)
            {
                int want = (int)Math.Min(buf.Length, length - done);
                int n = src.Read(buf, 0, want);
                if (n <= 0) break;
                dst.Write(buf, 0, n);
                done += n;
                if (onProgress != null) onProgress(done, length);
            }
        }

        public static string ResolveExePath(string installDir, string exeName)
        {
            var rel = (exeName ?? "").Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
            if (rel.Length == 0) return installDir;
            return Path.GetFullPath(Path.Combine(installDir, rel));
        }
    }

    internal static class InstallEngine
    {
        /// <summary>执行安装：解包 → 写图标 → 写卸载程序 → 快捷方式 → 注册表。返回主程序完整路径。</summary>
        public static string Install(Envelope env, string selfPath, string installDir, string desktopOverride, Action<int> progress)
        {
            progress = progress ?? (p => { });
            var appName = env.Str("appName", "游戏");
            var safeName = SetupUtil.SafeName(appName);
            var appId = SetupUtil.SafeId(env.Str("appId", safeName));
            var version = env.Str("version", "");
            var publisher = env.Str("publisher", "JCGame");
            var kind = env.Str("kind", "zip");
            var homePage = env.Str("homepage", "");

            installDir = Path.GetFullPath(installDir);
            Directory.CreateDirectory(installDir);

            // 1) 写 payload（解压 zip 或直接落 exe）
            progress(2);
            if (kind == "zip")
            {
                var tempZip = Path.Combine(Path.GetTempPath(), "jcgi_" + Guid.NewGuid().ToString("N") + ".zip");
                try
                {
                    using (var src = new FileStream(selfPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    using (var dst = new FileStream(tempZip, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        SetupUtil.CopyRange(src, dst, env.PayloadOffset, env.PayloadLength,
                            (done, total) => progress(2 + (int)(10 * done / Math.Max(1, total))));
                    }
                    ExtractZip(tempZip, installDir, p => progress(12 + (int)(p * 0.66)));
                }
                finally
                {
                    try { if (File.Exists(tempZip)) File.Delete(tempZip); } catch { }
                }
            }
            else
            {
                var exeRel = env.Str("exeName", "Game.exe");
                var target = SetupUtil.ResolveExePath(installDir, exeRel);
                EnsureInside(installDir, target);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                using (var src = new FileStream(selfPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                using (var dst = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    SetupUtil.CopyRange(src, dst, env.PayloadOffset, env.PayloadLength,
                        (done, total) => progress(12 + (int)(78 * done / Math.Max(1, total))));
                }
            }

            // 2) 图标文件（桌面快捷方式用封面的 ico）
            progress(80);
            var iconFile = Path.Combine(installDir, "game-icon.ico");
            var iconBytes = env.Bytes("iconIco");
            if (iconBytes.Length > 0) File.WriteAllBytes(iconFile, iconBytes);
            var iconLocation = iconBytes.Length > 0 ? iconFile : SetupUtil.ResolveExePath(installDir, env.Str("exeName", ""));

            // 3) 安装标记 + 卸载程序（桩 + 配置的裁剪副本，不含 payload）
            progress(84);
            File.WriteAllText(Path.Combine(installDir, SetupUtil.MarkerFile), appId + "\r\n" + version + "\r\n", Encoding.UTF8);
            var uninstaller = Path.Combine(installDir, "Uninstall.exe");
            WriteTrimmedInstaller(selfPath, env, uninstaller);

            // 4) 快捷方式：桌面 + 开始菜单（工作目录指向主程序所在目录，兼容按相对路径读资源的游戏）
            progress(90);
            var exePath = SetupUtil.ResolveExePath(installDir, env.Str("exeName", ""));
            var exeDir = Path.GetDirectoryName(exePath);
            var workDir = !string.IsNullOrEmpty(exeDir) && Directory.Exists(exeDir) ? exeDir : installDir;
            var desktop = SetupUtil.DesktopDir(desktopOverride);
            Directory.CreateDirectory(desktop);
            SetupUtil.CreateShortcut(Path.Combine(desktop, safeName + ".lnk"), exePath, workDir, iconLocation, appName);

            var startRoot = SetupUtil.StartMenuRoot(desktopOverride);
            var startDir = Path.Combine(startRoot, safeName);
            Directory.CreateDirectory(startDir);
            SetupUtil.CreateShortcut(Path.Combine(startDir, safeName + ".lnk"), exePath, workDir, iconLocation, appName);
            SetupUtil.CreateShortcut(Path.Combine(startDir, "卸载 " + safeName + ".lnk"), uninstaller, installDir, iconLocation, "卸载 " + appName);

            // 5) 控制面板「应用和功能」条目（当前用户）
            progress(96);
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + appId))
                {
                    if (key != null)
                    {
                        key.SetValue("DisplayName", appName);
                        if (version.Length > 0) key.SetValue("DisplayVersion", version);
                        key.SetValue("Publisher", publisher);
                        key.SetValue("InstallLocation", installDir);
                        key.SetValue("DisplayIcon", iconLocation);
                        key.SetValue("UninstallString", "\"" + uninstaller + "\"");
                        key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                        if (homePage.Length > 0) key.SetValue("URLInfoAbout", homePage);
                        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                        try
                        {
                            long bytes = 0;
                            foreach (var f in Directory.GetFiles(installDir, "*", SearchOption.AllDirectories))
                            {
                                try { bytes += new FileInfo(f).Length; } catch { }
                            }
                            key.SetValue("EstimatedSize", (int)Math.Max(1, bytes / 1024), RegistryValueKind.DWord);
                        }
                        catch { }
                    }
                }
                using (var key = Registry.CurrentUser.CreateSubKey(@"Software\" + appId))
                {
                    if (key != null) key.SetValue("InstallDir", installDir);
                }
            }
            catch { /* 注册表写失败不影响安装 */ }

            progress(100);
            return exePath;
        }

        private static void EnsureInside(string root, string path)
        {
            var fullRoot = Path.GetFullPath(root);
            if (!fullRoot.EndsWith(Path.DirectorySeparatorChar.ToString())) fullRoot += Path.DirectorySeparatorChar;
            var full = Path.GetFullPath(path);
            if (!full.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("安装包内包含非法路径：" + path);
        }

        private static void ExtractZip(string zipPath, string installDir, Action<int> progress)
        {
            var fullRoot = Path.GetFullPath(installDir);
            if (!fullRoot.EndsWith(Path.DirectorySeparatorChar.ToString())) fullRoot += Path.DirectorySeparatorChar;
            using (var archive = ZipFile.OpenRead(zipPath))
            {
                int total = Math.Max(1, archive.Entries.Count);
                int done = 0;
                foreach (var entry in archive.Entries)
                {
                    var rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
                    var dest = Path.GetFullPath(Path.Combine(fullRoot, rel));
                    if (!dest.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) { done++; continue; }
                    if (string.IsNullOrEmpty(entry.Name))
                    {
                        Directory.CreateDirectory(dest);
                    }
                    else
                    {
                        var parent = Path.GetDirectoryName(dest);
                        if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                        entry.ExtractToFile(dest, true);
                    }
                    done++;
                    progress((int)(done * 100L / total));
                }
            }
        }

        private static void WriteTrimmedInstaller(string selfPath, Envelope env, string destPath)
        {
            using (var src = new FileStream(selfPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (var dst = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                SetupUtil.CopyRange(src, dst, 0, env.PayloadOffset);
                long cfgOff = dst.Position;
                SetupUtil.CopyRange(src, dst, env.ConfigOffset, env.ConfigLength);
                var foot = new byte[SetupUtil.FooterSize];
                Encoding.ASCII.GetBytes(SetupUtil.FooterMagic).CopyTo(foot, 0);
                BitConverter.GetBytes((long)0).CopyTo(foot, 8);
                BitConverter.GetBytes((long)0).CopyTo(foot, 16);
                BitConverter.GetBytes(cfgOff).CopyTo(foot, 24);
                BitConverter.GetBytes(env.ConfigLength).CopyTo(foot, 32);
                dst.Write(foot, 0, foot.Length);
            }
        }
    }

    internal static class Uninstaller
    {
        public static int Run(Envelope env, string selfPath, bool silent)
        {
            var appName = env.Str("appName", "游戏");
            var safeName = SetupUtil.SafeName(appName);
            var appId = SetupUtil.SafeId(env.Str("appId", safeName));
            var installDir = Path.GetDirectoryName(Path.GetFullPath(selfPath));
            var hasMarker = File.Exists(Path.Combine(installDir, SetupUtil.MarkerFile));

            if (!silent)
            {
                var answer = MessageBox.Show(
                    "确定要卸载 " + appName + " 吗？\r\n\r\n安装目录：" + installDir + "\r\n桌面和开始菜单的快捷方式也会一并删除。",
                    "卸载 " + appName,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
                if (answer != DialogResult.Yes) return 1;
            }

            TryDelete(Path.Combine(SetupUtil.DesktopDir(null), safeName + ".lnk"));
            TryDeleteDir(Path.Combine(SetupUtil.StartMenuRoot(null), safeName));
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + appId, false); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\" + appId, false); } catch { }

            if (hasMarker)
            {
                try
                {
                    var psi = new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 > nul & rmdir /s /q \"" + installDir + "\"")
                    {
                        CreateNoWindow = true,
                        UseShellExecute = false,
                        WindowStyle = ProcessWindowStyle.Hidden,
                    };
                    Process.Start(psi);
                }
                catch { }
            }
            if (!silent) MessageBox.Show("已卸载 " + appName + "。", "卸载完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }

        private static void TryDelete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static void TryDeleteDir(string path)
        {
            try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
        }
    }

    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        private static int Main(string[] args)
        {
            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var selfPath = Application.ExecutablePath;
            var env = SetupUtil.ReadEnvelope(selfPath);
            var silent = HasArg(args, "/S") || HasArg(args, "--silent");
            var noLaunch = HasArg(args, "/NOLAUNCH");
            var dirArg = ArgValue(args, "/D=");
            var shortcutOverride = ArgValue(args, "/SHORTCUTDIR=");
            var isUninstall = Path.GetFileNameWithoutExtension(selfPath).StartsWith("Uninstall", StringComparison.OrdinalIgnoreCase)
                              || HasArg(args, "--uninstall");

            if (env == null)
            {
                if (!silent) MessageBox.Show("安装包数据损坏，请重新下载。", "JCGame 安装程序", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }
            if (isUninstall) return Uninstaller.Run(env, selfPath, silent);

            var appName = env.Str("appName", "游戏");
            var exeName = env.Str("exeName", "");

            if (silent)
            {
                var dest = !string.IsNullOrEmpty(dirArg)
                    ? dirArg
                    : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", SetupUtil.SafeName(appName));
                try
                {
                    var exePath = InstallEngine.Install(env, selfPath, dest, shortcutOverride, null);
                    if (!noLaunch && !string.IsNullOrEmpty(exeName) && File.Exists(exePath))
                    {
                        var dirInfo = Path.GetDirectoryName(exePath);
                        Launch(exePath, string.IsNullOrEmpty(dirInfo) ? dest : dirInfo);
                    }
                    return 0;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine(ex.Message);
                    return 1;
                }
            }

            Application.Run(new InstallForm(env, selfPath, appName, shortcutOverride));
            return 0;
        }

        public static void Launch(string exePath, string workDir)
        {
            try
            {
                Process.Start(new ProcessStartInfo(exePath) { WorkingDirectory = workDir, UseShellExecute = true });
            }
            catch { }
        }

        internal static bool HasArg(string[] args, string flag)
        {
            foreach (var a in args) if (string.Equals(a, flag, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        internal static string ArgValue(string[] args, string prefix)
        {
            foreach (var a in args)
            {
                if (a.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return a.Substring(prefix.Length).Trim('"');
            }
            return null;
        }
    }
}
