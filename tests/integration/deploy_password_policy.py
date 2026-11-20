"""Deploy tested navigation/filter changes; no schema change or business mutation."""
import hashlib,json,time
from pathlib import Path
from deploy_record_maintenance import ROOT,COMPOSE,run,sql,snapshot
OUT=Path((ROOT/'backups/current-password-policy.txt').read_text(encoding='utf-8-sig').strip())/'deployment'
def main():
 if OUT.exists():raise RuntimeError('Inspect the existing deployment backup before rerunning')
 OUT.mkdir()
 manifest={'schemaChange':False,'businessDataCleared':False,'tunnelBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')}
 for name in ['backend','frontend']:
  manifest[name+'Before']=run('docker','inspect','--format','{{.Image}}','trade-lab-'+name+'-1')
  run('docker','tag','trade-platform-'+name+':lab','trade-platform-'+name+':before-password-policy')
 run(*COMPOSE,'stop','frontend','backend')
 deployed=False
 try:
  manifest['before']=snapshot();assert sql('trade-lab-db-1','trade_platform',"SELECT max(version::int) FROM flyway_schema_history WHERE success")=='11'
  temporary='/tmp/password-policy-backup.dump';run('docker','exec','trade-lab-db-1','pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f',temporary);run('docker','cp','trade-lab-db-1:'+temporary,str(OUT/'database.dump'))
  manifest['backupSha256']=hashlib.sha256((OUT/'database.dump').read_bytes()).hexdigest();assert manifest['backupSha256']==run('docker','exec','trade-lab-db-1','sha256sum',temporary).split()[0]
  listing=run('docker','exec','trade-lab-db-1','pg_restore','--list',temporary);assert 't_business_record_audit' in listing and 'm_user' in listing
  run('docker','cp','trade-lab-backend-1:/data/documents/.',str(OUT/'documents'))
  for name in ['backend','frontend']:run('docker','tag','trade-platform-'+name+':password-policy','trade-platform-'+name+':lab')
  run(*COMPOSE,'up','-d','--no-deps','--force-recreate','backend','frontend');deployed=True
  manifest['after']=snapshot();assert manifest['after']==manifest['before']
  assert run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')==manifest['tunnelBefore']
  manifest['dataPreserved']=True;manifest['schemaVersion']=11
  print('PASS: updated both services; database unchanged; backup verified; existing public tunnel retained')
 finally:
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  if not deployed:run(*COMPOSE,'start','backend','frontend')
if __name__=='__main__':main()
