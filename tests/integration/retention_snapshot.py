"""Read-only row counts/content digests around the additive acceptance migration."""
from pathlib import Path
import json
import re
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[2]
FOLDER=ROOT/'backups/business-menu-20261108'

def query(sql):
    return subprocess.run(['docker','exec','-i','trade-lab-db-1','psql','-U','trade_user','-d','trade_platform','-At','-v','ON_ERROR_STOP=1'],input=sql,text=True,encoding='utf-8',capture_output=True,check=True).stdout.strip()

assert query('SELECT current_database()')=='trade_platform'
snapshot={}
for table in query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'flyway_schema_history' ORDER BY tablename").splitlines():
    assert re.fullmatch('[a-z_0-9]+',table)
    count,digest=query(f"SELECT count(*),md5(coalesce(string_agg(md5(row_to_json(x)::text),'' ORDER BY md5(row_to_json(x)::text)),'')) FROM {table} x").split('|')
    snapshot[table]={'rows':int(count),'digest':digest}
mode=sys.argv[1]
assert mode in ('before','after')
(FOLDER/f'data-{mode}.json').write_text(json.dumps(snapshot,indent=2),encoding='utf-8')
if mode=='after':
    before=json.loads((FOLDER/'data-before.json').read_text(encoding='utf-8'))
    changed={name:{'before':value,'after':snapshot.get(name)} for name,value in before.items() if snapshot.get(name)!=value}
    assert not changed, 'Existing table contents changed: '+json.dumps(changed)
    assert snapshot['t_export_registration']['rows']==0, 'No test fixtures may enter acceptance storage'
    print(f'PASS: all {len(before)} existing tables have identical row counts and content digests; new registration table is empty.')
else:
    print(f'Saved pre-migration counts and content digests for {len(snapshot)} existing tables.')
