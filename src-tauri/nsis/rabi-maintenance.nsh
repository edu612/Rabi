!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\Rabi-Uninstall.exe$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "QuietUninstallString" "$\"$INSTDIR\uninstall.exe$\" /S"
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Rabi"
  ${If} $R0 != ""
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Rabi" "$\"$INSTDIR\rabi.exe$\""
  ${EndIf}
  ReadRegStr $R0 SHCTX "Software\Microsoft\Windows\CurrentVersion\Run" "Rabi"
  ${If} $R0 != ""
    WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\Run" "Rabi" "$\"$INSTDIR\rabi.exe$\""
  ${EndIf}
!macroend
