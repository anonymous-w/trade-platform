"""Real account lifecycle/security tests in fixed disposable QA only. No credentials in reports."""
import json,secrets,uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from workbook_test_support import ROOT,Client,sql,assert_isolated
def main():
 assert_isolated();admin=Client();admin.login();viewer=Client();viewer.login('qa_viewer');prefix='qa_mgmt_'+uuid.uuid4().hex[:8];secret='Aa1!'+secrets.token_urlsafe(24);replacement='Aa1!'+secrets.token_urlsafe(24)
 business=sql("SELECT md5(coalesce(string_agg(data::text,'' ORDER BY source_id),'')) FROM t_packing_source_row")
 path='/api/admin/users';payload={'userId':prefix,'userName':'QA managed user','roleCode':'USER','enabled':True,'email':'qa@example.test','password':secret}
 for endpoint,method,body in [(path,'GET',None),(path,'POST',payload),(path+'/qa_admin','PUT',payload),(path+'/qa_admin/password','POST',{'password':replacement,'version':1}),(path+'/history','GET',None)]:viewer.request(endpoint,method,body,expected=403)
 Client().request(path,expected=401);admin.request(path,'POST',payload,csrf=False,expected=403)
 for wrong in [dict(payload,userId='bad/id'),dict(payload,password='short'),dict(payload,roleCode='OPERATOR')]:admin.request(path,'POST',wrong,expected=400)
 created=admin.request(path,'POST',payload);assert created['version']==1 and created['roleCode']=='USER';assert 'password' not in json.dumps(created).lower()
 admin.request(path,'POST',payload,expected=409)
 listed=admin.request(path+'?keyword='+prefix);assert listed['total']==1 and listed['rows'][0]['userId']==prefix
 account=Client();account.login(prefix,secret);account.request('/api/business-records/deleted',expected=403)
 profile={k:created.get(k) for k in ['userId','userName','email','roleCode','enabled','version']};profile['userName']='QA updated'
 updated=admin.request(path+'/'+prefix,'PUT',profile);account.request('/api/auth/me');admin.request(path+'/'+prefix,'PUT',profile,expected=409)
 profile.update(version=updated['version'],roleCode='ADMIN');promoted=admin.request(path+'/'+prefix,'PUT',profile);account.request('/api/auth/me',expected=401);account.login(prefix,secret);account.request(path)
 profile.update(version=promoted['version'],enabled=False);disabled=admin.request(path+'/'+prefix,'PUT',profile);account.request(path,expected=401)
 from urllib.parse import urlencode
 account.request('/api/auth/login','POST',urlencode({'username':prefix,'password':secret}).encode(),'application/x-www-form-urlencoded',expected=401)
 profile.update(version=disabled['version'],enabled=True);enabled=admin.request(path+'/'+prefix,'PUT',profile);account.login(prefix,secret)
 reset=admin.request(path+'/'+prefix+'/password','POST',{'password':replacement,'version':enabled['version']});account.request('/api/auth/me',expected=401)
 account.request('/api/auth/login','POST',urlencode({'username':prefix,'password':secret}).encode(),'application/x-www-form-urlencoded',expected=401);account.login(prefix,replacement)
 profile.update(version=reset['version'],enabled=False);account.request(path+'/'+prefix,'PUT',profile,expected=409)
 profile.update(enabled=True,roleCode='USER');account.request(path+'/'+prefix,'PUT',profile,expected=409)
 events=admin.request(path+'/history?userId='+prefix);assert {r['action'] for r in events['rows']}=={'CREATE','UPDATE','PASSWORD_RESET'};serialized=json.dumps(events);assert secret not in serialized and replacement not in serialized and 'password_hash' not in serialized
 # Competing admins cannot simultaneously disable one another after authorization was checked.
 concurrent=[]
 for suffix in ['a','b']:
  ident=prefix+'_'+suffix;result=admin.request(path,'POST',dict(payload,userId=ident,roleCode='ADMIN'));client=Client();client.login(ident,secret);concurrent.append((ident,result,client))
 def disable_other(index):
  target=concurrent[1-index][1];body={k:target[k] for k in ['userId','userName','email','roleCode','enabled','version']};body['enabled']=False
  try:concurrent[index][2].request(path+'/'+target['userId'],'PUT',body);return 200
  except AssertionError as error:
   code=error.args[0][1]
   if code not in [401,403]:raise
   return code
 with ThreadPoolExecutor(max_workers=2) as pool:outcomes=list(pool.map(disable_other,[0,1]))
 assert outcomes.count(200)==1,outcomes
 for ident in [prefix,prefix+'_a',prefix+'_b']:
  row=next(row for row in admin.request(path+'?keyword='+ident)['rows'] if row['userId']==ident);admin.request(path+'/'+ident,'PUT',{k:row[k] for k in ['userId','userName','email','version']}|{'roleCode':'USER','enabled':False})
 assert sql("SELECT md5(coalesce(string_agg(data::text,'' ORDER BY source_id),'')) FROM t_packing_source_row")==business
 assert sql("SELECT count(*) FROM m_user WHERE user_id='qa_admin' AND enabled_flg AND role_code='ADMIN'")=='1'
 out=Path((ROOT/'backups/current-system-management.txt').read_text(encoding='utf-8-sig').strip());(out/'api-verification.json').write_text(json.dumps({'fixtureUserIds':[prefix,prefix+'_a',prefix+'_b'],'createdEdited':True,'roleAndDisabledSessionsRevoked':True,'passwordResetRevokesAndOldPasswordFails':True,'profileOnlySessionPreserved':True,'selfDemotionDisabledRejected':True,'concurrentAdminOutcomes':outcomes,'auditWithoutPasswords':True,'viewerAndCsrfRejected':True,'businessDataUnchanged':True,'fixturesDisabled':True},indent=2),encoding='utf-8')
 print('PASS: real user lifecycle, roles/disable/password session revocation, concurrency, audit and unchanged business data; QA only')
if __name__=='__main__':main()
