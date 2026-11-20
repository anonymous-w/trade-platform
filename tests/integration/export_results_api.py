"""Additional real API checks after business_api.py in its disposable QA stack."""
import json
from business_api import Client, search, sql, workbook


def main():
    assert sql('SELECT current_database()') == 'trade_feature_test'
    admin=Client(); admin.login()
    anonymous=Client()
    anonymous.request('/api/business-exports/details/registration/1',expected=401)
    admin.request('/api/business-exports/details/unknown/1',expected=404)
    admin.request('/api/business-exports/details/source/0',expected=404)
    manual=search(admin,contract='QA-MANUAL-001')['rows'][0]
    detail=admin.request('/api/business-exports/details/registration/'+str(manual['record_id']))
    assert detail['record']['sequence_no'] is None
    assert detail['record']['quantity']=='1.250000'
    assert detail['record']['freight_amount'] is None
    fields=detail['sections'][0]['rows'][0]
    assert fields['volume_m3']=='0.123456' and fields['version']=='2'
    assert fields['width_mm'] is None and fields['created_by']=='qa_admin'
    assert 'password_hash' not in json.dumps(detail)
    print('PASS: selected manual record exposes all business columns without decimal rounding or authentication data')

    contents=workbook('Packing Source',{'B3':'契約番号(CONTRACT NO)','D3':'設備名称','F4':'分解部名称','H4':'PCS','I3':'外寸MM','I4':'(W)','J4':'(D)','K4':'(H)','L4':'KG','N3':'コンテナ','O3':'出発港','P3':'目的港','B5':'QA-SEQUENCE','C5':'007','D5':'Original sequence machine','E5':'SEQ-MODEL','F5':'Base','H5':1,'I5':1000,'J5':2000,'K5':3000,'M5':6.00001})
    preview=admin.upload('/api/imports/packing/preview','sequence.xlsx',contents)
    admin.upload('/api/imports/packing','sequence.xlsx',contents,{'previewHash':preview['fileHash'],'acknowledgeReview':'true'})
    source=search(admin,contract='QA-SEQUENCE')['rows'][0]
    assert source['sequence_no']=='007' and source['line_no']=='5'
    assert source['freight_amount'] is None
    original=admin.request('/api/business-exports/details/source/'+str(source['record_id']))
    archive=next(s for s in original['sections'] if s['key']=='source')['rows'][0]
    assert archive['source_row']=='5'
    assert json.loads(archive['data'])['rawCells']['C']['value']=='007'
    assert '6.00001' in archive['data']
    assert any(s['key']=='batch' for s in original['sections'])
    print('PASS: original sequence preserves leading zeros and is distinct from Excel row; complete source cells and batch metadata available')

    sql("""INSERT INTO t_invoice(export_id,invoice_no,invoice_date,contract_no,currency_code,total_amount)
      SELECT export_id,'QA-USD-INVOICE',DATE '2026-01-05','QA-USD-CONTRACT','USD',12.34 FROM t_export WHERE export_no='QA-CSV-001';""")
    header=search(admin,type='invoice',contract='QA-USD-CONTRACT')['rows'][0]
    assert header['record_id']<0 and header['equipment_name'] is None
    empty_line=admin.request('/api/business-exports/details/invoice/'+str(header['record_id']))
    assert any(s['key']=='invoice' for s in empty_line['sections'])
    assert not any(s['key']=='invoiceLine' for s in empty_line['sections'])
    sql("""INSERT INTO t_invoice_detail(export_id,invoice_id,line_no,export_item_id,item_name,model_no,quantity,unit_code,unit_price,line_amount)
      SELECT i.export_id,i.invoice_id,3,ei.export_item_id,'USD goods','USD-MODEL',2,'PCS',1.23,2.46
      FROM t_invoice i JOIN t_export_item ei ON ei.export_id=i.export_id WHERE i.invoice_no='QA-USD-INVOICE' AND ei.line_no=1;""")
    invoice=search(admin,type='invoice',contract='QA-USD-CONTRACT')['rows'][0]
    assert invoice['sequence_no']=='3' and invoice['currency_code']=='USD' and invoice['quantity_unit']=='PCS'
    assert invoice['unit_price']=='1.23' and invoice['line_amount']=='2.46'
    assert invoice['manufacturing_date'] is None and invoice['contract_total'] is None and invoice['contract_party'] is None
    complete=admin.request('/api/business-exports/details/invoice/'+str(invoice['record_id']))
    section={s['key']:s['rows'] for s in complete['sections']}
    assert section['invoice'][0]['total_amount']=='12.34'
    assert section['invoiceLine'][0]['unit_price']=='1.23'
    assert 'invoice_no' in section['invoice'][0] and section['product'][0]['manufacturer']=='Maker QA'
    assert any(s['key']=='export' for s in complete['sections'])
    print('PASS: invoice header and selected line are linked correctly; dates/contract totals/contract party remain unknown and USD/PCS remain unconverted')

    sql("""INSERT INTO t_export_item(export_id,line_no,equipment_name,quantity)
      SELECT export_id,2,'Equipment without packing',1 FROM t_export WHERE export_no='QA-CSV-001';""")
    equipment=search(admin,equipment='Equipment without packing')['rows'][0]
    assert equipment['record_id']<0
    no_packing=admin.request('/api/business-exports/details/export/'+str(equipment['record_id']))
    assert any(s['key']=='equipment' for s in no_packing['sections'])
    assert not any(s['key']=='packing' for s in no_packing['sections'])
    packing=search(admin,contract='QA-INVOICE-CONTRACT',equipment='Invoice machine')['rows'][0]
    packed=admin.request('/api/business-exports/details/export/'+str(packing['record_id']))
    assert any(s['key']=='packingHeader' for s in packed['sections'])
    viewer=Client();viewer.login('qa_viewer','test-viewer-password')
    viewer.request('/api/business-exports/details/source/'+str(source['record_id']))
    viewer.request('/api/business-exports/details/invoice/'+str(invoice['record_id']))
    print('PASS: formal packing/item identities, complete associated columns, and existing authenticated read permissions')
    print('ALL EXPORT RESULT API CHECKS PASSED (isolated QA database only)')


if __name__=='__main__':
    main()
