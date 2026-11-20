import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page,count=27){
 const state={rows:Array.from({length:count},(_,i)=>({id:count-i,type:'DATA_UPDATE',message:`通知 ${count-i}：保存しました`,createdAt:'2026-11-17T01:00:00Z',readAt:[2,count-1].includes(count-i)?'2026-11-17T02:00:00Z':null as string|null})),failDelete:false,failRead:false,writes:[] as {path:string;method:string}[],errors:[] as string[]}
 page.on('pageerror',e=>state.errors.push(e.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();if(!path.startsWith('/api/'))return route.continue()
  const counts=()=>({unreadCount:state.rows.filter(r=>!r.readAt).length,readCount:state.rows.filter(r=>!!r.readAt).length})
  if(path==='/api/auth/me')return route.fulfill({json:{username:'ordinary',roles:['ROLE_USER']}})
  if(path==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(path==='/api/notifications/unread-count')return route.fulfill({json:counts()})
  if(path==='/api/notifications'){const before=Number(url.searchParams.get('before'))||Infinity,rows=state.rows.filter(r=>r.id<before),size=Number(url.searchParams.get('size'))||20;return route.fulfill({json:{rows:rows.slice(0,size),hasMore:rows.length>size,...counts()}})}
  if(path.startsWith('/api/notifications/')){
   state.writes.push({path,method})
   if(method==='DELETE'){
    if(state.failDelete)return route.fulfill({status:500,json:{error:'削除できませんでした'}})
    const previous=state.rows.length;state.rows=state.rows.filter(r=>path==='/api/notifications/read'?!r.readAt:r.id!==Number(path.split('/').at(-1)));return route.fulfill({json:{deletedCount:previous-state.rows.length}})
   }
   if(state.failRead)return route.fulfill({status:500,json:{error:'既読にできませんでした'}})
   for(const r of state.rows)if(path==='/api/notifications/read-all'||path===`/api/notifications/${r.id}/read`)r.readAt||='2026-11-17T03:00:00Z'
   return route.fulfill({json:{ok:true}})
  }
  return route.fulfill({json:{rows:[],total:0}})
 });return state
}
async function open(page:Page){await page.goto('/home');await page.getByRole('button',{name:/^通知：未読/}).click();await expect(page.getByRole('region',{name:'通知センター'})).toBeVisible();return page.locator('.notification-popover')}

test('ordinary users mark a notification read by opening it and delete via a separate accessible icon',async({page})=>{
 const state=await setup(page,5),panel=await open(page),item=panel.locator('.notification-item').filter({hasText:'通知 5：'});await item.locator('.notification-content').focus();await page.keyboard.press('Enter');await expect(item).not.toHaveClass(/unread/);expect(state.writes).toEqual([{path:'/api/notifications/5/read',method:'POST'}])
 const unread=panel.locator('.notification-item').filter({hasText:'通知 3：'});await unread.getByRole('button',{name:'通知を削除',exact:true}).click();await expect(unread).toHaveCount(0);expect(state.writes.at(-1)).toEqual({path:'/api/notifications/3',method:'DELETE'});expect(state.writes.filter(r=>r.path==='/api/notifications/3/read')).toHaveLength(0);expect(state.errors).toEqual([])
})

test('clear read affects all read notices including older pages while preserving unread notices',async({page})=>{
 const state=await setup(page),panel=await open(page);await expect(panel.locator('.notification-item')).toHaveCount(20);const unreadIds=state.rows.filter(r=>!r.readAt).map(r=>r.id);await panel.getByRole('button',{name:'既読を削除',exact:true}).click();await expect(panel.getByRole('button',{name:'既読を削除',exact:true})).toBeDisabled();await expect.poll(()=>state.rows.map(r=>r.id)).toEqual(unreadIds);await expect(panel.locator('.notification-item')).toHaveCount(20);await panel.getByRole('button',{name:'以前の通知を表示',exact:true}).click();await expect(panel.locator('.notification-item')).toHaveCount(25);expect(state.errors).toEqual([])
})

test('all-read then clear-read reaches a clean empty state with correct disabled actions',async({page})=>{
 const state=await setup(page,5),panel=await open(page);await panel.getByRole('button',{name:'すべて既読',exact:true}).click();await expect(panel.getByRole('button',{name:'すべて既読',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'通知：未読 0 件',exact:true})).toBeVisible();await panel.getByRole('button',{name:'既読を削除',exact:true}).click();await expect(panel.locator('.notification-empty')).toHaveText('通知はありません');await expect(panel.getByRole('button',{name:'既読を削除',exact:true})).toBeDisabled();expect(state.rows).toHaveLength(0);expect(state.errors).toEqual([])
})

test('failed deletion and read preserve content and show actionable errors',async({page})=>{
 const state=await setup(page,5),panel=await open(page),item=panel.locator('.notification-item').filter({hasText:'通知 5：'});state.failDelete=true;await item.getByRole('button',{name:'通知を削除',exact:true}).click();await expect(panel.getByRole('alert')).toContainText('削除できません');await expect(item).toHaveCount(1);await expect(item).toHaveClass(/unread/);state.failDelete=false;await panel.getByRole('alert').getByRole('button',{name:'再試行',exact:true}).click();await expect(panel.getByRole('alert')).toHaveCount(0);state.failRead=true;await item.locator('.notification-content').click();await expect(panel.getByRole('alert')).toContainText('既読にできません');await expect(item).toHaveClass(/unread/);expect(state.errors).toEqual([])
})

test('read cleanup stays available for older read notices and notification controls fit narrow screens',async({page})=>{
 const state=await setup(page);for(const r of state.rows)r.readAt=r.id===1?'2026-11-17T02:00:00Z':null;state.rows[0].message='長い通知の確認 '.repeat(50);const panel=await open(page);await expect(panel.locator('.notification-item').filter({hasText:'既読'})).toHaveCount(0);await expect(panel.getByRole('button',{name:'既読を削除',exact:true})).toBeEnabled()
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:950});const box=await panel.boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width+1);await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
 expect(state.errors).toEqual([])
})
