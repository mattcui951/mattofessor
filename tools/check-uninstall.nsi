; Calls the real uninstall hook on a temporary folder and test registry names (HKCU only, no
; admin rights). Run with tools/check-uninstall.ps1.
Unicode true
RequestExecutionLevel user
SilentInstall silent
!include LogicLib.nsh

!define ROOT "$TEMP\mattofessor-uninstall-check"
!define MF_DATA_DIR "${ROOT}\Mattofessor"
!define MF_RUN_VALUE "MattofessorUninstallCheck"
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define APPROVED "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"

Name "check-uninstall"
OutFile "${OUT}"

; What the template sets before the hook runs.
Var DeleteAppDataCheckboxState
Var UpdateMode
Var Log
Var Failed

!include "..\src-tauri\installer\hooks.nsh"

!macro Expect OK TEXT
  ${If} ${OK}
    FileWrite $Log "ok   ${TEXT}$\r$\n"
  ${Else}
    FileWrite $Log "FAIL ${TEXT}$\r$\n"
    IntOp $Failed $Failed + 1
  ${EndIf}
!macroend

!macro ExpectValue KEY WANT TEXT
  ReadRegStr $0 HKCU "${KEY}" "${MF_RUN_VALUE}"
  !insertmacro Expect '$0 == "${WANT}"' "${TEXT}"
!macroend

; FOLDER and VALUE: what should be left ("kept" or "gone"; an empty registry read is gone).
!macro Case NAME TICKED UPDATE FOLDER VALUE
  RMDir /r "${ROOT}"
  CreateDirectory "${MF_DATA_DIR}\data"
  CreateDirectory "${ROOT}\Neighbour"
  FileOpen $1 "${MF_DATA_DIR}\data\cache.db" w
  FileClose $1
  FileOpen $1 "${ROOT}\Neighbour\keep.txt" w
  FileClose $1
  WriteRegStr HKCU "${RUN}" "${MF_RUN_VALUE}" "kept"
  WriteRegStr HKCU "${APPROVED}" "${MF_RUN_VALUE}" "kept"
  StrCpy $DeleteAppDataCheckboxState "${TICKED}"
  StrCpy $UpdateMode "${UPDATE}"
  SetShellVarContext all
  !insertmacro NSIS_HOOK_POSTUNINSTALL

  StrCpy $2 "gone"
  ${If} ${FileExists} "${MF_DATA_DIR}\*.*"
    StrCpy $2 "kept"
  ${EndIf}
  !insertmacro Expect '$2 == "${FOLDER}"' "${NAME}: data folder ${FOLDER}"
  StrCpy $2 "gone"
  ${If} ${FileExists} "${ROOT}\Neighbour\keep.txt"
    StrCpy $2 "kept"
  ${EndIf}
  !insertmacro Expect '$2 == "kept"' "${NAME}: neighbouring folder kept"
  !insertmacro ExpectValue "${APPROVED}" "${VALUE}" "${NAME}: StartupApproved value"
!macroend

Section
  SetRegView 64
  StrCpy $Failed 0
  FileOpen $Log "${OUT}.log" w
  !insertmacro Case "box ticked" 1 "" "gone" ""
  !insertmacro Case "box not ticked" 0 "" "kept" ""
  !insertmacro Case "box ticked, update" 1 1 "kept" "kept"
  ; The HKCU Run value is the template's to remove; the hook must leave it alone in an update.
  !insertmacro ExpectValue "${RUN}" "kept" "box ticked, update: Run value"
  DeleteRegValue HKCU "${RUN}" "${MF_RUN_VALUE}"
  DeleteRegValue HKCU "${APPROVED}" "${MF_RUN_VALUE}"
  RMDir /r "${ROOT}"
  FileClose $Log
  SetErrorLevel $Failed
SectionEnd
