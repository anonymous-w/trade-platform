"""Clients hard-bound to the disposable workbook DB; no production URL or credentials."""
from pathlib import Path
import http.cookiejar,json,subprocess,urllib.request,urllib.error,uuid

ROOT=Path(__file__).resolve().parents[2]
ENV=dict(line.split('=',1) for line in (ROOT/'tests/integration/.env.workbooks').read_text().splitlines() if '=' in line)
BASE='http://127.0.0.1:8199'

def sql(statement):
    # Container and database are intentionally fixed; no caller-supplied connection target.
    command=['docker','exec','-i','trade-workbook-qa-db-1','psql','-U','trade_user','-d','trade_workbook_test','-At','-v','ON_ERROR_STOP=1']
    result=subprocess.run(command,input=statement,text=True,encoding='utf-8',capture_output=True,check=True)
    return result.stdout.strip()

class Client:
    def __init__(self):
        self.jar=http.cookiejar.CookieJar();self.opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
    def request(self,path,method='GET',data=None,content_type=None,expected=200,csrf=True):
        assert path.startswith('/api/')
        headers={}
        if method not in ('GET','HEAD') and csrf:headers['X-XSRF-TOKEN']=self.request('/api/auth/csrf')['token']
        if isinstance(data,dict):data=json.dumps(data).encode();content_type='application/json'
        if content_type:headers['Content-Type']=content_type
        try:response=self.opener.open(urllib.request.Request(BASE+path,data=data,headers=headers,method=method),timeout=60)
        except urllib.error.HTTPError as e:response=e
        raw=response.read()
        try:body=json.loads(raw)
        except (UnicodeDecodeError,json.JSONDecodeError):body=raw
        assert response.code==expected,(path,response.code,body if len(str(body))<1200 else str(body)[:1200])
        return body
    def login(self,user='qa_admin',password=None):
        import urllib.parse
        self.request('/api/auth/login','POST',urllib.parse.urlencode({'username':user,'password':password or ENV['WORKBOOK_ADMIN_PASSWORD']}).encode(),'application/x-www-form-urlencoded')
        assert self.request('/api/auth/me')['username']==user
    def upload(self,path,name,content,fields=None,expected=200):
        boundary=uuid.uuid4().hex;parts=[]
        for key,value in (fields or {}).items():parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
        parts.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode(),content,f'\r\n--{boundary}--\r\n'.encode()])
        return self.request(path,'POST',b''.join(parts),'multipart/form-data; boundary='+boundary,expected=expected)

def assert_isolated():
    assert sql('SELECT current_database()')=='trade_workbook_test'
    assert sql('SELECT max(version::int) FROM flyway_schema_history WHERE success')=='13'

def business_counts():
    names=sql("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('m_user','t_notification','flyway_schema_history','t_user_management_audit') ORDER BY tablename").splitlines()
    return {name:int(sql('SELECT count(*) FROM '+name)) for name in names}
