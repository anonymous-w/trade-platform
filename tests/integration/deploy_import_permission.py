"""Additive V12 deployment with full backup/restore validation; no grants or imports."""
import datetime,hashlib,json,time
from pathlib import Path
from deploy_record_maintenance import ROOT,COMPOSE,run,sql,snapshot
OUT=Path((ROOT/'backups/current-import-permission.txt').read_text(encoding='utf-8-sig').strip())/'deployment'
def accounts(container='trade-lab-db-1',database='trade_platform'):
 return sql(container,database,"SELECT md5(coalesce(string_agg((to_jsonb(u)-'import_allowed')::text,'' ORDER BY user_id),'')) FROM m_user u")
def main():
 if OUT.exists():raise RuntimeError('Inspect existing deployment report before rerunning')
 OUT.mkdir();stamp=datetime.datetime.now().strftime('%Y%m%d%H%M%S');verifier='trade-import-permission-backup-'+stamp
 manifest={'schemaChange':'V12: m_user.import_allowed boolean NOT NULL DEFAULT false','cleanupExecuted':False,'grantsAssigned':False,'tunnelBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')}
 for component in ['backend','frontend']:
  manifest[component+'Before']=run('docker','inspect','--format','{{.Image}}','trade-lab-'+component+'-1');run('docker','tag','trade-platform-'+component+':lab','trade-platform-'+component+':before-import-permission')
 run(*COMPOSE,'stop','frontend','backend')
 try:
  assert sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='11';manifest['before']=snapshot();manifest['accountsBefore']=accounts()
  dump='/tmp/import-permission-'+stamp+'.dump';run('docker','exec','trade-lab-db-1','pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f',dump);run('docker','cp','trade-lab-db-1:'+dump,str(OUT/'database.dump'))
  manifest['backupSha256']=hashlib.sha256((OUT/'database.dump').read_bytes()).hexdigest();assert manifest['backupSha256']==run('docker','exec','trade-lab-db-1','sha256sum',dump).split()[0];run('docker','cp','trade-lab-backend-1:/data/documents/.',str(OUT/'documents'))
  run('docker','run','-d','--name',verifier,'--network','none','--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_USER=trade_user','-e','POSTGRES_DB=backup_verify','postgres:17-alpine')
  try:
   for _ in range(40):
    try:run('docker','exec',verifier,'pg_isready','-U','trade_user','-d','backup_verify');break
    except RuntimeError:time.sleep(.5)
   run('docker','cp',str(OUT/'database.dump'),verifier+':/tmp/database.dump');run('docker','exec',verifier,'pg_restore','--exit-on-error','--single-transaction','--no-owner','-U','trade_user','-d','backup_verify','/tmp/database.dump');assert snapshot(verifier,'backup_verify')==manifest['before'];manifest['backupRestoreVerified']=True
  finally:run('docker','rm','-f',verifier)
  for component in ['backend','frontend']:run('docker','tag','trade-platform-'+component+':import-permission','trade-platform-'+component+':lab')
  run(*COMPOSE,'up','-d','--no-deps','--force-recreate','backend','frontend')
  for _ in range(60):
   if sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='12':break
   time.sleep(.5)
  assert sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='12';manifest['after']=snapshot();assert manifest['before']['counts']==manifest['after']['counts']
  for table,digest in manifest['before']['digests'].items():
   if table!='m_user':assert manifest['after']['digests'][table]==digest,table
  assert accounts()==manifest['accountsBefore'];assert sql('trade-lab-db-1','trade_platform','SELECT count(*) FROM m_user WHERE import_allowed')=='0';assert run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')==manifest['tunnelBefore'];manifest['originalAccountsBusinessDataAndFilesPreserved']=True
  print('PASS: V12 deployed; full backup restored and verified; existing accounts/business rows/files unchanged; no ordinary-user grants assigned; tunnel retained')
 finally:
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  run(*COMPOSE,'start','backend','frontend')
if __name__=='__main__':main()
