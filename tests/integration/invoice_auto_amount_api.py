"""Exact automatic amount persistence and validation, isolated QA database only."""
import json,uuid
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql

def main():
 assert_isolated();c=Client();c.login();prefix='QAAUTO'+uuid.uuid4().hex[:8]
 def fields(**extra):return {'contractNo':prefix,'goods':'Exact amount test','quantity':'0.1','unitPrice':'0.2','currencyCode':'JPY',**extra}
 ids=[]
 for n,(q,p,expected) in enumerate([('0.1','0.2','0.02'),('2','9007199254740993.1234567890123456789','18014398509481986.2469135780246913578'),('3','0','0')]):
  saved=c.request('/api/manual-registrations/invoice','POST',{'fields':fields(modelNo=str(n),quantity=q,unitPrice=p,total='999'),'calculateTotal':True});ids.append(saved['id'])
  assert sql(f"SELECT line_amount::text FROM t_invoice_source_row WHERE source_id={int(saved['id'])}")==expected
 for automatic in [False,None]:
  body={'fields':fields(modelNo=str(automatic),total='123.45')}
  if automatic is not None:body['calculateTotal']=automatic
  saved=c.request('/api/manual-registrations/invoice','POST',body);ids.append(saved['id']);assert sql(f"SELECT line_amount::text FROM t_invoice_source_row WHERE source_id={int(saved['id'])}")=='123.45'
 count=sql('SELECT count(*) FROM t_invoice_source_row')
 for extra in [{'unitPrice':''},{'quantity':'0'},{'quantity':'999999999999999999999999','unitPrice':'999999999999999999999999'},{'quantity':'0.000000000000000000000000000001','unitPrice':'0.1'}]:
  c.request('/api/manual-registrations/invoice','POST',{'fields':fields(modelNo='invalid',**extra),'calculateTotal':True},expected=400)
 assert sql('SELECT count(*) FROM t_invoice_source_row')==count
 result=c.request('/api/business-exports?'+urlencode({'type':'invoice','contract':prefix}));assert result['total']==5
 out=ROOT/(ROOT/'backups/current-invoice-auto-amount.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps({'recordIds':ids,'exactAutomaticAmounts':True,'serverRecalculation':True,'manualAndLegacyAmountsPreserved':True,'missingAndOverflowRejectedWithoutInsert':True,'searchable':True},indent=2),encoding='utf-8')
 print('PASS: exact persisted amounts, server recomputation, manual/legacy amounts, missing/overflow rejection and real search; isolated QA only')
if __name__=='__main__':main()
