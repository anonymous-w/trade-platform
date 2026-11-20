"""Exact invoice sums over the filtered dataset, not per page or repeated contract totals. QA only."""
import json,uuid
from decimal import Decimal
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields
from separate_invoice_sources_api import two_rows

def main():
 assert_isolated();c=Client();c.login();prefix='QASUM'+uuid.uuid4().hex[:8];contract=prefix+'A';b=prefix+'B';missing=prefix+'C';batch_ids=[]
 # Two workbook imports provide distinct contracts; all fixtures stay in the disposable database.
 for no in [contract,b,missing]:
  raw=two_rows(files(no)['invoices'],4);p=c.upload('/api/imports/invoices/preview','qa-sum.xlsx',raw);assert p['errorCount']==0;batch_ids.append(c.upload('/api/imports/invoices','qa-sum.xlsx',raw,fields('invoices',p))['batchId'])
 def q(**filters):return c.request('/api/business-exports?'+urlencode({'type':'invoice','contract':prefix,**filters}))
 rows=q()['rows'];by_contract={no:[r for r in rows if r['contract_no']==no] for no in [contract,b,missing]}
 # Deliberately inconsistent imported contract total must never be summed or used in place of line amounts.
 for no in [contract,b]:
  for idx,row in enumerate(by_contract[no]):
   value=('9007199254740993.1234567890123456789' if idx==0 else '0.0000000000000000001') if no==contract else ('10.25' if idx==0 else '20.75')
   c.request('/api/business-records/invoice-source/'+str(row['record_id']),'PUT',{'version':row['record_version'],'fields':{'total':value,'contractTotal':'999999999','maker':'Summary Maker','goods':'Group A' if idx==0 else 'Group B'}})
 for row in by_contract[missing]:c.request('/api/business-records/invoice-source/'+str(row['record_id']),'PUT',{'version':row['record_version'],'fields':{'total':''}})
 result=q();summaries=result['summaries'];assert result['total']==6 and len(summaries)==3
 def summary(data,no,currency='JPY'):return next(r for r in data['summaries'] if r['contractNo']==no and r['currencyCode']==currency)
 assert summary(result,contract)['amount']=='9007199254740993.1234567890123456790';assert summary(result,b)['amount']=='31.00';assert summary(result,missing)['amount'] is None and summary(result,missing)['missingAmountCount']==2
 assert {r['contractNo']:r['rowCount'] for r in summaries}=={contract:2,b:2,missing:2}
 # Pagination is irrelevant to summaries, including an out-of-range page.
 for page in [0,1,5,9]:assert q(size=1,page=page)['summaries']==summaries
 filtered=q(equipment='Group A',manufacturer='Summary',model='MODEL');assert filtered['total']==2;assert summary(filtered,contract)['amount']=='9007199254740993.1234567890123456789';assert summary(filtered,b)['amount']=='10.25'
 assert q(contract=contract,model='MODEL2')['summaries'][0]['amount']=='0.0000000000000000001';assert q(equipment='NO SUCH GOODS')['summaries']==[]
 assert q(source='invoice',batch=batch_ids[0])['summaries']==[summary(result,contract)]
 # Missing amount is not silently counted as zero; a partially known group is explicitly counted.
 row=by_contract[b][1];current=c.request('/api/business-records/invoice-source/'+str(row['record_id']));c.request('/api/business-records/invoice-source/'+str(row['record_id']),'PUT',{'version':current['version'],'fields':{'total':''}});partial=summary(q(),b);assert partial['amount']=='10.25' and partial['missingAmountCount']==1
 # Currency separation uses actual persisted currency codes, never a conversion or mixed total.
 ident=int(by_contract[contract][1]['record_id']);sql(f"UPDATE t_invoice_source_row SET currency_code='USD' WHERE source_id={ident}");mixed=q(contract=contract);assert len(mixed['summaries'])==2;assert summary(mixed,contract,'JPY')['amount']=='9007199254740993.1234567890123456789';assert summary(mixed,contract,'USD')['amount']=='0.0000000000000000001'
 sql(f'UPDATE t_invoice_source_row SET currency_code=NULL WHERE source_id={ident}');unknown=q(contract=contract);assert summary(unknown,contract,None)['amount']=='0.0000000000000000001'
 # Source and saved contract-total values remain unchanged by aggregation.
 detail=c.request('/api/business-exports/details/invoice-source/'+str(by_contract[contract][0]['record_id']));assert detail['record']['contract_total']=='999999999'
 assert c.request('/api/business-exports?type=packing&contract='+prefix)['summaries']==[]
 viewer=Client();viewer.login('qa_viewer');assert viewer.request('/api/business-exports?type=invoice&contract='+prefix)['summaries']==q()['summaries']
 out=ROOT/(ROOT/'backups/current-invoice-result-summary.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps({'prefix':prefix,'batchIds':batch_ids,'lineSumNotRepeatedContractTotal':True,'allMatchingPages':True,'multiConditionAndPartialSearch':True,'decimalExact':True,'perContractPerCurrency':True,'missingAmountsExplicit':True,'unknownCurrencySeparated':True,'emptyResults':True,'batchScope':True,'originalContractTotalRetained':True,'ordinaryReadAccess':True},indent=2),encoding='utf-8');print('PASS: exact filtered sums across pages, multi-condition AND, separate contracts/currencies, null amounts, source values preserved; QA only')
if __name__=='__main__':main()
