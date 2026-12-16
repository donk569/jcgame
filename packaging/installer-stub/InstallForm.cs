using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace JCGameSetup
{
    /// <summary>安装向导窗口：一页选择安装位置 → 进度 → 完成（可勾选立即运行）。</summary>
    internal sealed class InstallForm : Form
    {
        private readonly Envelope _env;
        private readonly string _selfPath;
        private readonly string _appName;
        private readonly string _shortcutOverride;
        private string _installedExe = "";

        private readonly TextBox _txtPath = new TextBox();
        private readonly Button _btnBrowse = new Button();
        private readonly Button _btnInstall = new Button();
        private readonly Button _btnCancel = new Button();
        private readonly Button _btnDone = new Button();
        private readonly Label _lblTitle = new Label();
        private readonly Label _lblSub = new Label();
        private readonly Label _lblIntro = new Label();
        private readonly Label _lblWhere = new Label();
        private readonly Label _lblHint = new Label();
        private readonly Label _lblStatus = new Label();
        private readonly Label _lblDetail = new Label();
        private readonly ProgressBar _progress = new ProgressBar();
        private readonly CheckBox _chkRun = new CheckBox();
        private readonly PictureBox _picCover = new PictureBox();
        private bool _installing;
        private bool _finished;

        public InstallForm(Envelope env, string selfPath, string appName, string shortcutOverride)
        {
            _env = env;
            _selfPath = selfPath;
            _appName = appName;
            _shortcutOverride = shortcutOverride;

            var version = env.Str("version", "");
            var publisher = env.Str("publisher", "JCGame");
            var appId = SetupUtil.SafeId(env.Str("appId", SetupUtil.SafeName(appName)));

            Text = "安装 " + appName + (version.Length > 0 ? " " + version : "");
            ClientSize = new Size(680, 432);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;
            Font = new Font("Microsoft YaHei UI", 9F, FontStyle.Regular, GraphicsUnit.Point);
            try { Icon = Icon.ExtractAssociatedIcon(selfPath); } catch { }

            // 左侧封面
            _picCover.Location = new Point(0, 0);
            _picCover.Size = new Size(190, 432);
            _picCover.SizeMode = PictureBoxSizeMode.Zoom;
            _picCover.BackColor = Color.FromArgb(15, 14, 12);
            var coverBytes = env.Bytes("coverJpg");
            if (coverBytes.Length > 0)
            {
                try
                {
                    using (var ms = new MemoryStream(coverBytes))
                    using (var img = Image.FromStream(ms))
                    {
                        _picCover.Image = new Bitmap(img);
                    }
                }
                catch { }
            }
            Controls.Add(_picCover);

            // 标题区（安装页显示，进度页隐藏，避免和「正在安装…」重叠）
            _lblTitle.Text = "安装 " + appName;
            _lblTitle.Font = new Font("Microsoft YaHei UI", 17F, FontStyle.Bold, GraphicsUnit.Point);
            _lblTitle.ForeColor = Color.FromArgb(24, 22, 20);
            _lblTitle.AutoSize = true;
            _lblTitle.MaximumSize = new Size(470, 0);
            _lblTitle.Location = new Point(220, 32);
            Controls.Add(_lblTitle);

            _lblSub.Text = "版本 " + (version.Length > 0 ? version : "1.0.0") + "  ·  " + publisher;
            _lblSub.ForeColor = Color.FromArgb(120, 114, 106);
            _lblSub.AutoSize = true;
            _lblSub.Location = new Point(222, 78);
            Controls.Add(_lblSub);

            _lblIntro.Text = "选择安装位置后点击「安装」。\r\n安装程序会创建桌面快捷方式，快捷方式图标使用游戏封面。";
            _lblIntro.ForeColor = Color.FromArgb(70, 66, 60);
            _lblIntro.AutoSize = true;
            _lblIntro.Location = new Point(222, 112);
            Controls.Add(_lblIntro);

            _lblWhere.Text = "安装位置";
            _lblWhere.Font = new Font("Microsoft YaHei UI", 9F, FontStyle.Bold, GraphicsUnit.Point);
            _lblWhere.AutoSize = true;
            _lblWhere.Location = new Point(220, 180);
            Controls.Add(_lblWhere);

            _txtPath.Location = new Point(222, 204);
            _txtPath.Size = new Size(380, 26);
            _txtPath.Text = DefaultInstallDir(appName);
            Controls.Add(_txtPath);

            _btnBrowse.Text = "浏览…";
            _btnBrowse.Location = new Point(608, 202);
            _btnBrowse.Size = new Size(54, 28);
            _btnBrowse.Click += (s, e) => BrowseFolder();
            Controls.Add(_btnBrowse);

            _lblHint.Text = "默认安装到当前用户目录，不需要管理员权限。\r\n安装完成后可从桌面快捷方式启动 " + appName + "。\r\n卸载入口：Windows 设置 → 应用 → 已安装的应用。";
            _lblHint.ForeColor = Color.FromArgb(120, 114, 106);
            _lblHint.AutoSize = true;
            _lblHint.Location = new Point(222, 242);
            Controls.Add(_lblHint);

            // 进度页
            _lblStatus.Text = "正在安装…";
            _lblStatus.Font = new Font("Microsoft YaHei UI", 13F, FontStyle.Bold, GraphicsUnit.Point);
            _lblStatus.ForeColor = Color.FromArgb(24, 22, 20);
            _lblStatus.AutoSize = true;
            _lblStatus.Location = new Point(222, 40);
            _lblStatus.Visible = false;
            Controls.Add(_lblStatus);

            _progress.Location = new Point(222, 92);
            _progress.Size = new Size(438, 18);
            _progress.Minimum = 0;
            _progress.Maximum = 100;
            _progress.Style = ProgressBarStyle.Continuous;
            _progress.Visible = false;
            Controls.Add(_progress);

            _lblDetail.Text = "正在准备…";
            _lblDetail.ForeColor = Color.FromArgb(120, 114, 106);
            _lblDetail.AutoSize = true;
            _lblDetail.Location = new Point(222, 122);
            _lblDetail.Visible = false;
            Controls.Add(_lblDetail);

            _chkRun.Text = "立即运行 " + appName;
            _chkRun.Checked = true;
            _chkRun.AutoSize = true;
            _chkRun.Location = new Point(222, 182);
            _chkRun.Visible = false;
            Controls.Add(_chkRun);

            // 底部按钮
            _btnInstall.Text = "安装";
            _btnInstall.Location = new Point(492, 378);
            _btnInstall.Size = new Size(90, 32);
            _btnInstall.BackColor = Color.FromArgb(240, 96, 60);
            _btnInstall.ForeColor = Color.White;
            _btnInstall.FlatStyle = FlatStyle.Flat;
            _btnInstall.FlatAppearance.BorderSize = 0;
            _btnInstall.Click += async (s, e) => await StartInstallAsync();
            Controls.Add(_btnInstall);

            _btnCancel.Text = "取消";
            _btnCancel.Location = new Point(590, 378);
            _btnCancel.Size = new Size(82, 32);
            _btnCancel.Click += (s, e) => Close();
            Controls.Add(_btnCancel);

            _btnDone.Text = "完成";
            _btnDone.Location = new Point(492, 378);
            _btnDone.Size = new Size(180, 32);
            _btnDone.BackColor = Color.FromArgb(240, 96, 60);
            _btnDone.ForeColor = Color.White;
            _btnDone.FlatStyle = FlatStyle.Flat;
            _btnDone.FlatAppearance.BorderSize = 0;
            _btnDone.Visible = false;
            _btnDone.Click += (s, e) => FinishAndClose();
            Controls.Add(_btnDone);

            AcceptButton = _btnInstall;
            FormClosing += (s, e) =>
            {
                if (_installing) e.Cancel = true;
            };
            Shown += (s, e) =>
            {
                // 占位：避免 designer 序列化问题
            };
        }

        private static string DefaultInstallDir(string appName)
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                SetupUtil.SafeName(appName));
        }

        private void BrowseFolder()
        {
            using (var dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择 " + _appName + " 的安装位置";
                dlg.ShowNewFolderButton = true;
                try
                {
                    if (Directory.Exists(_txtPath.Text)) dlg.SelectedPath = _txtPath.Text;
                }
                catch { }
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrEmpty(dlg.SelectedPath))
                {
                    var picked = dlg.SelectedPath;
                    // 选到非空的已有目录（或盘符根目录）时自动加一级游戏名子目录，卸载时不会误删别的文件；空文件夹直接用
                    var trimmed = picked.TrimEnd('\\', '/');
                    var root = Path.GetPathRoot(picked).TrimEnd('\\', '/');
                    bool nonEmpty = false;
                    try
                    {
                        nonEmpty = Directory.Exists(picked) && Directory.GetFileSystemEntries(picked).Length > 0;
                    }
                    catch { }
                    if (string.Equals(trimmed, root, StringComparison.OrdinalIgnoreCase) || nonEmpty)
                    {
                        picked = Path.Combine(picked, SetupUtil.SafeName(_appName));
                    }
                    _txtPath.Text = picked;
                }
            }
        }

        private async Task StartInstallAsync()
        {
            if (_installing || _finished) return;
            var raw = (_txtPath.Text ?? "").Trim().Trim('"');
            if (raw.Length == 0)
            {
                MessageBox.Show(this, "请填写安装位置。", "安装 " + _appName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            string dir;
            try
            {
                dir = Path.GetFullPath(raw);
            }
            catch
            {
                MessageBox.Show(this, "安装位置不是有效的文件夹路径，请重新选择。", "安装 " + _appName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (File.Exists(dir))
            {
                MessageBox.Show(this, "安装位置是一个已存在的文件，请选择文件夹。", "安装 " + _appName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            SetBusy(true);
            try
            {
                _installedExe = await Task.Run(() => InstallEngine.Install(_env, _selfPath, dir, _shortcutOverride, p =>
                {
                    if (IsDisposed) return;
                    try
                    {
                        BeginInvoke((Action)(() =>
                        {
                            if (IsDisposed) return;
                            _progress.Value = Math.Max(0, Math.Min(100, p));
                            if (p < 12) _lblDetail.Text = "正在准备安装包…";
                            else if (p < 80) _lblDetail.Text = "正在解压游戏文件… " + p + "%";
                            else if (p < 92) _lblDetail.Text = "正在创建桌面快捷方式…";
                            else if (p < 100) _lblDetail.Text = "正在写入卸载信息…";
                        }));
                    }
                    catch { }
                }));
                ShowDone();
            }
            catch (UnauthorizedAccessException)
            {
                SetBusy(false);
                MessageBox.Show(this, "没有权限写入这个目录，请换一个位置（例如 D:\\Games\\" + SetupUtil.SafeName(_appName) + "）后重试。", "安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch (Exception ex)
            {
                SetBusy(false);
                MessageBox.Show(this, "安装失败：" + ex.Message, "安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void SetBusy(bool busy)
        {
            _installing = busy;
            _lblTitle.Visible = !busy && !_finished;
            _lblSub.Visible = !busy && !_finished;
            _lblIntro.Visible = !busy && !_finished;
            _lblWhere.Visible = !busy && !_finished;
            _txtPath.Visible = !busy && !_finished;
            _btnBrowse.Visible = !busy && !_finished;
            _lblHint.Visible = !busy && !_finished;
            _btnInstall.Visible = !busy && !_finished;
            _lblStatus.Visible = busy || _finished;
            _progress.Visible = busy || _finished;
            _lblDetail.Visible = busy || _finished;
            if (busy)
            {
                _lblStatus.Text = "正在安装…";
                _progress.Value = 0;
                _lblDetail.Text = "正在准备安装包…";
                _btnInstall.Enabled = false;
                _btnCancel.Enabled = false;
                _btnDone.Visible = false;
                _chkRun.Visible = false;
            }
            else
            {
                _btnInstall.Enabled = true;
                _btnCancel.Enabled = true;
                _btnCancel.Visible = true;
                _btnDone.Visible = false;
            }
        }

        private void ShowDone()
        {
            _installing = false;
            _finished = true;
            _lblTitle.Visible = false;
            _lblSub.Visible = false;
            _lblIntro.Visible = false;
            _lblWhere.Visible = false;
            _txtPath.Visible = false;
            _btnBrowse.Visible = false;
            _lblHint.Visible = false;
            _btnInstall.Visible = false;
            _btnCancel.Visible = false;
            _lblStatus.Visible = true;
            _progress.Visible = true;
            _lblDetail.Visible = true;
            _lblStatus.Text = "安装完成";
            _progress.Value = 100;
            _lblDetail.Text = "已在桌面创建「" + SetupUtil.SafeName(_appName) + "」快捷方式（图标为游戏封面），可以从桌面启动了。";
            _chkRun.Visible = true;
            _btnDone.Visible = true;
            _btnDone.Focus();
            AcceptButton = _btnDone;
        }

        private void FinishAndClose()
        {
            if (_chkRun.Checked && !string.IsNullOrEmpty(_installedExe) && File.Exists(_installedExe))
            {
                var dir = Path.GetDirectoryName(_installedExe);
                Program.Launch(_installedExe, dir);
            }
            Close();
        }
    }
}
