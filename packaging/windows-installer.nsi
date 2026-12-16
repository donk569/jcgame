; =============================================================
; JCGame 通用 Windows 安装包脚本（NSIS 3.x）
;
; 用法（在仓库根目录）：
;   makensis /DSRC="D:\path\to\GameFolder" ^
;            /DAPP_NAME="Dash!Dash" ^
;            /DAPP_VERSION="1.0.0" ^
;            /DICON="packaging\icons\dash-dash.ico" ^
;            /DOUTFILE="D:\out\Dash!Dash-Setup-1.0.0.exe" ^
;            packaging\windows-installer.nsi
;
; 特性：欢迎页 → 选择安装目录 → 安装 → 完成页可勾选立即运行；
;       桌面 + 开始菜单快捷方式、卸载程序、控制面板「应用和功能」条目。
; 注意：脚本文件需保存为 UTF-8 with BOM，否则中文会乱码。
; =============================================================

Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef APP_NAME
  !define APP_NAME "MyGame"
!endif
!ifndef APP_VERSION
  !define APP_VERSION "1.0.0"
!endif
!ifndef APP_EXE
  !define APP_EXE "${APP_NAME}.exe"
!endif
!ifndef APP_PUBLISHER
  !define APP_PUBLISHER "JCGame"
!endif
!ifndef SRC
  !error "必须通过 /DSRC= 指定游戏目录"
!endif
!ifndef OUTFILE
  !define OUTFILE "Setup-${APP_NAME}-${APP_VERSION}.exe"
!endif

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\${APP_NAME}"
InstallDirRegKey HKLM "Software\${APP_NAME}" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP_NAME} 安装程序"

; 自定义图标（可选）：/DICON="path\to\app.ico"
; 用 node scripts/gen-ico.mjs <封面图> packaging\icons\<slug>.ico 可从封面直接生成
; 同一个 ico 同时用于安装程序本体、卸载程序、向导左上角，并随游戏装进安装目录，供桌面快捷方式/控制面板图标使用
!ifdef ICON
  Icon "${ICON}"
  UninstallIcon "${ICON}"
  !define MUI_ICON "${ICON}"
  !define MUI_UNICON "${ICON}"
  !define APP_ICON "$INSTDIR\game-icon.ico"
!endif

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "立即运行 ${APP_NAME}"
!define MUI_WELCOMEPAGE_TITLE "${APP_NAME} ${APP_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "即将在你的电脑上安装 ${APP_NAME}。$\r$\n$\r$\n下一步可以自定义安装位置，安装完成后会创建桌面快捷方式。$\r$\n$\r$\n点击「下一步」继续。"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

Section "主程序" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"

  ; Unity 构建的固定结构：exe + UnityPlayer.dll + *_Data + MonoBleedingEdge
  File "${SRC}\${APP_EXE}"
  File "${SRC}\UnityPlayer.dll"
  File /nonfatal "${SRC}\UnityCrashHandler64.exe"
  File /r "${SRC}\*_Data"
  File /nonfatal /r "${SRC}\MonoBleedingEdge"

  ; 封面图标随游戏一起安装，快捷方式统一指向它
  !ifdef ICON
    File "/oname=game-icon.ico" "${ICON}"
  !endif

  ; 快捷方式
  !ifdef ICON
    CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "${APP_ICON}" 0
    CreateDirectory "$SMPROGRAMS\${APP_NAME}"
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "${APP_ICON}" 0
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\卸载 ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe" "" "${APP_ICON}" 0
  !else
    CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
    CreateDirectory "$SMPROGRAMS\${APP_NAME}"
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\卸载 ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe"
  !endif

  ; 卸载程序 + 控制面板条目
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "Software\${APP_NAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "InstallLocation" "$INSTDIR"
  !ifdef ICON
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayIcon" "${APP_ICON}"
  !else
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  !endif
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}"
  DeleteRegKey HKLM "Software\${APP_NAME}"
SectionEnd
