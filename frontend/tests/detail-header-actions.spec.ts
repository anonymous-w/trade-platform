import {test,expect} from '@playwright/test'
for(const path of ['/exports/results/source/11','/exports/results/invoice-source/11','/exports/sources/11','/registrations/11','/monitor/11','/sales/contracts/11','/exports/11','/sales/11','/exports/11/documents','/sales/11/documents'])test(`detail return stays visible in heading even on load failure: ${path}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/api/**',r=>{
  const p=new URL(r.request().url()).pathname;if(!p.startsWith('/api/'))return r.continue()
  if(p==='/api/auth/me')return r.fulfill({json:{username:'ordinary',roles:['ROLE_USER']}})
  if(p.startsWith('/api/notifications'))return r.fulfill({json:{rows:[],unreadCount:0}})
  return r.fulfill({status:500,json:{error:'読み込めません'}})
 })
 await page.goto(path)
 for(const width of [1920,1024,390,320]){
  await page.setViewportSize({width,height:900})
  const button=page.locator('#page-header-actions').getByRole('button',{name:path.endsWith('documents')?'詳細に戻る':'一覧に戻る',exact:true})
  await expect(button).toBeEnabled();await expect(button).toHaveCount(1)
  const b=(await button.boundingBox())!,h=(await page.locator('.page-heading-row').boundingBox())!
  expect(Math.abs(b.x+b.width-h.x-h.width)).toBeLessThan(2);expect(b.y+b.height).toBeLessThan(400)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 }
 await page.locator('#page-header-actions').getByRole('button',{name:/戻る/}).click()
 await expect(page).toHaveURL(new RegExp(path.endsWith('documents')?path.replace('/documents','')+'$':path.startsWith('/monitor')?'/monitor$':path.startsWith('/sales')?'/sales$':'/exports$'))
 await expect(page.locator('#page-header-actions .detail-page-actions')).toHaveCount(path.endsWith('documents')?1:0);expect(errors).toEqual([])
})
