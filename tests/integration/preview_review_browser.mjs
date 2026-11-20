// Actual-workbook review interaction only, hard-bound to disposable QA. Never saves an import.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json'))
const {chromium,expect}=require('@playwright/test')
const out=readFileSync(resolve(root,'backups/current-preview-review-fix.txt'),'utf8').trim()
const files=resolve(root,'backups/three-workbook-import-20261116/workbooks')
const env=Object.fromEntries(readFileSync(resolve(root,'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).map(s=>s.split('=')))
function counts(){return JSON.parse(execFileSync('python',['-c',"import sys,json;sys.path.insert(0,'tests/integration');from workbook_test_support import assert_isolated,business_counts;assert_isolated();print(json.dumps(business_counts()))"],{cwd:root,encoding:'utf8'}))}
const before=counts(),base='http://127.0.0.1:8188',browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1280,height:640},reducedMotion:'reduce'})
const errors=[],saves=[],report=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST'&&/^\/api\/imports\/(packing|invoices|deadlines)$/.test(new URL(r.url()).pathname))saves.push(new URL(r.url()).pathname)})
try{
  await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill('qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(env.WORKBOOK_ADMIN_PASSWORD)
  await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
  for(const [type,input,name] of [['packing','パッキングリストExcel','パッキングリスト集計_データ取込用 (1).xlsx'],['invoice','インボイスExcel','インボイス集計_データ取込用 (1).xlsx'],['monitor','期限管理表Excel','5年間監視_データ取込用 (1).xlsx']]){
    await page.goto(base+'/import?type='+type);await page.getByLabel(input,{exact:true}).setInputFiles(resolve(files,name))
    await page.getByRole('button',{name:'プレビュー',exact:true}).click();await expect(page.locator('.import-preview-summary').filter({visible:true})).toContainText(name)
    await page.getByRole('tab',{name:/^要確認/}).filter({visible:true}).click()
    const geometry=[]
    for(const [width,height] of [[1280,640],[1440,900],[390,700],[320,640]]){
      await page.setViewportSize({width,height});await page.getByRole('button',{name:'要確認',exact:true}).filter({visible:true}).first().click()
      const dialog=page.getByRole('dialog',{name:type==='monitor'?'解析結果・原文':'原資料の確認'})
      await expect(dialog).toBeVisible();await expect(dialog).toContainText('Excel')
      const back=dialog.getByRole('button',{name:'プレビューに戻る',exact:true});await expect(back).toBeVisible()
      const rect=await back.evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:innerHeight,parent:el.closest('.el-overlay')?.parentElement?.tagName}})
      expect(rect.top).toBeGreaterThanOrEqual(0);expect(rect.bottom).toBeLessThanOrEqual(height);expect(rect.parent).toBe('BODY');geometry.push({width,height,footer:rect})
      if(width===390)await page.screenshot({path:resolve(out,`review-${type}-mobile.png`),fullPage:true})
      await back.click();await expect(dialog).not.toBeVisible()
      expect(await page.getByLabel(input,{exact:true}).evaluate(el=>el.files?.[0]?.name)).toBe(name)
    }
    await page.locator('.review-actions .el-checkbox').filter({visible:true}).click()
    await expect(page.getByRole('button',{name:type==='monitor'?'確認して保存':'原資料として保存',exact:true}).filter({visible:true})).toBeEnabled()
    await page.locator('.review-actions .el-checkbox').filter({visible:true}).click()
    report.push({type,preview:true,reviewTab:true,openedAndReturned:4,fileRetained:true,saveAvailableAfterAcknowledgement:true,geometry})
    console.log(type,'actual preview → review → return → acknowledgement passed at four viewport sizes')
  }
  expect(errors).toEqual([]);expect(saves).toEqual([]);expect(counts()).toEqual(before)
  writeFileSync(resolve(out,'actual-review-verification.json'),JSON.stringify({base,report,errors,importsSaved:saves.length,businessTablesUnchanged:true},null,2))
  console.log('PASS: real review dialogs do not trap interaction; no imports saved or business data changed')
}catch(e){await page.screenshot({path:resolve(out,'review-failure.png'),fullPage:true});console.error(String(e.message).split('Call log:')[0]);process.exitCode=1}
finally{await browser.close()}
