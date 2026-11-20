# 备用白底窗：用户自己开着 Notepad（单实例复用）时，验收不碰用户的窗口，
# 用这个自起的白底最大化窗代替「记事本」。判据一样：白底 + 歌词浮在其上。
param([string]$Title = 'm30-acceptance-white', [int]$Seconds = 900)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = $Title
$form.BackColor = [System.Drawing.Color]::White
$form.WindowState = 'Maximized'
$form.StartPosition = 'Manual'
# E2 退路编辑区：白底无边框多行 TextBox（空着时和纯白窗一个像素样，不影响 B2/E1 判据）。
# 用户自己开着 Notepad 时，真点+敲字+UIA 读回在这上面做，判据不变。
$edit = New-Object System.Windows.Forms.TextBox
$edit.Multiline = $true
$edit.BorderStyle = 'None'
$edit.BackColor = [System.Drawing.Color]::White
$edit.Dock = 'Fill'
$edit.Font = New-Object System.Drawing.Font('Consolas', 14)
$edit.ScrollBars = 'Vertical'
$edit.AcceptsReturn = $true
$form.Controls.Add($edit)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $Seconds * 1000
$timer.Add_Tick({ $form.Close() })
$timer.Start()
[void][System.Windows.Forms.Application]::Run($form)