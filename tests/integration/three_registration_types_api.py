"""Real manual registration/search/edit/security flows, disposable QA only."""
import json,secrets,uuid
from decimal import Decimal
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields

def main():
 assert_isolated();admin=Client();admin.login();prefix='QAREG'+uuid.uuid4().hex[:8];secret='Aa1!'+secrets.token_urlsafe(20);users=[];records={}
 def create_user(suffix,grant):
  ident=prefix.lower()+suffix;admin.request('/api/admin/users','POST',{'userId':ident,'userName':'QA registration','roleCode':'USER','enabled':True,'importAllowed':grant,'password':secret});users.append(ident);c=Client();c.login(ident,secret);return c,ident
 def invoice(no=prefix,**extra):return {'contractNo':no,'goods':'Manual invoice machine','modelNo':'INV-1','maker':'Manual Maker','quantity':'1','quantityUnit':'SET','currencyCode':'JPY','unitPrice':'12345.1234567890123456789','total':'12345.1234567890123456789','contractTotal':'99999','contractParty':'QA contracting party',**extra}
 try:
  user,uid=create_user('a',True);other,_=create_user('b',True);viewer,_=create_user('v',False)
  for kind in ['invoice','monitor']:viewer.request('/api/manual-registrations/'+kind,'POST',{'fields':{}},expected=403)
  Client().request('/api/manual-registrations/invoice','POST',{'fields':{}},expected=401);user.request('/api/manual-registrations/invoice','POST',{'fields':invoice()},csrf=False,expected=403)
  for wrong in [invoice(goods=''),invoice(quantity='0'),invoice(unitPrice='1e3'),invoice(total='-1'),invoice(currencyCode='jpy'),invoice(registration_by='qa_admin')]:user.request('/api/manual-registrations/invoice','POST',{'fields':wrong},expected=400)
  saved=user.request('/api/manual-registrations/invoice','POST',{'fields':invoice()});records['invoice']=saved;ident=saved['id'];user.request('/api/manual-registrations/invoice','POST',{'fields':invoice()},expected=409)
  second=user.request('/api/manual-registrations/invoice','POST',{'fields':invoice(modelNo='INV-2',total='0',unitPrice='0')});records['invoiceSecond']=second
  packing=user.request('/api/export-registrations','POST',{'contractNo':prefix,'equipmentName':'Manual packing machine','quantity':'1'});records['packing']=packing
  monitor={'contractNo':prefix,'productName':'Manual monitor machine','modelNo':'MON-1','exportPermitNo':'QA-PERMIT','permitDate':'2026-01-02','validUntil':'2031-01-02','year1Text':' 原文：２０２７年／未定\n確認が必要 ','year2Text':'担当者確認中','personInCharge':'QA person','conditions':'No inferred obligations'}
  for wrong in [dict(monitor,productName=''),dict(monitor,validUntil='2025-01-02'),dict(monitor,permitDate='2026-02-30')]:user.request('/api/manual-registrations/monitor','POST',{'fields':wrong},expected=400)
  monitored=user.request('/api/manual-registrations/monitor','POST',{'fields':monitor});records['monitor']=monitored;user.request('/api/manual-registrations/monitor','POST',{'fields':monitor},expected=409)
  data=user.request('/api/business-exports?'+urlencode({'type':'invoice','contract':prefix}));assert data['total']==2 and {r['kind'] for r in data['rows']}=={'invoice-source'};assert Decimal(data['summaries'][0]['amount'])==Decimal(invoice()['total'])
  source=sql(f"SELECT json_build_object('batch',batch_id,'row',source_row,'owner',registration_by,'raw',data->'rawCells') FROM t_invoice_source_row WHERE source_id={int(ident)}");source=json.loads(source);assert source=={'batch':None,'row':None,'owner':uid,'raw':{}}
  original=user.request('/api/business-exports/details/invoice-source/'+str(ident));assert original['canEdit'];assert not any(s['key']=='batch' and s['rows'] for s in original['sections'])
  for kind,id_,change in [('invoice-source',ident,{'goods':'Corrected invoice'}),('deadline',monitored['id'],{'year1Text':'修正した原文'}),('registration',packing['id'],{})]:
   path=f'/api/business-records/{kind}/{id_}';meta=user.request(path);assert meta['version']==1;other.request(path,expected=403)
   if change:
    updated=user.request(path,'PUT',{'version':1,'fields':change});assert updated['version']==2;user.request(path,'PUT',{'version':1,'fields':change},expected=409);assert user.request(path+'/history')
   user.request(path,'DELETE',{'version':2},expected=403);user.request(path+'/restore','POST',{'version':2},expected=403)
  monitored_detail=user.request('/api/deadlines/'+str(monitored['id']));assert monitored_detail['attachments']==[];assert len(monitored_detail['years'])==5
  second_year=monitored_detail['years'][1];assert second_year['source_text']=='担当者確認中' and all(second_year[k] is None for k in ['source_due_date','source_planned_date','source_completed_date','manual_status'])
  raw=json.loads(sql(f"SELECT source_data::text FROM t_deadline_permit WHERE permit_id={int(monitored['id'])}"));assert raw['years'][0]['rawText']==monitor['year1Text'];assert 'sourceRow' not in raw
  # Existing Invoice workbook imports remain real Excel sources and retain their ownership.
  workbook=files(prefix+'-import')['invoices'];p=admin.upload('/api/imports/invoices/preview','qa.xlsx',workbook);batch=admin.upload('/api/imports/invoices','qa.xlsx',workbook,fields('invoices',p))['batchId'];assert sql(f"SELECT count(*) FROM t_invoice_source_row WHERE batch_id={int(batch)} AND source_row IS NOT NULL AND registration_by IS NULL")=='1'
  # Admin recycling of manual entries uses the existing audit/restore/permanent deletion pipeline.
  for kind,id_ in [('invoice-source',second['id']),('deadline',monitored['id'])]:
   path=f'/api/business-records/{kind}/{id_}';meta=admin.request(path);admin.request(path,'DELETE',{'version':meta['version']});deleted=admin.request('/api/business-records/deleted?keyword='+prefix);assert any(r['kind']==kind and int(r['id'])==id_ for r in deleted['rows']);meta=admin.request(path);admin.request(path+'/restore','POST',{'version':meta['version']})
  path='/api/business-records/invoice-source/'+str(second['id']);meta=admin.request(path);admin.request(path,'DELETE',{'version':meta['version']});meta=admin.request(path);admin.request('/api/business-records/purge','POST',{'records':[{'kind':'invoice-source','id':second['id'],'version':meta['version']}],'confirmation':'完全削除'});assert any(r['action']=='PURGE' for r in admin.request(path+'/history'))
  user.request('/api/business-records/deleted',expected=403);user.request('/api/admin/users',expected=403)
  # Independent module duplicate checks permit a Packing registration after an Invoice/monitor entry.
  assert user.request('/api/export-registrations/'+str(packing['id']))['contractNo']==prefix
  out=ROOT/(ROOT/'backups/current-three-registration-types.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps({'prefix':prefix,'recordIds':{k:v['id'] for k,v in records.items()},'allThreeRealManualSavesAndSearch':True,'crossCategoryContractAllowed':True,'duplicateValidation':True,'exactAmounts':True,'noInventedWorkbookEvidence':True,'rawYearsAndNoDateInference':True,'ownEditAndConflicts':True,'ordinaryNoDeleteRestoreOrManagement':True,'adminRecycleRestorePurge':True,'existingInvoiceImports':True},indent=2),encoding='utf-8');print('PASS: three manual registration types, real persistence/search, validation, precision, independent origins, own-edit/security, admin recycle and retained Excel imports; QA only')
 finally:
  for uid in users:
   row=next(r for r in admin.request('/api/admin/users?keyword='+uid)['rows'] if r['userId']==uid);admin.request('/api/admin/users/'+uid,'PUT',{**{k:row[k] for k in ['userId','userName','email','roleCode','version']},'enabled':False,'importAllowed':False})
if __name__=='__main__':main()
