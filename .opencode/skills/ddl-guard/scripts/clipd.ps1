# DDL Guard - 剪贴板常驻捕获器
#
# 职责：只做「抄写」。
#   - 每 400ms 读一次剪贴板（轮询，不是事件钩子，不申请任何权限）
#   - 变了就算指纹，过滤掉明显不是待办的内容
#   - 追加一行到 queue.jsonl，等 Agent 来取
#
# 不做的事：不联网、不调模型、不写剪贴板、不读窗口里的内容。
# 唯一碰窗口的地方：读「前台窗口的标题」记来源（只读标题，不读文字）。
#
# 启动：node clip.mjs ensure
# 停止：node clip.mjs stop

param(
  [int]$IntervalMs = 400,
  [string]$DataDir = ""
)

if ([string]::IsNullOrWhiteSpace($DataDir)) {
  $DataDir = Join-Path $PSScriptRoot "..\..\..\..\ddl-guard\data"
}
$DataDir = [System.IO.Path]::GetFullPath($DataDir)
if (-not (Test-Path -LiteralPath $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

$QueueFile = Join-Path $DataDir "queue.jsonl"
$PidFile   = Join-Path $DataDir "clipd.pid"
$Utf8      = New-Object System.Text.UTF8Encoding($false)

# 只允许一个实例（先占位，再做重活，避免两个进程同时启动的竞态）
if (Test-Path -LiteralPath $PidFile) {
  $oldRaw = Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($oldRaw) {
    $oldPid = 0
    [void][int]::TryParse([string]$oldRaw, [ref]$oldPid)
    if ($oldPid -gt 0) {
      $proc = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
      if ($proc) { exit 0 }
    }
  }
}
Set-Content -LiteralPath $PidFile -Value $PID -Encoding ASCII

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class FgWindow {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static string Title(IntPtr h) {
    StringBuilder sb = new StringBuilder(512);
    GetWindowTextW(h, sb, 512);
    return sb.ToString();
  }
}
"@

try {
  Add-Type -AssemblyName System.Windows.Forms
} catch {
  Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
  exit 1
}

# 复制那一刻前台是谁，谁就是来源。只读标题，毫秒级，不影响被复制的程序。
$AppNames = @{
  "Weixin"         = "微信"
  "WeChat"         = "微信"
  "WXWork"         = "企业微信"
  "QQ"             = "QQ"
  "TIM"            = "TIM"
  "DingTalk"       = "钉钉"
  "Feishu"         = "飞书"
  "msedge"         = "浏览器"
  "chrome"         = "浏览器"
  "firefox"        = "浏览器"
  "LearningX"      = "学习通"
  "Chaoxing"       = "学习通"
  "YYB"            = "雨课堂"
  "Notepad"        = "记事本"
  "WINWORD"        = "Word"
  "EXCEL"          = "Excel"
  "Acrobat"        = "PDF"
  "FoxitPDFReader" = "PDF"
}

function Get-SourceInfo {
  try {
    $h = [FgWindow]::GetForegroundWindow()
    if ($h -eq [IntPtr]::Zero) { return [ordered]@{ app = ""; window = "" } }
    $procId = 0
    [void][FgWindow]::GetWindowThreadProcessId($h, [ref]$procId)
    $exe = ""
    try { $exe = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { }
    $label = $exe
    if ($AppNames.ContainsKey($exe)) { $label = $AppNames[$exe] }
    return [ordered]@{ app = $label; window = [FgWindow]::Title($h) }
  } catch {
    return [ordered]@{ app = ""; window = "" }
  }
}

function Get-Fingerprint([string]$text) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = $Utf8.GetBytes($text)
  $hash = $sha.ComputeHash($bytes)
  $sb = New-Object System.Text.StringBuilder
  foreach ($b in $hash) { [void]$sb.Append($b.ToString("x2")) }
  return $sb.ToString().Substring(0, 16)
}

# 黑名单排除法：只丢掉「绝对不可能是待办」的
# 漏记比多记严重，所以这里宁可放行。
# 敏感内容不落盘：宁可漏抄，也不把密码抄进队列
$SensitivePattern = '密码|口令|password|passwd|secret|token|api[_\-\s]?key|sk-[A-Za-z0-9]{8,}|身份证|银行卡|私钥|private\s*key'

# 出现这些词，说明是「让人办事」的消息，碎片过滤要放行
$TodoWords = '截止|提交|报名|作业|考试|通知|会议|务必|材料|报告|实验|签到|打卡|交'

function Test-Keep([string]$text) {
  $s = $text.Trim()
  if ($s.Length -lt 4) { return $false }                       # 太短，多半是复制了个词
  if ($s.Length -gt 4000) { return $false }                    # 长文，多半是文章
  if ($s -match '^(https?://|www\.)\S+$') { return $false }    # 纯链接
  if ($s -match '^\d{4,8}$') { return $false }                 # 验证码
  if ($s -notmatch '\p{L}') { return $false }                  # 没有任何文字
  if ($s -match $SensitivePattern) { return $false }           # 密码 / 密钥 / 证件号

  # ---- 碎片过滤：抄下来的东西九成是「敲了一半的公式」或「一个表情」 ----
  if ($s -match '^\[[^\]]{1,8}\]$') { return $false }                      # 纯表情：[捂脸]
  if ($s -match '^[\d\s\+\-\*\/\(\)\^\.=×÷]+$') { return $false }          # 纯算式：-b, -7a-3b
  $meaningful = ($s -replace '[\s\p{P}\p{S}0-9A-Za-z]', '').Length
  if ($meaningful -lt 5) { return $false }                                 # 去掉符号后没几个汉字

  # 有数学符号又没有「办正事」的词，八成是上课随手抄的算式
  if ($s -match '[×÷√∑∫≈≠≤≥\^]' -and $s -notmatch $TodoWords) { return $false }

  return $true
}

function Add-ToQueue([string]$text, [string]$fp) {
  $src = Get-SourceInfo
  # 从 DeepWorks 自己窗口复制的大段内容不抓：那多半是 AI 的回答，不是别人发来的通知
  if ($src.app -match 'DeepWorks' -and $text.Length -gt 300) { return }
  $obj = [ordered]@{
    ts         = (Get-Date).ToUniversalTime().ToString("o")
    sha        = $fp
    via        = "clipboard"
    src_app    = $src.app
    src_window = $src.window
    text       = $text
  }
  $line = ($obj | ConvertTo-Json -Compress -Depth 4) + [char]10
  [System.IO.File]::AppendAllText($QueueFile, $line, $Utf8)
}

$lastFp = ""
$seen = @{}

try {
  while ($true) {
    try {
      if ([System.Windows.Forms.Clipboard]::ContainsText()) {
        $text = [System.Windows.Forms.Clipboard]::GetText()
        if ($null -ne $text -and $text.Trim().Length -gt 0) {
          $norm = ($text -replace '\s+', ' ').Trim()
          $fp = Get-Fingerprint $norm
          if ($fp -ne $lastFp) {
            $lastFp = $fp
            $now = Get-Date
            $recent = $false
            if ($seen.ContainsKey($fp)) {
              $recent = ($now - $seen[$fp]).TotalMinutes -lt 10
            }
            if (-not $recent -and (Test-Keep $text)) {
              Add-ToQueue $text $fp
            }
            $seen[$fp] = $now
            if ($seen.Count -gt 200) { $seen.Clear() }
          }
        }
      }
    } catch {
      # 剪贴板被别的程序占用是常态（Office、截图工具都会），忽略，下一轮再读
    }
    Start-Sleep -Milliseconds $IntervalMs
  }
} finally {
  Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
}
