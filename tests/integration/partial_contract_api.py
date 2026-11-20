"""Substring regression checks after business_api.py; disposable QA database only."""
from business_api import Client, search, sql


def main():
    assert sql('SELECT current_database()') == 'trade_feature_test'
    admin = Client(); admin.login()
    payload = dict(equipmentName='Substring machine', modelNo='PART-MODEL',
                   manufacturer='SNK', quantity='1')
    created = {}
    for contract in ['SCN020', 'SCN021', 'XSCN029Y', 'SCN030',
                     'QA-PART%_01', 'ZZ-QA-PART%_02', 'QA-PARTXX01', r'QA-PART\PATH']:
        created[contract] = admin.request('/api/export-registrations', 'POST',
            dict(payload, contractNo=contract, manufacturer='OTHER' if contract=='XSCN029Y' else 'SNK'))

    matches = search(admin, contract='SCN02')
    assert matches['total'] == 3
    assert {row['contract_no'] for row in matches['rows']} == {'SCN020','SCN021','XSCN029Y'}
    assert search(admin, contract='scn02')['total'] == 3
    assert search(admin, contract='  SCN02  ')['total'] == 3
    combined = search(admin, contract='SCN02', equipment='string', model='part', manufacturer='snk')
    assert combined['total'] == 2
    assert search(admin, contract='SCN02', equipment='no such equipment')['total'] == 0
    first = search(admin, contract='SCN02', size=1, page=0)
    second = search(admin, contract='SCN02', size=1, page=1)
    assert first['total'] == second['total'] == 3
    assert first['rows'][0]['record_id'] != second['rows'][0]['record_id']
    print('PASS: prefix/middle/case-insensitive contract substrings, whitespace, AND filters and pagination')

    assert search(admin, contract='PART%_')['total'] == 2
    assert search(admin, contract='PART_')['total'] == 0
    assert search(admin, contract=r'PART\PATH')['total'] == 1
    assert search(admin, contract="%' OR '1'='1")['total'] == 0
    print('PASS: percent, underscore, backslash and SQL-like input remain literal search text')

    source = search(admin, contract='a-sour')['rows']
    assert len(source)==1 and source[0]['kind']=='source' and source[0]['contract_no']=='QA-SOURCE'
    for kind in ['packing','invoice']:
        formal = search(admin, type=kind, contract='voice-cont', manufacturer='Maker')
        assert formal['total'] == 1 and formal['rows'][0]['contract_no']=='QA-INVOICE-CONTRACT'
    print('PASS: manual, archived packing, formal packing and invoice queries all use partial contracts')

    admin.request('/api/export-registrations','POST',dict(payload,contractNo='SCN020'),expected=409)
    # Similar contracts stay valid distinct records; the write-side duplicate rule remains exact.
    admin.request('/api/export-registrations','POST',dict(payload,contractNo='SCN02'))
    current=created['SCN021']
    edited=admin.request('/api/export-registrations/'+str(current['id']),'PUT',
                         dict(payload,contractNo='SCN021',version=current['version']))
    assert edited['id']==current['id'] and edited['version']==current['version']+1
    viewer=Client();viewer.login('qa_viewer','test-viewer-password')
    assert search(viewer,contract='SCN02')['total']==4
    viewer.request('/api/export-registrations','POST',dict(payload,contractNo='NO-WRITE'),expected=403)
    print('PASS: exact duplicate protection, ID editing and existing read/write permission boundaries preserved')
    print('ALL PARTIAL CONTRACT CHECKS PASSED (isolated QA database only)')


if __name__=='__main__':
    main()
