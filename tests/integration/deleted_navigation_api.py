"""Classification and restore checks against actual records in disposable QA only."""
import json
from pathlib import Path
from workbook_test_support import ROOT,Client,assert_isolated
def main():
 assert_isolated();c=Client();c.login();viewer=Client();viewer.login('qa_viewer')
 assert c.request('/api/business-records/deleted')['total']==0,'Review existing QA deletions first'
 items=[]
 for kind,view in [('source','packing'),('invoice-source','invoice')]:
  row=c.request('/api/business-exports?type='+view+'&source='+view+'&size=1')['rows'][0];items.append((kind,row['record_id']))
 items.append(('deadline',c.request('/api/deadlines?size=1')['rows'][0]['permit_id']))
 manual=next(r for r in c.request('/api/business-exports?type=packing&contract=QA-RECOVERABLE-REG')['rows'] if r['kind']=='registration');items.append(('registration',manual['record_id']))
 deleted=[];report=[]
 try:
  for kind,ident in items:
   path=f'/api/business-records/{kind}/{ident}';meta=c.request(path);c.request(path,'DELETE',{'version':meta['version']});deleted.append((kind,ident))
  for type,kinds in [('all',{'source','invoice-source','registration','deadline'}),('exports',{'source','invoice-source','registration'}),('source',{'source'}),('invoice-source',{'invoice-source'}),('registration',{'registration'}),('deadline',{'deadline'})]:
   data=c.request('/api/business-records/deleted?type='+type);assert data['total']==len(kinds);assert {r['kind'] for r in data['rows']}==kinds
   empty=c.request('/api/business-records/deleted?type='+type+'&keyword=NO-SUCH-RECORD');assert empty['total']==0 and not empty['rows']
   report.append({'type':type,'total':data['total'],'kinds':sorted(kinds),'keywordFiltering':True})
  c.request('/api/business-records/deleted?type=invalid',expected=400);c.request('/api/business-records/deleted?page=-1',expected=400);viewer.request('/api/business-records/deleted?type=all',expected=403)
  page=c.request('/api/business-records/deleted?type=all&page=1');assert page['total']==4 and not page['rows']
 finally:
  for kind,ident in deleted:
   path=f'/api/business-records/{kind}/{ident}';meta=c.request(path)
   if meta['deleted']:c.request(path+'/restore','POST',{'version':meta['version']})
 assert c.request('/api/business-records/deleted')['total']==0
 out=Path((ROOT/'backups/current-deleted-navigation.txt').read_text(encoding='utf-8-sig').strip());(out/'api-verification.json').write_text(json.dumps({'filters':report,'invalidRejected':True,'viewerForbidden':True,'allRestored':True},indent=2),encoding='utf-8')
 print('PASS: six server-side filters, search, paging, role validation and four restored QA records')
if __name__=='__main__':main()
