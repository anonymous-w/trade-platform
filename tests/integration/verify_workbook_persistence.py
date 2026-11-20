"""Read-only reconciliation of the real browser import after backend restart."""
import json
from urllib.parse import urlencode
from workbook_test_support import ROOT,Client,assert_isolated,business_counts,sql

def main():
    assert_isolated();out=ROOT/'backups/three-workbook-import-20261116'
    source=json.loads((out/'actual-browser-results.json').read_text(encoding='utf-8'))
    client=Client();client.login();records={}
    for item in source['report']:
        kind=item['type'];batch=item['saved']['batchId']
        path='/api/deadlines?' if kind=='monitor' else '/api/business-exports?'
        params={'batch':batch} if kind=='monitor' else {'type':kind,'source':kind,'batch':batch}
        result=client.request(path+urlencode(params));assert result['total']==item['preview']['rows']
        for row in result['rows']:
            assert row['source_batch_id']==batch and row['source_file_name'] and row['source_sheet_name'] and row['source_row']
        records[kind]={'batch':batch,'total':result['total'],'expected':item['preview']['rows']}
        if kind!='monitor':
            partial=client.request(path+urlencode(params|{'contract':'SCN02'}));assert partial['total']>0
            records[kind]['SCN02_partial_matches']=partial['total']
    counts=business_counts()
    assert counts['t_packing_source_row']==2718 and counts['t_invoice_source_row']==498
    assert counts['t_deadline_permit']==2 and counts['t_deadline_year']==10
    assert counts['t_export']==counts['t_invoice']==counts['t_invoice_detail']==0
    assert sql('SELECT count(*) FROM t_invoice_source_row WHERE contract_total IS NULL')=='1'
    (out/'browser-persistence-check.json').write_text(json.dumps({'afterBackendRestart':True,'records':records,'businessCounts':counts},ensure_ascii=False,indent=2),encoding='utf-8')
    print('PASS: browser-imported records survive backend restart, batch counts reconcile, SCN02 partial matches both result types, formal exports/invoices remain empty')

if __name__=='__main__':main()
