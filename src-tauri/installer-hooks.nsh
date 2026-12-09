Var PlanMasterInstallLock

!macro NSIS_HOOK_PREINSTALL
  ; Disallow concurrent Dot commands from open through executable replacement.
  CreateDirectory "$APPDATA\${BUNDLEID}"
  System::Call 'kernel32::CreateFileW(w "$APPDATA\${BUNDLEID}\plan-master.lock", i 0xC0000000, i 0, p 0, i 4, i 0x80, p 0) p .r0'
  ${If} $0 == -1
    IfSilent +2
    MessageBox MB_OK|MB_ICONEXCLAMATION "ScheduleOS data is in use. Close the app or wait for the active Dot command, then retry the installer."
    SetErrorLevel 2
    Abort
  ${EndIf}
  StrCpy $PlanMasterInstallLock $0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  System::Call 'kernel32::CloseHandle(p $PlanMasterInstallLock)'
!macroend
