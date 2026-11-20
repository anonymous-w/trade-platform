import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page){
 const state={fail:false,removed:false,writes:[] as any[],queries:[] as URL[]}
 await page.route('**/api/**',route=>{
  const url=new URL(route.request().url()),path=url.pathname;if(!path.startsWith('/api/'))return route.continue()
  if(path==='/api/auth/me')return route.fulfill({json:{username:'admin',roles:['ROLE_ADMIN']}})
  if(path==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(path==='/api/business-records/deleted'){
   state.queries.push(url);const second=url.searchParams.get('page')==='1'
   return route.fulfill({json:{rows:state.removed?[]:second?[{kind:'deadline',id:1,version:3,contract_no:'C-MON',equipment_name:'Monitor'}]:[{kind:'source',id:1,version:2,contract_no:'C-PACK',equipment_name:'Machine'},{kind:'invoice-source',id:1,version:4,contract_no:'C-INV',equipment_name:'Goods'}],total:state.removed?0:21}})
  }
  if(path==='/api/business-records/purge'){state.writes.push(route.request().postDataJSON());if(state.fail)return route.fulfill({status:409,json:{error:'変更された明細があります。再検索してください'}});state.removed=true;return route.fulfill({json:{deletedCount:2}})}
  if(path==='/api/business-records/purge-history')return route.fulfill({json:{rows:state.removed?[{kind:'source',record_id:1,contract_no:'C-PACK',changed_by:'admin',changed_at:'2026-11-16T12:00:00Z',file_name:'original.xlsx',source_row:2}]:[],total:state.removed?1:0}})
  if(path==='/api/business-records/source/1/history')return route.fulfill({json:[{action:'PURGE',changed_by:'admin',changed_at:'2026-11-16T12:00:00Z',record_version:3},{action:'DELETE',changed_by:'admin',record_version:2}]})
  return route.fulfill({json:{rows:[],total:0}})
 });return state
}
async function finalDialog(page:Page){await page.getByRole('button',{name:'選択したデータを完全削除',exact:true}).click();await page.getByRole('dialog',{name:'選択データの確認'}).getByRole('button',{name:'次へ',exact:true}).click();return page.getByRole('dialog',{name:'完全削除の最終確認'})}
test('checkboxes distinguish equal IDs across kinds; select-all is current page and clears on navigation',async({page})=>{
 const state=await setup(page);await page.goto('/exports/deleted?scope=exports');const table=page.locator('.deleted-records .el-table'),checks=table.locator('.el-checkbox')
 await expect(page.getByRole('button',{name:'選択したデータを完全削除',exact:true})).toBeDisabled()
 await checks.nth(1).click();await expect(page.locator('.deleted-summary')).toContainText('選択中 1 件');await checks.first().click();await expect(page.locator('.deleted-summary')).toContainText('選択中 2 件')
 await page.locator('.deleted-footer .el-pager').getByText('2',{exact:true}).click();await expect(page.locator('.deleted-summary')).not.toContainText('選択中');await checks.first().click();await expect(page.locator('.deleted-summary')).toContainText('選択中 1 件');expect(state.writes).toHaveLength(0)
})

test('row selection toggles once, highlights fixed cells and excludes controls and text selection',async({page})=>{
 const state=await setup(page)
 await page.route('**/api/business-records/source/1',r=>r.fulfill({json:{version:2,fields:{contractNo:'C-PACK',equipmentName:'Machine'}}}))
 await page.goto('/admin/deleted');const rows=page.locator('.deleted-records tbody tr'),summary=page.locator('.deleted-summary'),first=rows.first(),checkbox=first.getByRole('checkbox')
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});const cell=first.locator('td').nth(1)
  await cell.click({position:{x:12,y:12}});await expect(checkbox).toBeChecked();await expect(summary).toContainText('選択中 1 件');await expect(first).toHaveClass(/deleted-selected-row/)
  await expect.poll(()=>first.locator('td').last().evaluate(el=>getComputedStyle(el).backgroundColor)).toMatch(/rgb\((225, 236, 252|234, 242, 253)\)/)
  await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked();await expect(summary).not.toContainText('選択中')
  await first.locator('.el-checkbox').click();await expect(checkbox).toBeChecked();await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked()
 }
 await page.setViewportSize({width:1440,height:1000});const text=first.locator('td').nth(2).locator('.cell')
 await text.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const selected=window.getSelection()!;selected.removeAllRanges();selected.addRange(range)})
 await text.dispatchEvent('click',{button:0,detail:1});await expect(checkbox).not.toBeChecked();await page.evaluate(()=>window.getSelection()?.removeAllRanges())
 const box=(await text.boundingBox())!;await page.mouse.move(box.x+8,box.y+10);await page.mouse.down();await page.mouse.move(box.x+52,box.y+10,{steps:5});await page.mouse.up();await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString().length||0)).toBeGreaterThan(0);await expect(checkbox).not.toBeChecked();await page.evaluate(()=>window.getSelection()?.removeAllRanges())
 await text.dblclick({position:{x:12,y:10}});await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString().length||0)).toBeGreaterThan(0);await expect(checkbox).not.toBeChecked();await page.evaluate(()=>window.getSelection()?.removeAllRanges())
 await first.locator('td').nth(1).click();await expect(checkbox).toBeChecked()
 await first.getByRole('button',{name:'復元',exact:true}).click();await expect(page.getByRole('dialog',{name:'復元の確認'})).toBeVisible();await expect(checkbox).toBeChecked();await expect(summary).toContainText('選択中 1 件');await page.getByRole('dialog',{name:'復元の確認'}).getByRole('button',{name:'キャンセル',exact:true}).click()
 await page.getByRole('button',{name:'選択したデータを完全削除',exact:true}).click();await rows.nth(1).locator('td').nth(1).dispatchEvent('click',{button:0,detail:1});await expect(summary).toContainText('選択中 1 件');await page.getByRole('dialog',{name:'選択データの確認'}).getByRole('button',{name:'キャンセル',exact:true}).click()
 await first.locator('td').nth(1).click();await expect(checkbox).not.toBeChecked();await first.getByRole('button',{name:'詳細',exact:true}).click();await expect(page).toHaveURL(/\/exports\/results\/source\/1\?returnTo=/);expect(state.writes).toHaveLength(0)
})

test('filtered total and selected count agree; no redundant selection buttons or stale results',async({page})=>{
 await setup(page)
 await page.route('**/api/business-records/deleted?*',async route=>{
  const q=new URL(route.request().url()).searchParams.get('keyword')||''
  if(q==='slow')await new Promise(resolve=>setTimeout(resolve,300))
  const count=q==='q'?2:q==='none'?0:4
  return route.fulfill({json:{rows:Array.from({length:count},(_,i)=>({kind:'source',id:i+1,version:1,contract_no:q+i,equipment_name:'Machine'})),total:count}})
 })
 await page.goto('/admin/deleted');await expect(page.locator('.deleted-summary')).toHaveText('検索結果 4 件')
 const input=page.getByLabel('削除済みデータの検索',{exact:true}),search=page.getByRole('button',{name:'検索',exact:true}),checks=page.locator('.deleted-records .el-checkbox'),summary=page.locator('.deleted-summary')
 await input.fill('q');await search.click();await expect(summary).toHaveText('検索結果 2 件');await checks.first().click();await expect(summary).toHaveText('検索結果 2 件 · 選択中 2 件');await expect(page.locator('.deleted-footer .el-pagination__total')).toContainText('2')
 await expect(page.getByRole('button',{name:/検索結果をすべて選択/})).toHaveCount(0)
 await expect(page.getByRole('button',{name:'選択解除',exact:true})).toBeVisible()
 await checks.first().click();await expect(summary).toHaveText('検索結果 2 件');await checks.nth(1).click();await expect(summary).toHaveText('検索結果 2 件 · 選択中 1 件')
 await input.fill('slow');await search.click();await expect(page).toHaveURL(/keyword=slow/);await input.fill('q');await page.locator('.deleted-search .el-select').click();await page.getByRole('option',{name:'パッキングリスト',exact:true}).click();await expect(summary).toHaveText('検索結果 2 件');await page.waitForTimeout(350);await expect(summary).toHaveText('検索結果 2 件');await expect(page.getByRole('button',{name:'選択したデータを完全削除',exact:true})).toBeDisabled()
 await input.fill('none');await search.click();await expect(summary).toHaveText('検索結果 0 件');await expect(page.locator('.deleted-records tbody tr')).toHaveCount(0)
})
test('clear selection removes checks and highlights without changing data or search',async({page})=>{
 const state=await setup(page);await page.goto('/admin/deleted');const clear=page.getByRole('button',{name:'選択解除',exact:true}),table=page.locator('.deleted-records .el-table'),checks=table.getByRole('checkbox'),summary=page.locator('.deleted-summary'),purge=page.getByRole('button',{name:'選択したデータを完全削除',exact:true})
 await expect(clear).toHaveCount(0)
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});await table.locator('tbody tr').first().locator('td').nth(1).click({position:{x:12,y:12}});await expect(clear).toBeVisible();await clear.click();await expect(clear).toHaveCount(0);await expect(purge).toBeDisabled();await expect(table.locator('.deleted-selected-row')).toHaveCount(0)
  await table.locator('thead .el-checkbox').click();await expect(summary).toContainText('選択中 2 件');await clear.focus();await page.keyboard.press('Enter');await expect(summary).toHaveText('検索結果 21 件');await expect(clear).toHaveCount(0);await expect.poll(()=>checks.evaluateAll(inputs=>inputs.filter(input=>(input as HTMLInputElement).checked).length)).toBe(0);await expect(table.locator('tbody tr')).toHaveCount(2)
 }
 await table.locator('thead .el-checkbox').click();await purge.click();await expect(clear).toBeDisabled();await page.getByRole('dialog',{name:'選択データの確認'}).getByRole('button',{name:'キャンセル',exact:true}).click();await clear.click();expect(state.writes).toHaveLength(0)
})

test('both confirmation steps can be cancelled without requiring typed text',async({page})=>{
 const state=await setup(page);await page.goto('/exports/deleted');await page.locator('.deleted-records .el-table').locator('.el-checkbox').first().click()
 await page.getByRole('button',{name:'選択したデータを完全削除',exact:true}).click();let first=page.getByRole('dialog',{name:'選択データの確認'});await expect(first).toContainText('選択した 2 件');await expect(first).not.toContainText('C-PACK');await expect(first).not.toContainText('C-INV');await first.getByRole('button',{name:'キャンセル',exact:true}).click()
 let final=await finalDialog(page);await expect(final.getByRole('textbox')).toHaveCount(0);expect(state.writes).toHaveLength(0);await final.getByRole('button',{name:'キャンセル',exact:true}).click()
 await expect(page.locator('.deleted-summary')).toContainText('選択中 2 件');expect(state.writes).toHaveLength(0)
})
test('failed purge preserves selection; success removes selected rows and retains readable operation history',async({page})=>{
 const state=await setup(page);state.fail=true;await page.goto('/exports/deleted');await page.locator('.deleted-records .el-table').locator('.el-checkbox').first().click()
 let final=await finalDialog(page);await final.getByRole('button',{name:'完全削除する',exact:true}).click();await expect(page.locator('.deleted-error')).toContainText('再検索');await expect(page.locator('.deleted-summary')).toContainText('選択中 2 件')
 expect(state.writes[0]).toEqual({records:[{kind:'source',id:1,version:2},{kind:'invoice-source',id:1,version:4}],confirmation:'完全削除'})
 state.fail=false;final=await finalDialog(page);await final.getByRole('button',{name:'完全削除する',exact:true}).click();await expect(page.locator('.deleted-records .el-table__empty-text')).toContainText('この区分')
 await page.getByText('完全削除の履歴',{exact:true}).click();await expect(page.locator('.purge-history')).toContainText('C-PACK');await expect(page.locator('.purge-history')).not.toContainText('xlsx');await page.locator('.purge-history').getByRole('button',{name:'履歴',exact:true}).click();await expect(page.getByRole('dialog',{name:'操作履歴 · C-PACK'})).toContainText('完全削除')
 await expect(page.getByRole('dialog',{name:'操作履歴 · C-PACK'})).not.toContainText('before_values')
})
