"""One-off additive lab update. Backs up data; never runs cleanup/import SQL."""
import datetime,hashlib,json,subprocess,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path((ROOT/'backups/current-record-maintenance.txt').read_text().strip())/'deployment'
COMPOSE=['docker','compose','--env-file','.env.lab','-p','trade-lab','-f','deploy/compose.lab.yml']
def run(*cmd):
 r=subprocess.run(cmd,cwd=ROOT,text=True,encoding='utf-8',capture_output=True)
 if r.returncode:raise RuntimeError('Command failed: '+cmd[0]+' '+r.stderr[-1200:])
 return r.stdout.strip()
def sql(container,database,query):return run('docker','exec',container,'psql','-U','trade_user','-d',database,'-At','-v','ON_ERROR_STOP=1','-c',query)
def snapshot(container='trade-lab-db-1',database='trade_platform'):
 tables=sql(container,database,"SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'flyway_schema_history' ORDER BY tablename").splitlines()
 counts={t:int(sql(container,database,'SELECT count(*) FROM '+t)) for t in tables}
 digests={}
 for table,key,col in [('t_packing_source_row','source_id','data'),('t_invoice_source_row','source_id','data'),('t_deadline_permit','permit_id','source_data'),('t_deadline_year','year_id','row_to_json(r)'),('m_user','user_id','row_to_json(r)')]:
  digests[table]=sql(container,database,f"SELECT md5(coalesce(string_agg(({col})::text,'' ORDER BY {key}),'')) FROM {table} r")
 for table in ['t_packing_import_batch','t_invoice_import_batch','t_deadline_import']:
  ident='import_id' if table=='t_deadline_import' else 'batch_id'
  digests[table]=sql(container,database,f"SELECT md5(coalesce(string_agg(encode(sha256(file_content),'hex'),'' ORDER BY {ident}),'')) FROM {table}")
 return {'counts':counts,'digests':digests}
def main():
 if OUT.exists():raise RuntimeError('Deployment backup exists; inspect before rerun')
 OUT.mkdir(parents=True)
 stamp=datetime.datetime.now().strftime('%Y%m%d-%H%M%S');verifier='trade-maintenance-backup-verify-'+stamp
 manifest={'time':stamp,'cleanupExecuted':False,'originalBackend':run('docker','inspect','--format','{{.Image}}','trade-lab-backend-1'),'originalFrontend':run('docker','inspect','--format','{{.Image}}','trade-lab-frontend-1'),'tunnelBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')}
 for component in ['backend','frontend']:run('docker','tag','trade-platform-'+component+':lab','trade-platform-'+component+':before-record-maintenance')
 run(*COMPOSE,'stop','frontend','backend')
 try:
  manifest['before']=snapshot();dump='/tmp/record-maintenance-'+stamp+'.dump'
  run('docker','exec','trade-lab-db-1','pg_dump','-U','trade_user','-d','trade_platform','-Fc','-f',dump)
  run('docker','cp','trade-lab-db-1:'+dump,str(OUT/'database.dump'))
  digest=hashlib.sha256((OUT/'database.dump').read_bytes()).hexdigest();assert digest==run('docker','exec','trade-lab-db-1','sha256sum',dump).split()[0];manifest['backupSha256']=digest
  run('docker','cp','trade-lab-backend-1:/data/documents/.',str(OUT/'documents'))
  manifest['documentHashes']={str(p.relative_to(OUT/'documents')):hashlib.sha256(p.read_bytes()).hexdigest() for p in (OUT/'documents').rglob('*') if p.is_file()}
  # Full restore into disposable, network-isolated tmpfs; nothing is restored over real data.
  run('docker','run','-d','--name',verifier,'--network','none','--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_USER=trade_user','-e','POSTGRES_DB=backup_verify','postgres:17-alpine')
  try:
   for _ in range(40):
    try:run('docker','exec',verifier,'pg_isready','-U','trade_user','-d','backup_verify');break
    except RuntimeError:time.sleep(.5)
   run('docker','cp',str(OUT/'database.dump'),verifier+':/tmp/database.dump')
   run('docker','exec',verifier,'pg_restore','--exit-on-error','--single-transaction','--no-owner','-U','trade_user','-d','backup_verify','/tmp/database.dump')
   assert snapshot(verifier,'backup_verify')==manifest['before'];manifest['fullRestoreVerified']=True
  finally:run('docker','rm','-f',verifier)
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  for component in ['backend','frontend']:run('docker','tag','trade-platform-'+component+':record-maintenance','trade-platform-'+component+':lab')
  run(*COMPOSE,'up','-d','--no-deps','--force-recreate','backend','frontend')
  for _ in range(60):
   try:
    if sql('trade-lab-db-1','trade_platform',"SELECT max(version)::int FROM flyway_schema_history WHERE success")=='9':break
   except RuntimeError:pass
   time.sleep(.5)
  assert sql('trade-lab-db-1','trade_platform',"SELECT max(version)::int FROM flyway_schema_history WHERE success")=='9'
  manifest['after']=snapshot()
  for table,count in manifest['before']['counts'].items():assert manifest['after']['counts'][table]==count,table
  assert manifest['after']['digests']==manifest['before']['digests']
  assert manifest['after']['counts']['t_business_record_audit']==0
  assert run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')==manifest['tunnelBefore'];manifest['dataPreserved']=True;manifest['schemaVersion']=9
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  print('PASS: full backup restored and verified; additive V8/V9 deployed; existing counts, source values/files and accounts unchanged; tunnel retained')
 except Exception:
  (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
  # Restart services if backup failed before migration. Never downgrade an applied schema automatically.
  run(*COMPOSE,'start','backend','frontend');raise
if __name__=='__main__':main()
