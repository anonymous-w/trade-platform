import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page,admin=true,importAllowed=false){
 const state={failCreate:false,failReset:false,rows:[{userId:'test-admin',userName:'Admin',roleCode:'ADMIN',enabled:true,email:null,version:1,lastLoginAt:null}] as any[],writes:[] as any[],calls:[] as string[],events:[] as any[]}
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;if(!path.startsWith('/api/'))return route.continue();state.calls.push(path)
  if(path==='/api/auth/me')return route.fulfill({json:{username:'test-admin',roles:[admin?'ROLE_ADMIN':'ROLE_USER'],permissions:importAllowed?['DATA_IMPORT']:[]}})
  if(path==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(path==='/api/auth/logout')return route.fulfill({json:{ok:true}})
  if(path.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],unreadCount:0}})
  if(path==='/api/admin/users/history')return route.fulfill({json:{rows:state.events,total:state.events.length}})
  if(path==='/api/admin/users'){
   if(req.method()==='POST'){
    const body=req.postDataJSON();state.writes.push(body);if(state.failCreate)return route.fulfill({status:409,json:{error:'同じユーザーIDが登録されています'}})
    const {password,...safe}=body,row={...safe,version:1};state.rows.push(row);state.events.push({target_user_id:row.userId,action:'CREATE',before_values:'{}',after_values:JSON.stringify(safe),changed_by:'test-admin'});return route.fulfill({json:row})
   }
   const keyword=url.searchParams.get('keyword')||'',rows=state.rows.filter(row=>!keyword||row.userId.includes(keyword)||row.userName.includes(keyword));return route.fulfill({json:{rows,total:rows.length}})
  }
  if(path.startsWith('/api/admin/users/')){
   const id=decodeURIComponent(path.split('/')[4]),body=req.postDataJSON();state.writes.push(body)
   if(path.endsWith('/password')){if(state.failReset)return route.fulfill({status:409,json:{error:'他の操作で更新されています'}});return route.fulfill({json:{userId:id,version:2}})}
   const index=state.rows.findIndex(row=>row.userId===id);state.rows[index]={...body,version:body.version+1};return route.fulfill({json:state.rows[index]})
  }
  return route.fulfill({json:{rows:[],total:0}})
 });return state
}
test('administrators have two management entries while the four business modules remain separate',async({page})=>{
 await setup(page);await page.goto('/home');await expect(page.locator('.business-card')).toHaveCount(4);await expect(page.locator('.management-card')).toHaveCount(2);await expect(page.locator('.admin-menu .el-menu-item')).toHaveText(['ユーザー管理','削除済みデータ'])
 await page.locator('.management-card').filter({hasText:'ユーザー管理'}).click();await expect(page).toHaveURL(/\/admin\/users$/);await expect(page.getByRole('button',{name:'ユーザー追加',exact:true})).toBeVisible()
 await page.locator('.admin-menu').getByRole('menuitem',{name:'削除済みデータ',exact:true}).click();await expect(page).toHaveURL(/\/admin\/deleted$/);await expect(page.locator('.deleted-search .el-select')).toContainText('すべてのデータ');await page.getByRole('button',{name:'ホームに戻る',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto('/exports/deleted?scope=monitor');await expect(page.locator('.deleted-search .el-select')).toContainText('5年間監視データ');await expect(page.locator('.el-breadcrumb')).toContainText('5年間監視記載')
})
test('administration lists share top-right navigation, scrollbars and history padding',async({page})=>{
 await setup(page)
 await page.route('**/api/business-records/deleted?*',r=>r.fulfill({json:{rows:[{kind:'source',id:1,contract_no:'TEST',equipment_name:'Machine',version:1}],total:1}}))
 for(const path of ['/admin/users','/admin/deleted']){
  await page.goto(path)
  for(const width of [1440,1024,390,320]){
   await page.setViewportSize({width,height:1000});const back=page.locator('#page-header-actions').getByRole('button',{name:'ホームに戻る',exact:true});await expect(back).toBeEnabled()
   const b=(await back.boundingBox())!,h=(await page.locator('.page-heading-row').boundingBox())!;expect(Math.abs(b.x+b.width-h.x-h.width)).toBeLessThan(2)
   if(path.endsWith('users'))await expect(page.locator('#page-header-actions').getByRole('button')).toHaveText(['ユーザー追加','ホームに戻る'])
   const scroll=page.locator('.panel-body > .table-horizontal-scroll, .search-output .table-horizontal-scroll').first()
   const rail=page.getByRole('slider',{name:'表を左右に移動'}).first(),wrap=page.locator('.panel .el-table__body-wrapper .el-scrollbar__wrap').first()
   if(width<=1024){await expect(rail).toBeVisible();await rail.evaluate(el=>el.scrollIntoView({block:'center'}));await rail.focus();await page.keyboard.press('End');await expect.poll(()=>wrap.evaluate(el=>Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft))).toBeLessThanOrEqual(1);await page.keyboard.press('Home');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0)}
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  }
  const history=page.locator('.management-history .el-collapse-item__header');expect(await history.evaluate(el=>getComputedStyle(el).paddingLeft)).toBe('16px');expect(await history.evaluate(el=>getComputedStyle(el).paddingRight)).toBe('16px')
  await page.getByRole('button',{name:'ホームに戻る',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 }
 await page.goto('/admin/users');await page.getByRole('button',{name:'ユーザー追加',exact:true}).click();await page.getByRole('dialog',{name:'ユーザー追加',exact:true}).getByRole('button',{name:'キャンセル',exact:true}).click();const wrap=page.locator('.panel .el-table__body-wrapper .el-scrollbar__wrap').first();await wrap.evaluate(el=>el.scrollLeft=0);await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur()});await page.locator('.panel .el-table__body-wrapper').first().hover();await page.keyboard.press('ArrowRight');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
})

test('read-only users have no administration entries or account API calls',async({page})=>{
 const state=await setup(page,false);await page.goto('/home');await expect(page.locator('.admin-navigation,.home-management')).toHaveCount(0)
 await page.goto('/admin/users');await expect(page.locator('.el-alert')).toContainText('管理者権限');await expect(page.getByRole('button',{name:'ユーザー追加',exact:true})).toHaveCount(0)
 await page.goto('/admin/deleted');await expect(page.locator('.el-alert')).toContainText('管理者権限');expect(state.calls.filter(path=>path.startsWith('/api/admin/users'))).toHaveLength(0);expect(state.writes).toHaveLength(0)
})
test('account creation validates and preserves failed input, then editing uses version and confirms role changes',async({page})=>{
 const state=await setup(page);await page.goto('/admin/users');await page.getByRole('button',{name:'ユーザー追加',exact:true}).click();let dialog=page.getByRole('dialog',{name:'ユーザー追加',exact:true})
 await dialog.getByLabel('ユーザーID',{exact:true}).fill('operator01');await dialog.getByLabel('氏名',{exact:true}).fill('Operator');await dialog.getByLabel('初期パスワード',{exact:true}).fill('short');await dialog.getByRole('button',{name:'登録',exact:true}).click();await expect(dialog).toContainText('8文字以上');expect(state.writes).toHaveLength(0)
 for(const invalid of ['12345678!','abcdefgh!','abcdef12']){await dialog.getByLabel('初期パスワード',{exact:true}).fill(invalid);await dialog.getByRole('button',{name:'登録',exact:true}).click();await expect(dialog).toContainText('英字・数字・記号');expect(state.writes).toHaveLength(0)}
 const tooLong='Ab1!'+('x'.repeat(69));await dialog.getByLabel('初期パスワード',{exact:true}).fill(tooLong);await expect(dialog.getByLabel('初期パスワード',{exact:true})).toHaveValue(tooLong);await dialog.getByRole('button',{name:'登録',exact:true}).click();await expect(dialog).toContainText('パスワードが長すぎます');expect(state.writes).toHaveLength(0)
 await dialog.getByLabel('初期パスワード',{exact:true}).fill('synthetic-secret-123');state.failCreate=true;await dialog.getByRole('button',{name:'登録',exact:true}).click();await expect(dialog.locator('.el-alert')).toContainText('同じユーザーID');await expect(dialog.getByLabel('氏名',{exact:true})).toHaveValue('Operator')
 state.failCreate=false;await dialog.getByRole('button',{name:'登録',exact:true}).click();await expect(dialog).not.toBeVisible();const row=page.locator('.el-table__body-wrapper tr').filter({hasText:'operator01'});await expect(row).toContainText('一般ユーザー')
 await row.getByRole('button',{name:'編集',exact:true}).click();dialog=page.getByRole('dialog',{name:'ユーザー編集',exact:true});await expect(dialog.getByLabel('ユーザーID',{exact:true})).toBeDisabled();await dialog.locator('.el-select').first().click();await page.getByRole('option',{name:'管理者',exact:true}).click();await dialog.getByRole('button',{name:'更新',exact:true}).click()
 const confirm=page.getByRole('dialog',{name:'ロール・状態の変更',exact:true});await confirm.getByRole('button',{name:'変更する',exact:true}).click();await expect(dialog).not.toBeVisible();expect(state.writes.at(-1)).toMatchObject({userId:'operator01',roleCode:'ADMIN',version:1});expect(state.writes.at(-1).password).toBeUndefined()
 await page.getByText('ユーザー管理の操作履歴',{exact:true}).click();await expect(page.locator('.el-collapse')).toContainText('operator01');await expect(page.locator('.el-collapse')).not.toContainText('synthetic-secret-123')
})
test('password reset never preloads a password and preserves a failed attempt',async({page})=>{
 const state=await setup(page);state.rows.push({userId:'other-user',userName:'Other',roleCode:'USER',enabled:true,version:4});await page.goto('/admin/users');await page.locator('.el-table__body-wrapper tr').filter({hasText:'other-user'}).getByRole('button',{name:'パスワード再設定',exact:true}).click();const dialog=page.getByRole('dialog',{name:'パスワード再設定',exact:true});await expect(dialog.getByLabel('新しいパスワード',{exact:true})).toHaveValue('');await dialog.getByLabel('新しいパスワード',{exact:true}).fill('synthetic-reset-123');state.failReset=true;await dialog.getByRole('button',{name:'再設定',exact:true}).click();await page.getByRole('dialog',{name:'パスワード再設定の確認',exact:true}).getByRole('button',{name:'再設定する',exact:true}).click();await expect(dialog.locator('.el-alert')).toContainText('更新されています');await expect(dialog.getByLabel('新しいパスワード',{exact:true})).toHaveValue('synthetic-reset-123');await dialog.getByRole('button',{name:'キャンセル',exact:true}).click()
})
test('management cards, lists and user form remain inside narrow viewports',async({page})=>{
 await setup(page)
 for(const path of ['/home','/admin/users','/admin/deleted']){
  await page.goto(path)
  for(const width of [1920,1024,768,390,320]){await page.setViewportSize({width,height:950});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
 }
 await page.goto('/admin/users');await page.getByRole('button',{name:'ユーザー追加',exact:true}).click();const dialog=page.getByRole('dialog',{name:'ユーザー追加',exact:true});const box=await dialog.boundingBox();expect(box!.width).toBeLessThanOrEqual(321);await expect(dialog.getByRole('button',{name:'キャンセル',exact:true})).toBeVisible()
})


test('administrators explicitly grant import permission and see it on the account',async({page})=>{
 const state=await setup(page);state.rows.push({userId:'operator',userName:'Operator',roleCode:'USER',enabled:true,importAllowed:false,version:3});await page.goto('/admin/users')
 const row=page.locator('.el-table__body-wrapper tr').filter({hasText:'operator'});await row.getByRole('button',{name:'編集',exact:true}).click();const dialog=page.getByRole('dialog',{name:'ユーザー編集',exact:true});await expect(dialog.getByRole('checkbox',{name:'登録・取込みを許可',exact:true})).not.toBeChecked();await dialog.getByText('登録・取込みを許可',{exact:true}).click();await expect(dialog.getByRole('checkbox',{name:'登録・取込みを許可',exact:true})).toBeChecked();await dialog.getByRole('button',{name:'更新',exact:true}).click();await page.getByRole('dialog',{name:'ロール・状態の変更',exact:true}).getByRole('button',{name:'変更する',exact:true}).click();await expect(dialog).not.toBeVisible();expect(state.writes.at(-1)).toMatchObject({userId:'operator',roleCode:'USER',importAllowed:true,version:3});await expect(row).toContainText('許可')
})

test('granted ordinary users can open all three Excel upload panels without administrative access',async({page})=>{
 const state=await setup(page,false,true)
 for(const type of ['packing','invoice','monitor']){await page.goto('/import?type='+type);await expect(page.locator('input[type=file]')).toHaveCount(1);await expect(page.getByRole('button',{name:'プレビュー',exact:true})).toBeVisible();await expect(page.locator('.admin-navigation')).toHaveCount(0)}
 await page.goto('/admin/deleted');await expect(page.locator('.el-alert')).toContainText('管理者権限');await page.goto('/admin/users');await expect(page.locator('.el-alert')).toContainText('管理者権限');expect(state.calls.filter(path=>path.startsWith('/api/admin/users'))).toHaveLength(0)
})

test('ungranted ordinary users see concise permission guidance on all import types',async({page})=>{
 await setup(page,false)
 for(const type of ['packing','invoice','monitor']){await page.goto('/import?type='+type);await expect(page.locator('input[type=file]')).toHaveCount(0);await expect(page.locator('.el-alert')).toContainText('取込権限がありません')}
})


test('management searches have consistent headers, proportions and responsive inline actions',async({page})=>{
 await setup(page)
 for(const path of ['/admin/users','/admin/deleted']){await page.goto(path);const card=page.locator('.management-search');await expect(card.locator('.panel-heading')).toHaveText('検索条件');await expect(card.getByRole('button')).toHaveText(['クリア','検索']);
 for(const width of [1440,1024,390,320]){await page.setViewportSize({width,height:1000});const items=card.locator('.el-form-item'),first=(await items.nth(0).boundingBox())!,last=(await items.last().boundingBox())!,actions=(await card.locator('.management-search-actions').boundingBox())!;if(width>1100){expect(Math.abs(actions.y+actions.height-last.y-last.height)).toBeLessThan(2);expect(actions.x).toBeGreaterThan(last.x+last.width)}else expect(actions.y).toBeGreaterThanOrEqual(last.y+last.height);if(width===1440){const second=(await items.nth(1).boundingBox())!;expect(first.y).toBe(second.y);expect(path.endsWith('users')?first.width/second.width:second.width/first.width).toBeCloseTo(2,1)}if(width<=390)expect(last.y).toBeGreaterThan(first.y);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
 }
})
