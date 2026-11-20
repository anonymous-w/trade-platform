"""Destructive regression is hard-bound to disposable workbook QA; original files kept."""
import json,uuid
from pathlib import Path
from workbook_test_support import ROOT,Client,sql,assert_isolated
def files():
 return {table:sql(f"SELECT md5(coalesce(string_agg(encode(sha256(file_content),'hex'),'' ORDER BY {key}),'')) FROM {table}") for table,key in [('t_packing_import_batch','batch_id'),('t_invoice_import_batch','batch_id'),('t_deadline_import','import_id')]}
def main():
 assert_isolated();c=Client();c.login();viewer=Client();viewer.login('qa_viewer');original_files=files();items=[];prior={}
 for kind,view in [('source','packing'),('invoice-source','invoice')]:
  row=c.request('/api/business-exports?type='+view+'&source='+view+'&size=1')['rows'][0];items.append({'kind':kind,'id':row['record_id']})
 items.append({'kind':'deadline','id':c.request('/api/deadlines?size=1')['rows'][0]['permit_id']})
 created=c.request('/api/export-registrations','POST',{'contractNo':'QA-PURGE-'+uuid.uuid4().hex[:12],'equipmentName':'QA purge regression','quantity':'1.234567'});items.append({'kind':'registration','id':created['id']})
 for item in items:
  path=f"/api/business-records/{item['kind']}/{item['id']}";meta=c.request(path);deleted=c.request(path,'DELETE',{'version':meta['version']});item['version']=deleted['version']
  prior[item['kind']]=sql(f"SELECT md5(string_agg(before_values::text||after_values::text,'' ORDER BY audit_id)) FROM t_business_record_audit WHERE record_kind='{item['kind']}' AND record_id={item['id']}")
 payload={'records':items,'confirmation':'完全削除'}
 viewer.request('/api/business-records/purge','POST',payload,expected=403)
 c.request('/api/business-records/purge','POST',payload,csrf=False,expected=403)
 for body in [dict(payload,confirmation=''),dict(payload,records=[]),dict(payload,records=items*6),dict(payload,records=[items[0],items[0]]),dict(payload,records=[dict(items[0],id=-1)])]:c.request('/api/business-records/purge','POST',body,expected=400)
 c.request('/api/business-records/purge','POST',dict(payload,records=[items[0],dict(items[1],version=items[1]['version']-1)]),expected=409)
 active=c.request('/api/business-exports?type=packing&source=packing&size=1')['rows'][0]
 c.request('/api/business-records/purge','POST',dict(payload,records=[items[0],{'kind':'source','id':active['record_id'],'version':active['record_version']}]),expected=409)
 for item in items:assert c.request(f"/api/business-records/{item['kind']}/{item['id']}")['deleted']
 result=c.request('/api/business-records/purge','POST',payload);assert result['deletedCount']==4
 for item in items:
  kind=item['kind'];ident=item['id'];path=f'/api/business-records/{kind}/{ident}'
  c.request(path,expected=404);c.request(path+'/restore','POST',{'version':item['version']},expected=404)
  history=c.request(path+'/history');assert history[0]['action']=='PURGE' and history[0]['record_version']==item['version']+1
  unchanged=sql(f"SELECT md5(string_agg(before_values::text||after_values::text,'' ORDER BY audit_id)) FROM t_business_record_audit WHERE record_kind='{kind}' AND record_id={ident} AND action<>'PURGE'");assert unchanged==prior[kind]
  assert sql(f"SELECT bool_and(purged_at IS NOT NULL AND num_nonnulls(packing_source_id,invoice_source_id,registration_id,deadline_permit_id)=0) FROM t_business_record_audit WHERE record_kind='{kind}' AND record_id={ident}")=='t'
  found=c.request('/api/business-records/purge-history?type='+kind);assert any(r['record_id']==ident for r in found['rows'])
 monitor=next(i for i in items if i['kind']=='deadline');assert sql(f"SELECT count(*) FROM t_deadline_year WHERE permit_id={monitor['id']}")=='0';assert int(sql(f"SELECT count(*) FROM t_deadline_import_row WHERE purged_permit_id={monitor['id']} AND permit_id IS NULL"))>0
 assert files()==original_files
 c.request('/api/business-records/purge','POST',payload,expected=404)
 for type in ['all','exports','source','invoice-source','registration','deadline']:
  assert not any((r['kind'],r['id']) in {(i['kind'],i['id']) for i in items} for r in c.request('/api/business-records/deleted?type='+type)['rows'])
 viewer.request('/api/business-records/purge-history',expected=403)
 out=Path((ROOT/'backups/current-bulk-purge.txt').read_text(encoding='utf-8-sig').strip());(out/'api-verification.json').write_text(json.dumps({'deleted':items,'originalFilesUnchanged':True,'oldAuditSnapshotsUnchanged':True,'cannotRestore':True,'atomicConflictRollback':True,'viewerAndCsrfRejected':True,'limitAndDuplicatesRejected':True,'purgeHistoryVisible':True},indent=2),encoding='utf-8')
 print('PASS: 4 real QA records permanently removed; source files/audit preserved; atomicity, permissions, CSRF and invalid requests checked')
if __name__=='__main__':main()
