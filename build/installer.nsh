!define APP_NAME "Oap"

!define DEFAULT_INSTALL_PATH "C:\${APP_NAME}"
!define INSTALL_REGISTRY_KEY "Software\${APP_NAME}"

!macro WriteInstallLocationIfEmpty ROOT_KEY
  ReadRegStr $R0 ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${if} $R0 == ""
    WriteRegExpandStr ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}" InstallLocation "${DEFAULT_INSTALL_PATH}"
  ${endIf}
!macroend

!macro preInit
  SetRegView 64
  !insertmacro WriteInstallLocationIfEmpty HKLM
  !insertmacro WriteInstallLocationIfEmpty HKCU
  SetRegView 32
  !insertmacro WriteInstallLocationIfEmpty HKLM
  !insertmacro WriteInstallLocationIfEmpty HKCU
  ClearErrors
!macroend

!macro customInit
  ReadRegStr $R0 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${if} $R0 == ""
  ${andIfNot} ${isForAllUsers}
    StrCpy $hasPerMachineInstallation "0"
  ${endIf}
  ClearErrors
!macroend

!macro RemoveStartMenuFolder
  Delete "$SMPROGRAMS\${SHORTCUT_NAME}\${SHORTCUT_NAME}.lnk"
  RMDir "$SMPROGRAMS\${SHORTCUT_NAME}"
!macroend

!macro StopLegacyCleanup
  ${if} ${FileExists} "$TEMP\del_${APP_NAME}.bat"
    Delete "$TEMP\del_${APP_NAME}.bat"
    Sleep 2000
  ${endIf}
!macroend

!macro HandleOldUninstallResult
  StrCpy $R1 "0"
  ${if} ${errors}
    StrCpy $R1 "1"
  ${endIf}

  !insertmacro StopLegacyCleanup

  ${if} $R1 == "1"
    DetailPrint "Uninstall was not successful. Not able to launch uninstaller!"
  ${elseif} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint "Uninstall was not successful. Uninstaller error code: $R0."
    SetErrorLevel 2
    Quit
  ${endIf}
  ClearErrors
!macroend

!macro customUnInstallCheck
  !insertmacro HandleOldUninstallResult
!macroend

!macro customUnInstallCheckCurrentUser
  !insertmacro HandleOldUninstallResult
!macroend

!macro customInstall
  CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0
  WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0
  WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  !insertmacro RemoveStartMenuFolder

  ${if} $installMode == "all"
    SetShellVarContext current
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
    !insertmacro RemoveStartMenuFolder
    SetShellVarContext all
  ${endIf}
  ClearErrors
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  ; Xóa thư mục -data
  ReadEnvStr $R3 "USERPROFILE"
  RMDir /r "$R3\AppData\Roaming\${APP_NAME}-data"
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    !insertmacro RemoveStartMenuFolder
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\${APP_NAME}-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
