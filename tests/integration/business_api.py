"""Real HTTP/PostgreSQL checks; refuses to run against the business database.

Run after starting compose.business.yml with its disposable tmpfs database.
All fixtures are confined to trade_feature_test, never the acceptance database.
"""
from pathlib import Path
import concurrent.futures
import csv
import http.cookiejar
import io
import json
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[2]
BASE = 'http://127.0.0.1:8099'
ENV = dict(line.split('=', 1) for line in (ROOT/'tests/integration/.env.qa').read_text().splitlines() if '=' in line)


def sql(statement):
    result = subprocess.run(['docker', 'exec', '-i', 'trade-business-qa-db-1', 'psql', '-U', 'trade_user', '-d', 'trade_feature_test', '-At', '-v', 'ON_ERROR_STOP=1'], input=statement, text=True, encoding='utf-8', capture_output=True, check=True)
    return result.stdout.strip()


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def request(self, path, method='GET', data=None, content_type=None, expected=200, csrf=True):
        headers = {}
        if method not in ('GET', 'HEAD') and csrf:
            headers['X-XSRF-TOKEN'] = self.request('/api/auth/csrf')['token']
        if isinstance(data, dict):
            data = json.dumps(data).encode(); content_type = 'application/json'
        if content_type: headers['Content-Type'] = content_type
        request = urllib.request.Request(BASE+path, data=data, headers=headers, method=method)
        try:
            response = self.opener.open(request, timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        raw = response.read()
        try: body = json.loads(raw)
        except (json.JSONDecodeError, UnicodeDecodeError): body = raw
        assert response.code == expected, (path, response.code, body)
        return body

    def login(self, user='qa_admin', password=None):
        payload = urllib.parse.urlencode({'username': user, 'password': password or ENV['QA_ADMIN_PASSWORD']}).encode()
        self.request('/api/auth/login', 'POST', payload, 'application/x-www-form-urlencoded')
        assert self.request('/api/auth/me')['username'] == user

    def upload(self, path, name, content, fields=None, expected=200):
        boundary = uuid.uuid4().hex
        parts = []
        for key, value in (fields or {}).items():
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
        parts.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode(), content, f'\r\n--{boundary}--\r\n'.encode()])
        return self.request(path, 'POST', b''.join(parts), 'multipart/form-data; boundary='+boundary, expected=expected)


def workbook(name, cells):
    """Small OOXML fixture using only stdlib; no external workbook or real data."""
    cells = dict(cells)
    if "B3" in cells and "契約番号" in cells["B3"]:
        cells.setdefault("E4", "型番"); cells.setdefault("M3", "体積"); cells.setdefault("C3", "序号")
    rows = {}
    for address, value in cells.items():
        row = ''.join(c for c in address if c.isdigit())
        if isinstance(value, (int, float)):
            cell = f'<c r="{address}"><v>{value}</v></c>'
        else:
            cell = f'<c r="{address}" t="inlineStr"><is><t xml:space="preserve">{escape(value)}</t></is></c>'
        rows.setdefault(int(row), []).append(cell)
    sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+''.join(f'<row r="{row}">'+''.join(values)+'</row>' for row, values in sorted(rows.items()))+'</sheetData></worksheet>'
    parts = {
        '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
        '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': f'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="{escape(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': sheet,
    }
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path, text in parts.items(): archive.writestr(path, text.encode('utf-8'))
    return output.getvalue()


def search(client, **params):
    return client.request('/api/business-exports?'+urllib.parse.urlencode(params))


def main():
    assert sql('SELECT current_database()') == 'trade_feature_test'
    assert sql('SELECT count(*) FROM t_export_registration') == '0', 'Use a fresh disposable stack'
    assert sql('SELECT max(version)::int FROM flyway_schema_history WHERE success') == '6'
    anonymous = Client()
    anonymous.request('/api/business-exports', expected=401)
    anonymous.request('/api/export-registrations/1', expected=401)
    admin = Client(); admin.login()
    assert search(admin)['total'] == 0
    payload = dict(contractNo='QA-MANUAL-001', equipmentName='Precision grinder', modelNo='M%_QA', manufacturer='Maker%_QA', quantity='1.250000', volumeM3='0.123456', widthMm='', weightKg='')
    for invalid in ['', '0', '-1', '1e3', '1.1234567', '1000000000000']:
        admin.request('/api/export-registrations', 'POST', dict(payload, quantity=invalid), expected=400)
    admin.request('/api/export-registrations', 'POST', dict(payload, contractNo=' '), expected=400)
    admin.request('/api/export-registrations', 'POST', payload, expected=403, csrf=False)
    created = admin.request('/api/export-registrations', 'POST', payload)
    assert created['quantity'] == '1.250000' and created['volumeM3'] == '0.123456'
    assert created['widthMm'] is None and created['weightKg'] is None
    admin.request('/api/export-registrations', 'POST', payload, expected=409)
    assert search(admin, contract='QA-MANUAL')['total'] == 1
    assert search(admin, contract='manual-00')['total'] == 1
    assert search(admin, contract='QA-MANUAL-001', equipment='grind', model='%_', manufacturer='Maker%_')['total'] == 1
    assert search(admin, manufacturer='Maker__')['total'] == 0  # % and _ are literal filters.
    edited = admin.request('/api/export-registrations/'+str(created['id']), 'PUT', dict(payload, version=1, partName='Base'))
    assert edited['version'] == 2 and edited['id'] == created['id']
    admin.request('/api/export-registrations/'+str(created['id']), 'PUT', dict(payload, version=1), expected=409)
    assert admin.request('/api/export-registrations/'+str(created['id']))['partName'] == 'Base'
    assert sql('SELECT count(*) FROM t_export') == '0'
    print('PASS: authentication/CSRF, validation, nullable values, partial/literal filters, duplicates, ID editing and optimistic concurrency')

    def concurrent_save(_):
        client = Client(); client.login()
        try:
            client.request('/api/export-registrations', 'POST', dict(payload, contractNo='QA-RACE'))
            return 'saved'
        except AssertionError as error:
            assert error.args[0][1] == 409
            return 'conflict'
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(concurrent_save, range(2))) == ['conflict', 'saved']
    print('PASS: concurrent duplicate saves cannot create two records')

    packing = workbook('Packing Source', {'B3':'契約番号(CONTRACT NO)', 'D3':'設備名称', 'F4':'分解部名称', 'H4':'PCS', 'I3':'外寸MM', 'I4':'(W)', 'J4':'(D)', 'K4':'(H)', 'L4':'KG', 'N3':'コンテナ', 'O3':'出発港', 'P3':'目的港', 'B5':'QA-SOURCE', 'D5':'Imported machine', 'E5':'SRC-MODEL', 'F5':'Base', 'H5':1, 'I5':1000, 'J5':2000, 'K5':3000, 'M5':6.00001, 'N5':'40HQ*1', 'O5':'YOKOHAMA', 'P5':'PORT-B'})
    admin.upload('/api/imports/packing/preview', 'broken.xlsx', b'not Excel', expected=400)
    preview = admin.upload('/api/imports/packing/preview', 'packing.xlsx', packing)
    assert preview['rowCount'] == 1
    admin.upload('/api/imports/packing', 'packing.xlsx', packing, {'previewHash':preview['fileHash']}, expected=400)
    result = admin.upload('/api/imports/packing', 'packing.xlsx', packing, {'previewHash':preview['fileHash'], 'validationToken':preview['validationToken'], 'acknowledgeReview':'true'})
    assert result['rowCount'] == 1
    assert admin.upload('/api/imports/packing/preview', 'renamed.xlsx', packing)['duplicates']
    source = search(admin, contract='QA-SOURCE')['rows'][0]
    assert source['kind'] == 'source' and source['weight_kg'] is None
    assert source['volume_m3'] == '6.00001'
    assert admin.request('/api/business-exports/sources/'+str(source['record_id']))['rawCells']
    admin.request('/api/export-registrations', 'POST', dict(payload, contractNo='QA-SOURCE'), expected=409)
    assert sql('SELECT count(*) FROM t_export') == '0'
    print('PASS: real packing workbook preview, acknowledgement, save, duplicate detection, original-cell detail and immutable source separation')

    headers = ['契約番号','輸出許可番号','役務許可番号','商品名','型番','経済産業省輸出許可日','有効期限','貨物輸入後設置日','設置完了報告提出期限','貨物B/L日付','一年目','二年目','三年目','四年目','五年目','担当者','責任者','条件内容']
    def column(index):
        text = ''
        while index:
            index, mod = divmod(index-1, 26); text = chr(65+mod)+text
        return text
    cells = {column(i+3)+'4':label for i,label in enumerate(headers)}
    cells.update({'C5':'QA-DEADLINE','D5':'QA-PERMIT','F5':'Machine','G5':'MODEL','H5':'2026/01/05','I5':'2026/07/05','M5':'2027/01/31','M6':'確認完了日：2026/11/01','R5':'QA担当','S5':'QA責任','T5':'Original conditions'})
    deadline = workbook('期限管理表', cells)
    preview = admin.upload('/api/imports/deadlines/preview', 'deadline.xlsx', deadline)
    assert preview['recordCount'] == 1 and preview['errorCount'] == 0
    row = preview['rows'][0]; decisions = json.dumps({str(row['data']['sourceRow']):'ADD'})
    imported = admin.upload('/api/imports/deadlines', 'deadline.xlsx', deadline, {'previewToken':preview['previewToken'],'validationToken':preview['validationToken'],'decisions':decisions,'acknowledgeReview':'true'})
    assert imported['added'] == 1
    records = admin.request('/api/deadlines?contract=QA-DEADLINE')['rows']
    assert records[0]['manufacturer'] is None and records[0]['export_no'] is None
    years = json.loads(records[0]['years_json'])
    assert years[0]['due'] == '2027-01-31' and years[0]['completed'] == '2026-11-01'
    assert years[0]['manualStatus'] is None and years[1]['due'] is None
    detail = admin.request('/api/deadlines/'+str(records[0]['permit_id']))
    assert detail['record']['responsible_person'] == 'QA責任' and detail['attachments']
    admin.request('/api/export-registrations', 'POST', dict(payload, contractNo='QA-DEADLINE'), expected=409)
    print('PASS: real monitoring import, original annual dates, missing values, linked history/details and no inferred status')

    fields = (ROOT/'frontend/public/samples/export-import-template.csv').read_text(encoding='utf-8-sig').splitlines()[0].split(',')
    csv_row = dict(zip(fields,['QA-CSV-001','QA-CUSTOMER','QA company','QA-PRODUCT','Invoice machine','INV-MODEL','QA-INVOICE','2026-01-05','2026-01-07','Body','2400','1700','2100','4500','8.568','20DRY','1','DOCUMENTED']))
    stream = io.StringIO(); writer = csv.DictWriter(stream, fieldnames=fields); writer.writeheader(); writer.writerow(csv_row)
    assert admin.upload('/api/imports/csv','valid.csv',stream.getvalue().encode())['createdExports'] == 1
    admin.upload('/api/imports/csv','duplicate.csv',stream.getvalue().encode(),expected=409)
    sql("""UPDATE t_export SET contract_no='QA-INVOICE-CONTRACT' WHERE export_no='QA-CSV-001';
      UPDATE m_product SET manufacturer='Maker QA' WHERE product_code='QA-PRODUCT';
      INSERT INTO t_invoice_detail(export_id,invoice_id,line_no,export_item_id,item_name,model_no,quantity,unit_code,unit_price,line_amount)
      SELECT i.export_id,i.invoice_id,1,ei.export_item_id,'Invoice machine','INV-MODEL',2,'SET',123.45,246.90
      FROM t_invoice i JOIN t_export_item ei ON ei.export_id=i.export_id WHERE i.invoice_no='QA-INVOICE';""")
    invoice = search(admin,type='invoice',contract='QA-INVOICE-CONTRACT',manufacturer='Maker')['rows'][0]
    assert invoice['quantity'] == '2.000' and invoice['unit_price'] == '123.45' and invoice['line_amount'] == '246.90'
    assert invoice['manufacture_year'] is None and invoice['contract_total'] is None
    assert admin.request('/api/exports/'+str(invoice['export_id']))['invoices']
    admin.request('/api/export-registrations','POST',dict(payload,contractNo='QA-INVOICE-CONTRACT'),expected=409)
    print('PASS: legacy CSV validation/duplicate rollback; actual invoice details/amounts and original export detail remain accessible')

    sql("CREATE EXTENSION IF NOT EXISTS pgcrypto; INSERT INTO m_user(user_id,user_name,password_hash,role_code) VALUES ('qa_viewer','QA viewer',crypt('test-viewer-password',gen_salt('bf',12)),'USER');")
    viewer = Client(); viewer.login('qa_viewer','test-viewer-password')
    assert search(viewer)['total'] > 0
    viewer.request('/api/export-registrations','POST',dict(payload,contractNo='QA-NOT-ALLOWED'),expected=403)
    viewer.request('/api/export-registrations/'+str(created['id']),'PUT',dict(payload,version=2),expected=403)
    assert viewer.request('/api/export-registrations/'+str(created['id']))['version'] == 2
    notifications = admin.request('/api/notifications')
    assert notifications['rows']
    admin.request('/api/auth/logout','POST')
    admin.request('/api/auth/me',expected=401)
    print('PASS: read-only user boundaries, operation notifications and logout/session invalidation')
    print('ALL REAL API CHECKS PASSED (isolated trade_feature_test database only)')


if __name__ == '__main__':
    main()
