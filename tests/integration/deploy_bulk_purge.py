"""Additive V10 deployment only. Never calls the purge endpoint or cleanup SQL."""
import datetime,hashlib,json,time
from pathlib import Path
from deploy_record_maintenance import ROOT,COMPOSE,run,sql,snapshot
OUT=Path((ROOT/'backups/current-bulk-purge.txt').read_text(encoding='utf-8-sig').strip())/'deployment'
def audit_digest(container='trade-lab-db-1',database='trade_platform'):
 return sql(container,database,"SELECT md5(coalesce(string_agg(audit_id::text||record_kind||record_id::text||action||record_version::text||before_values::text||after_values::text||changed_by||changed_at::text,'' ORDER BY audit_id),'')) FROM t_business_record_audit")
def main():
 if OUT.exists():raise RuntimeError('Review existing deployment backup before retrying')
 OUT.mkdir();stamp=datetime.datetime.now().strftime('%Y%m%d-%H%M%S');verifier='trade-bulk-purge-backup-verify-'+stamp
 manifest={'time':stamp,'businessPurgeExecuted':False,'cleanupExecuted':False,'tunnelBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')}
 for name in ['backend','frontend']:
  manifest[name+'Before']=run('docker','inspect','--format','{{.Image}}','trade-lab-'+name+'-1')
  run('docker','tag','trade-platform-'+name+':lab','trade-platform-'+name+':before-bulk-purge')
 run(*COMPOSE,'stop','frontend','backend');started=False
 try:
  assert sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='9'
  manifest['before']=snapshot();manifest['auditBefore']=audit_digest();temporary='/tmp/bulk-purge-before-'+stamp+'.dump'
  run('docker','exec','trade-lab-db-1','pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f',temporary);run('docker','cp','trade-lab-db-1:'+temporary,str(OUT/'database.dump'))
  manifest['backupSha256']=hashlib.sha256((OUT/'database.dump').read_bytes()).hexdigest();assert manifest['backupSha256']==run('docker','exec','trade-lab-db-1','sha256sum',temporary).split()[0]
  run('docker','cp','trade-lab-backend-1:/data/documents/.',str(OUT/'documents'))
  run('docker','run','-d','--name',verifier,'--network','none','--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_USER=trade_user','-e','POSTGRES_DB=backup_verify','postgres:17-alpine')
  try:
   for _ in range(40):
    try:run('docker','exec',verifier,'pg_isready','-U','trade_user','-d','backup_verify');break
    except RuntimeError:time.sleep(.5)
   run('docker','cp',str(OUT/'database.dump'),verifier+':/tmp/database.dump');run('docker','exec',verifier,'pg_restore','--exit-on-error','--single-transaction','--no-owner','-U','trade_user','-d','backup_verify','/tmp/database.dump')
   assert snapshot(verifier,'backup_verify')==manifest['before'];assert audit_digest(verifier,'backup_verify')==manifest['auditBefore'];manifest['fullRestoreVerified']=True
  finally:run('docker','rm','-f',verifier)
  for name in ['backend','frontend']:run('docker','tag','trade-platform-'+name+':bulk-purge','trade-platform-'+name+':lab')
  run(*COMPOSE,'up','-d','--no-deps','--force-recreate','backend','frontend');started=True
  for _ in range(60):
   if sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='10':break
   time.sleep(.5)
  assert sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='10'
  manifest['after']=snapshot();assert manifest['after']==manifest['before'];manifest['auditAfter']=audit_digest();assert manifest['auditAfter']==manifest['auditBefore']
  assert run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')==manifest['tunnelBefore'];manifest['schemaVersion']=10;manifest['dataPreserved']=True
  print('PASS: V10 deployed after full backup/isolated restore verification; existing data/files/audit unchanged; no purge executed')
 finally:
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  if not started:run(*COMPOSE,'start','backend','frontend')
if __name__=='__main__':main()
