import {test,expect} from '@playwright/test'
for(const role of ['admin','owner','reader'])test(`consistent detail actions across all record types: ${role}`,async({page})=>{
 const admin=role==='admin',canEdit=role!=='reader',errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;if(!path.startsWith('/api/'))return r.continue()
  if(path==='/api/auth/me')return r.fulfill({json:{username:role,roles:[admin?'ROLE_ADMIN':'ROLE_USER'],permissions:canEdit?['DATA_IMPORT']:[]}})
  if(path.startsWith('/api/notifications'))return r.fulfill({json:{rows:[],unreadCount:0}})
  if(path==='/api/export-registrations/11')return r.fulfill({json:{id:11,version:1,contractNo:'TEST',equipmentName:'Machine',canEdit}})
  if(path==='/api/deadlines/11')return r.fulfill({json:{record:{permit_id:11,version:1,contract_no:'TEST',source_data:{}},years:[],attachments:[],canEdit}})
  if(path.startsWith('/api/business-exports/details/'))return r.fulfill({json:{kind:path.includes('invoice-source')?'invoice-source':'source',view:path.includes('invoice-source')?'invoice':'packing',canEdit,record:{record_id:11,record_version:1,contract_no:'TEST',equipment_name:'Machine'},sections:[]}})
  return r.fulfill({json:{rows:[],total:0}})
 })
 for(const path of ['/exports/results/source/11','/exports/results/invoice-source/11','/registrations/11','/monitor/11']){
  await page.goto(path)
  const actions=page.locator('#page-header-actions')
  await expect(actions.getByRole('button')).toHaveText(canEdit?(admin?['編集','削除']:['編集']):[])
  await expect(page.locator('.page-bottom-bar').getByRole('button')).toHaveText(['一覧に戻る'])
  await expect(page.locator('.page-surface .record-actions')).toHaveCount(0)
  await expect(page.getByText('手入力・未確定',{exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:/販売管理の詳細へ|5年間監視の詳細へ/})).toHaveCount(0)
  await expect(page.getByText('変更履歴',{exact:true})).toHaveCount(0)
  await expect(page.getByText('Excel原資料',{exact:true})).toHaveCount(0)
  await expect(page.getByText('取込み項目・元資料',{exact:true})).toHaveCount(0)
  for(const width of [1920,390,320]){
   await page.setViewportSize({width,height:1000});const bar=page.locator('.page-bottom-bar'),back=(await bar.getByRole('button',{name:'一覧に戻る',exact:true}).boundingBox())!,box=(await bar.boundingBox())!,header=(await page.locator('.page-heading-row').boundingBox())!
   expect(back.x-box.x).toBeLessThan(24);expect(box.y).toBeGreaterThan(header.y+header.height)
   if(canEdit){const last=(await actions.getByRole('button').last().boundingBox())!;expect(Math.abs(last.x+last.width-header.x-header.width)).toBeLessThan(2)}
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  }
 }
 expect(errors).toEqual([])
})
