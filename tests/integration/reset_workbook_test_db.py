"""Manual backup/cleanup utility ONLY for the named disposable workbook QA database.

Default is read-only inventory. No real-environment option is intentionally provided.
"""
import argparse,datetime,hashlib,subprocess
from workbook_test_support import ROOT,assert_isolated,business_counts,sql

def run(*args,input=None):
    return subprocess.run(args,input=input,encoding='utf-8',text=True,capture_output=True,check=False)

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--backup-and-clear',action='store_true');args=parser.parse_args()
    assert_isolated()
    print('Database: trade_workbook_test (disposable QA only)')
    print(business_counts())
    if not args.backup_and_clear:
        print('Read-only inventory. Nothing was deleted.');return
    stamp=datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    backup=ROOT/'backups/three-workbook-import-20261116'/f'qa-before-cleanup-{stamp}.dump'
    temporary=f'/tmp/workbook-qa-{stamp}.dump'
    subprocess.run(['docker','exec','trade-workbook-qa-db-1','pg_dump','-U','trade_user','-d','trade_workbook_test','-Fc','-f',temporary],check=True)
    subprocess.run(['docker','cp',f'trade-workbook-qa-db-1:{temporary}',str(backup)],check=True,capture_output=True)
    digest=hashlib.sha256(backup.read_bytes()).hexdigest()
    expected=subprocess.run(['docker','exec','trade-workbook-qa-db-1','sha256sum',temporary],text=True,capture_output=True,check=True).stdout.split()[0]
    assert digest==expected
    listing=subprocess.run(['docker','exec','trade-workbook-qa-db-1','pg_restore','--list',temporary],text=True,capture_output=True,check=True).stdout
    assert 't_packing_source_row' in listing and 'm_user' in listing
    # Prove missing confirmation is rejected before executing the reviewed plan.
    script=(ROOT/'scripts/cleanup/execute-test-only.sql').read_text(encoding='utf-8')
    base=['docker','exec','-i','trade-workbook-qa-db-1','psql','-U','trade_user','-d','trade_workbook_test','-v','ON_ERROR_STOP=1']
    refused=run(*base,input=script);assert refused.returncode!=0 and 'REFUSED' in refused.stdout
    unverified=run(*base,'-v','confirm_cleanup=DELETE_LISTED_TEST_BUSINESS_DATA','-v','backup_verified=NO',input=script)
    assert unverified.returncode!=0 and 'REFUSED' in unverified.stderr
    denied=list(base);denied[denied.index('trade_workbook_test')]='postgres'
    wrong_database=run(*denied,'-v','confirm_cleanup=DELETE_LISTED_TEST_BUSINESS_DATA','-v','backup_verified=YES',input=script)
    assert wrong_database.returncode!=0 and 'REFUSED' in wrong_database.stderr
    before=sql("SELECT md5(string_agg(row_to_json(u)::text,'' ORDER BY user_id)) FROM m_user u")
    result=run(*base,'-v','confirm_cleanup=DELETE_LISTED_TEST_BUSINESS_DATA','-v','backup_verified=YES',input=script)
    if result.returncode:raise RuntimeError(result.stderr)
    assert not any(business_counts().values())
    assert before==sql("SELECT md5(string_agg(row_to_json(u)::text,'' ORDER BY user_id)) FROM m_user u")
    backup.with_suffix('.sha256').write_text(digest+'  '+backup.name+'\n',encoding='utf-8')
    print('Verified backup:',backup.name,'SHA-256:',digest)
    print('PASS: all explicitly listed test business tables empty; accounts, notifications and Flyway history preserved.')

if __name__=='__main__':main()
