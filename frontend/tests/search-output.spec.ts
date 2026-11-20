import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
async function setup(page:Page){
  // These tests cover the table layout; phones default to cards, so choose the table as a viewer would.
  await page.addInitScript(()=>{try{localStorage.setItem('trade.listView.exports','table');localStorage.setItem('trade.listView.monitor','table')}catch{}})
 const requests:{url:URL;export:boolean}[]=[]
 const make=(index:number)=>({kind:'source',record_id:index,permit_id:index,export_id:index,export_no:'SCN'+String(index).padStart(3,'0'),order_id:index,export_container_id:index,sourceId:index,sourceRow:index,contract_no:'SCN'+String(index).padStart(3,'0'),equipment_name:index===1?'=DANGER\n"quoted"':'設備'+index,product_name:'監視'+index,model_no:'MODEL',quantity:'1',volume_m3:'6.2054999999999998',unit_price:'9007199254740993.123456789012345678',years_json:'[{"year":1,"text":"予定未定"}]',equipment:'設備'+index,order_no:'SCN'+String(index).padStart(3,'0'),warnings:[]})
 await page.route('**/api/**',route=>{
  const url=new URL(route.request().url());if(!url.pathname.startsWith('/api/'))return route.continue()
  if(url.pathname==='/api/auth/me')return route.fulfill({json:{username:'viewer',roles:['ROLE_USER']}})
  if(url.pathname==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(url.pathname.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],total:0,unreadCount:0}})
  if(['/api/business-exports','/api/deadlines','/api/exports','/api/sales','/api/containers','/api/packing-sources'].includes(url.pathname)){
   requests.push({url,export:route.request().headers()['x-export-values']==='text'});const p=Number(url.searchParams.get('page')||0);const rows=Array.from({length:p<2?20:1},(_,i)=>make(p*20+i+1));return route.fulfill({json:{rows,total:41}})
  }
  return route.fulfill({json:{rows:[],total:0}})
 });return requests
}
test('selected export persists across pages and fetches fresh matching records with exact numeric strings',async({page})=>{
 const requests=await setup(page);await page.goto('/exports?type=packing');const table=page.locator('.packing-results')
 await table.locator('tbody tr').first().locator('td').nth(2).click();await expect(page.locator('.output-selection')).toContainText('1 件選択')
 await page.locator('.el-pager').getByText('2',{exact:true}).click();await table.locator('tbody tr').first().locator('td').nth(2).click();await expect(page.locator('.output-selection')).toContainText('2 件選択')
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'CSV出力',exact:true}).click();const file=await download;const text=await readFile((await file.path())!,'utf8')
 expect(text).toContain('SCN001');expect(text).toContain('SCN021');expect(text).not.toContain('SCN002');expect(text).toContain('6.2054999999999998');expect(text).toContain("'=DANGER");expect(text).toContain('""quoted""');expect(file.suggestedFilename()).toBe('パッキングリスト.csv')
 expect(requests.filter(r=>r.export)).toHaveLength(3)
 await page.getByLabel('契約番号',{exact:true}).fill('SCN');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(page.locator('.output-selection')).toContainText('0 件選択')
})
for(const path of ['/exports','/exports?type=invoice','/monitor'])test('query rows toggle and all-result exclusions stay synchronized: '+path,async({page})=>{
 await setup(page);await page.goto(path)
 if(path.startsWith('/sales'))await page.getByRole('tab',{name:'既存受注・販売',exact:true}).click()
 if(path.startsWith('/containers')){const tab=page.getByRole('tab',{name:'登録済みコンテナ',exact:false});if(await tab.count())await tab.click()}
 const table=page.locator('.search-output .el-table').first(),row=table.locator('tbody tr').first(),checkbox=row.getByRole('checkbox'),count=page.locator('.output-selection')
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});const cell=row.locator('td').nth(1)
  await cell.click({position:{x:12,y:12}});await expect(checkbox).toBeChecked();await expect(row).toHaveClass(/output-selected-row/);await expect.poll(()=>row.locator('td').last().evaluate(el=>getComputedStyle(el).backgroundColor)).toMatch(/rgb\((225, 236, 252|234, 242, 253)\)/);await expect(count).toContainText('1 件選択')
  await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked();await expect(count).toContainText('0 件選択')
  await row.locator('.el-checkbox').click();await expect(checkbox).toBeChecked();await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked()
 }
 await page.setViewportSize({width:1440,height:1000});await page.getByRole('button',{name:'検索結果をすべて選択（41 件）',exact:true}).click();await expect(count).toContainText('41 件選択')
 await row.locator('td').nth(1).click();await expect(count).toContainText('40 件選択');await expect(checkbox).not.toBeChecked();await row.locator('td').nth(1).click();await expect(count).toContainText('41 件選択')
 await table.locator('thead .el-checkbox').click();await expect(count).toContainText('21 件選択');await expect(checkbox).not.toBeChecked();await page.getByRole('button',{name:'選択解除',exact:true}).click();await expect(count).toContainText('0 件選択')
})

test('query text selection and detail buttons do not change the checked dataset',async({page})=>{
 await setup(page);await page.route('**/api/business-exports/details/source/1',r=>r.fulfill({json:{kind:'source',view:'packing',record:{record_id:1,contract_no:'SCN001',equipment_name:'Machine'},sections:[]}}));await page.goto('/exports?type=packing')
 const row=page.locator('.packing-results tbody tr').first(),text=row.locator('td').nth(2).locator('.cell'),checkbox=row.getByRole('checkbox')
 await text.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection()!;s.removeAllRanges();s.addRange(r)})
 await text.dispatchEvent('click',{button:0,detail:1});await expect(checkbox).not.toBeChecked();await page.evaluate(()=>window.getSelection()?.removeAllRanges())
 await text.dblclick({position:{x:12,y:10}});await expect(checkbox).not.toBeChecked();await page.evaluate(()=>window.getSelection()?.removeAllRanges())
 await row.locator('td').nth(1).click();await expect(checkbox).toBeChecked();await row.getByRole('button',{name:'詳細',exact:true}).click();await expect(page).toHaveURL(/\/exports\/results\/source\/1$/);await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();await expect(checkbox).toBeChecked();await expect(page.locator('.output-selection')).toContainText('1 件選択')
})
for(const path of ['/exports','/exports?type=invoice','/monitor'])test('all matching pages export rather than the current page: '+path,async({page})=>{
 const requests=await setup(page);await page.goto(path)
 if(path.startsWith('/sales'))await page.getByRole('tab',{name:'既存受注・販売',exact:true}).click()
 if(path.startsWith('/containers')){const tab=page.getByRole('tab',{name:'登録済みコンテナ',exact:false});if(await tab.count())await tab.click()}
 await page.getByRole('button',{name:'検索結果をすべて選択（41 件）',exact:true}).click();await expect(page.locator('.output-selection')).toContainText('41 件選択')
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'CSV出力',exact:true}).click();const text=await readFile((await (await download).path())!,'utf8');expect(text).toContain('SCN041');expect(requests.filter(r=>r.export)).toHaveLength(3)
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:950});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
})
test('print contains the selected dataset in a clean full-width document and escapes untrusted text',async({page})=>{
 await setup(page);await page.addInitScript(()=>{window.open=()=>{const iframe=document.createElement('iframe');iframe.style.display='none';document.body.append(iframe);const target=iframe.contentWindow!;(window as any).outputWindow=target;target.print=()=>{(window as any).printed=true};target.focus=()=>{};return target}})
 await page.goto('/exports?type=packing');await page.locator('.packing-results tbody .el-checkbox').first().click();await page.getByRole('button',{name:'一覧印刷',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).printed)).toBe(true)
 const printed=await page.evaluate(()=>{const doc=(window as any).outputWindow.document as Document;return {title:doc.querySelector('h1')?.textContent,rows:doc.querySelectorAll('tbody tr').length,text:doc.body.textContent,images:doc.images.length,style:doc.querySelector('style')?.textContent}})
 expect(printed.title).toBe('パッキングリスト');expect(printed.rows).toBe(1);expect(printed.text).toContain('=DANGER');expect(printed.images).toBe(0);expect(printed.style).toContain('table-header-group')
})
test('failed collection never downloads a partial file and retains the selection for retry',async({page})=>{
 await setup(page);await page.goto('/exports?type=packing');await page.getByRole('button',{name:'検索結果をすべて選択（41 件）',exact:true}).click();let downloads=0;page.on('download',()=>downloads++)
 await page.route('**/api/business-exports?**',route=>{if(route.request().headers()['x-export-values']==='text')return route.fulfill({status:503,json:{error:'再試行してください'}});return route.fallback()})
 await page.getByRole('button',{name:'CSV出力',exact:true}).click();await expect(page.locator('.el-message')).toContainText('再試行');expect(downloads).toBe(0);await expect(page.locator('.output-selection')).toContainText('41 件選択')
})
