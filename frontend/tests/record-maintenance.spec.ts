import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page,admin=true){
  const state={deleted:false,failSave:false,fields:{contractNo:'C-EDIT',equipmentName:'Machine',volumeM3:'6.2054999999999998'},version:1,writes:[] as any[],errors:[] as string[]}
  page.on('pageerror',e=>state.errors.push(e.message))
  await page.route('**/api/**',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;if(!path.startsWith('/api/'))return route.continue()
    if(path==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
    if(path==='/api/auth/me')return route.fulfill({json:{username:'test-admin',roles:[admin?'ROLE_ADMIN':'ROLE_USER']}})
    if(path.startsWith('/api/notifications'))return route.fulfill({json:{unreadCount:0,rows:[]}})
    if(path==='/api/business-exports')return route.fulfill({json:{rows:[{kind:'source',record_id:23,contract_no:state.fields.contractNo,equipment_name:state.fields.equipmentName,sequence_no:'97',record_version:state.version}],total:41}})
    if(path==='/api/business-exports/details/source/23')return route.fulfill({json:{kind:'source',view:'packing',record:{kind:'source',record_id:23,contract_no:state.fields.contractNo,equipment_name:state.fields.equipmentName,record_version:state.version,deleted_at:state.deleted?'2026-11-16':null},sections:[]}})
    if(path==='/api/business-records/source/23'){
      if(req.method()==='PUT'){
        const body=req.postDataJSON();state.writes.push(body)
        if(state.failSave)return route.fulfill({status:409,json:{error:'他の操作で変更されています'}})
        Object.assign(state.fields,body.fields);state.version++
      }
      if(req.method()==='DELETE'){state.writes.push({operation:'DELETE',...req.postDataJSON()});state.deleted=true;state.version++}
      return route.fulfill({json:{kind:'source',id:23,version:state.version,deleted:state.deleted,fields:state.fields,fileName:'source.xlsx',sourceRow:5,schema:[{key:'contractNo',label:'契約番号',required:true,maxLength:200},{key:'equipmentName',label:'設備名称',required:true,maxLength:4000},{key:'volumeM3',label:'体積（m³）',numeric:true,allowZero:true,maxLength:64}]}})
    }
    if(path==='/api/business-records/source/23/restore'){state.writes.push({operation:'RESTORE',...req.postDataJSON()});state.deleted=false;state.version++;return route.fulfill({json:{version:state.version,deleted:false}})}
    if(path==='/api/business-records/deleted')return route.fulfill({json:{rows:state.deleted?[{kind:'source',id:23,contract_no:'C-EDIT',equipment_name:'Machine',version:state.version}]:[],total:state.deleted?1:0}})
    if(path.endsWith('/history'))return route.fulfill({json:[]})
    return route.fulfill({json:{rows:[],total:0}})
  });return state
}
test('import edit preserves exact values and user input after a conflict, and sends only changed fields',async({page})=>{
  const state=await setup(page);await page.goto('/exports/results/source/23');await page.getByRole('button',{name:'編集',exact:true}).click()
  await expect(page.getByLabel('体積（m³）',{exact:true})).toHaveValue('6.2054999999999998')
  await page.getByLabel('設備名称',{exact:true}).fill('Changed machine');state.failSave=true
  await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page.locator('.el-alert')).toContainText('他の操作で変更されています')
  await expect(page.getByLabel('設備名称',{exact:true})).toHaveValue('Changed machine')
  expect(state.writes[0]).toEqual({version:1,fields:{equipmentName:'Changed machine'}})
  state.failSave=false;await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(/\/exports\/results\/source\/23$/)
  await expect(page.locator('.detail-summary')).toContainText('Changed machine');expect(state.errors).toEqual([])
})
test('delete requires confirmation, can be cancelled and can be restored from the deleted list',async({page})=>{
  const state=await setup(page);await page.goto('/exports/results/source/23');await page.getByRole('button',{name:'削除',exact:true}).click()
  let dialog=page.getByRole('dialog',{name:'削除の確認'});await expect(dialog).toContainText('C-EDIT')
  await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();expect(state.writes).toHaveLength(0)
  await page.locator('.record-actions').getByRole('button',{name:'削除',exact:true}).click();dialog=page.getByRole('dialog',{name:'削除の確認'});await dialog.getByRole('button',{name:'削除',exact:true}).click()
  await expect(page).toHaveURL(/\/exports\/deleted\?scope=exports$/);await page.getByRole('button',{name:'復元',exact:true}).click()
  await page.getByRole('dialog',{name:'復元の確認'}).getByRole('button',{name:'復元',exact:true}).click()
  await expect(page.locator('.el-table__empty-text')).toContainText('この区分の削除済みデータはありません');expect(state.deleted).toBe(false)
  expect(state.writes).toEqual([{operation:'DELETE',version:1},{operation:'RESTORE',version:2}]);expect(state.errors).toEqual([])
})
test('No. is a display sequence across pages, and viewers cannot edit/delete/restore',async({page})=>{
  const state=await setup(page,false);await page.goto('/exports?type=packing');const table=page.locator('.packing-results')
  await expect(table.getByRole('columnheader',{name:'No.',exact:true})).toBeVisible();await expect(table.getByRole('columnheader',{name:'明細番号',exact:true})).toHaveCount(0)
  await expect(table.locator('tbody tr td').nth(1)).toHaveText('1')
  await page.locator('.el-pagination .el-pager').getByText('2',{exact:true}).click();await expect(table.locator('tbody tr td').nth(1)).toHaveText('21')
  await table.getByRole('button',{name:'詳細',exact:true}).click()
  for(const name of ['編集','削除','復元'])await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0)
  expect(state.writes).toHaveLength(0);expect(state.errors).toEqual([])
})
test('registration numeric error stays inside its grid item on narrow and wide screens',async({page})=>{
  await setup(page);await page.goto('/registration?type=packing')
  for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:900});const input=page.getByLabel('奥行 D（mm）',{exact:true});await input.fill('z');await input.blur()
    const item=page.locator('.el-form-item').filter({has:input}),error=item.locator('.el-form-item__error');await expect(error).toContainText('正の数値')
    expect(await error.evaluate(el=>getComputedStyle(el).position)).toBe('static')
    const boxes=await item.evaluate(el=>({item:el.getBoundingClientRect().bottom,error:el.querySelector('.el-form-item__error')!.getBoundingClientRect().bottom}))
    expect(boxes.error).toBeLessThanOrEqual(boxes.item+1)
  }
})
test('delete confirmation remains a compact centered card on large and narrow screens',async({page})=>{
 const state=await setup(page);await page.goto('/exports/results/source/23')
 for(const width of [3840,2560,1440,768,390,320]){
  await page.setViewportSize({width,height:900});await page.locator('.record-actions').getByRole('button',{name:'削除',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'削除の確認'});await expect(dialog).toContainText('C-EDIT');await expect(dialog.locator('.record-confirm-source,.record-confirm-note')).toHaveCount(0)
  const bounds=await dialog.locator('.el-message-box').boundingBox();expect(bounds!.width).toBeLessThanOrEqual(461);expect(bounds!.width).toBeLessThanOrEqual(width-31);expect(Math.abs(bounds!.x+bounds!.width/2-width/2)).toBeLessThan(2)
  expect(await dialog.locator('.el-message-box').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);await expect(dialog.getByRole('button',{name:'キャンセル',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();await expect(dialog).not.toBeVisible()
 }
 expect(state.writes).toHaveLength(0);expect(state.errors).toEqual([])
})
test('long confirmation values wrap and scroll without pushing the footer off screen',async({page})=>{
 const state=await setup(page);await page.route('**/api/business-records/source/23',route=>route.fulfill({json:{version:1,fields:{contractNo:'SCN-LONG'.repeat(20),equipmentName:'長い設備名称 / Machine '.repeat(100)},fileName:'very-long-source-file-name-'.repeat(8)+'.xlsx',sourceRow:2180}}))
 await page.setViewportSize({width:320,height:640});await page.goto('/exports/results/source/23');await page.getByRole('button',{name:'削除',exact:true}).click();const dialog=page.getByRole('dialog',{name:'削除の確認'});await expect(dialog.locator('.record-confirm-facts')).toContainText('SCN-LONG')
 const bounds=await dialog.locator('.el-message-box').boundingBox();expect(bounds!.y).toBeGreaterThanOrEqual(0);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(641);expect(await dialog.locator('.el-message-box').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
 await expect(dialog.getByRole('button',{name:'削除',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();expect(state.writes).toHaveLength(0)
})
