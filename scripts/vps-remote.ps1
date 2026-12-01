param(
 [ValidateSet('release','migrate','pull','status','tasks')][string]$Action='status',
 # user@address of the VPS, saved for later runs (also used by the scheduled backup pull).
 [string]$Server='',
 [int]$Port=0,
 # release: reuse images already built with this tag instead of building new ones.
 [string]$Tag='',
 # migrate: one backup folder (database.dump + manifest.txt) or a folder of them; default: newest office-PC backup.
 [string]$From=''
)
# Office-PC side of the VPS deployment (docs/VPS-DEPLOYMENT.md). Windows PowerShell 5.1 compatible.
#  release  build the images here, upload them with compose.vps.yml / Caddyfile / vps.sh, load or update on the VPS
#  migrate  upload one verified backup and run 'vps.sh migrate' (first start only; refused if the VPS has data)
#  pull     copy new VPS backups to this PC, verify them, keep 30 days + 12 monthly; fails when the newest is old
#  status   show the VPS status
#  tasks    register the daily pull at 13:00 as a scheduled task for the signed-in user
$ErrorActionPreference='Stop'
$Root=Split-Path -Parent $PSScriptRoot
$ConfDir=Join-Path $env:LOCALAPPDATA 'TradePlatform'
$ConfFile=if($env:TRADE_VPS_CONF){$env:TRADE_VPS_CONF}else{Join-Path $ConfDir 'vps.conf'}
$Remote='/opt/trade-platform'
$PullDir=if($env:TRADE_VPS_BACKUP_DIR){$env:TRADE_VPS_BACKUP_DIR}else{Join-Path (Split-Path -Parent $Root) 'trade-platform-vps-backups'}
$Ssh=Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe'
$Scp=Join-Path $env:SystemRoot 'System32\OpenSSH\scp.exe'
$Utf8=New-Object System.Text.UTF8Encoding($false)

function Settings {
 $c=@{}
 if(Test-Path $ConfFile){ foreach($l in Get-Content $ConfFile){ if($l -match '^([A-Z_]+)=(.*)$'){ $c[$Matches[1]]=$Matches[2] } } }
 if($Server){$c['SERVER']=$Server}
 if($Port){$c['PORT']="$Port"}
 if(-not $c['PORT']){$c['PORT']='22'}
 if(-not $c['SERVER']){throw 'Give the server once with -Server deploy@<VPS IP address>.'}
 if($c['SERVER'] -notmatch '^[a-z_][a-z0-9_-]*@[A-Za-z0-9.:-]+$'){throw 'Server must look like deploy@203.0.113.10'}
 if($Server -or $Port){
  New-Item -ItemType Directory -Force $ConfDir | Out-Null
  [System.IO.File]::WriteAllText($ConfFile,"SERVER=$($c['SERVER'])`r`nPORT=$($c['PORT'])`r`n",$Utf8)
 }
 return $c
}
$S=$null
# TRADE_VPS_SSH_CONFIG: an ssh config file instead of the user's own (used only for rehearsals).
function BaseOpts { $o=@(); if($env:TRADE_VPS_SSH_CONFIG){$o+=@('-F',$env:TRADE_VPS_SSH_CONFIG)}; return $o+@('-o','BatchMode=yes','-o','StrictHostKeyChecking=accept-new','-o','ConnectTimeout=15') }
function SshArgs { return @('-p',$S['PORT'])+(BaseOpts) }
function Remote([string]$Command) {
 $a=(SshArgs)+@($S['SERVER'],$Command)
 & $Ssh @a
 if($LASTEXITCODE -ne 0){throw "Command on the VPS failed: $Command"}
}
function RemoteOut([string]$Command) {
 $a=(SshArgs)+@($S['SERVER'],$Command)
 $out=& $Ssh @a
 if($LASTEXITCODE -ne 0){throw "Command on the VPS failed: $Command"}
 return @($out)
}
function Upload([string[]]$Paths,[string]$Target,[switch]$Recurse) {
 $a=@('-P',$S['PORT'],'-q')+(BaseOpts)
 if($Recurse){$a+='-r'}
 $a+=$Paths; $a+=($S['SERVER']+':'+$Target)
 & $Scp @a
 if($LASTEXITCODE -ne 0){throw "Upload to $Target failed."}
}
function Download([string]$Source,[string]$Target) {
 $a=@('-P',$S['PORT'],'-q')+(BaseOpts)+@(($S['SERVER']+':'+$Source),$Target)
 & $Scp @a
 if($LASTEXITCODE -ne 0){throw "Download of $Source failed."}
}
function InvokeDocker { $DockerArgs=$args; & docker @DockerArgs; if($LASTEXITCODE -ne 0){throw "docker $($DockerArgs[0]) failed"} }
function Manifest($Folder) {
 $m=@{}
 foreach($line in Get-Content (Join-Path $Folder 'manifest.txt')){ foreach($pair in ($line -split ' ')){ if($pair -match '^([a-z_0-9]+)=(.*)$'){ $m[$Matches[1]]=$Matches[2] } } }
 return $m
}
function VerifyBackup($Folder) {
 $m=Manifest $Folder
 $hash=(Get-FileHash -LiteralPath (Join-Path $Folder 'database.dump') -Algorithm SHA256).Hash.ToLowerInvariant()
 if(-not $m['database_sha256'] -or $hash -ne $m['database_sha256']){throw "Checksum mismatch in $Folder"}
 return $m
}
function RemoveBackupFolder($Folder) {
 foreach($f in @('database.dump','manifest.txt')){ $p=Join-Path $Folder $f; if(Test-Path -LiteralPath $p){[System.IO.File]::Delete($p)} }
 if(Test-Path -LiteralPath $Folder){[System.IO.Directory]::Delete($Folder)}
}
function BackupFolders($Dir) {
 return @(Get-ChildItem -LiteralPath $Dir -Directory | Where-Object {
  $_.Name -match '^\d{8}-\d{6}$' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'manifest.txt') -PathType Leaf)
 } | Sort-Object Name)
}
function PullLog($Text) {
 New-Item -ItemType Directory -Force $PullDir | Out-Null
 [System.IO.File]::AppendAllText((Join-Path $PullDir 'pull.log'),((Get-Date -Format 'yyyy-MM-dd HH:mm:ss')+' '+$Text+"`r`n"),$Utf8)
}

try {
 switch($Action) {
  'release' {
   $S=Settings
   Remote "test -d $Remote/incoming && test -f $Remote/.env.vps || { echo 'Run vps-setup.sh on the VPS first.' >&2; exit 1; }"
   if($Tag){
    if($Tag -notmatch '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'){throw 'Invalid tag'}
    InvokeDocker image inspect "trade-platform-backend:$Tag" "trade-platform-frontend:$Tag" | Out-Null
   } else {
    $Tag=Get-Date -Format 'yyyyMMdd-HHmm'
    Write-Host "Building release $Tag (backend, then frontend)..."
    InvokeDocker build -t "trade-platform-backend:$Tag" (Join-Path $Root 'backend')
    InvokeDocker build -t "trade-platform-frontend:$Tag" (Join-Path $Root 'frontend')
   }
   $work=Join-Path $env:TEMP "trade-release-$Tag"
   New-Item -ItemType Directory -Force $work | Out-Null
   $tar=Join-Path $work "release-$Tag.tar"; $gz="$tar.gz"
   try {
    Write-Host 'Packing images...'
    InvokeDocker save -o $tar "trade-platform-backend:$Tag" "trade-platform-frontend:$Tag"
    $in=[System.IO.File]::OpenRead($tar); $out=[System.IO.File]::Create($gz)
    try { $z=New-Object System.IO.Compression.GZipStream($out,[System.IO.Compression.CompressionLevel]::Optimal); $in.CopyTo($z); $z.Dispose() }
    finally { $in.Dispose(); $out.Dispose() }
    [System.IO.File]::Delete($tar)
    Write-Host ("Uploading {0:N0} MB..." -f ((Get-Item $gz).Length/1MB))
    Upload @((Join-Path $Root 'deploy\compose.vps.yml'),(Join-Path $Root 'deploy\Caddyfile'),(Join-Path $Root 'scripts\vps.sh')) "$Remote/"
    Remote "chmod 750 $Remote/vps.sh"
    Upload @($gz) "$Remote/incoming/"
   } finally { if(Test-Path $tar){[System.IO.File]::Delete($tar)}; if(Test-Path $gz){[System.IO.File]::Delete($gz)}; Remove-Item $work -Force -ErrorAction SilentlyContinue }
   $current=(RemoteOut "sed -n 's/^IMAGE_TAG=//p' $Remote/.env.vps") -join ''
   # Once the system has been started (a database container exists) a release is an update with a backup first.
   $started=(RemoteOut 'docker ps -aq --filter label=com.docker.compose.project=trade-platform --filter label=com.docker.compose.service=db') -join ''
   if($current -and $started){
    Remote "$Remote/vps.sh update $Remote/incoming/release-$Tag.tar.gz $Tag"
   } else {
    Remote "$Remote/vps.sh load $Remote/incoming/release-$Tag.tar.gz $Tag"
    Write-Host 'Release loaded. First start: scripts\vps-remote.ps1 -Action migrate (moves the data of this PC).'
   }
  }
  'migrate' {
   $S=Settings
   $src=if($From){$From}else{Join-Path (Split-Path -Parent $Root) 'trade-platform-backups'}
   if(-not (Test-Path (Join-Path $src 'database.dump'))){
    $latest=BackupFolders $src | Select-Object -Last 1
    if(-not $latest){throw "No backup folder in $src. Run 08-backup.cmd first."}
    $src=$latest.FullName
   }
   $m=VerifyBackup $src
   $name=Split-Path -Leaf $src
   Write-Host "Moving backup $($m['created']) ($($m['database_bytes']) bytes) to the VPS"
   Write-Host "  $((Get-Content (Join-Path $src 'manifest.txt')) -match 'users=')"
   Remote "mkdir -p $Remote/incoming/$name"
   Upload @((Join-Path $src 'database.dump'),(Join-Path $src 'manifest.txt')) "$Remote/incoming/$name/"
   try { Remote "$Remote/vps.sh migrate $Remote/incoming/$name" }
   finally { Remote "rm -f $Remote/incoming/$name/database.dump $Remote/incoming/$name/manifest.txt; rmdir $Remote/incoming/$name" }
  }
  'pull' {
   $S=Settings
   try {
    New-Item -ItemType Directory -Force $PullDir | Out-Null
    $remoteNames=@(RemoteOut ('cd '+$Remote+'/backups && for d in [0-9]*-[0-9]*; do test -f $d/manifest.txt && echo $d; done; true') | Where-Object { $_ -match '^\d{8}-\d{6}$' } | Sort-Object)
    if(-not $remoteNames){throw 'The VPS has no backup yet.'}
    $have=@(BackupFolders $PullDir | ForEach-Object Name)
    $new=0
    foreach($n in $remoteNames){
     if($have -contains $n){continue}
     $stage=Join-Path $PullDir ".pending-$n"
     if(Test-Path $stage){RemoveBackupFolder $stage}
     New-Item -ItemType Directory $stage | Out-Null
     try {
      Download "$Remote/backups/$n/database.dump" (Join-Path $stage 'database.dump')
      Download "$Remote/backups/$n/manifest.txt" (Join-Path $stage 'manifest.txt')
      VerifyBackup $stage | Out-Null
      [System.IO.Directory]::Move($stage,(Join-Path $PullDir $n))
      $new++
     } finally { if(Test-Path $stage){RemoveBackupFolder $stage} }
    }
    # Same retention as the VPS: newest 30 plus the first backup of each of the newest 12 months.
    $all=BackupFolders $PullDir
    $keep=@($all | Select-Object -Last 30 | ForEach-Object Name)
    $keep+=@($all | Group-Object { $_.Name.Substring(0,6) } | ForEach-Object { $_.Group[0].Name } | Select-Object -Last 12)
    $removed=0
    foreach($f in $all){ if($keep -notcontains $f.Name){ RemoveBackupFolder $f.FullName; $removed++ } }
    $newest=$remoteNames[-1]
    $age=(Get-Date)-[datetime]::ParseExact($newest,'yyyyMMdd-HHmmss',$null)
    if($age.TotalHours -gt 26){throw "the newest VPS backup ($newest) is $([int]$age.TotalHours) hours old - check the VPS (vps-remote.ps1 -Action status)"}
    # The newest copy is verified on this PC; let the application know (it warns when copies stop arriving).
    if(-not (Test-Path -LiteralPath (Join-Path (Join-Path $PullDir $newest) 'manifest.txt'))){throw "the newest backup $newest is not on this PC"}
    Remote ($Remote+'/vps.sh offsite '+$newest)
    PullLog "OK pulled $new, removed $removed old, newest $newest"
    Write-Host "Pulled $new new backup(s) into $PullDir; newest on the VPS: $newest"
   } catch { PullLog ('FAILED '+$_.Exception.Message); throw }
  }
  'status' { $S=Settings; Remote "$Remote/vps.sh status" }
  'tasks' {
   $S=Settings
   $ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
   $script=Join-Path $Root 'scripts\vps-remote.ps1'
   $me=[Security.Principal.WindowsIdentity]::GetCurrent().Name
   $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
   $principal=New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
   $act=New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Action pull" -WorkingDirectory $Root
   Register-ScheduledTask -TaskName 'TradePlatformVpsBackupPull' -Action $act -Trigger (New-ScheduledTaskTrigger -Daily -At '13:00') -Settings $settings -Principal $principal -Force | Out-Null
   Write-Host "Registered TradePlatformVpsBackupPull (daily 13:00, caught up after the PC was off). Log: $PullDir\pull.log"
  }
 }
} catch { Write-Host ('ERROR: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }
