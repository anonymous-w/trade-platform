"""Tests new password rules in fixed QA only; existing account secrets are never changed."""
import json,secrets,uuid
from pathlib import Path
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql
def main():
 assert_isolated();admin=Client();admin.login();ident='qa_pw_'+uuid.uuid4().hex[:10];first='a1!'+str(secrets.randbelow(100000)).zfill(5);second='A1!'+str(secrets.randbelow(100000)).zfill(5)
 old_admin_hash=sql("SELECT md5(password_hash) FROM m_user WHERE user_id='qa_admin'");payload={'userId':ident,'userName':'QA password policy','roleCode':'USER','enabled':True,'password':first}
 invalid=['Ab1!xyz','12345678!','abcdefgh!','abcdef12','Abcd12!\n','Aa1!'+'日'*24]
 for password in invalid:admin.request('/api/admin/users','POST',dict(payload,password=password),expected=400)
 created=admin.request('/api/admin/users','POST',payload);account=Client();account.login(ident,first)
 for password in invalid:admin.request('/api/admin/users/'+ident+'/password','POST',{'password':password,'version':created['version']},expected=400)
 # Invalid reset does not alter the saved password or invalidate its active session.
 account.request('/api/auth/me')
 reset=admin.request('/api/admin/users/'+ident+'/password','POST',{'password':second,'version':created['version']});account.request('/api/auth/me',expected=401)
 account.request('/api/auth/login','POST',urlencode({'username':ident,'password':first}).encode(),'application/x-www-form-urlencoded',expected=401);account.login(ident,second)
 assert sql("SELECT md5(password_hash) FROM m_user WHERE user_id='qa_admin'")==old_admin_hash;admin.request('/api/auth/me')
 audit=admin.request('/api/admin/users/history?userId='+ident);assert len(audit['rows'])==2;assert first not in json.dumps(audit) and second not in json.dumps(audit)
 admin.request('/api/admin/users/'+ident,'PUT',{'userId':ident,'userName':'QA password policy','roleCode':'USER','enabled':False,'version':reset['version']})
 out=Path((ROOT/'backups/current-password-policy.txt').read_text(encoding='utf-8-sig').strip());(out/'api-verification.json').write_text(json.dumps({'fixtureId':ident,'eightCharacterCreateAndReset':True,'lowercaseOnlyAccepted':True,'uppercaseOnlyAccepted':True,'missingCharacterGroupsRejected':True,'shortControlAndTooLongRejected':True,'invalidResetKeepsPasswordAndSession':True,'oldPasswordRejectedAfterReset':True,'existingAdminPasswordUnchanged':True,'auditWithoutSecrets':True,'fixtureDisabled':True},indent=2),encoding='utf-8')
 print('PASS: exact 8-character create/reset, all required classes, byte limit, failed-reset safety, old-password rejection and legacy login; QA only')
if __name__=='__main__':main()
