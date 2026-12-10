; Brand the native Tauri wizard using the visual palette of the Rabi guide.
!define MUI_BGCOLOR "171622"
!define MUI_TEXTCOLOR "F3F3F3"
!define MUI_DIRECTORYPAGE_BGCOLOR "221F30"
!define MUI_DIRECTORYPAGE_TEXTCOLOR "F3F3F3"
!define MUI_INSTFILESPAGE_COLORS "F3F3F3 171622"
!define MUI_FORCECLASSICCONTROLS
!define MUI_WELCOMEPAGE_TITLE "$(RabiWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(RabiWelcomeText)"
!define MUI_FINISHPAGE_TITLE "$(RabiFinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(RabiFinishText)"
!define MUI_FINISHPAGE_RUN_TEXT "$(RabiLaunchText)"
!define MUI_PAGE_CUSTOMFUNCTION_SHOW RabiWelcomeLayout

; The NSIS language constants are loaded later by Tauri's MUI_LANGUAGE macros.
LangString RabiWelcomeTitle 1033 "Welcome to Rabi"
LangString RabiWelcomeTitle 1034 "Te damos la bienvenida a Rabi"
LangString RabiWelcomeText 1033 "Rabi brings the dynamic island to your Windows desktop."
LangString RabiWelcomeText 1034 "Rabi lleva la isla dinámica a tu escritorio de Windows."
LangString RabiWelcomeNext 1033 "Continue to choose where to install Rabi."
LangString RabiWelcomeNext 1034 "Continúa para elegir dónde instalar Rabi."
LangString RabiFinishTitle 1033 "Rabi is ready"
LangString RabiFinishTitle 1034 "Rabi ya está listo"
LangString RabiFinishText 1033 "Open Rabi to discover the island and try the interactive guide."
LangString RabiFinishText 1034 "Abre Rabi para descubrir la isla y probar su guía interactiva."
LangString RabiLaunchText 1033 "Open Rabi"
LangString RabiLaunchText 1034 "Abrir Rabi"

Var RabiBrandFont
Var RabiTitleFont
Var RabiBodyFont

Function RabiWelcomeLayout
  Push $0
  Push $1
  Push $2

  ; The MUI dialog and its native navigation remain in place. Replace only
  ; the generated welcome page's image and text with the centered Rabi card.
  ${NSD_CreateLabel} 0u 0u 0u 0u ""
  Pop $0
  System::Call 'user32::GetParent(p r0)p.r1'
  StrCpy $2 0
  rabi_hide_welcome_labels:
    System::Call 'user32::FindWindowExW(p r1, p r2, w "Static", p 0)p.r2'
    StrCmp $2 0 rabi_welcome_content
    ShowWindow $2 ${SW_HIDE}
    Goto rabi_hide_welcome_labels

  rabi_welcome_content:
  ${If} $RabiBrandFont == ""
    CreateFont $RabiBrandFont "Segoe UI" "13" "600"
    CreateFont $RabiTitleFont "Segoe UI" "19" "700"
    CreateFont $RabiBodyFont "Segoe UI" "10" "400"
  ${EndIf}

  ${NSD_CreateLabel} 16u 13u 90u 16u "Rabi"
  Pop $0
  SetCtlColors $0 "F3F3F3" "171622"
  SendMessage $0 ${WM_SETFONT} $RabiBrandFont 1

  ${NSD_CreateLabel} 0u 62u 100% 30u "$(RabiWelcomeTitle)"
  Pop $0
  ${NSD_AddStyle} $0 ${SS_CENTER}
  SetCtlColors $0 "F3F3F3" "171622"
  SendMessage $0 ${WM_SETFONT} $RabiTitleFont 1

  ${NSD_CreateLabel} 0u 98u 100% 20u "$(RabiWelcomeText)"
  Pop $0
  ${NSD_AddStyle} $0 ${SS_CENTER}
  SetCtlColors $0 "C5C0D1" "171622"
  SendMessage $0 ${WM_SETFONT} $RabiBodyFont 1

  ${NSD_CreateLabel} 0u 152u 100% 18u "$(RabiWelcomeNext)"
  Pop $0
  ${NSD_AddStyle} $0 ${SS_CENTER}
  SetCtlColors $0 "B8A9E8" "171622"
  SendMessage $0 ${WM_SETFONT} $RabiBodyFont 1

  Pop $2
  Pop $1
  Pop $0
FunctionEnd
