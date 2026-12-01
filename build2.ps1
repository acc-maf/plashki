$ErrorActionPreference='Stop'
$r='c:\Users\Child\mafia'
$css=[System.IO.File]::ReadAllText((Join-Path $r 'styles.css'),[System.Text.Encoding]::UTF8)
$game=[System.IO.File]::ReadAllText((Join-Path $r 'game.js'),[System.Text.Encoding]::UTF8)
$uiRaw=[System.IO.File]::ReadAllText((Join-Path $r 'ui.js'),[System.Text.Encoding]::UTF8)
# Убираем строку импорта game.js, так как код уже в одном скрипте
$uiLines=$uiRaw.Split([environment]::NewLine)
$uiBody=$uiLines | Where-Object { $_.Trim() -notlike 'from "./game.js"*' } | Where-Object { $_.Trim() -notlike "import * from "./* } | Where-Object { $_.Trim() -notlike '}' -or $true }
# более надёжно: убрать весь блок import ... from "./game.js"
$start=[string]::Join([environment]::NewLine,$uiLines)
$startIdx=$start.IndexOf('import {')
$endIdx=$start.IndexOf('from "./game.js"')
if($startIdx -ge 0 -and $endIdx -ge 0){
  $endOfLine=$start.IndexOf([environment]::NewLine,$endIdx)
  if($endOfLine -lt 0){$endOfLine=$start.Length}
  $uiBody=$start.Substring(0,$startIdx).TrimEnd() + $start.Substring($endOfLine+1)
}else{
  $uiBody=$start
}

$head = @"
<!DOCTYPE html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Мафия — пульт ведущего</title>
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%2316100e'/%3E%3Ccircle cx='32' cy='32' r='16' fill='none' stroke='%23e4b86a' stroke-width='3'/%3E%3C/svg%3E" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,560;0,650;1,560&family=Manrope:wght@400;500;600;700&family=Unbounded:wght@500;600&display=swap" rel="stylesheet" />
    <style>
"@

$foot = @"
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script type="module">
$game


$uiBody
    </script>
  </body>
</html>
"@

$out=$head+$css+$foot
[System.IO.File]::WriteAllText((Join-Path $r 'index.html'),$out,[System.Text.Encoding]::UTF8)
Write-Host ('ok '+$out.Length)
