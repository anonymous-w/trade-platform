"""Current-user notification actions and retained audit/business records; isolated QA only."""
import json,secrets,uuid
from workbook_test_support import ROOT,Client,assert_isolated,sql,business_counts

def digest(table):return sql(f"SELECT md5(coalesce(string_agg(to_jsonb(r)::text,'' ORDER BY to_jsonb(r)::text),'')) FROM {table} r")
def main():
 assert_isolated();admin=Client();admin.login();uid='qa_notice_'+uuid.uuid4().hex[:8];other=uid+'_b';secret='Aa1!'+secrets.token_urlsafe(20);users=[]
 try:
  for ident in [uid,other]:admin.request('/api/admin/users','POST',{'userId':ident,'userName':'QA notifications','roleCode':'USER','enabled':True,'password':secret});users.append(ident)
  a=Client();a.login(uid,secret);b=Client();b.login(other,secret)
  before=business_counts();audits={t:digest(t) for t in ['t_business_record_audit','t_user_management_audit']}
  def seed(user,key,read=False):return int(sql(f"INSERT INTO t_notification(recipient_id,event_key,event_type,message,read_at) VALUES('{user}','{key}','DATA_UPDATE','QA notification',{'CURRENT_TIMESTAMP' if read else 'NULL'}) RETURNING notification_id").splitlines()[0])
  read_old=seed(uid,'qa-old-read',True);unread_ids=[seed(uid,'qa-unread-'+str(i)) for i in range(23)];own_read=seed(uid,'qa-new-read',True);foreign=seed(other,'qa-foreign')
  counts=a.request('/api/notifications/unread-count');assert counts=={'unreadCount':23,'readCount':2};listed=a.request('/api/notifications');assert len(listed['rows'])==20 and listed['hasMore'];assert listed['readCount']==2
  Client().request('/api/notifications/read','DELETE',expected=401);a.request('/api/notifications/'+str(foreign),'DELETE',expected=404);a.request('/api/notifications/'+str(foreign)+'/read','POST',expected=404);assert b.request('/api/notifications/unread-count')['unreadCount']==1
  a.request('/api/notifications/'+str(unread_ids[0]),'DELETE',csrf=False,expected=403);a.request('/api/notifications/read','DELETE',csrf=False,expected=403)
  assert a.request('/api/notifications/read','DELETE')['deletedCount']==2;assert sql(f'SELECT count(*) FROM t_notification WHERE notification_id IN ({read_old},{own_read})')=='0';assert a.request('/api/notifications/unread-count')=={'unreadCount':23,'readCount':0}
  a.request('/api/notifications/'+str(unread_ids[0])+'/read','POST');a.request('/api/notifications/'+str(unread_ids[0])+'/read','POST');assert a.request('/api/notifications/unread-count')=={'unreadCount':22,'readCount':1}
  a.request('/api/notifications/'+str(unread_ids[1]),'DELETE');a.request('/api/notifications/'+str(unread_ids[1]),'DELETE',expected=404);assert a.request('/api/notifications/unread-count')=={'unreadCount':21,'readCount':1}
  first=a.request('/api/notifications?size=5');second=a.request('/api/notifications?size=5&before='+str(first['rows'][-1]['id']));assert not ({r['id'] for r in first['rows']}&{r['id'] for r in second['rows']})
  a.request('/api/notifications/read-all','POST');assert a.request('/api/notifications/unread-count')=={'unreadCount':0,'readCount':22};assert a.request('/api/notifications/read','DELETE')['deletedCount']==22;assert a.request('/api/notifications')=={'rows':[],'hasMore':False,'unreadCount':0,'readCount':0};assert a.request('/api/notifications/read','DELETE')['deletedCount']==0
  assert b.request('/api/notifications/unread-count')['unreadCount']==1;assert business_counts()==before;assert {t:digest(t) for t in audits}==audits
  out=ROOT/(ROOT/'backups/current-notification-actions.txt').read_text(encoding='utf-8-sig').strip();(out/'api-verification.json').write_text(json.dumps({'ordinaryUsers':True,'ownOnlyDeletion':True,'csrfAndAnonymousRejected':True,'readAndDeleteCounts':True,'clearsReadAcrossPages':True,'retainsUnreadAndOtherUsers':True,'pagination':True,'emptyAndIdempotentClear':True,'businessAndAuditUnchanged':True},indent=2),encoding='utf-8');print('PASS: own notification read/delete/clear-read, CSRF, unread preservation, other-user isolation, pagination; audit and business data unchanged; QA only')
 finally:
  for ident in users:
   row=next(r for r in admin.request('/api/admin/users?keyword='+ident)['rows'] if r['userId']==ident);admin.request('/api/admin/users/'+ident,'PUT',{**{k:row[k] for k in ['userId','userName','email','roleCode','version','importAllowed']},'enabled':False})
if __name__=='__main__':main()
