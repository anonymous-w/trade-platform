"""Create four deleted fixture rows in disposable QA only, never production."""
import json,uuid
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields
def main():
 assert_isolated();c=Client();c.login();contract='QA-RECYCLE-'+uuid.uuid4().hex[:8];records=[]
 manual=c.request('/api/export-registrations','POST',{'contractNo':contract+'-manual','equipmentName':'Recycle QA','quantity':'1'});records.append({'kind':'registration','id':manual['id']})
 for kind,raw in files(contract).items():
  endpoint='/api/imports/'+kind;p=c.upload(endpoint+'/preview','qa-recycle.xlsx',raw);batch=c.upload(endpoint,'qa-recycle.xlsx',raw,fields(kind,p))['batchId']
  table,key,batch_key={'packing':('t_packing_source_row','source_id','batch_id'),'invoices':('t_invoice_source_row','source_id','batch_id'),'deadlines':('t_deadline_import_row','permit_id','import_id')}[kind]
  ident=int(sql(f'SELECT {key} FROM {table} WHERE {batch_key}={int(batch)} LIMIT 1'));records.append({'kind':{'packing':'source','invoices':'invoice-source','deadlines':'deadline'}[kind],'id':ident})
 for r in records:c.request(f"/api/business-records/{r['kind']}/{r['id']}",'DELETE',{'version':1})
 out=ROOT/(ROOT/'backups/current-recycle-detail-return.txt').read_text(encoding='utf-8-sig').strip();(out/'qa-fixtures.json').write_text(json.dumps(records,indent=2),encoding='utf-8');print('PASS: four deleted fixture types created in disposable QA only')
if __name__=='__main__':main()
