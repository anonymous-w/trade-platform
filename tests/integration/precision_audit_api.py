"""Real import/read precision regression checks; disposable QA database only."""
import io
import zipfile
from business_api import Client, search, sql, workbook


def main():
    assert sql('SELECT current_database()')=='trade_feature_test'
    admin=Client();admin.login()
    data=workbook('Packing Source',{'B3':'契約番号(CONTRACT NO)','D3':'設備名称','F4':'分解部名称','H4':'PCS','I3':'外寸MM','I4':'(W)','J4':'(D)','K4':'(H)','L4':'KG','N3':'コンテナ','O3':'出発港','P3':'目的港','B5':'QA-PRECISION-AUDIT','D5':'Precision display machine','E5':'PRECISION-MODEL','F5':'Base','H5':'1.250000','I5':1500,'J5':2100,'K5':1970,'M5':'PRECISION-PLACEHOLDER'})
    output=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as original,zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as target:
        for entry in original.infolist():
            content=original.read(entry.filename)
            if entry.filename=='xl/worksheets/sheet1.xml':
                text=content.decode();start=text.index('<c r="M5"');end=text.index('</c>',start)+4
                content=(text[:start]+'<c r="M5"><v>6.2054999999999998</v></c>'+text[end:]).encode()
            target.writestr(entry.filename,content)
    data=output.getvalue()
    preview=admin.upload('/api/imports/packing/preview','precision.xlsx',data)
    assert preview['rows'][0]['volumeM3']=='6.2054999999999998'
    assert preview['rows'][0]['quantity']=='1.250000'
    saved=admin.upload('/api/imports/packing','precision.xlsx',data,{'previewHash':preview['fileHash'],'acknowledgeReview':'true'})
    normalized=search(admin,contract='QA-PRECISION-AUDIT')['rows'][0]
    source_id=normalized['record_id']
    original_json=sql(f'SELECT data::text FROM t_packing_source_row WHERE source_id={int(source_id)}')
    assert sql(f"SELECT jsonb_typeof(data->'volumeM3') FROM t_packing_source_row WHERE source_id={int(source_id)}")=='number'
    views=[admin.request('/api/packing-sources?keyword=QA-PRECISION-AUDIT')['rows'][0],
           admin.request(f"/api/imports/packing/batches/{saved['batchId']}/rows")['rows'][0],
           admin.request(f'/api/business-exports/sources/{source_id}')]
    for row in views:
        assert row['volumeM3']=='6.2054999999999998' and row['quantity']=='1.250000'
        assert row['weightKg'] is None and row['widthMm']=='1500'
        assert row['rawCells']['M']['value']=='6.2054999999999998'
    assert normalized['volume_m3']=='6.2054999999999998'
    assert sql(f'SELECT data::text FROM t_packing_source_row WHERE source_id={int(source_id)}')==original_json
    assert admin.upload('/api/imports/packing/preview','renamed.xlsx',data)['duplicates']
    print('PASS: exact XLSX numeric text -> preview -> archive -> all source/history/detail APIs; nulls and raw cells preserved, storage remains numeric JSON, duplicate hashes unchanged')


if __name__=='__main__':main()
