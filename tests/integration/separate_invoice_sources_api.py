"""Real imports and independent result sources. Fixed disposable QA database only."""
import copy,csv,hashlib,io,json,re,uuid,zipfile,xml.etree.ElementTree as ET,urllib.request
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields

def two_rows(raw,row_number):
 ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'};out=io.BytesIO()
 with zipfile.ZipFile(io.BytesIO(raw)) as source,zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as target:
  for name in source.namelist():
   data=source.read(name)
   if name=='xl/worksheets/sheet1.xml':
    sheet=ET.fromstring(data);row=copy.deepcopy(sheet.find(f'.//s:row[@r="{row_number}"]',ns));row.set('r',str(row_number+1))
    for cell in row:
     column=re.sub(r'\d+$','',cell.attrib['r']);cell.set('r',column+str(row_number+1))
     if column in ['C','E']:
      text=cell.find('.//s:t',ns)
      if text is not None:text.text='2' if column=='C' else 'MODEL2'
    sheet.find('s:sheetData',ns).append(row);data=ET.tostring(sheet,encoding='utf-8',xml_declaration=True)
   target.writestr(name,data)
 return out.getvalue()

def main():
 assert_isolated();admin=Client();admin.login();viewer=Client();viewer.login('qa_viewer');contract='QASPLIT'+uuid.uuid4().hex[:8]
 def search(kind='packing',client=admin,**filters):return client.request('/api/business-exports?'+urlencode({'type':kind,'contract':contract,**filters}))
 manual=admin.request('/api/export-registrations','POST',{'contractNo':contract+'-manual','equipmentName':'Manual QA','quantity':'1'});assert search('invoice')['total']==0
 inputs=files(contract);packing=two_rows(inputs['packing'],5);invoice=two_rows(inputs['invoices'],4);p=admin.upload('/api/imports/packing/preview','packing.xlsx',packing);assert p['rowCount']==2 and p['errorCount']==0;packing_batch=admin.upload('/api/imports/packing','packing.xlsx',packing,fields('packing',p))['batchId']
 assert search()['total']==3 and search('invoice')['total']==0
 p=admin.upload('/api/imports/invoices/preview','invoice.xlsx',invoice);assert p['rowCount']==2 and p['errorCount']==0;invoice_batch=admin.upload('/api/imports/invoices','invoice.xlsx',invoice,fields('invoices',p))['batchId']
 results=search('invoice');assert results['total']==2 and {r['kind'] for r in results['rows']}=={'invoice-source'};assert search()['total']==3
 for row in results['rows']:
  assert row['unit_price']=='12.5' and row['line_amount']=='12.5' and row['manufacturer']=='Maker';assert row['source_batch_id']==invoice_batch;assert admin.request('/api/business-exports/details/invoice-source/'+str(row['record_id']))['kind']=='invoice-source'
 for f in [{'equipment':'machine'},{'manufacturer':'Mak'},{'model':'MODEL2'},{'contract':contract[2:]}]:assert search('invoice',**f)['total']==(1 if 'model' in f else 2)
 first=search('invoice',size=1,page=0);second=search('invoice',size=1,page=1);assert first['total']==second['total']==2 and first['rows'][0]['record_id']!=second['rows'][0]['record_id']
 assert search('invoice',source='packing',batch=packing_batch)['total']==0;assert search('invoice',source='invoice',batch=invoice_batch)['total']==2
 original=next(r for r in search()['rows'] if r['kind']=='source');assert admin.request('/api/business-exports/details/source/'+str(original['record_id']))['kind']=='source'
 # Export/print use the same endpoint, including exact-value responses.
 req=urllib.request.Request('http://127.0.0.1:8199/api/business-exports?'+urlencode({'type':'invoice','contract':contract,'size':100}),headers={'X-Export-Values':'text'});exported=json.load(admin.opener.open(req));assert exported['total']==2 and {r['kind'] for r in exported['rows']}=={'invoice-source'}
 assert search('invoice',client=viewer)['total']==2;duplicate=admin.upload('/api/imports/invoices/preview','invoice.xlsx',invoice);assert duplicate['duplicates'];assert search('invoice')['total']==2
 # Genuine formal invoices remain supported; an unbilled equipment line adds no fallback invoice row.
 header=(ROOT/'frontend/public/samples/export-import-template.csv').read_text(encoding='utf-8-sig').splitlines()[0].split(',');values=[contract+'-formal',contract+'C','QA company',contract+'P','QA formal machine','FORMALMODEL',contract+'INV','2026-01-05','2026-01-07','Body','2400','1700','2100','4500','8.568','20DRY','1','DOCUMENTED'];stream=io.StringIO();writer=csv.DictWriter(stream,fieldnames=header);writer.writeheader();writer.writerow(dict(zip(header,values)));admin.upload('/api/imports/csv','qa-formal.csv',stream.getvalue().encode())
 sql(f"UPDATE t_export SET contract_no='{contract}-formal' WHERE export_no='{contract}-formal';UPDATE t_invoice SET contract_no='{contract}-formal' WHERE invoice_no='{contract}INV';INSERT INTO t_export_item(export_id,line_no,equipment_name,quantity) SELECT export_id,2,'QA unbilled equipment',1 FROM t_export WHERE export_no='{contract}-formal'")
 formal=search('invoice',contract=contract+'-formal');assert formal['total']==1 and formal['rows'][0]['kind']=='invoice';assert search('invoice',equipment='unbilled')['total']==0;assert search('invoice')['total']==3
 assert search('invoice',contract=contract+'-manual')['total']==0;assert admin.request('/api/export-registrations/'+str(manual['id']))['id']==manual['id']
 # No stored projection rows are deleted: verify persistent sources and batch bytes still exist.
 assert sql(f'SELECT count(*) FROM t_packing_source_row WHERE batch_id={int(packing_batch)}')=='2';assert sql(f'SELECT count(*) FROM t_invoice_source_row WHERE batch_id={int(invoice_batch)}')=='2'
 out=ROOT/(ROOT/'backups/current-separate-invoice-source.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps({'contract':contract,'packingBatch':packing_batch,'invoiceBatch':invoice_batch,'packingOnlyGivesNoInvoice':True,'twoInvoicesRatherThanFour':True,'manualAndUnbilledExcluded':True,'formalInvoicesPreserved':True,'partialFiltersPaginationDetails':True,'sameExportSource':True,'viewerAccess':True,'duplicateChecksRetained':True,'sourceFilesRetained':True},indent=2),encoding='utf-8');print('PASS: independent real Excel imports; two invoices rather than four, no packing/manual/unbilled projections; filters, pagination, export, formal invoices and originals preserved; QA only')
if __name__=='__main__':main()
