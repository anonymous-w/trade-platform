"""Read-only OOXML inventory. Never evaluates formulas or loads external relationships."""
from pathlib import Path
import hashlib,json,posixpath,zipfile
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[2]
FOLDER=ROOT/'backups/three-workbook-import-20261116'
NS={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
profiles=[]
for path in (FOLDER/'workbooks').glob('*.xlsx'):
    with zipfile.ZipFile(path) as archive:
        strings=[]
        if 'xl/sharedStrings.xml' in archive.namelist():
            strings=[''.join(si.itertext()) for si in []]
            strings=[''.join(t.text or '' for t in si.findall('.//s:t',NS)) for si in ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('s:si',NS)]
        rels={r.attrib['Id']:posixpath.normpath(posixpath.join('xl',r.attrib['Target'].lstrip('/'))) if not r.attrib['Target'].startswith('/') else r.attrib['Target'].lstrip('/') for r in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))}
        workbook=ET.fromstring(archive.read('xl/workbook.xml'))
        profile={'file':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'sheets':[]}
        for sheet in workbook.findall('s:sheets/s:sheet',NS):
            rid=sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'];xml=ET.fromstring(archive.read(rels[rid]));rows=[];formulas=[];cells={}
            for row in xml.findall('s:sheetData/s:row',NS):
                data={}
                for cell in row.findall('s:c',NS):
                    value=cell.find('s:v',NS);raw=value.text if value is not None else None;kind=cell.attrib.get('t','n');formula=cell.find('s:f',NS)
                    text=strings[int(raw)] if kind=='s' and raw is not None else ''.join(t.text or '' for t in cell.findall('.//s:t',NS)) if kind=='inlineStr' else raw
                    address=cell.attrib['r'];entry={'value':text,'type':kind,'style':cell.attrib.get('s')}
                    if formula is not None:
                        entry['formula']=formula.text or '';entry['cached']=raw;formulas.append({'cell':address,**entry})
                    if text is not None or formula is not None:data[address]=entry;cells[address]=entry
                if data:rows.append({'row':int(row.attrib['r']),'cells':data})
            merges=[m.attrib['ref'] for m in xml.findall('s:mergeCells/s:mergeCell',NS)]
            info={'name':sheet.attrib['name'],'dimension':xml.find('s:dimension',NS).attrib if xml.find('s:dimension',NS) is not None else {},'nonemptyRows':len(rows),'firstRows':rows[:12],'lastRows':rows[-3:],'mergeCount':len(merges),'merges':merges,'formulaCount':len(formulas),'missingFormulaCacheCount':sum(x['cached'] is None for x in formulas),'formulaSamples':formulas[:8],'errorCells':[{'cell':a,**c} for a,c in cells.items() if c['type']=='e']}
            profile['sheets'].append(info)
            print(path.name,'sheet=',info['name'],'rows=',len(rows),'merges=',len(merges),'formulas=',len(formulas),'missingCache=',info['missingFormulaCacheCount'])
            for row in rows[:7]:print(' row',row['row'],{a:e.get('value') for a,e in row['cells'].items()})
            print(' merge samples:',merges[:12]);print(' formula samples:',formulas[:2])
        profiles.append(profile)
(FOLDER/'workbook-inventory.json').write_text(json.dumps(profiles,ensure_ascii=False,indent=2),encoding='utf-8')
