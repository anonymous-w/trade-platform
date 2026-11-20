"""V11 deployment: preserve existing accounts/roles/passwords/business data, never create test users."""
import datetime,hashlib,json,time
from pathlib import Path
from deploy_record_maintenance import ROOT,COMPOSE,run,sql,snapshot
OUT=Path((ROOT/'backups/current-system-management.txt').read_text(encoding='utf-8-sig').strip())/'deployment'
def original_account_digest(container='trade-lab-db-1',database='trade_platform'):
 return sql(container,database,"SELECT md5(coalesce(string_agg(row_to_json(u)::text,'' ORDER BY user_id),'')) FROM (SELECT user_id,user_name,password_hash,role_code,email,enabled_flg,failed_count,locked_until,last_login_at,created_by,created_at,updated_by,updated_at FROM m_user) u")
def preserved(container='trade-lab-db-1',database='trade_platform'):
 data=snapshot(container,database);data['digests']['m_user']=original_account_digest(container,database);return data
def main():
 if OUT.exists():raise RuntimeError('Inspect existing deployment backup before retrying')
 OUT.mkdir();stamp=datetime.datetime.now().strftime('%Y%m%d-%H%M%S');verifier='trade-user-admin-backup-verify-'+stamp
 manifest={'time':stamp,'testUsersCreated':False,'businessCleanupExecuted':False,'tunnelBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')}
 for name in ['backend','frontend']:
  manifest[name+'Before']=run('docker','inspect','--format','{{.Image}}','trade-lab-'+name+'-1');run('docker','tag','trade-platform-'+name+':lab','trade-platform-'+name+':before-system-management')
 run(*COMPOSE,'stop','frontend','backend');started=False
 try:
  assert sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='10'
  manifest['before']=preserved();temporary='/tmp/user-admin-before-'+stamp+'.dump';run('docker','exec','trade-lab-db-1','pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f',temporary);run('docker','cp','trade-lab-db-1:'+temporary,str(OUT/'database.dump'))
  manifest['backupSha256']=hashlib.sha256((OUT/'database.dump').read_bytes()).hexdigest();assert manifest['backupSha256']==run('docker','exec','trade-lab-db-1','sha256sum',temporary).split()[0];run('docker','cp','trade-lab-backend-1:/data/documents/.',str(OUT/'documents'))
  run('docker','run','-d','--name',verifier,'--network','none','--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_USER=trade_user','-e','POSTGRES_DB=backup_verify','postgres:17-alpine')
  try:
   for _ in range(40):
    try:run('docker','exec',verifier,'pg_isready','-U','trade_user','-d','backup_verify');break
    except RuntimeError:time.sleep(.5)
   run('docker','cp',str(OUT/'database.dump'),verifier+':/tmp/database.dump');run('docker','exec',verifier,'pg_restore','--exit-on-error','--single-transaction','--no-owner','-U','trade_user','-d','backup_verify','/tmp/database.dump');assert preserved(verifier,'backup_verify')==manifest['before'];manifest['fullRestoreVerified']=True
  finally:run('docker','rm','-f',verifier)
  for name in ['backend','frontend']:run('docker','tag','trade-platform-'+name+':system-management','trade-platform-'+name+':lab')
  run(*COMPOSE,'up','-d','--no-deps','--force-recreate','backend','frontend');started=True
  for _ in range(60):
   if sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='11':break
   time.sleep(.5)
  assert sql('trade-lab-db-1','trade_platform','SELECT max(version::int) FROM flyway_schema_history WHERE success')=='11'
  manifest['after']=preserved()
  for name,count in manifest['before']['counts'].items():assert manifest['after']['counts'][name]==count,name
  assert manifest['after']['digests']==manifest['before']['digests'];assert manifest['after']['counts']['t_user_management_audit']==0
  assert sql('trade-lab-db-1','trade_platform','SELECT bool_and(version=1 AND auth_version=1) FROM m_user')=='t'
  assert run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')==manifest['tunnelBefore'];manifest['schemaVersion']=11;manifest['dataAndAccountsPreserved']=True
  print('PASS: V11 deployed after verified full restore; all existing accounts/roles/passwords and business data preserved; no test users or cleanup')
 finally:
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  if not started:run(*COMPOSE,'start','backend','frontend')
if __name__=='__main__':main()
