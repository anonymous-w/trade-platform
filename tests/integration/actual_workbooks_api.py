"""Actual supplied XLSX end-to-end validation. Hard-bound to disposable QA database.

Requires an empty business schema; does not clean any database automatically.
Original workbooks are read only; negative fixtures are changed in memory.
"""
from pathlib import Path
import hashlib,io,json,zipfile,xml.etree.ElementTree as ET
from urllib.parse import urlencode
from workbook_test_support import Client,ROOT,assert_isolated,business_counts,sql

NS={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
OUT=ROOT/'backups/three-workbook-import-20261116'
FILES=[('packing','パッキングリスト集計_データ取込用 (1).xlsx',2718,151),('invoices','インボイス集計_データ取込用 (1).xlsx',498,171),('deadlines','5年間監視_データ取込用 (1).xlsx',2,2)]

def variant(raw,transform=None):
    out=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as src,zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=1) as dst:
        for name in src.namelist():
            data=src.read(name)
            if transform and name=='xl/worksheets/sheet1.xml':
                root=ET.fromstring(data);transform(root);data=ET.tostring(root,encoding='utf-8',xml_declaration=True)
            dst.writestr(name,data)
    return out.getvalue()

def cell(root,address):return root.find(f'.//s:c[@r="{address}"]',NS)
def clear_value(root,address):
    c=cell(root,address)
    for child in list(c):c.remove(child)
    c.attrib.pop('t',None)

def fields(kind,p):
    result={'acknowledgeReview':'true','validationToken':p['validationToken']}
    if kind=='deadlines':result.update(previewToken=p['previewToken'],decisions=json.dumps({str(r['data']['sourceRow']):r['action'] for r in p['rows']}))
    else:result['previewHash']=p['fileHash']
    return result

def summary(p):
    rows=[r.get('data',r) for r in p['rows']]
    return {k:p.get(k) for k in ['fileName','sheetName','headerRow','headers','rowCount','contractCount','reviewRows','errorCount','formulaCount','missingCacheCount','canImport']}|{'warningCount':sum(len(r.get('warnings',[])) for r in rows),'warnings':[{'sourceRow':r['sourceRow'],'messages':r['warnings']} for r in rows if r.get('warnings')]}

def main():
    assert_isolated();before=business_counts();assert not any(before.values()),'Refused: QA business tables must be empty'
    c=Client();c.login();report={'database':'trade_workbook_test','workbooks':[],'checks':[]};previews={};inputs={}
    sql("INSERT INTO m_user(user_id,user_name,password_hash,role_code) SELECT 'qa_viewer','QA read-only',password_hash,'USER' FROM m_user WHERE user_id='qa_admin' ON CONFLICT(user_id) DO NOTHING")
    viewer=Client();viewer.login('qa_viewer');anonymous=Client()
    anonymous.request('/api/business-exports',expected=401)
    for kind,name,rows,contracts in FILES:
        raw=(OUT/'workbooks'/name).read_bytes();inputs[kind]=(name,raw)
        viewer.upload(f'/api/imports/{kind}/preview',name,raw,expected=403)
        p=c.upload(f'/api/imports/{kind}/preview',name,raw);previews[kind]=p
        assert p['rowCount']==rows and p['contractCount']==contracts,(kind,p['rowCount'],p['contractCount'])
        assert p['canImport'] and p['errorCount']==0
        assert business_counts()==before,'Preview changed formal/source business tables'
        f=fields(kind,p);bad=dict(f);bad.pop('validationToken');c.upload(f'/api/imports/{kind}',name,raw,bad,expected=409)
        viewer.upload(f'/api/imports/{kind}',name,raw,f,expected=403)
        bad=dict(f);bad['acknowledgeReview']='false';c.upload(f'/api/imports/{kind}',name,raw,bad,expected=400)
        assert business_counts()==before
        report['workbooks'].append({'kind':kind,'sha256':hashlib.sha256(raw).hexdigest(),'preview':summary(p)})
        print(kind,'preview',rows,contracts,'review',p['reviewRows'],flush=True)
    report['checks']+=['All previews leave all 25 business tables unchanged','Server rejects confirmation without preview proof or review acknowledgement','Anonymous reads require login; USER-role preview/save is forbidden for all three types']
    for item in report['workbooks']:
        kind=item['kind'];name,raw=inputs[kind];p=previews[kind]
        saved=c.upload(f'/api/imports/{kind}',name,raw,fields(kind,p));item['saved']=saved
        assert saved['rowCount']==p['rowCount'] and saved['contractCount']==p['contractCount']
        batch=saved['batchId']
        download=f'/api/imports/deadlines/{batch}/file' if kind=='deadlines' else f'/api/imports/{kind}/batches/{batch}/file'
        assert hashlib.sha256(c.request(download)).hexdigest()==item['sha256']
        if kind=='deadlines':
            found=c.request('/api/deadlines?'+urlencode({'batch':batch,'size':100}));assert found['total']==2
            for row in found['rows']:
                assert row['source_batch_id']==batch and row['source_file_name']==name and row['source_row'] in (5,8)
                detail=c.request(f'/api/deadlines/{row["permit_id"]}')
                assert len(detail['years'])==5
                original=next(r['data'] for r in p['rows'] if r['data']['sourceRow']==row['source_row'])
                for year,source in zip(detail['years'],original['years']):
                    assert year['source_text']==source['rawText']
                    assert not year['manual_planned_date'] and not year['manual_completed_date'] and not year['manual_status']
            assert c.request('/api/deadlines?contract=SDK11')['total']==2
        else:
            view='packing' if kind=='packing' else 'invoice';scope={'type':view,'source':view,'batch':batch,'size':100}
            found=c.request('/api/business-exports?'+urlencode(scope));assert found['total']==p['rowCount']
            allrows=[]
            for page in range((found['total']+99)//100):allrows+=c.request('/api/business-exports?'+urlencode(scope|{'page':page}))['rows']
            assert len({r['record_id'] for r in allrows})==p['rowCount']
            expected=set(range(5,2723)) if kind=='packing' else set(range(4,502))
            assert {r['source_row'] for r in allrows}==expected
            for r in allrows:assert r['source_batch_id']==batch and r['source_file_name']==name and r['source_sheet_name']==p['sheetName']
            first=next(r for r in allrows if r['source_row']==min(expected))
            for field,column in [('contract','contract_no'),('equipment','equipment_name'),('model','model_no')]:
                value=first.get(column)
                if value:assert c.request('/api/business-exports?'+urlencode(scope|{field:value[:max(1,len(value)//2)]}))['total']>0
            maker=first.get('manufacturer') or 'A MAKER NOT PRESENT IN PACKING SCHEMA'
            filtered=c.request('/api/business-exports?'+urlencode(scope|{'manufacturer':maker}))
            assert filtered['total']>0
            if kind=='packing':assert filtered['total']==p['rowCount'] and first['volume_m3']=='49.568300000000001'
            else:
                # Independently compare every stored amount with exact OOXML cached values.
                with zipfile.ZipFile(io.BytesIO(raw)) as z:sheet=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
                expected_values={r['sourceRow']:r for r in p['rows']}
                from decimal import Decimal
                for r in allrows:
                    for col,api_key in [('J','unit_price'),('K','line_amount')]:
                        v=cell(sheet,f'{col}{r["source_row"]}');v=v.find('s:v',NS) if v is not None else None
                        if v is not None and v.text:assert Decimal(r[api_key])==Decimal(v.text),(r['source_row'],api_key)
                    original=expected_values[r['source_row']]
                    if original['contractTotal'] is not None:assert Decimal(r['contract_total'])==Decimal(original['contractTotal'])
            detail=c.request(f'/api/business-exports/details/{first["kind"]}/{first["record_id"]}')
            assert int(detail['record']['source_row'])==min(expected)
        item['search']={'total':found['total'],'batch':batch,'provenance':'all rows checked','partialFilters':'passed'}
        snapshot=business_counts()
        duplicate=c.upload(f'/api/imports/{kind}/preview',name,raw);assert duplicate['duplicates']
        same=variant(raw);assert hashlib.sha256(same).hexdigest()!=item['sha256']
        equivalent=c.upload(f'/api/imports/{kind}/preview','repacked.xlsx',same);assert equivalent['duplicates'],'Content duplicate not detected'
        if kind=='deadlines':
            result=c.upload(f'/api/imports/{kind}','repacked.xlsx',same,fields(kind,equivalent));assert result['duplicate'] and result['rowCount']==0
        else:c.upload(f'/api/imports/{kind}','repacked.xlsx',same,fields(kind,equivalent),expected=409)
        assert business_counts()==snapshot,'Duplicate import appended business data'
        item['duplicate']={'identicalFile':True,'sameContentDifferentZip':True,'noExtraRows':True}
        print(kind,'saved',saved,'query',found['total'],'duplicates passed',flush=True)
    assert sql('SELECT count(*) FROM t_export')=='0' and sql('SELECT count(*) FROM t_invoice')=='0'
    report['checks']+=['All source downloads byte-identical to original workbooks','All Packing/Invoice source row numbers and batch metadata reconciled','Exact Invoice Decimal amounts independently checked against OOXML cache','No fabricated formal exports/invoices','All 10 monitoring year records retain original text without inferred manual status','Identical files and repacked same-content ZIPs do not add duplicate business rows']
    for kind,addresses in [('packing',['B5']),('invoices',['B4']),('deadlines',['C5'])]:
        name,raw=inputs[kind]
        changed=variant(raw,lambda root:[clear_value(root,a) for a in addresses])
        p=c.upload(f'/api/imports/{kind}/preview','invalid-contract.xlsx',changed)
        assert p['errorCount']>0 and not p['canImport'],kind
        snapshot=business_counts();c.upload(f'/api/imports/{kind}','invalid-contract.xlsx',changed,fields(kind,p),expected=400);assert business_counts()==snapshot
    for kind,address,key in [('packing','M5','volumeM3'),('invoices','K4','total')]:
        name,raw=inputs[kind]
        def remove_cache(root):
            v=cell(root,address).find('s:v',NS)
            if v is not None:cell(root,address).remove(v)
        changed=variant(raw,remove_cache);p=c.upload(f'/api/imports/{kind}/preview','missing-formula-cache.xlsx',changed)
        row=next(r for r in p['rows'] if r['sourceRow']==int(address[1:]))
        assert row[key] is None and row['warnings'] and p['missingCacheCount']>=1
    report['checks']+=['Critical missing-contract rows preview as errors and cannot be saved','Missing formula caches remain null and need review, never zero']
    report['finalBusinessCounts']=business_counts();(OUT/'actual-import-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print('PASS: actual workbook preview / persistence / query / duplicates / negative validation',flush=True)

if __name__=='__main__':main()
