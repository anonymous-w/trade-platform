"""Contract-number ordering across source kinds, deterministic pages and unchanged sums. QA only."""
import csv,io,json,uuid
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields
from separate_invoice_sources_api import two_rows

def main():
 assert_isolated();c=Client();c.login();prefix='QAORD'+uuid.uuid4().hex[:8]
 # Creation order deliberately differs from contract-number order.
 for suffix in ['Z','A']:
  no=prefix+suffix;c.request('/api/manual-registrations/invoice','POST',{'fields':{'contractNo':no,'goods':'Order QA','modelNo':'ORDER','currencyCode':'JPY','quantity':'1','total':'10.25'}});c.request('/api/export-registrations','POST',{'contractNo':no,'equipmentName':'Order QA','quantity':'1'})
 for kind,line in [('packing',5),('invoices',4)]:
  raw=two_rows(files(prefix+'B')[kind],line);path='/api/imports/'+kind;p=c.upload(path+'/preview','order.xlsx',raw);c.upload(path,'order.xlsx',raw,fields(kind,p))
 # Genuine formal records sort in the same sequence rather than being placed first by kind.
 header=(ROOT/'frontend/public/samples/export-import-template.csv').read_text(encoding='utf-8-sig').splitlines()[0].split(',');values=[prefix+'M',prefix+'C','Order QA company',prefix+'P','Order formal','ORDER',prefix+'INV','2026-01-05','2026-01-07','Body','1000','1000','1000','100','1','20DRY','1','DOCUMENTED'];out=io.StringIO();writer=csv.DictWriter(out,fieldnames=header);writer.writeheader();writer.writerow(dict(zip(header,values)));c.upload('/api/imports/csv','order.csv',out.getvalue().encode());sql(f"UPDATE t_export SET contract_no='{prefix}M' WHERE export_no='{prefix}M';UPDATE t_invoice SET contract_no='{prefix}M' WHERE invoice_no='{prefix}INV'")
 results={}
 for view in ['packing','invoice']:
  def q(**filters):return c.request('/api/business-exports?'+urlencode({'type':view,'contract':prefix,**filters}))
  data=q(size=100);contracts=[r['contract_no'] for r in data['rows']];assert contracts==sorted(contracts),contracts;assert contracts[0]==prefix+'A' and contracts[-1]==prefix+'Z';assert {r['kind'] for r in data['rows']}==({'registration','source','export'} if view=='packing' else {'invoice-source','invoice'})
  pages=[q(size=1,page=i) for i in range(data['total'])];ids=[(r['rows'][0]['kind'],r['rows'][0]['record_id']) for r in pages];assert len(ids)==len(set(ids));assert [r['rows'][0]['contract_no'] for r in pages]==contracts;assert all(r['summaries']==data['summaries'] for r in pages)
  for i,p in enumerate(pages):assert q(size=1,page=i)['rows']==p['rows']
  results[view]={'contracts':contracts,'rowCount':data['total'],'stablePagination':True,'summariesUnchangedAcrossPages':True}
 target=ROOT/(ROOT/'backups/current-contract-order-pagination.txt').read_text(encoding='utf-8-sig').strip();(target/'api-verification.json').write_text(json.dumps({'prefix':prefix,'results':results,'creationOrderNotUsed':True,'contractIsPrimaryAcrossKinds':True},indent=2),encoding='utf-8');print('PASS: contract ascending across manual/imported/formal sources, stable pages without duplicates, all-results summaries unchanged; QA only')
if __name__=='__main__':main()
