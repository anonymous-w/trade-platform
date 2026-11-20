"""Existing-PDF access/download checks; disposable QA fixtures, no production uploads."""
import subprocess
import urllib.request
import uuid
from business_api import Client, sql


def pdf_fixture():
    bodies=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Count 1 /Kids [3 0 R] >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',b'<< /Length 0 >>\nstream\n\nendstream']
    content=bytearray(b'%PDF-1.4\n');offsets=[0]
    for i,body in enumerate(bodies,1):
        offsets.append(len(content));content.extend(f'{i} 0 obj\n'.encode()+body+b'\nendobj\n')
    xref=len(content);content.extend(f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode())
    for offset in offsets[1:]:content.extend(f'{offset:010d} 00000 n \n'.encode())
    content.extend(f'trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    return bytes(content)


def main():
    assert sql('SELECT current_database()')=='trade_feature_test'
    admin=Client();admin.login()
    export_id=int(sql("SELECT export_id FROM t_export WHERE export_no='QA-CSV-001'"))
    key=str(uuid.uuid4())+'.pdf';content=pdf_fixture()
    subprocess.run(['docker','exec','-i','trade-business-qa-backend-1','sh','-c','cat > /data/documents/'+key],input=content,check=True)
    doc_id=int(sql(f"INSERT INTO t_document(export_id,document_type,file_name,storage_key,mime_type,file_size_bytes,created_by) VALUES({export_id},'OTHER','QA-original.pdf','{key}','application/pdf',{len(content)},'qa_admin') RETURNING document_id").splitlines()[0])
    anonymous=Client();anonymous.request(f'/api/documents/{doc_id}/content',expected=401)
    viewer=Client();viewer.login('qa_viewer','test-viewer-password')
    for client in [admin,viewer]:
        for action,disposition in [('content','inline'),('download','attachment')]:
            response=client.opener.open(urllib.request.Request(f'http://127.0.0.1:8099/api/documents/{doc_id}/{action}'))
            assert response.read()==content
            assert response.headers.get_content_type()=='application/pdf'
            assert disposition in response.headers['Content-Disposition']
            assert response.headers['X-Content-Type-Options']=='nosniff'
            assert response.headers['Cache-Control']=='private, no-store'
    missing_key=str(uuid.uuid4())+'.pdf'
    missing_id=int(sql(f"INSERT INTO t_document(export_id,document_type,file_name,storage_key) VALUES({export_id},'OTHER','missing.pdf','{missing_key}') RETURNING document_id").splitlines()[0])
    bad_id=int(sql(f"INSERT INTO t_document(export_id,document_type,file_name,storage_key) VALUES({export_id},'OTHER','invalid.pdf','../invalid') RETURNING document_id").splitlines()[0])
    admin.request(f'/api/documents/{missing_id}/content',expected=404)
    admin.request(f'/api/documents/{bad_id}/content',expected=404)
    admin.upload(f'/api/documents?exportId={export_id}&type=OTHER','new.pdf',content,expected=410)
    viewer.upload(f'/api/documents?exportId={export_id}&type=OTHER','new.pdf',content,expected=403)
    print('PASS: existing PDF content/download bytes, filenames/cache/MIME headers, authenticated reader access, missing/invalid storage keys, and existing upload-disabled policy')


if __name__=='__main__':main()
