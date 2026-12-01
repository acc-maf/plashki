$ErrorActionPreference='Stop'
$r='c:\Users\Child\mafia'
$html=[System.IO.File]::ReadAllText((Join-Path $r 'index.html'),[System.Text.Encoding]::UTF8)
$css=[System.IO.File]::ReadAllText((Join-Path $r 'styles.css'),[System.Text.Encoding]::UTF8)
$game=[System.IO.File]::ReadAllText((Join-Path $r 'game.js'),[System.Text.Encoding]::UTF8)
$ui=[System.IO.File]::ReadAllText((Join-Path $r 'ui.js'),[System.Text.Encoding]::UTF8)
$uiLines=$ui.Split([char]10)
$cut=-1
for($i=0;$i -lt [Math]::Min(25,$uiLines.Length);$i++){
  if($uiLines[$i].Trim() -like '*from "./game.js"*'){$cut=$i;break}
}
if($cut -ge 0){
  $uiBody=$uiLines[($cut+1)..($uiLines.Length-1)]-join [environment]::NewLine
}else{
  $uiBody=$ui
}
$cm='<link rel="stylesheet" href="styles.css" />'
$p=$html.IndexOf($cm)
if($p -ge 0){
  $e=$html.IndexOf('</head>',$p)
  if($e -ge 0){
    $html=$html.Substring(0,$p)+'<style>'+$css+'</style>'+$html.Substring($e)
  }
}
$sm='<script type="module" src="ui.js"></script>'
$p=$html.IndexOf($sm)
if($p -ge 0){
  $b='<script type="module">'+[environment]::NewLine+$game+[environment]::NewLine+[environment]::NewLine+$uiBody+[environment]::NewLine+'</script>'
  $html=$html.Substring(0,$p)+$b+$html.Substring($p+$sm.Length)
}
[System.IO.File]::WriteAllText((Join-Path $r 'index.html'),$html,[System.Text.Encoding]::UTF8)
Write-Host ('ok '+$html.Length)
