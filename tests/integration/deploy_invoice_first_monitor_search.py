"""Frontend-only navigation update. Backend, tunnel, database and sessions stay running."""
import json
from pathlib import Path
from deploy_record_maintenance import ROOT,COMPOSE,run,snapshot
OUT=Path((ROOT/'backups/current-invoice-first-monitor-search.txt').read_text(encoding='utf-8-sig').strip())/'deployment'
def main():
 if OUT.exists():raise RuntimeError('Inspect existing deployment report before rerunning')
 OUT.mkdir();manifest={'frontendBefore':run('docker','inspect','--format','{{.Image}}','trade-lab-frontend-1'),'backendBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-backend-1'),'tunnelBefore':run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1'),'databaseBefore':snapshot(),'backendChanged':False,'databaseChanged':False}
 run('docker','tag','trade-platform-frontend:lab','trade-platform-frontend:before-invoice-first-monitor-search');run('docker','tag','trade-platform-frontend:invoice-first-monitor-search','trade-platform-frontend:lab')
 run(*COMPOSE,'up','-d','--no-deps','--force-recreate','frontend')
 manifest['frontendAfter']=run('docker','inspect','--format','{{.Image}}','trade-lab-frontend-1');manifest['databaseAfter']=snapshot();assert manifest['databaseBefore']==manifest['databaseAfter']
 assert manifest['backendBefore']==run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-backend-1');assert manifest['tunnelBefore']==run('docker','inspect','--format','{{.State.StartedAt}}','trade-lab-tunnel-1')
 (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8');print('PASS: frontend updated; database, backend sessions and public tunnel retained')
if __name__=='__main__':main()
