import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page,granted=true){
 const state={fail:false,writes:[] as any[]}
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue()
  if(p==='/api/auth/me')return route.fulfill({json:{username:'ordinary',roles:['ROLE_USER'],permissions:granted?['DATA_IMPORT']:[]}})
  if(p==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(p.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],unreadCount:0}})
  if(p.startsWith('/api/manual-registrations/')){const body=req.postDataJSON();state.writes.push({path:p,...body});return state.fail?route.fulfill({status:409,json:{error:'同じ記録があります'}}):route.fulfill({json:{id:90,kind:p.endsWith('invoice')?'invoice-source':'deadline',version:1}})}
  if(p==='/api/business-exports/details/invoice-source/90')return route.fulfill({json:{kind:'invoice-source',view:'invoice',canEdit:true,record:{record_id:90,record_version:1,contract_no:'REG-INV',equipment_name:'Machine'},sections:[]}})
  if(p==='/api/deadlines/90')return route.fulfill({json:{canEdit:true,record:{permit_id:90,version:1,contract_no:'REG-MON',source_data:{registrationMethod:'MANUAL'}},years:[],attachments:[]}})
  return route.fulfill({json:{rows:[],total:0}})
 });return state
}
const type=(page:Page,text:string)=>page.locator('.registration-type-switch .el-radio-button').filter({hasText:text})

test('new Invoice calculates exact amounts, supports adjustments and clears missing operands',async({page})=>{
 const state=await setup(page);await page.goto('/registration?type=invoice')
 const quantity=page.getByLabel('数量',{exact:true}),price=page.getByLabel('単価',{exact:true}),total=page.getByLabel('明細金額',{exact:true})
 await quantity.fill('0.1');await expect(total).toHaveValue('');await price.fill('0.2');await expect(total).toHaveValue('0.02')
 await total.fill('0.01');await expect(total).toHaveValue('0.01');await quantity.fill('2');await expect(total).toHaveValue('0.4')
 await price.fill('');await expect(total).toHaveValue('');await price.fill('0');await expect(total).toHaveValue('0')
 await price.fill('9007199254740993.1234567890123456789');await expect(total).toHaveValue('18014398509481986.2469135780246913578')
 await page.getByLabel('契約番号',{exact:true}).fill('AUTO');await page.getByLabel('商品名',{exact:true}).fill('Machine')
 state.fail=true;await page.getByRole('button',{name:'登録',exact:true}).click();await expect(page.locator('.manual-registration-error')).toBeVisible();expect(state.writes.at(-1).calculateTotal).toBe(true)
 await total.fill('123');await page.getByRole('button',{name:'登録',exact:true}).click();await expect.poll(()=>state.writes.length).toBe(2);expect(state.writes.at(-1).calculateTotal).toBe(false)
 await page.getByRole('button',{name:'クリア',exact:true}).click();await expect(quantity).toHaveValue('');await expect(price).toHaveValue('');await expect(total).toHaveValue('')
})
test('three types have matching forms and switching protects unsaved input',async({page})=>{
 await setup(page);await page.goto('/registration?type=packing');await expect(page.locator('.registration-type-switch .el-radio-button')).toHaveText(['インボイス','パッキングリスト','5年間監視']);await expect(page.getByLabel('設備名称',{exact:true})).toBeVisible();await type(page,'インボイス').click();await expect(page.getByLabel('商品名',{exact:true})).toBeVisible();await expect(page.getByLabel('単価',{exact:true})).toBeVisible();await expect(page.getByLabel('幅 W（mm）',{exact:true})).toHaveCount(0);await page.getByLabel('契約番号',{exact:true}).fill('UNSAVED');await type(page,'5年間監視').click();let dialog=page.getByRole('dialog',{name:'未保存の変更'});await dialog.getByRole('button',{name:'入力を続ける',exact:true}).click();await expect(page).toHaveURL(/type=invoice$/);await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('UNSAVED');await type(page,'5年間監視').click();await page.getByRole('dialog',{name:'未保存の変更'}).getByRole('button',{name:'移動する',exact:true}).click();await expect(page).toHaveURL(/type=monitor$/);await expect(page.getByLabel('1年目の記録',{exact:true})).toBeVisible();await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('');await page.reload();await expect(page.getByLabel('有効期限',{exact:true})).toBeVisible()
})
for(const kind of ['invoice','monitor'])test(`${kind} validates, retains failed input and can continue with a clean form after server save`,async({page})=>{
 const state=await setup(page);await page.goto('/registration?type='+kind);await page.getByRole('button',{name:'登録',exact:true}).click();expect(state.writes).toHaveLength(0);await page.getByLabel('契約番号',{exact:true}).fill(kind==='invoice'?'REG-INV':'REG-MON');await page.getByLabel('商品名',{exact:true}).fill('Machine');if(kind==='invoice'){await page.getByLabel('数量',{exact:true}).fill('1');await page.getByLabel('単価',{exact:true}).fill('12.1234567890123456789');await page.getByLabel('明細金額',{exact:true}).fill('12.1234567890123456789')}else{await page.getByLabel('1年目の記録',{exact:true}).fill('未定（原文）');await page.getByLabel('許可日',{exact:true}).fill('2026-01-02')}
 state.fail=true;await page.getByRole('button',{name:'登録',exact:true}).click();await expect(page.locator('.manual-registration-error')).toContainText('同じ記録');await expect(page.getByLabel('商品名',{exact:true})).toHaveValue('Machine');state.fail=false;await page.getByRole('button',{name:'登録',exact:true}).click();await expect(page).toHaveURL(new RegExp(kind==='invoice'?'/exports/results/invoice-source/90\\?from=registration&type=invoice$':'/monitor/90\\?from=registration&type=monitor$'));await expect(page.locator('.el-breadcrumb')).toContainText('データ登録');await page.getByRole('button',{name:'続けて登録',exact:true}).click();await expect(page).toHaveURL('/registration?type='+kind);await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('');await expect(page.getByLabel('商品名',{exact:true})).toHaveValue('');if(kind==='invoice')expect(state.writes.at(-1).fields.unitPrice).toBe('12.1234567890123456789');else expect(state.writes.at(-1).fields.year1Text).toBe('未定（原文）')
})
test('ordinary ungranted users cannot register any type; narrow forms stay inside the page',async({page})=>{
 const state=await setup(page,false)
 for(const kind of ['packing','invoice','monitor']){await page.goto('/registration?type='+kind);await expect(page.getByRole('button',{name:'登録',exact:true})).toBeDisabled();for(const width of [1920,1024,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}}expect(state.writes).toHaveLength(0)
})


test('registration defaults to Invoice first and explicit Packing continuation keeps its form',async({page})=>{
 await setup(page);await page.goto('/registration');await expect(page.locator('.registration-type-switch .el-radio-button')).toHaveText(['インボイス','パッキングリスト','5年間監視']);await expect(page.getByRole('radio',{name:'インボイス',exact:true})).toBeChecked();await expect(page.getByLabel('単価',{exact:true})).toBeVisible();await type(page,'パッキングリスト').click();await expect(page).toHaveURL(/type=packing$/);await expect(page.getByLabel('設備名称',{exact:true})).toBeVisible();await page.reload();await expect(page.getByRole('radio',{name:'パッキングリスト',exact:true})).toBeChecked()
})
