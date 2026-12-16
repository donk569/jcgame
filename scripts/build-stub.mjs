import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 编译安装程序桩（packaging/installer-stub，.NET Framework 4.8 WinForms），
 * 并把产物复制到 public/installer/stub.bin 供前端封装安装包时嵌入。
 *
 * 需要本机有 dotnet SDK（Windows 10/11 自带 .NET Framework 4.8 运行时即可运行桩）。
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const projDir = join(root, 'packaging', 'installer-stub');
const outExe = join(projDir, 'bin', 'Release', 'JCGameSetup.exe');
const destDir = join(root, 'public', 'installer');
const dest = join(destDir, 'stub.bin');

const build = spawnSync('dotnet', ['build', '-c', 'Release', '-v', 'm', projDir], {
  stdio: 'inherit',
  cwd: root,
  env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
  shell: process.platform === 'win32',
});
if (build.status !== 0) {
  console.error('安装程序桩编译失败');
  process.exit(build.status ?? 1);
}
if (!existsSync(outExe)) {
  console.error('没找到编译产物：' + outExe);
  process.exit(1);
}
mkdirSync(destDir, { recursive: true });
copyFileSync(outExe, dest);
console.log(`安装程序桩已更新：public/installer/stub.bin（${statSync(dest).size} 字节）`);
