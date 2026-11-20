"""Invoice corrections: exact server calculation, source preservation, optimistic locking. QA only."""
import json,uuid
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields

def main():
 assert_isolated();c=Client();c.login();prefix='QAEDITAUTO'+uuid.uuid4().hex[:8]
 manual=c.request('/api/manual-registrations/invoice','POST',{'fields':{'contractNo':prefix,'goods':'Manual','quantity':'2','unitPrice':'100','total':'180','currencyCode':'JPY'}})['id']
 workbook=files(prefix+'-excel')['invoices'];preview=c.upload('/api/imports/invoices/preview','qa.xlsx',workbook);batch=c.upload('/api/imports/invoices','qa.xlsx',workbook,fields('invoices',preview))['batchId'];excel=int(sql(f'SELECT source_id FROM t_invoice_source_row WHERE batch_id={int(batch)}'))
 for ident in [manual,excel]:
  path='/api/business-records/invoice-source/'+str(ident);original=sql(f'SELECT md5(data::text) FROM t_invoice_source_row WHERE source_id={ident}');meta=c.request(path);version=meta['version']
  saved=c.request(path,'PUT',{'version':version,'fields':{'quantity':'0.1','unitPrice':'0.2','total':'999'},'calculateTotal':True});assert saved['fields']['total']=='0.02'
  c.request(path,'PUT',{'version':version,'fields':{'quantity':'3'},'calculateTotal':True},expected=409)
  version=saved['version'];saved=c.request(path,'PUT',{'version':version,'fields':{'quantity':'3'},'calculateTotal':True});assert saved['fields']['total']=='0.6'
  version=saved['version'];saved=c.request(path,'PUT',{'version':version,'fields':{'total':'0.55'},'calculateTotal':False});assert saved['fields']['total']=='0.55'
  for wrong in [{'unitPrice':''},{'quantity':'999999999999999999999999','unitPrice':'999999999999999999999999'}]:c.request(path,'PUT',{'version':saved['version'],'fields':wrong,'calculateTotal':True},expected=400)
  current=c.request(path);assert current['version']==saved['version'] and current['fields']['total']=='0.55';assert sql(f'SELECT md5(data::text) FROM t_invoice_source_row WHERE source_id={ident}')==original
  assert c.request(path+'/history')
 out=ROOT/(ROOT/'backups/current-invoice-edit-auto-amount.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps({'manualId':manual,'excelId':excel,'exactCalculationAndManualOverride':True,'optimisticLocking':True,'invalidChangesRolledBack':True,'originalDataAndAuditPreserved':True},indent=2),encoding='utf-8');print('PASS: manual and Excel Invoice editing, exact server calculation, partial patches, manual override, conflicts, rollback, immutable originals and audit; QA only')
if __name__=='__main__':main()
