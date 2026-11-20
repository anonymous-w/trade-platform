"""Unified grant + immutable ownership checks. Disposable QA only."""
import hashlib,json,secrets,uuid
from concurrent.futures import ThreadPoolExecutor
from workbook_test_support import ROOT,Client,assert_isolated,sql
from import_permission_api import files
from actual_workbooks_api import fields

def main():
 assert_isolated();admin=Client();admin.login();prefix='qa_own_'+uuid.uuid4().hex[:7];secret='Aa1!'+secrets.token_urlsafe(20);users=[];records={};report={}
 def profile(row,**changes):return {k:row[k] for k in ['userId','userName','email','roleCode','enabled','version','importAllowed']}|changes
 def account(suffix,grant):
  uid=prefix+suffix;row=admin.request('/api/admin/users','POST',dict(userId=uid,userName='QA own '+suffix,roleCode='USER',enabled=True,importAllowed=grant,password=secret));users.append(uid);client=Client();client.login(uid,secret);return client,row
 try:
  a,account_a=account('a',True);b,_=account('b',True);viewer,_=account('v',False)
  payload=dict(contractNo=prefix+'-manual',equipmentName='Own machine',quantity='1',modelNo='OWN')
  viewer.request('/api/export-registrations','POST',payload,expected=403)
  manual=a.request('/api/export-registrations','POST',payload);assert manual['createdBy']==account_a['userId'] and manual['canEdit'];manual_id=manual['id'];records['registration']=manual_id
  a.request('/api/export-registrations','POST',payload,expected=409)
  foreign=b.request('/api/export-registrations','POST',payload|{'contractNo':prefix+'-other'});a.request('/api/export-registrations/'+str(foreign['id']),'PUT',payload|{'version':1},expected=403)
  assert a.request('/api/export-registrations/'+str(foreign['id']))['canEdit'] is False
  version=1
  for actor in [a,admin,a]:
   updated=actor.request('/api/export-registrations/'+str(manual_id),'PUT',payload|{'equipmentName':'Changed '+str(version),'version':version});version+=1;assert updated['version']==version and updated['createdBy']==account_a['userId']
  a.request('/api/export-registrations/'+str(manual_id),'PUT',payload|{'version':1},expected=409)
  assert len(a.request('/api/business-records/registration/'+str(manual_id)+'/history'))==3
  originals={}
  for client,suffix in [(a,'a'),(b,'b')]:
   for kind,raw in files(prefix+'-'+suffix).items():
    endpoint='/api/imports/'+kind;p=client.upload(endpoint+'/preview','qa-own.xlsx',raw);saved=client.upload(endpoint,'qa-own.xlsx',raw,fields(kind,p));batch=saved['batchId'];record_kind={'packing':'source','invoices':'invoice-source','deadlines':'deadline'}[kind]
    table,key,batch_key={'packing':('t_packing_source_row','source_id','batch_id'),'invoices':('t_invoice_source_row','source_id','batch_id'),'deadlines':('t_deadline_import_row','permit_id','import_id')}[kind]
    ident=int(sql(f'SELECT {key} FROM {table} WHERE {batch_key}={int(batch)} LIMIT 1'))
    if suffix=='b':
     client_path=f'/api/business-records/{record_kind}/{ident}';a.request(client_path,expected=403);a.request(client_path,'PUT',{'version':1,'fields':{'contractNo':'SPOOF'}},expected=403);a.request(client_path+'/history',expected=403)
     detail='/api/deadlines/'+str(ident) if record_kind=='deadline' else f'/api/business-exports/details/{record_kind}/{ident}';assert a.request(detail)['canEdit'] is False
     continue
    records[record_kind]=ident;path=f'/api/business-records/{record_kind}/{ident}';meta=a.request(path);assert meta['version']==1
    original_table,original_key,col={'source':('t_packing_source_row','source_id','data'),'invoice-source':('t_invoice_source_row','source_id','data'),'deadline':('t_deadline_permit','permit_id','source_data')}[record_kind]
    digest=sql(f"SELECT md5({col}::text) FROM {original_table} WHERE {original_key}={ident}");originals[record_kind]=digest
    changed={'source':{'equipmentName':'Own corrected machine','quantity':'2'},'invoice-source':{'goods':'Own corrected invoice','unitPrice':'12.1234567890123456789'},'deadline':{'productName':'Own corrected monitor','year1Text':'原文の修正（確認済み）'}}[record_kind]
    result=a.request(path,'PUT',{'version':1,'fields':changed});assert result['version']==2
    assert all(result['fields'][k]==v for k,v in changed.items());a.request(path,'PUT',{'version':1,'fields':changed},expected=409)
    b.request(path,'PUT',{'version':2,'fields':changed},expected=403);viewer.request(path,expected=403)
    # Admin corrections do not transfer ownership; a changed contract also does not transfer it.
    result=admin.request(path,'PUT',{'version':2,'fields':{'modelNo':'ADMIN-CORRECTED'}});assert result['version']==3
    result=a.request(path,'PUT',{'version':3,'fields':{'contractNo':prefix+'-corrected-'+record_kind}});assert result['version']==4
    assert len(a.request(path+'/history'))==3
    assert sql(f"SELECT md5({col}::text) FROM {original_table} WHERE {original_key}={ident}")==digest
    detail='/api/deadlines/'+str(ident) if record_kind=='deadline' else f'/api/business-exports/details/{record_kind}/{ident}';assert a.request(detail)['canEdit'] is True
    for method,suffix,body in [('DELETE','',{'version':4}),('POST','/restore',{'version':4})]:a.request(path+suffix,method,body,expected=403)
  # Actual simultaneous saves on one version: exactly one can succeed.
  path=f"/api/business-records/source/{records['source']}";meta=a.request(path)
  def save(actor):
   try:actor.request(path,'PUT',{'version':meta['version'],'fields':{'modelNo':'RACE'}});return 200
   except AssertionError as error:
    assert error.args[0][1]==409;return 409
  with ThreadPoolExecutor(max_workers=2) as pool:outcomes=list(pool.map(save,[a,admin]))
  assert sorted(outcomes)==[200,409]
  current=admin.request(path);admin.request(path,'DELETE',{'version':current['version']});a.request(path,expected=403);a.request(path,'PUT',{'version':current['version']+1,'fields':{'modelNo':'DELETED'}},expected=403);a.request(path+'/restore','POST',{'version':current['version']+1},expected=403);admin.request(path+'/restore','POST',{'version':current['version']+1});a.request(path)
  for endpoint,method,body in [('/api/business-records/deleted','GET',None),('/api/business-records/purge','POST',{'records':[]}),('/api/admin/users','GET',None)]:a.request(endpoint,method,body,expected=403)
  latest=next(row for row in admin.request('/api/admin/users?keyword='+account_a['userId'])['rows'] if row['userId']==account_a['userId']);admin.request('/api/admin/users/'+account_a['userId'],'PUT',profile(latest,importAllowed=False));a.request('/api/auth/me',expected=401);a.login(account_a['userId'],secret)
  a.request('/api/export-registrations','POST',payload|{'contractNo':prefix+'-revoked'},expected=403);a.request(path,'PUT',{'version':6,'fields':{'modelNo':'REVOKED'}},expected=403)
  report={'fixtureUsers':users,'recordIds':records,'manualCreateAndOwnEdit':True,'threeImportedKindsOwnEdit':True,'othersDeniedEvenByDirectId':True,'originalSourcePreserved':True,'adminEditsAndContractChangesKeepOwner':True,'historyAndVersions':True,'concurrentSaveStatuses':outcomes,'deletedRecordEditingDenied':True,'deleteRestorePurgeAndAccountsDenied':True,'revocationAppliesToCreateAndEdit':True}
 finally:
  for uid in users:
   row=next(row for row in admin.request('/api/admin/users?keyword='+uid)['rows'] if row['userId']==uid);admin.request('/api/admin/users/'+uid,'PUT',profile(row,enabled=False,importAllowed=False))
 out=ROOT/(ROOT/'backups/current-own-record-edit.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print('PASS: manual registration + own Packing/Invoice/monitor editing, immutable owners, audit, concurrency, no deletion or other-user editing; QA only')
if __name__=='__main__':main()
