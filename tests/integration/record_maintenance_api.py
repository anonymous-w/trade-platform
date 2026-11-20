"""Edits/delete/restore against actual supplied workbook records, ONLY in isolated QA."""
import json,sys
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,sql

def main():
    assert_isolated();c=Client();c.login();viewer=Client();viewer.login('qa_viewer')
    report=[]
    for kind,view,patch in [
        ('source','packing',{'equipmentName':'QA 修正設備','volumeM3':'0.12345678901234567890123456789'}),
        ('invoice-source','invoice',{'goods':'QA 修正商品','unitPrice':'9007199254740993.123456789012345678'}),
        ('deadline','monitor',{'productName':'QA 修正監視商品','year1Text':'確認予定：未定\n手動修正の原文'})]:
        if kind=='deadline':
            item=c.request('/api/deadlines?size=1')['rows'][0];ident=item['permit_id'];detail_path=f'/api/deadlines/{ident}'
            table='t_deadline_permit';key='permit_id';original_col='source_data'
            years_before=sql(f"SELECT md5(string_agg(row_to_json(y)::text,'' ORDER BY year_no)) FROM t_deadline_year y WHERE permit_id={ident}")
        else:
            item=c.request('/api/business-exports?'+urlencode({'type':view,'source':view,'size':1}))['rows'][0];ident=item['record_id'];detail_path=f'/api/business-exports/details/{kind}/{ident}'
            table='t_packing_source_row' if kind=='source' else 't_invoice_source_row';key='source_id';original_col='data'
        path=f'/api/business-records/{kind}/{ident}';meta=c.request(path);version=meta['version'];before=meta['fields']
        immutable=sql(f'SELECT md5({original_col}::text) FROM {table} WHERE {key}={ident}')
        for method,suffix,payload in [('PUT','',{'version':version,'fields':patch}),('DELETE','',{'version':version}),('POST','/restore',{'version':version})]:viewer.request(path+suffix,method,payload,expected=403)
        for bad in [{'rawCells':'forbidden'},{'version':'100'},({'validUntil':'2026-02-31'} if kind=='deadline' else {'quantity':'1e3'})]:
            c.request(path,'PUT',{'version':version,'fields':bad},expected=400)
        updated=c.request(path,'PUT',{'version':version,'fields':patch});assert updated['version']==version+1
        for name,value in patch.items():assert updated['fields'][name]==value
        c.request(path,'PUT',{'version':version,'fields':patch},expected=409)
        c.request(path,'DELETE',{'version':version},expected=409)
        if kind=='deadline':
            found=c.request('/api/deadlines?product=QA%20%E4%BF%AE%E6%AD%A3%E7%9B%A3%E8%A6%96%E5%95%86%E5%93%81');assert any(r['permit_id']==ident for r in found['rows'])
            detail=c.request(detail_path);annual=detail['years'][0]
            assert annual['source_text']==patch['year1Text'] and annual['source_due_date'] is None and annual['source_planned_date'] is None and annual['source_completed_date'] is None
            assert not annual['manual_status'] and not annual['manual_completed_date']
        else:
            found=c.request('/api/business-exports?'+urlencode({'type':view,'source':view,'equipment':patch.get('goods',patch.get('equipmentName'))}));row=next(r for r in found['rows'] if r['record_id']==ident)
            assert row['volume_m3']==patch['volumeM3'] if kind=='source' else row['unit_price']==patch['unitPrice']
        deleted=c.request(path,'DELETE',{'version':updated['version']});assert deleted['deleted']
        viewer.request(detail_path,expected=404);assert c.request(detail_path)['record']['deleted_at']
        recycle=c.request('/api/business-records/deleted');assert any(r['kind']==kind and r['id']==ident for r in recycle['rows'])
        if kind=='deadline':assert not any(r['permit_id']==ident for r in c.request('/api/deadlines')['rows'])
        else:assert not any(r['record_id']==ident for r in c.request('/api/business-exports?'+urlencode({'type':view,'source':view,'equipment':patch.get('goods',patch.get('equipmentName'))}))['rows'])
        c.request(path+'/restore','POST',{'version':updated['version']},expected=409)
        restored=c.request(path+'/restore','POST',{'version':deleted['version']});assert not restored['deleted'] and restored['fields']==updated['fields']
        reset=c.request(path,'PUT',{'version':restored['version'],'fields':{k:before[k] for k in patch}});assert not reset['deleted']
        assert sql(f'SELECT md5({original_col}::text) FROM {table} WHERE {key}={ident}')==immutable
        if kind=='deadline':assert sql(f"SELECT md5(string_agg(row_to_json(y)::text,'' ORDER BY year_no)) FROM t_deadline_year y WHERE permit_id={ident}")==years_before
        history=c.request(path+'/history');assert [r['action'] for r in history[:4]]==['UPDATE','RESTORE','DELETE','UPDATE']
        report.append({'kind':kind,'id':ident,'edit':True,'delete':True,'restore':True,'staleVersionRejected':True,'viewerForbidden':True,'originalUnchanged':True,'auditEvents':len(history)})
        print(kind,'edit/delete/restore, exact values, source immutability, permissions and audit passed',flush=True)
    payload={'contractNo':'QA-RECOVERABLE-REG','equipmentName':'QA 手入力','quantity':'1.123456'}
    created=c.request('/api/export-registrations','POST',payload);ident=created['id'];path=f'/api/business-records/registration/{ident}'
    deleted=c.request(path,'DELETE',{'version':created['version']});assert deleted['deleted']
    c.request(f'/api/export-registrations/{ident}',expected=404)
    c.request(f'/api/export-registrations/{ident}','PUT',payload|{'version':created['version']},expected=404)
    restored=c.request(path+'/restore','POST',{'version':deleted['version']});assert not restored['deleted']
    live=c.request(f'/api/export-registrations/{ident}');assert live['quantity']=='1.123456'
    report.append({'kind':'registration','id':ident,'deleteRestore':True,'quantityUnchanged':True})
    assert len(report)==4
    out=ROOT/'backups';folder=out.joinpath('current-record-maintenance.txt').read_text().strip()
    from pathlib import Path
    Path(folder,'api-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print('PASS: all four record types; no actual-environment database accessed')

if __name__=='__main__':main()
