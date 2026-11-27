param(
 [ValidateSet('init','start','migrate','public','local','stop','status','backup','url','tasks')][string]$Action='status',
 # migrate: a daily backup folder (database.dump + manifest.txt). Default: <project>\migration-backup
 [string]$From=''
)
$ErrorActionPreference='Stop'
$Root=Split-Path -Parent $PSScriptRoot
Set-Location $Root
# The Compose project name keeps the volumes apart; only a rehearsal on the same PC changes it.
$Project=if($env:TRADE_LAB_PROJECT){$env:TRADE_LAB_PROJECT}else{'trade-lab'}
if($env:TRADE_LAB_ENV_FILE -and $Project -eq 'trade-lab'){throw 'A custom env file requires a separate TRADE_LAB_PROJECT.'}
$EnvFile=if($env:TRADE_LAB_ENV_FILE){$env:TRADE_LAB_ENV_FILE}else{Join-Path $Root '.env.lab'}
if($env:TRADE_LAB_ENV_FILE -and $Action -notin @('backup','status')){throw 'A custom env file is supported only for backup and status checks.'}
$Utf8=New-Object System.Text.UTF8Encoding($false)
function WriteUtf8($Path,$Text) { [System.IO.File]::WriteAllText($Path,$Text,$Utf8) }
function RandomHex {
 $bytes=New-Object byte[] 24
 $rng=[System.Security.Cryptography.RandomNumberGenerator]::Create()
 try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
 return ([BitConverter]::ToString($bytes)).Replace('-','').ToLowerInvariant()
}
function Dc {
 $DockerArgs=$args
 $files=@('-f',(Join-Path $Root 'deploy/compose.lab.yml'))
 if((Config)['PUBLIC_HOSTNAME']){ $files+=@('-f',(Join-Path $Root 'deploy/compose.managed-tunnel.yml')) }
 & docker compose --env-file $EnvFile -p $Project @files @DockerArgs
 if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed: $DockerArgs" }
}
function InvokeDocker {
 $DockerArgs=$args
 & docker @DockerArgs
 if ($LASTEXITCODE -ne 0) { throw "Docker command failed: $($DockerArgs[0])" }
}
function Config {
 $c=@{}
 foreach($line in Get-Content $EnvFile) { if($line -match '^([A-Z_]+)=(.*)$') { $c[$Matches[1]]=$Matches[2] } }
 return $c
}
function SetMode($Public) {
 $content=[System.IO.File]::ReadAllText($EnvFile)
 $secure=if($Public){'true'}else{'false'}
 $content=[regex]::Replace($content,'(?m)^COOKIE_SECURE=.*$',"COOKIE_SECURE=$secure")
 WriteUtf8 $EnvFile $content
}
function DbId { return ((Dc @('ps','-q','db')) | Out-String).Trim() }
function Sql($Container,$Query) {
 $result=$Query | & docker exec -i $Container psql -U trade_user -d trade_platform -At -v ON_ERROR_STOP=1
 if($LASTEXITCODE -ne 0) { throw 'Database command failed.' }
 return ($result | Out-String).Trim()
}
function WaitDb {
 for($i=0;$i -lt 40;$i++) {
  $id=DbId
  if($id) {
   & docker exec $id pg_isready -U trade_user -d trade_platform 2>$null | Out-Null
   if($LASTEXITCODE -eq 0) { return $id }
  }
  Start-Sleep -Seconds 2
 }
 throw 'Database did not become ready. Check Docker Desktop.'
}
function BuildApp {
 Dc @('build','backend')
 # Open tabs that miss a page file of the previous build reload it (frontend/src/router/staleChunks.ts).
 Dc @('build','frontend')
}
function CountsQuery { return "SELECT 'packing_rows='||(SELECT count(*) FROM t_packing_source_row)||' invoice_rows='||(SELECT count(*) FROM t_invoice_source_row)||' deadline_permits='||(SELECT count(*) FROM t_deadline_permit)||' registrations='||(SELECT count(*) FROM t_export_registration)||' users='||(SELECT count(*) FROM m_user);" }
# Default backup location is a sibling folder of the project; override with TRADE_BACKUP_DIR.
function BackupRootPath { if($env:TRADE_BACKUP_DIR){return $env:TRADE_BACKUP_DIR}; return Join-Path (Split-Path -Parent $Root) 'trade-platform-backups' }
function RemoveBackupFiles($Folder) {
 if(Test-Path -LiteralPath $Folder){
  foreach($file in @('database.dump','manifest.txt')){
   [System.IO.File]::Delete((Join-Path $Folder $file))
  }
  [System.IO.Directory]::Delete($Folder)
 }
}
function ShowUrl {
 $id=((Dc @('--profile','public','ps','-q','tunnel')) | Out-String).Trim()
 if(-not $id){throw 'Tunnel is not running.'}
 $hostName=(Config)['PUBLIC_HOSTNAME']
 if($hostName){
  $url="https://$hostName"
  WriteUtf8 (Join-Path $Root 'access-url.txt') ($url+"`n")
  Write-Host "Configured public HTTPS URL: $url"
  return
 }
 $stamp=((InvokeDocker @('inspect',$id,'--format','{{.State.StartedAt}}')) | Out-String).Trim()
 for($i=0;$i -lt 30;$i++) {
  # cloudflared writes normal logs to stderr; capture both streams without PS5 NativeCommandError.
  $psi=New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName='docker';$psi.Arguments="logs --since $stamp $id"
  $psi.UseShellExecute=$false;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  $p=[System.Diagnostics.Process]::Start($psi)
  $out=$p.StandardOutput.ReadToEndAsync();$err=$p.StandardError.ReadToEndAsync();$p.WaitForExit()
  $logs=$out.Result+$err.Result
  $found=[regex]::Matches($logs,'https://[a-z0-9-]+\.trycloudflare\.com')
  if($found.Count -gt 0) {
   $url=$found[$found.Count-1].Value
   WriteUtf8 (Join-Path $Root 'access-url.txt') ($url+"`n")
   Write-Host "Public HTTPS URL: $url"
   Write-Host 'Login: see lab-login.txt. Keep this PC awake and Docker running.'
   return
  }
  Start-Sleep -Seconds 2
 }
 throw 'Tunnel URL not ready. Check tunnel logs in Docker Desktop.'
}
try {
 if($Action -eq 'init') {
  if(Test-Path $EnvFile){Write-Host '.env.lab already exists; nothing changed.';exit 0}
  $pw=RandomHex;$db=RandomHex
  WriteUtf8 $EnvFile "DB_PASSWORD=$db`nADMIN_USER=lab_admin`nADMIN_PASSWORD=$pw`nWEB_PORT=8088`nCOOKIE_SECURE=false`n"
  WriteUtf8 (Join-Path $Root 'lab-login.txt') "Username: lab_admin`nPassword: $pw`nRole: application administrator`nKeep this file private. Do not share .env.lab.`n"
  Write-Host 'Initialized. Login credentials are in lab-login.txt. Existing data has not been modified.'
  exit 0
 }
 if(-not (Test-Path $EnvFile)){throw 'Run 01-initialize.cmd first.'}
 $settings=Config
 if($settings['PUBLIC_HOSTNAME'] -and ($settings['PUBLIC_HOSTNAME'] -notmatch '^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$' -or -not $settings['TUNNEL_TOKEN'])){
  throw 'A managed tunnel requires an unquoted PUBLIC_HOSTNAME and TUNNEL_TOKEN in .env.lab.'
 }
 if(-not (Get-Command docker -ErrorAction SilentlyContinue)){throw 'Install and start Docker Desktop first.'}
 # After sign-in Docker Desktop needs a while; the link refresh waits for it (up to 10 minutes).
 if($Action -eq 'url'){ for($i=0;$i -lt 20;$i++){ & docker info --format '{{.OSType}}' 2>$null | Out-Null; if($LASTEXITCODE -eq 0){break}; Start-Sleep -Seconds 30 } }
 InvokeDocker @('info','--format','{{.OSType}}') | Out-Null
 switch($Action) {
  'start' {
   BuildApp
   $c=Config
   if($c['COOKIE_SECURE'] -eq 'true'){Dc @('--profile','public','up','--wait','--wait-timeout','120');ShowUrl}
   else {Dc @('up','--wait','--wait-timeout','120','db','backend','frontend');Write-Host "Open http://localhost:$($c['WEB_PORT']). Login: lab-login.txt"}
  }
  'migrate' {
   # Move the running system to this PC from one daily backup: every account, password, record and attachment
   # is kept as it was. Only an empty database is accepted, so an existing system is never overwritten.
   $source=if($From){$From}else{Join-Path $Root 'migration-backup'}
   if(-not (Test-Path (Join-Path $source 'database.dump'))) {
    $latest=Get-ChildItem $source -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name -Descending | Select-Object -First 1
    if($latest){$source=$latest.FullName}
   }
   # Imported Excel files are stored in the database, so the dump is the whole system.
   $dump=Join-Path $source 'database.dump';$manifest=Join-Path $source 'manifest.txt'
   if(-not (Test-Path $dump) -or -not (Test-Path $manifest)){throw "No backup found in $source. Copy one backup folder (database.dump, manifest.txt) there first."}
   $m=@{}
   foreach($line in Get-Content $manifest){ foreach($pair in ($line -split ' ')){ if($pair -match '^([a-z_0-9]+)=(.*)$'){ $m[$Matches[1]]=$Matches[2] } } }
   if((Get-FileHash $dump -Algorithm SHA256).Hash.ToLowerInvariant() -ne $m['database_sha256']){throw 'Backup checksum mismatch: database.dump is damaged or incomplete. Copy the backup folder again.'}
   Write-Host "Using backup $($m['created']) from $source"
   Dc @('up','-d','db');$id=WaitDb
   $tables=Sql $id "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
   if($tables -ne '0'){throw 'Database is not empty. Migration refused to protect existing data. Do not delete volumes; ask for help.'}
   BuildApp
   # Copy the dump into the container instead of piping stdin: Windows PowerShell 5.1 prepends a UTF-8 BOM
   # to redirected stdin when the console code page is 65001, which corrupts the binary archive header.
   InvokeDocker @('cp',$dump,($id+':/tmp/database.dump'))
   try{InvokeDocker @('exec',$id,'pg_restore','--exit-on-error','--single-transaction','--no-owner','-U','trade_user','-d','trade_platform','/tmp/database.dump')}
   catch{throw 'Database restore failed; no application was started.'}
   finally{& docker exec $id rm -f /tmp/database.dump | Out-Null}
   $counts=Sql $id (CountsQuery)
   foreach($pair in ($counts -split ' ')){
    $k,$v=$pair -split '=',2
    if($m.ContainsKey($k) -and $m[$k] -ne $v){throw "Restored $k=$v does not match the backup ($($m[$k]))."}
   }
   WriteUtf8 (Join-Path $Root 'lab-login.txt') "Accounts were moved unchanged from backup $($m['created']).`nSign in with the same user names and passwords as on the previous PC.`n(ADMIN_PASSWORD in .env.lab is only used for an empty database.)`n"
   Write-Host "Migrated: $counts"
   $c=Config
   if($c['COOKIE_SECURE'] -eq 'true'){Dc @('--profile','public','up','--wait','--wait-timeout','120');ShowUrl}
   else{Dc @('up','--wait','--wait-timeout','120','db','backend','frontend');Write-Host "Open http://localhost:$($c['WEB_PORT']) and sign in with your usual account."}
  }
  'url' {
   # Run 3 minutes after sign-in: the temporary public link changes whenever the tunnel restarts.
   if((Config)['COOKIE_SECURE'] -ne 'true'){WriteUtf8 (Join-Path $Root 'access-url.txt') "Public access is off. Use http://localhost:$((Config)['WEB_PORT']).`n";exit 0}
   for($i=0;;$i++){ try{ShowUrl;break}catch{ if($i -ge 9){throw}; Start-Sleep -Seconds 30 } }
  }
  'tasks' {
   # Scheduled tasks for this PC, run as the signed-in user like Docker Desktop itself: the daily backup
   # (12:30, caught up after the PC was off) and the public-link refresh 3 minutes after sign-in.
   $suffix=if($Project -eq 'trade-lab'){''}else{'-'+$Project}
   $ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
   $script=Join-Path $Root 'scripts\lab.ps1'
   $me=[Security.Principal.WindowsIdentity]::GetCurrent().Name
   $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
   $principal=New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
   $run={param($a) New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Action $a" -WorkingDirectory $Root}
   Register-ScheduledTask -TaskName ('TradePlatformDailyBackup'+$suffix) -Action (& $run 'backup') -Trigger (New-ScheduledTaskTrigger -Daily -At '12:30') -Settings $settings -Principal $principal -Force | Out-Null
   $logon=New-ScheduledTaskTrigger -AtLogOn -User $me;$logon.Delay='PT3M'
   Register-ScheduledTask -TaskName ('TradePlatformPublicUrl'+$suffix) -Action (& $run 'url') -Trigger $logon -Settings $settings -Principal $principal -Force | Out-Null
   Write-Host "Registered: TradePlatformDailyBackup$suffix (daily 12:30) and TradePlatformPublicUrl$suffix (3 minutes after sign-in)."
  }
  'public' {
   SetMode $true
   Dc @('--profile','public','up','--wait','--wait-timeout','120');ShowUrl
  }
  'local' {
   Dc @('--profile','public','stop','tunnel');SetMode $false
   Dc @('up','-d','db','backend','frontend')
   WriteUtf8 (Join-Path $Root 'access-url.txt') "Public access stopped. Use localhost.`n"
   Write-Host 'Public access stopped. Local login is available again.'
  }
  'stop' {
   Dc @('--profile','public','stop','tunnel');Dc @('stop','frontend','backend','db')
   WriteUtf8 (Join-Path $Root 'access-url.txt') "Stopped. Run the start script for a new URL.`n"
   Write-Host 'Stopped; database and attachments are preserved.'
  }
  'status' {
   Dc @('--profile','public','ps')
   $urlFile=Join-Path $Root 'access-url.txt'
   if(Test-Path $urlFile){Write-Host ('Access: '+(Get-Content $urlFile -Raw).Trim())}
   $backupLog=Join-Path (BackupRootPath) 'backup.log'
   if(Test-Path $backupLog){Write-Host 'Last backup log entries:';Get-Content $backupLog -Tail 3 | ForEach-Object { Write-Host ('  '+$_) }}
   else{Write-Host 'No backup has run yet. Run 10-register-tasks.cmd once, or 08-backup.cmd manually.'}
  }
  'backup' {
   # The database contains the uploaded workbooks. Publish only complete backup folders.
   # Default location is a sibling folder of the project on drive D; Docker's own data lives on drive C,
   # so a backup survives the loss of either disk. Override with TRADE_BACKUP_DIR. Keeps the newest 14.
   # BACKUP_COPY_DIR in .env.lab (e.g. a NAS share or another PC) receives a verified second copy.
   if($env:TRADE_LAB_ENV_FILE -and -not $env:TRADE_BACKUP_DIR){throw 'Set a separate TRADE_BACKUP_DIR when rehearsing a backup.'}
   $BackupRoot=(New-Item -ItemType Directory -Force (BackupRootPath)).FullName
   $log=Join-Path $BackupRoot 'backup.log'
   function BackupLog($Text){ [System.IO.File]::AppendAllText($log,((Get-Date -Format 'yyyy-MM-dd HH:mm:ss')+' '+$Text+"`r`n"),$Utf8) }
   try {
    $id=DbId
    if(-not $id){throw 'Database container is not running. Start Docker Desktop and 03-start.cmd first.'}
    $stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
    $dir=Join-Path $BackupRoot $stamp
    $runId=[Guid]::NewGuid().ToString('N')
    $stage=Join-Path $BackupRoot ".pending-$runId"
    $remoteDump="/tmp/trade-backup-$runId.dump"
    New-Item -ItemType Directory -Path $stage | Out-Null
    try {
     try {
      InvokeDocker @('exec',$id,'pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f',$remoteDump)
      InvokeDocker @('exec',$id,'pg_restore','-l','-f','/dev/null',$remoteDump)
      InvokeDocker @('cp',($id+':'+$remoteDump),(Join-Path $stage 'database.dump'))
     } finally { & docker exec $id rm -f $remoteDump | Out-Null }
     $counts=Sql $id (CountsQuery)
     $hash=(Get-FileHash -LiteralPath (Join-Path $stage 'database.dump') -Algorithm SHA256).Hash.ToLowerInvariant()
     $size=(Get-Item -LiteralPath (Join-Path $stage 'database.dump')).Length
     WriteUtf8 (Join-Path $stage 'manifest.txt') ("created=$stamp`r`ndatabase_sha256=$hash`r`ndatabase_bytes=$size`r`n$counts`r`nrestore=see docs/BACKUP-RESTORE.md`r`n")
     [System.IO.Directory]::Move($stage,$dir)
    } finally { RemoveBackupFiles $stage }
    $old=Get-ChildItem -LiteralPath $BackupRoot -Directory | Where-Object {
     $_.Parent.FullName -eq $BackupRoot -and $_.Name -match '^\d{8}-\d{6}$' -and
       -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -and
       (Test-Path -LiteralPath (Join-Path $_.FullName 'manifest.txt') -PathType Leaf)
    } | Sort-Object Name -Descending | Select-Object -Skip 14
    $removed=0
    foreach($o in $old){
     # Historic copies can also contain an empty documents folder. Never recurse into a backup.
     $contents=Get-ChildItem -LiteralPath $o.FullName -Force
     if($contents | Where-Object {
      ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -or
        $_.Name -notin @('database.dump','manifest.txt','documents') -or
        ($_.Name -eq 'documents' -and -not $_.PSIsContainer) -or
        ($_.PSIsContainer -and ($_.Name -ne 'documents' -or
          (Get-ChildItem -LiteralPath $_.FullName -Force | Select-Object -First 1)))
     }){ continue }
     $legacy=Join-Path $o.FullName 'documents'
     if(Test-Path -LiteralPath $legacy -PathType Container){[System.IO.Directory]::Delete($legacy)}
     RemoveBackupFiles $o.FullName
     $removed++
    }
    BackupLog "OK $stamp $size bytes $counts (removed $removed old)"
    Write-Host "Backup written to $dir"
    $copyRoot=(Config)['BACKUP_COPY_DIR']
    if($copyRoot) {
     try {
      $copyRoot=(New-Item -ItemType Directory -Force $copyRoot).FullName
      if($copyRoot -eq $BackupRoot){throw 'the second-copy directory must differ from the local backup directory'}
      $target=Join-Path $copyRoot $stamp
      $copyStage=Join-Path $copyRoot ".pending-$runId"
      New-Item -ItemType Directory -Path $copyStage | Out-Null
      try {
       Copy-Item -LiteralPath @((Join-Path $dir 'database.dump'),(Join-Path $dir 'manifest.txt')) -Destination $copyStage
       if((Get-FileHash -LiteralPath (Join-Path $copyStage 'database.dump') -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash){throw 'the copied database.dump differs from the original'}
       [System.IO.Directory]::Move($copyStage,$target)
      } finally { RemoveBackupFiles $copyStage }
      BackupLog "COPY OK $target"
      Write-Host "Second copy written to $target"
     } catch { throw ('the local backup is fine, but the second copy to '+$copyRoot+' failed: '+$_.Exception.Message) }
    }
    # Let the application see the successful backup: it warns administrators when none succeeded for a day.
    # Before the V17 migration the table does not exist; recording never fails the backup itself.
    $record="DO `$`$ BEGIN IF to_regclass('public.t_backup_run') IS NOT NULL THEN INSERT INTO t_backup_run(folder,database_bytes) VALUES('$stamp',$size); END IF; END `$`$;"
    & docker exec $id psql -U trade_user -d trade_platform -v ON_ERROR_STOP=1 -q -c $record 2>$null | Out-Null
    if($LASTEXITCODE -ne 0){ BackupLog "WARN backup $stamp could not be recorded in the database" }
    $heartbeat=(Config)['BACKUP_HEARTBEAT_URL']
    if($heartbeat){
     try {
      $endpoint=[Uri]$heartbeat
      if(-not $endpoint.IsAbsoluteUri -or $endpoint.Scheme -ne 'https' -or $endpoint.UserInfo){throw 'Invalid HTTPS heartbeat URL'}
      $response=Invoke-WebRequest -UseBasicParsing -Uri $endpoint -Method Post -TimeoutSec 15 -MaximumRedirection 0
      if([int]$response.StatusCode -lt 200 -or [int]$response.StatusCode -ge 300){throw 'Heartbeat rejected'}
     } catch {throw 'Backup files are intact, but the external heartbeat failed. Check BACKUP_HEARTBEAT_URL privately.'}
    }
   } catch { BackupLog ('FAILED '+$_.Exception.Message); throw }
  }
 }
} catch {Write-Host ("ERROR: "+$_.Exception.Message) -ForegroundColor Red;exit 1}
