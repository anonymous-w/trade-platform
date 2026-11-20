"""Permission lifecycle and real Excel saves, disposable QA only."""
import json,secrets,uuid
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql
from business_api import workbook
from actual_workbooks_api import fields

def files(contract):
 packing=workbook('Packing Source',{'B3':'契約番号(CONTRACT NO)','C3':'序号','D3':'設備名称','E4':'型番','F4':'分解部名称','H4':'PCS','I3':'外寸MM','I4':'(W)','J4':'(D)','K4':'(H)','L4':'KG','M3':'体積','N3':'コンテナ','O3':'出発港','P3':'目的港','B5':contract,'C5':'1','D5':'QA machine','E5':'MODEL','F5':'Main','H5':1,'I5':100,'J5':200,'K5':300,'L5':4,'M5':0.006})
 labels=['CONTRACT NO','NO','GOODS','Model number','MAKER','Manufacturing date','QQT（SET）','UNIT PRICE (JPY)','TOTAL (JPY)','Contract total','Contract']
 invoice=workbook('インボイス集計_元データ',{**{chr(66+i)+'3':v for i,v in enumerate(labels)},**{chr(66+i)+'4':v for i,v in enumerate([contract,'1','QA machine','MODEL','Maker','2000-10',1,12.5,12.5,12.5,'Signing party'])}})
 labels=['契約番号','輸出許可番号','役務許可番号','商品名','型番','経済産業省\n輸出許可日','有効期限','貨物輸入後設置日の確認','設置完了\n報告提出期限','貨物B/L日付','一年目','二年目','三年目','四年目','五年目','担当者','責任者','条件内容']
 monitor=workbook('期限管理表',{**{chr(67+i)+'4':v for i,v in enumerate(labels)},'C5':contract,'D5':'QA-PERMIT','F5':'QA machine','G5':'MODEL','M5':'要確認','R5':'QA operator'})
 return {'packing':packing,'invoices':invoice,'deadlines':monitor}

def main():
 assert_isolated();admin=Client();admin.login();uid='qa_import_'+uuid.uuid4().hex[:8];secret='Aa1!'+secrets.token_urlsafe(20);path='/api/admin/users';contract=uid.upper();report={}
 row=admin.request(path,'POST',{'userId':uid,'userName':'QA import operator','roleCode':'USER','enabled':True,'password':secret});assert row['importAllowed'] is False
 operator=Client();operator.login(uid,secret);assert operator.request('/api/auth/me')['permissions']==[]
 inputs=files(contract)
 try:
  for kind,raw in inputs.items():
   for suffix in ['/preview','']:operator.upload('/api/imports/'+kind+suffix,'qa.xlsx',raw,{'previewHash':'none','previewToken':'none','decisions':'{}'},expected=403)
  def update(allowed):
   nonlocal row
   row=admin.request(path+'/'+uid,'PUT',{k:row[k] for k in ['userId','userName','email','roleCode','enabled','version']}|{'importAllowed':allowed})
  update(True);operator.request('/api/auth/me',expected=401);operator.login(uid,secret);assert operator.request('/api/auth/me')['permissions']==['DATA_IMPORT']
  batches={}
  for kind,raw in inputs.items():
   endpoint='/api/imports/'+kind;before=sql('SELECT count(*) FROM '+({'packing':'t_packing_source_row','invoices':'t_invoice_source_row','deadlines':'t_deadline_permit'}[kind]))
   p=operator.upload(endpoint+'/preview','qa.xlsx',raw);assert p['rowCount']==1 and p['errorCount']==0,p
   assert sql('SELECT count(*) FROM '+({'packing':'t_packing_source_row','invoices':'t_invoice_source_row','deadlines':'t_deadline_permit'}[kind]))==before
   operator.upload(endpoint,'qa.xlsx',raw,fields(kind,p)|{'validationToken':''},expected=409)
   saved=operator.upload(endpoint,'qa.xlsx',raw,fields(kind,p));assert saved['rowCount']==1;saved_id=saved['batchId'];batches[kind]=saved_id
   table={'packing':'t_packing_import_batch','invoices':'t_invoice_import_batch','deadlines':'t_deadline_import'}[kind];ident='import_id' if kind=='deadlines' else 'batch_id';assert sql(f"SELECT created_by FROM {table} WHERE {ident}={int(saved_id)}")==uid
   query='/api/deadlines?contract='+contract if kind=='deadlines' else '/api/business-exports?'+urlencode({'contract':contract,'type':'packing' if kind=='packing' else 'invoice'})
   assert operator.request(query)['total']>=1
   repeated=operator.upload(endpoint+'/preview','qa.xlsx',raw);assert repeated['duplicates']
   if kind=='deadlines':
    row_no=str(repeated['rows'][0]['data']['sourceRow']);operator.upload(endpoint,'qa.xlsx',raw,fields(kind,repeated)|{'decisions':json.dumps({row_no:'UPDATE'})},expected=403)
   else:operator.upload(endpoint,'qa.xlsx',raw,fields(kind,repeated),expected=409)
  # Grant is not an administrative role. All mutations below must remain forbidden.
  for endpoint,method,body in [('/api/admin/users','GET',None),('/api/admin/users/'+uid,'PUT',{'importAllowed':True}),('/api/business-records/deleted','GET',None),('/api/business-records/source/1','DELETE',{'version':1}),('/api/business-records/source/1','PUT',{'version':1}),('/api/business-records/source/1/restore','POST',{'version':1}),('/api/business-records/purge','POST',{'records':[]})]:operator.request(endpoint,method,body,expected=403)
  update(False);operator.request('/api/auth/me',expected=401);operator.upload('/api/imports/packing/preview','qa.xlsx',inputs['packing'],expected=401);operator.login(uid,secret)
  for kind,raw in inputs.items():operator.upload('/api/imports/'+kind+'/preview','qa.xlsx',raw,expected=403)
  events=admin.request(path+'/history?userId='+uid);assert any(json.loads(r['after_values']).get('importAllowed') is True for r in events['rows'])
  report={'fixtureUser':uid,'batches':batches,'ungrantedDenied':True,'threePreviewSaveSearchFlows':True,'previewNoBusinessWrite':True,'duplicateChecks':True,'noOverwriteOrAdministrativeAccess':True,'revokeInvalidatesSession':True,'auditRecorded':True}
 finally:
  row=next(r for r in admin.request(path+'?keyword='+uid)['rows'] if r['userId']==uid);admin.request(path+'/'+uid,'PUT',{k:row[k] for k in ['userId','userName','email','roleCode','version']}|{'enabled':False,'importAllowed':False})
 out=ROOT/(ROOT/'backups/current-import-permission.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
 for kind,raw in inputs.items():(out/('fixture-'+kind+'.xlsx')).write_bytes(raw)
 print('PASS: optional import grants, three real Excel import/search flows, revocation, audit; admin operations denied; QA only')

if __name__=='__main__':main()
