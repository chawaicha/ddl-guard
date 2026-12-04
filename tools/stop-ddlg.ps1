$ErrorActionPreference = "SilentlyContinue"
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object {
    $_.CommandLine -match 'panel\.mjs' -or
    $_.CommandLine -match 'alarm\.mjs' -or
    $_.CommandLine -match 'remind\.mjs'
  }
foreach ($p in $procs) {
  Write-Host ("stop pid " + $p.ProcessId)
  Stop-Process -Id $p.ProcessId -Force
}
Write-Host "old DDL Guard node processes stopped"
