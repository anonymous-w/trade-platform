import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page){
 const state={nextId:31,records:new Map<number,any>(),writes:[] as any[],errors:[] as string[]};state.records.set(31,{id:31,version:1,contractNo:'C-LIST',equipmentName:'Existing',quantity:'1'})
 page.on('pageerror',e=>state.errors.push(e.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),path=new URL(req.url()).pathname;if(!path.startsWith('/api/'))return route.continue()
  if(path==='/api/auth/me')return route.fulfill({json:{username:'admin',roles:['ROLE_ADMIN']}})
  if(path==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(path.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],unreadCount:0}})
  if(path==='/api/business-exports')return route.fulfill({json:{rows:[{kind:'registration',record_id:31,record_version:1,contract_no:'C-LIST',equipment_name:'Existing'}],total:41}})
  if(path==='/api/business-exports/details/registration/31')return route.fulfill({json:{kind:'registration',view:'packing',record:{record_id:31,record_version:1,contract_no:'C-LIST',equipment_name:'Existing'},sections:[]}})
  if(path==='/api/export-registrations'&&req.method()==='POST'){const body=req.postDataJSON(),id=state.nextId++;state.writes.push(body);const record={...body,id,version:1};state.records.set(id,record);return route.fulfill({json:record})}
  const match=path.match(/^\/api\/export-registrations\/(\d+)$/)
  if(match){const id=Number(match[1]);if(req.method()==='PUT'){state.writes.push(req.postDataJSON());state.records.set(id,{...req.postDataJSON(),id,version:2})}return route.fulfill({json:state.records.get(id)})}
  if(path.endsWith('/history'))return route.fulfill({json:[]})
  return route.fulfill({json:{rows:[],total:0}})
 });return state
}
async function register(page:Page,contract:string){await page.getByLabel('契約番号',{exact:true}).fill(contract);await page.getByLabel('設備名称',{exact:true}).fill('New machine');await page.getByLabel('数量',{exact:true}).fill('1.250000');await page.getByRole('button',{name:'登録',exact:true}).click()}
test('new registration keeps its menu context through refresh/edit and can return to a clean form repeatedly',async({page})=>{
 const state=await setup(page);await page.goto('/registration?type=packing');await register(page,'C-FIRST');await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
 await expect(page.locator('.el-breadcrumb')).toContainText('データ登録');await expect(page.locator('.main-menu .is-active')).toContainText('データ登録')
 await page.reload();await expect(page.locator('.el-breadcrumb')).toContainText('データ登録')
 await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31\/edit\?from=registration$/)
 await page.getByLabel('メーカー',{exact:true}).fill('SNK');await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
 await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31\/edit\?from=registration$/);await page.locator('.el-breadcrumb').getByText('登録データ詳細',{exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
 await page.getByRole('button',{name:'続けて登録',exact:true}).click();await expect(page).toHaveURL(/\/registration\?type=packing$/)
 for(const name of ['契約番号','設備名称','数量','メーカー'])await expect(page.getByLabel(name,{exact:true})).toHaveValue('')
 expect(state.writes).toHaveLength(2);await register(page,'C-SECOND');await expect(page).toHaveURL(/\/registrations\/32\?from=registration$/);expect(state.writes).toHaveLength(3);expect(state.records.get(31).contractNo).toBe('C-FIRST');expect(state.errors).toEqual([])
})
test('editing a record from an export query still returns to that query and pagination',async({page})=>{
 await setup(page);await page.goto('/exports');await page.getByLabel('契約番号',{exact:true}).fill('C-LIST');await page.getByRole('button',{name:'検索',exact:true}).click();await page.locator('.el-pager').getByText('2',{exact:true}).click();await page.getByRole('button',{name:'詳細',exact:true}).click();await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31\/edit$/)
 await page.getByLabel('メーカー',{exact:true}).fill('Maker');await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31$/);await expect(page.getByRole('button',{name:'続けて登録',exact:true})).toHaveCount(0)
 await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();await expect(page).toHaveURL(/\/exports\?type=invoice&contract=C-LIST&page=2$/);await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('C-LIST');await expect(page.locator('.el-pager .is-active')).toHaveText('2')
})

test('list return stays at the bottom left before editing, after cancelling, and after saving',async({page})=>{
 const state=await setup(page)
 async function left(){const bar=page.locator('.page-bottom-bar'),button=bar.getByRole('button',{name:'一覧に戻る',exact:true});await expect(button).toBeVisible();const bounds=await button.boundingBox(),box=await bar.boundingBox(),header=await page.locator('.page-heading-row').boundingBox();expect(bounds!.x-box!.x).toBeLessThan(24);expect(box!.y).toBeGreaterThan(header!.y+header!.height)}
 for(const width of [1920,1024,390,320]){
  await page.setViewportSize({width,height:1000});await page.goto('/exports/results/registration/31');await left();await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31\/edit$/);await page.getByRole('button',{name:'戻る',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31$/);await left();await page.reload();await left()
 }
 await page.getByRole('button',{name:'編集',exact:true}).click();await page.getByLabel('メーカー',{exact:true}).fill('Maker');await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/31$/);await left();expect(state.errors).toEqual([])
})
