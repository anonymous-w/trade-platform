"""Generate files for the disposable QA browser walkthrough; never imports into production."""
import csv
import io
import json
import time
from business_api import ROOT, workbook

folder=ROOT/'backups/system-audit-20261111/browser-fixtures'
folder.mkdir(parents=True,exist_ok=True)
suffix=str(time.time_ns())[-10:]
packing_contract='QA-UI-PACKING-'+suffix
deadline_contract='QA-UI-DEADLINE-'+suffix
packing=workbook('Packing Source',{'B3':'契約番号(CONTRACT NO)','D3':'設備名称','F4':'分解部名称','H4':'PCS','I3':'外寸MM','I4':'(W)','J4':'(D)','K4':'(H)','L4':'KG','N3':'コンテナ','O3':'出発港','P3':'目的港','B5':packing_contract,'D5':'UI checked machine','E5':'UI-MODEL','F5':'本体','H5':'1.250000','I5':1500,'J5':2100,'K5':1970,'M5':'6.2054999999999998'})
(folder/'packing.xlsx').write_bytes(packing)
headers=['契約番号','輸出許可番号','役務許可番号','商品名','型番','経済産業省輸出許可日','有効期限','貨物輸入後設置日','設置完了報告提出期限','貨物B/L日付','一年目','二年目','三年目','四年目','五年目','担当者','責任者','条件内容']
def column(index):
    value=''
    while index:index,mod=divmod(index-1,26);value=chr(65+mod)+value
    return value
cells={column(i+3)+'4':label for i,label in enumerate(headers)}
cells.update({'C5':deadline_contract,'D5':'QA-UI-PERMIT','F5':'UI monitoring machine','G5':'UI-MODEL','H5':'2026/01/05','I5':'2026/07/05','M5':'2027/01/31','M6':'確認完了日：2026/11/01','R5':'QA担当','S5':'QA責任','T5':'UI original conditions'})
(folder/'deadline.xlsx').write_bytes(workbook('期限管理表',cells))
template=(ROOT/'frontend/public/samples/export-import-template.csv').read_text(encoding='utf-8-sig').splitlines()[0]
output=io.StringIO();output.write(template+'\n');csv.writer(output).writerow(['QA-UI-CSV-'+suffix,'QA-UI-CUSTOMER-'+suffix,'QA company','QA-UI-PRODUCT-'+suffix,'UI CSV machine','UI-CSV-MODEL','QA-UI-INVOICE-'+suffix,'2026-01-05','2026-01-07','Body','2400','1700','2100','4500','8.568','20DRY','1','DOCUMENTED'])
(folder/'export.csv').write_text(output.getvalue(),encoding='utf-8')
(folder/'manifest.json').write_text(json.dumps({'packingContract':packing_contract,'deadlineContract':deadline_contract}),encoding='utf-8')
print('Generated packing, deadline and CSV fixtures for isolated QA browser checks')
