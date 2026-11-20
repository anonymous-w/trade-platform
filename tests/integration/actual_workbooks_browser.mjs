// Real browser + real isolated HTTP API. No success fixtures and no real-system URLs.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
const require=createRequire(resolve(root,'frontend/package.json'))
const {chromium,expect}=require('@playwright/test')
const out=resolve(root,'backups/three-workbook-import-20261116')
const env=Object.fromEntries(readFileSync(resolve(root,'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).map(s=>s.split('=')))
const base='http://127.0.0.1:8188'
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}})
const errors=[],warnings=[],report=[]
page.on('pageerror',e=>errors.push(e.message));page.on('console',msg=>{if(msg.type()==='warning'&&/Failed to resolve component/.test(msg.text()))warnings.push(msg.text())})
const cases=[
  {type:'packing',label:'パッキングリスト集計',input:'パッキングリストExcel',name:'パッキングリスト集計_データ取込用 (1).xlsx',endpoint:'packing',count:2718,contract:'SNKDK001'},
  {type:'invoice',label:'インボイス集計',input:'インボイスExcel',name:'インボイス集計_データ取込用 (1).xlsx',endpoint:'invoices',count:498,contract:'SNKDK001'},
  {type:'monitor',label:'5年間監視データ',input:'期限管理表Excel',name:'5年間監視_データ取込用 (1).xlsx',endpoint:'deadlines',count:2,contract:'SDK11'}
]
try{
  await page.goto(base+'/login')
  await page.getByLabel('ユーザーID',{exact:true}).fill('qa_admin')
  await page.getByLabel('パスワード',{exact:true}).fill(env.WORKBOOK_ADMIN_PASSWORD)
  await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
  for(const item of cases){
    await page.goto(base+'/import?type='+item.type)
    await expect(page.getByRole('radio',{name:item.label,exact:true})).toBeChecked()
    const input=page.getByLabel(item.input,{exact:true});await input.setInputFiles(resolve(out,'workbooks',item.name))
    const previewResponse=page.waitForResponse(r=>r.url()===base+`/api/imports/${item.endpoint}/preview`&&r.request().method()==='POST')
    await page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true}).click()
    const response=await previewResponse;expect(response.status()).toBe(200);const preview=await response.json()
    expect(preview.rowCount).toBe(item.count);expect(preview.canImport).toBe(true);expect(preview.duplicates).toHaveLength(0)
    const summary=page.locator('.import-preview-summary').filter({visible:true});await expect(summary).toContainText(item.name);await expect(summary).toContainText(preview.sheetName)
    const save=page.getByRole('button',{name:item.type==='monitor'?'確認して保存':'原資料として保存',exact:true}).filter({visible:true})
    await expect(save).toBeDisabled()
    await page.locator('.review-actions .el-checkbox').filter({visible:true}).click()
    // A transport failure must retain actual preview and selected file for a real retry.
    const url=base+`/api/imports/${item.endpoint}`
    await page.route(url,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'QA：一時的な接続エラー。再試行してください。'})}),{times:1})
    await save.click()
    await expect(page.locator('.el-alert').filter({visible:true,hasText:'QA：一時的な接続エラー'})).toBeVisible()
    await expect(summary).toBeVisible();expect(await input.evaluate(el=>el.files?.[0]?.name)).toBe(item.name)
    const savedResponse=page.waitForResponse(r=>r.url()===url&&r.request().method()==='POST')
    await save.click();const savedHttp=await savedResponse;expect(savedHttp.status()).toBe(200);const saved=await savedHttp.json();expect(saved.rowCount).toBe(item.count)
    await expect(page.locator('.el-alert').filter({visible:true,hasText:`取込管理番号：${saved.batchId}`})).toBeVisible()
    await page.getByRole('button',{name:item.type==='monitor'?'取込データの監視記録を確認':'取込データの検索結果を確認',exact:true}).click()
    await expect(page).toHaveURL(new RegExp(`${item.type==='monitor'?'/monitor':'/exports'}\\?.*batch=${saved.batchId}`))
    await expect(page.locator('.content')).toContainText(item.name)
    const table=page.locator(item.type==='monitor'?'.el-table':item.type==='packing'?'.packing-results':'.invoice-results').first()
    await expect(table.locator('.el-table__body-wrapper tbody tr')).toHaveCount(item.type==='monitor'?2:20)
    if(item.type==='monitor')await expect(table).toContainText('取込元')
    else await expect(table.locator('.el-table__header-wrapper')).not.toContainText('取込元')
    await page.getByLabel('契約番号',{exact:true}).fill(item.contract)
    await page.getByRole('button',{name:'検索',exact:true}).click()
    await expect(table.locator('.el-table__body-wrapper tbody tr').first()).toContainText(item.contract)
    await expect(page.locator('.el-message')).toHaveCount(0,{timeout:10000})
    await page.screenshot({path:resolve(out,`actual-${item.type}-search.png`),fullPage:true})
    await table.getByRole('button',{name:'詳細',exact:true}).first().click()
    await expect(page).toHaveURL(item.type==='monitor'?/\/monitor\/\d+$/:/\/exports\/results\/(source|invoice-source)\/\d+$/)
    const detail=page.locator(item.type==='monitor'?'.content':'.business-detail')
    await expect(detail).toContainText(item.contract)
    await expect(detail).toContainText(item.name)
    if(item.type==='invoice'){await expect(detail).toContainText('4500000');await expect(detail).toContainText('9000000')}
    expect(await page.locator('.content').innerText()).not.toContain('rawCells')
    await page.screenshot({path:resolve(out,`actual-${item.type}-detail.png`),fullPage:true})
    for(const width of [1920,1024,768,390,320]){
      await page.setViewportSize({width,height:900})
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    }
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(out,`actual-${item.type}-mobile.png`),fullPage:true})
    await page.setViewportSize({width:1440,height:1000})
    await page.goto(base+'/import?type='+item.type)
    await page.getByLabel(item.input,{exact:true}).setInputFiles(resolve(out,'workbooks',item.name))
    await page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true}).click()
    await expect(page.locator('.el-alert').filter({visible:true,hasText:'同一のファイル、または同一内容のデータが登録済みです'})).toBeVisible()
    if(item.type!=='monitor')await expect(page.getByRole('button',{name:'原資料として保存',exact:true}).filter({visible:true})).toBeDisabled()
    await page.screenshot({path:resolve(out,`actual-${item.type}-duplicate-preview.png`),fullPage:true})
    report.push({type:item.type,preview:{rows:preview.rowCount,contracts:preview.contractCount,reviewRows:preview.reviewRows,errors:preview.errorCount},saved,search:true,details:true,duplicateWarning:true,failureRetainsFileAndPreview:true,responsiveWidths:[1920,1024,768,390,320]})
    console.log(item.type,'real browser import, batch',saved.batchId,'and search passed')
  }
  await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/)
  expect(errors).toEqual([]);expect(warnings).toEqual([])
  writeFileSync(resolve(out,'actual-browser-results.json'),JSON.stringify({base,report,errors,unresolvedComponents:warnings,logout:true},null,2))
  console.log('PASS: all three actual browser import workflows and logout')
}catch(e){await page.screenshot({path:resolve(out,'actual-browser-failure.png'),fullPage:true});console.error(String(e.message).split('Call log:')[0]);process.exitCode=1}
finally{await browser.close()}
