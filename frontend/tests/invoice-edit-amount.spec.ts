import {test,expect} from '@playwright/test'
test('editing preserves original amount on load/reset and recomputes only changed operands',async({page})=>{
 const writes:any[]=[]
 await page.route('**/api/**',r=>{
  const req=r.request(),p=new URL(req.url()).pathname
  if(!p.startsWith('/api/'))return r.continue()
  if(p==='/api/auth/me')return r.fulfill({json:{username:'admin',roles:['ROLE_ADMIN']}})
  if(p==='/api/auth/csrf')return r.fulfill({json:{token:'fixture'}})
  if(p==='/api/business-records/invoice-source/23'){
   if(req.method()==='PUT'){writes.push(req.postDataJSON());return r.fulfill({status:409,json:{error:'他の操作で変更されています'}})}
   return r.fulfill({json:{version:4,fileName:'invoice.xlsx',sourceRow:7,fields:{contractNo:'EDIT',goods:'Machine',quantity:'2',unitPrice:'100',total:'180'},schema:[{key:'contractNo',label:'契約番号',required:true,maxLength:200},{key:'goods',label:'商品名',required:true,maxLength:4000},...['quantity','unitPrice','total'].map((key,i)=>({key,label:['数量','単価','明細金額'][i],numeric:true,required:key==='quantity',allowZero:key!=='quantity',maxLength:64}))]}})
  }
  return r.fulfill({json:{rows:[],total:0,unreadCount:0}})
 })
 await page.goto('/exports/results/invoice-source/23/edit')
 const q=page.getByLabel('数量',{exact:true}),p=page.getByLabel('単価',{exact:true}),t=page.getByLabel('明細金額',{exact:true}),save=page.getByRole('button',{name:'更新',exact:true})
 await expect(t).toHaveValue('180');await expect(save).toBeDisabled()
 await page.getByLabel('商品名',{exact:true}).fill('Corrected machine');await expect(t).toHaveValue('180')
 await q.fill('3');await expect(t).toHaveValue('300');await save.click();await expect(page.locator('.edit-message')).toBeVisible();expect(writes.at(-1)).toMatchObject({version:4,calculateTotal:true,fields:{quantity:'3',total:'300'}})
 await t.fill('290');await save.click();await expect.poll(()=>writes.length).toBe(2);expect(writes.at(-1).calculateTotal).toBe(false)
 await p.fill('0.1');await expect(t).toHaveValue('0.3');await p.fill('');await expect(t).toHaveValue('');await p.fill('0');await expect(t).toHaveValue('0')
 await page.getByRole('button',{name:'変更を取り消す',exact:true}).click();await expect(q).toHaveValue('2');await expect(p).toHaveValue('100');await expect(t).toHaveValue('180');await expect(save).toBeDisabled()
 await q.fill('0.1');await p.fill('0.2');await expect(t).toHaveValue('0.02')
})
