param([ValidateSet('init','start','restore','public','local','stop','status','backup')][string]$Action='status')
$ErrorActionPreference='Stop'
$Root=Split-Path -Parent $PSScriptRoot
Set-Location $Root
$EnvFile=Join-Path $Root '.env.lab'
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
 & docker compose --env-file $EnvFile -p trade-lab -f (Join-Path $Root 'deploy/compose.lab.yml') @DockerArgs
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
function ShowUrl {
 $id=((Dc @('--profile','public','ps','-q','tunnel')) | Out-String).Trim()
 if(-not $id){throw 'Tunnel is not running.'}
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
  WriteUtf8 $EnvFile "DB_PASSWORD=$db`nADMIN_USER=lab_admin`nADMIN_PASSWORD=$pw`nDEMO_DATA_ENABLED=false`nWEB_PORT=8088`nCOOKIE_SECURE=false`n"
  WriteUtf8 (Join-Path $Root 'lab-login.txt') "Username: lab_admin`nPassword: $pw`nRole: application administrator`nKeep this file private. Do not share .env.lab.`n"
  Write-Host 'Initialized. Login credentials are in lab-login.txt. Existing data has not been modified.'
  exit 0
 }
 if(-not (Test-Path $EnvFile)){throw 'Run 01-initialize.cmd first.'}
 if(-not (Get-Command docker -ErrorAction SilentlyContinue)){throw 'Install and start Docker Desktop first.'}
 InvokeDocker @('info','--format','{{.OSType}}') | Out-Null
 switch($Action) {
  'start' {
   Dc @('build','backend')
   $previousFrontend=(InvokeDocker @('images','-q','trade-platform-frontend:lab') | Out-String).Trim()
   if($previousFrontend){Dc @('build','--build-arg','PREVIOUS_FRONTEND_IMAGE=trade-platform-frontend:lab','frontend')}
   else{Dc @('build','frontend')}
   $c=Config
   if($c['COOKIE_SECURE'] -eq 'true'){Dc @('--profile','public','up','-d');ShowUrl}
   else {Dc @('up','-d','db','backend','frontend');Write-Host "Open http://localhost:$($c['WEB_PORT']). Login: lab-login.txt"}
  }
  'restore' {
   $folder=Join-Path $Root 'business-data'
   $dump=Join-Path $folder 'database.dump'
   $docs=Join-Path $folder 'documents'
   $manifest=Join-Path $folder 'manifest.json'
   if(-not (Test-Path $dump) -or -not (Test-Path $docs) -or -not (Test-Path $manifest)){throw 'Extract the business-data archive into the project folder first.'}
   $m=Get-Content $manifest -Raw | ConvertFrom-Json
   if((Get-FileHash $dump -Algorithm SHA256).Hash.ToLowerInvariant() -ne $m.database_sha256){throw 'Database backup checksum mismatch.'}
   foreach($file in $m.documents) {
    $path=Join-Path $docs $file.path
    if(-not (Test-Path $path) -or (Get-FileHash $path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Document checksum mismatch.'}
   }
   # Restore only into a genuinely empty lab database. Never overwrite an initialized system.
   $c=Config;$pw=$c['ADMIN_PASSWORD'];$user=$c['ADMIN_USER']
   if($pw -notmatch '^[a-f0-9]{48}$' -or $user -ne 'lab_admin'){throw 'Use credentials generated by 01-initialize.cmd for first restore.'}
   Dc @('up','-d','db');$id=WaitDb
   $tables=Sql $id "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
   if($tables -ne '0'){throw 'Database is not empty. Restore refused to protect existing data. Do not delete volumes; ask for help.'}
   Dc @('build','backend');Dc @('build','frontend')
   # Copy the dump into the container instead of piping stdin: Windows PowerShell 5.1 prepends a UTF-8 BOM
   # to redirected stdin when the console code page is 65001, which corrupts the binary archive header.
   InvokeDocker @('cp',$dump,($id+':/tmp/database.dump'))
   try{InvokeDocker @('exec',$id,'pg_restore','--exit-on-error','--single-transaction','--no-owner','-U','trade_user','-d','trade_platform','/tmp/database.dump')}
   catch{throw 'Database restore failed; no application was started.'}
   finally{& docker exec $id rm -f /tmp/database.dump | Out-Null}
   $c=Config;$pw=$c['ADMIN_PASSWORD'];$user=$c['ADMIN_USER']
   if($pw -notmatch '^[a-f0-9]{48}$' -or $user -ne 'lab_admin'){throw 'Use the credentials generated by 01-initialize.cmd for first restore.'}
   $query="CREATE EXTENSION IF NOT EXISTS pgcrypto; BEGIN; UPDATE m_user SET enabled_flg=false; INSERT INTO m_user(user_id,user_name,password_hash,role_code) VALUES ('$user','Lab administrator',crypt('$pw',gen_salt('bf',12)),'ADMIN') ON CONFLICT(user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,role_code='ADMIN',enabled_flg=true,failed_count=0,locked_until=NULL; COMMIT;"
   Sql $id $query | Out-Null
   Dc @('create','backend')
   $backend=((Dc @('ps','-a','-q','backend')) | Out-String).Trim()
   InvokeDocker @('cp',($docs+'/.'),($backend+':/data/documents'))
   Dc @('run','--rm','--no-deps','--user','0','--entrypoint','chown','backend','-R','10001:10001','/data/documents')
   $packing=Sql $id 'SELECT count(*) FROM t_packing_source_row;'
   $deadline=Sql $id 'SELECT count(*) FROM t_deadline_permit;'
   if([long]$packing -ne [long]$m.packing_rows -or [long]$deadline -ne [long]$m.deadline_records){throw 'Restored counts do not match backup manifest.'}
   Dc @('up','-d','db','backend','frontend')
   Write-Host "Restored $packing packing rows and $deadline deadline records."
   Write-Host "Open http://localhost:$($c['WEB_PORT']). Login: lab-login.txt. Old source accounts are disabled in this copy."
  }
  'public' {
   SetMode $true
   Dc @('--profile','public','up','-d');ShowUrl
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
  'status' {Dc @('--profile','public','ps')}
  'backup' {
   # Daily backup: database (pg_dump custom format, verified with pg_restore -l) and the document volume.
   # Default location is a sibling folder of the project on drive D; Docker's own data lives on drive C,
   # so a backup survives the loss of either disk. Override with TRADE_BACKUP_DIR. Keeps the newest 14.
   $BackupRoot=if($env:TRADE_BACKUP_DIR){$env:TRADE_BACKUP_DIR}else{Join-Path (Split-Path -Parent $Root) 'trade-platform-backups'}
   New-Item -ItemType Directory -Force $BackupRoot | Out-Null
   $log=Join-Path $BackupRoot 'backup.log'
   function BackupLog($Text){ [System.IO.File]::AppendAllText($log,((Get-Date -Format 'yyyy-MM-dd HH:mm:ss')+' '+$Text+"`r`n"),$Utf8) }
   try {
    $id=DbId
    if(-not $id){throw 'Database container is not running. Start Docker Desktop and 03-start.cmd first.'}
    $stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
    $dir=Join-Path $BackupRoot $stamp
    New-Item -ItemType Directory -Force $dir | Out-Null
    InvokeDocker @('exec',$id,'pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f','/tmp/daily-backup.dump')
    try {
     InvokeDocker @('exec',$id,'sh','-c','pg_restore -l /tmp/daily-backup.dump > /dev/null')
     InvokeDocker @('cp',($id+':/tmp/daily-backup.dump'),(Join-Path $dir 'database.dump'))
    } finally { & docker exec $id rm -f /tmp/daily-backup.dump | Out-Null }
    $backend=((Dc @('ps','-q','backend')) | Out-String).Trim()
    if($backend){ InvokeDocker @('cp',($backend+':/data/documents'),(Join-Path $dir 'documents')) }
    else { New-Item -ItemType Directory -Force (Join-Path $dir 'documents') | Out-Null }
    $counts=(InvokeDocker @('exec',$id,'psql','-U','trade_user','-d','trade_platform','-At','-c',"SELECT 'packing_rows='||(SELECT count(*) FROM t_packing_source_row)||' invoice_rows='||(SELECT count(*) FROM t_invoice_source_row)||' deadline_permits='||(SELECT count(*) FROM t_deadline_permit)||' registrations='||(SELECT count(*) FROM t_export_registration)||' users='||(SELECT count(*) FROM m_user);") | Out-String).Trim()
    $hash=(Get-FileHash (Join-Path $dir 'database.dump') -Algorithm SHA256).Hash.ToLowerInvariant()
    $size=(Get-Item (Join-Path $dir 'database.dump')).Length
    WriteUtf8 (Join-Path $dir 'manifest.txt') ("created=$stamp`r`ndatabase_sha256=$hash`r`ndatabase_bytes=$size`r`n$counts`r`nrestore=see docs/BACKUP-RESTORE.md`r`n")
    $old=Get-ChildItem $BackupRoot -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name -Descending | Select-Object -Skip 14
    foreach($o in $old){ Remove-Item -LiteralPath $o.FullName -Recurse -Force }
    BackupLog "OK $stamp $size bytes $counts (removed $(@($old).Count) old)"
    Write-Host "Backup written to $dir"
   } catch { BackupLog ('FAILED '+$_.Exception.Message); throw }
  }
 }
} catch {Write-Host ("ERROR: "+$_.Exception.Message) -ForegroundColor Red;exit 1}
