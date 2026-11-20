#!/usr/bin/env python3
"""Create private cloud settings once; never print credentials or modify existing files."""
import argparse
import os
from pathlib import Path
import re
import secrets

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('domain', help='Public DNS hostname, without https:// or path')
a = p.parse_args()
labels = a.domain.split('.')
if len(labels) < 2 or len(a.domain) > 253 or any(not re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?', label) for label in labels) or labels[-1].isdigit():
    p.error('Provide a valid public DNS hostname')
root = Path(__file__).resolve().parent.parent
path = root / '.env.cloud'
text = ('SITE_DOMAIN=' + a.domain.lower() + '\nADMIN_USER=review_admin\n'
        'ADMIN_PASSWORD=' + secrets.token_hex(24) + '\n'
        'DB_PASSWORD=' + secrets.token_hex(24) + '\nDEMO_DATA_ENABLED=false\n')
try:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    p.error(str(path) + ' already exists; settings were not changed')
with os.fdopen(fd, 'w') as f:
    f.write(text)
print('Created private settings:', path)
print('Credentials are not printed. Inspect locally and share only the application login with reviewers.')
