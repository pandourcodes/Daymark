Unicode true
Name "Daymark Setup"
OutFile "${SETUP_PATH}"
Icon "${LOGO_PATH}"
RequestExecutionLevel user
SilentInstall silent
SetCompress off
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "Daymark"
VIAddVersionKey "FileDescription" "Daymark Setup"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "CompanyName" "Daymark"

Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=Daymark.msi "${MSI_PATH}"
  ClearErrors
  ExecWait '"$SYSDIR\msiexec.exe" /i "$PLUGINSDIR\Daymark.msi"' $0
  IfErrors 0 +3
    MessageBox MB_OK|MB_ICONSTOP "Daymark could not start Windows Installer."
    StrCpy $0 1603
  SetErrorLevel $0
SectionEnd
