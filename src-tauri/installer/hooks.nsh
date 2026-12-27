; The app keeps its data in %APPDATA%\Mattofessor (`paths.rs`), not in the identifier folders
; that the template's "Delete app data" removes. Test: tools/check-uninstall.ps1.
!ifndef MF_DATA_DIR
  !define MF_DATA_DIR "$APPDATA\Mattofessor"
!endif
!ifndef MF_RUN_VALUE
  !define MF_RUN_VALUE "Mattofessor"
!endif

!macro NSIS_HOOK_POSTUNINSTALL
  ; An update keeps everything.
  ${If} $UpdateMode <> 1
    ; Start at login (the template removes only the HKCU Run value itself).
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "${MF_RUN_VALUE}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${MF_RUN_VALUE}"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${MF_RUN_VALUE}"
    ${If} $DeleteAppDataCheckboxState = 1
      ; The same user as the template's identifier folders.
      SetShellVarContext current
      RMDir /r "${MF_DATA_DIR}"
    ${EndIf}
  ${EndIf}
!macroend
