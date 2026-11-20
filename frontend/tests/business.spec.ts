import {test,expect,type Page} from '@playwright/test'

// Transport fixtures only: the production UI always reads the real API.
async function setup(page:Page){
  const state={loggedIn:true,failSave:false,expireQuery:false,requests:[] as {path:string;method:string;body:any;params:URLSearchParams}[],errors:[] as string[]}
  page.on('pageerror',e=>state.errors.push(e.message))
  const record={id:31,contractNo:'C-001',equipmentName:'Machine',quantity:'1.250000',volumeM3:'0.123456',version:1}
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname,method=request.method()
    if(!path.startsWith('/api/'))return route.continue()
    const body=request.headers()['content-type']?.includes('application/json')?request.postDataJSON():null
    state.requests.push({path,method,body,params:url.searchParams})
    if(path==='/api/auth/csrf')return route.fulfill({json:{token:'test-token'}})
    if(path==='/api/auth/login'){state.loggedIn=true;return route.fulfill({json:{ok:true}})}
    if(path==='/api/auth/logout'){state.loggedIn=false;return route.fulfill({json:{ok:true}})}
    if(path==='/api/auth/me')return route.fulfill(state.loggedIn?{json:{username:'test-admin',roles:['ROLE_ADMIN']}}:{status:401,json:{error:'login required'}})
    if(path.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],unreadCount:0,hasMore:false}})
    if(path==='/api/business-exports'){
      if(state.expireQuery){state.loggedIn=false;return route.fulfill({status:401,json:{error:'session expired'}})}
      const row=url.searchParams.get('type')==='invoice'?{kind:'invoice',record_id:44,export_id:7,contract_no:'C-001',sequence_no:'2',equipment_name:'Invoice machine',model_no:'NX76',manufacturer:'Maker',manufacturing_date:null,quantity:'1.000',quantity_unit:'SET',unit_price:'4500000.00',line_amount:'4500000.00',currency_code:'JPY',contract_total:null,contract_party:null}:{kind:'registration',record_id:31,contract_no:'C-001',sequence_no:null,equipment_name:'Machine',quantity:'1.250000'}
      return route.fulfill({json:{rows:[row],total:41}})
    }
    if(path==='/api/business-exports/details/registration/31')return route.fulfill({json:{kind:'registration',view:'packing',record:{kind:'registration',record_id:'31',contract_no:'C-001',sequence_no:null,equipment_name:'Machine',quantity:'1.250000',manufacturer:'DETAIL-ONLY MAKER',freight_amount:null,file_name:null},sections:[{key:'registration',title:'手入力データ（全列）',rows:[{registration_id:'31',contract_no:'C-001',quantity:'1.250000',version:'1',created_by:'test-admin'}]}]}})
    if(path==='/api/export-registrations'&&method==='POST'){
      if(state.failSave)return route.fulfill({status:409,json:{error:'同じ契約番号の記録があります。既存記録を確認してください。'}})
      Object.assign(record,body);return route.fulfill({json:record})
    }
    if(path==='/api/export-registrations/31'){
      if(method==='PUT'){Object.assign(record,body);record.version++}
      return route.fulfill({json:record})
    }
    if(path==='/api/deadlines')return route.fulfill({json:{rows:[{permit_id:9,contract_no:'C-001',product_name:'Machine',years_json:'[{"year":1,"due":"2027-02-03","text":"原文の年間記載"}]'}],total:1}})
    if(path==='/api/imports/packing/preview')return route.fulfill({json:{rows:[],reviewSamples:[],rowCount:1,contractCount:1,reviewRows:0,errorCount:0,canImport:true,fileHash:'test',validationToken:'preview-proof',sheetName:'Packing Source',duplicates:[]}})
    if(path==='/api/imports/packing'&&method==='POST')return route.fulfill({json:{batchId:5,rowCount:1,contractCount:1,reviewRows:0}})
    if(path==='/api/imports/deadlines/preview')return route.fulfill({status:400,json:{error:'行5：有効期限の形式を確認してください'}})
    if(path==='/api/imports/csv')return route.fulfill({json:{createdExports:1,packingRows:1}})
    if(['/api/imports/packing/batches','/api/imports/invoices/batches','/api/records/documents','/api/records/monitoring'].includes(path))return route.fulfill({json:[]})
    return route.fulfill({json:{rows:[],total:0}})
  })
  return state
}
const writes=(state:Awaited<ReturnType<typeof setup>>)=>state.requests.filter(r=>r.path.startsWith('/api/export-registrations')&&['POST','PUT'].includes(r.method))

for(const type of ['packing','invoice'] as const)test(`${type}: result list shows business columns while source information remains in details`,async({page})=>{
  const state=await setup(page),kind=type==='packing'?'source':'invoice-source'
  const record={kind,record_id:23,contract_no:'SCN023',equipment_name:'Machine',model_no:'AP3L',part_name:'本体',quantity:'1',volume_m3:'6.2054999999999998',unit_price:'4500000',line_amount:'4500000',currency_code:'JPY',source_batch_id:8,source_file_name:'source.xlsx',source_sheet_name:'元データ',source_row:2180}
  await page.route('**/api/business-exports?*',route=>route.fulfill({json:{rows:[record],total:1}}))
  await page.route(`**/api/business-exports/details/${kind}/23`,route=>route.fulfill({json:{kind,view:type,record,sections:[{key:'source',title:'原資料',rows:[{batch_id:'8',source_row:'2180',data:JSON.stringify({warnings:[],rawCells:{}})}]},{key:'batch',title:'取込み情報',rows:[{batch_id:'8',file_name:'source.xlsx',sheet_name:'元データ'}]}]}}))
  await page.goto('/exports?type='+type)
  const table=page.locator(type==='packing'?'.packing-results':'.invoice-results')
  await expect(table).toContainText('SCN023')
  for(const metadata of ['取込元','原資料・未確認','source.xlsx','取込管理番号：8'])await expect(table).not.toContainText(metadata)
  await expect(table.getByRole('button',{name:'詳細',exact:true})).toBeVisible()
  await table.getByRole('button',{name:'詳細',exact:true}).click()
  await expect(page.locator('.detail-provenance')).toContainText('source.xlsx')
  for(const metadata of ['取込管理番号','8','元データ','2180'])await expect(page.locator('.detail-provenance')).toContainText(metadata)
  await expect(page.locator('.detail-summary')).not.toContainText('原資料・未確認')
  expect(state.errors).toEqual([])
})

test('latest Excel import page removes legacy controls and keeps traceable history collapsed',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/imports/packing/batches',route=>route.fulfill({json:[{batch_id:8,file_name:'latest.xlsx',row_count:1,contract_count:1}]}))
  await page.goto('/import?type=packing')
  for(const old of ['CSVを取込む','コンテナ記載を検索','パッキングリスト集計を検索','原票を見る'])await expect(page.getByRole('button',{name:old,exact:true})).toHaveCount(0)
  await expect(page.getByText('登録済み書類（最新80件）',{exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'元ファイル',exact:true})).toHaveCount(0)
  await page.getByText('取込み履歴（最新50件）',{exact:true}).click()
  await expect(page.getByRole('button',{name:'元ファイル',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'検索結果',exact:true}).click()
  await expect(page).toHaveURL(/type=packing&source=packing&batch=8/)
  for(const [type,label] of [['packing','パッキングリストExcel'],['invoice','インボイスExcel'],['monitor','期限管理表Excel']]){
    await page.goto('/import?type='+type)
    const file=page.getByLabel(label,{exact:true});await expect(file).toHaveAttribute('accept','.xlsx')
    await file.setInputFiles({name:'old.xls',mimeType:'application/vnd.ms-excel',buffer:Buffer.from('old format')})
    await expect(page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true})).toBeDisabled()
    for(const old of ['販売管理で検索','5年間監視で検索','CSVを取込む'])await expect(page.getByRole('button',{name:old,exact:true})).toHaveCount(0)
  }
  expect(state.requests.filter(r=>r.path==='/api/records/documents')).toHaveLength(0)
  expect(state.requests.filter(r=>r.path==='/api/imports/csv')).toHaveLength(0)
  expect(state.errors).toEqual([])
})

for(const kind of ['packing','invoice','monitor'] as const)test(`${kind}: long review dialog has an accessible return action and does not trap the preview`,async({page})=>{
  const state=await setup(page)
  const row={sourceRow:5,endRow:7,contractNo:'REVIEW-1',equipmentName:'Machine',goods:'Machine',productName:'Machine',modelNo:'NX76',warnings:Array.from({length:18},(_,i)=>`Excel ${i+5}行：原資料の値と記載内容を確認してください。`),errors:[],rawCells:{M:{value:'6.2054999999999998',formula:'I5*J5*K5',mergedRange:''}},raw:{},years:Array.from({length:5},(_,i)=>({year:i+1,rawText:'年度の原文\n補足記載\n確認が必要です',dueDate:null,plannedDate:null,completedDate:null}))}
  const endpoint=kind==='monitor'?'deadlines':kind==='invoice'?'invoices':'packing'
  await page.route(`**/api/imports/${endpoint}/preview`,route=>route.fulfill({json:{fileName:'review.xlsx',fileHash:'review-hash',validationToken:'review-proof',previewToken:'monitor-proof',sheetName:'元データ',rowCount:1,contractCount:1,reviewRows:1,errorCount:0,canImport:true,duplicates:[],rows:kind==='monitor'?[{data:row,action:'ADD',invalid:false}]:[row]}}))
  await page.setViewportSize({width:1280,height:640})
  await page.goto('/import?type='+kind)
  await page.getByLabel(kind==='packing'?'パッキングリストExcel':kind==='invoice'?'インボイスExcel':'期限管理表Excel',{exact:true}).setInputFiles({name:'review.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('transport fixture')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).click()
  const open=page.getByRole('button',{name:'要確認',exact:true}),dialog=page.getByRole('dialog',{name:kind==='monitor'?'解析結果・原文':'原資料の確認'})
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:640})
    await open.click();await expect(dialog).toContainText('REVIEW-1')
    const back=dialog.getByRole('button',{name:'プレビューに戻る',exact:true})
    await expect(back).toBeVisible()
    expect(await back.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})).toBe(true)
    expect(await dialog.evaluate(el=>el.closest('.el-overlay')?.parentElement?.tagName)).toBe('BODY')
    expect(await dialog.locator('.el-dialog__body').evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true)
    await back.click();await expect(dialog).not.toBeVisible()
    await expect(page.locator('.import-preview-summary')).toContainText('review.xlsx')
  }
  await page.locator('.review-actions .el-checkbox').click()
  await expect(page.getByRole('button',{name:kind==='monitor'?'確認して保存':'原資料として保存',exact:true})).toBeEnabled()
  expect(await page.getByLabel(kind==='packing'?'パッキングリストExcel':kind==='invoice'?'インボイスExcel':'期限管理表Excel',{exact:true}).evaluate((el:HTMLInputElement)=>el.files?.[0]?.name)).toBe('review.xlsx')
  expect(state.requests.filter(r=>r.path===`/api/imports/${endpoint}`&&r.method==='POST')).toHaveLength(0)
  expect(state.errors).toEqual([])
})

test('invoice source import retains a failed confirmation and sends the server preview proof on retry',async({page})=>{
  const state=await setup(page);let saves=0,body=''
  const preview={fileName:'invoice.xlsx',fileHash:'invoice-hash',validationToken:'server-signed-proof',sheetName:'インボイス集計_元データ',headerRow:3,headers:{goods:'D：GOODS'},rowCount:1,contractCount:1,reviewRows:1,errorCount:0,canImport:true,duplicates:[],rows:[{sourceRow:4,contractNo:'INV-1',goods:'Machine',modelNo:'NX76',unitPrice:'9007199254740993.12345678',total:null,contractTotal:null,warnings:['Excel 4行 K4：保存済みの数式結果がありません'],errors:[],rawCells:{K:{value:'',formula:'I4*J4',mergedRange:''}}}]}
  await page.route('**/api/imports/invoices/preview',route=>route.fulfill({json:preview}))
  await page.route('**/api/imports/invoices',route=>{body=route.request().postData()||'';saves++;return route.fulfill(saves===1?{status:503,json:{error:'保存失敗：再試行してください'}}:{json:{batchId:7,rowCount:1,contractCount:1,reviewRows:1}})})
  await page.goto('/import?type=invoice')
  await page.getByLabel('インボイスExcel',{exact:true}).setInputFiles({name:'invoice.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('transport regression fixture')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).click()
  await expect(page.locator('.import-preview-summary')).toContainText('invoice.xlsx')
  await page.getByRole('button',{name:'要確認',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'原資料の確認'})).toContainText('9007199254740993.12345678')
  await expect(page.getByRole('dialog')).toContainText('K4：保存済みの数式結果がありません')
  await page.getByRole('dialog').getByRole('button',{name:'Close this dialog'}).click()
  await page.locator('.review-actions .el-checkbox').click()
  await page.getByRole('button',{name:'原資料として保存',exact:true}).click()
  await expect(page.locator('.el-alert').filter({hasText:'保存失敗'})).toBeVisible()
  await expect(page.locator('.import-preview-summary')).toBeVisible()
  expect(await page.getByLabel('インボイスExcel',{exact:true}).evaluate((el:HTMLInputElement)=>el.files?.[0]?.name)).toBe('invoice.xlsx')
  await page.getByRole('button',{name:'原資料として保存',exact:true}).click()
  expect(body).toContain('server-signed-proof');expect(body).toContain('invoice-hash')
  await page.getByRole('button',{name:'取込データの検索結果を確認'}).click()
  await expect(page).toHaveURL(/type=invoice&source=invoice&batch=7/)
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/business-exports').at(-1)?.params.get('batch')).toBe('7')
  expect(state.errors).toEqual([])
})

test('source preview blocks critical errors and duplicate content while keeping original row diagnostics',async({page})=>{
  const state=await setup(page);let duplicate=false
  await page.route('**/api/imports/invoices/preview',route=>route.fulfill({json:{fileName:'invoice.xlsx',fileHash:'x',sheetName:'インボイス集計_元データ',rowCount:1,contractCount:0,reviewRows:0,errorCount:duplicate?0:1,canImport:duplicate,duplicates:duplicate?[{batch_id:4,file_name:'saved.xlsx'}]:[],rows:[{sourceRow:4,contractNo:'',goods:'Machine',errors:duplicate?[]:['Excel 4行：契約番号が未記入です'],warnings:[]}]}}))
  await page.goto('/import?type=invoice')
  const input=page.getByLabel('インボイスExcel',{exact:true});await input.setInputFiles({name:'invoice.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('fixture')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).click()
  await expect(page.locator('.review-actions').getByRole('checkbox')).toBeDisabled()
  await expect(page.getByRole('button',{name:'原資料として保存',exact:true})).toBeDisabled()
  await page.getByRole('button',{name:'エラー',exact:true}).click()
  await expect(page.getByRole('dialog')).toContainText('Excel 4行：契約番号が未記入です')
  await page.getByRole('dialog').getByRole('button',{name:'Close this dialog'}).click()
  duplicate=true;await page.getByRole('button',{name:'プレビュー',exact:true}).click()
  await expect(page.locator('.duplicate-batches')).toContainText('取込管理番号：4')
  await expect(page.locator('.duplicate-batches')).toContainText('ファイル名：saved.xlsx')
  await expect(page.getByRole('button',{name:'原資料として保存',exact:true})).toBeDisabled()
  expect(state.requests.filter(r=>r.path==='/api/imports/invoices'&&r.method==='POST')).toHaveLength(0)
  expect(state.errors).toEqual([])
})

test('home has precisely four ordered modules, protected entry, default login and logout',async({page})=>{
  const state=await setup(page);state.loggedIn=false
  await page.goto('/home')
  await expect(page).toHaveURL(/\/login\?redirect=/)
  await page.getByLabel('ユーザーID',{exact:true}).fill('test-admin')
  await page.getByLabel('パスワード',{exact:true}).fill('test-pass')
  await page.getByRole('button',{name:'ログイン',exact:true}).click()
  await expect(page).toHaveURL(/\/home$/)
  await expect(page.getByRole('heading',{name:'業務メニュー',exact:true})).toBeVisible()
  await expect(page.locator('.business-card h2')).toHaveText(['輸出管理一覧','データ取込み','データ登録','5年間監視記載'])
  await expect(page.locator('.main-menu .el-menu-item')).toHaveText(['輸出管理一覧','データ取込み','データ登録','5年間監視記載'])
  await expect(page.getByText('輸出管理システム © 2026',{exact:true})).toBeVisible()
  for(const [title,target] of [['輸出管理一覧','exports'],['データ取込み','import'],['データ登録','registration'],['5年間監視記載','monitor']]){
    await page.locator('.business-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click()
    await expect(page).toHaveURL(new RegExp('/'+target+'$'))
    await page.getByRole('navigation',{name:'現在の位置'}).getByText('ホーム',{exact:true}).click()
  }
  await page.getByRole('button',{name:'ログアウト',exact:true}).click()
  await expect(page).toHaveURL(/\/login$/)
  expect(state.errors).toEqual([])
})

test('four export filters, result switching, applied pagination, clear and details',async({page})=>{
  const state=await setup(page)
  await page.goto('/exports')
  for(const [label,value] of [['契約番号','C-001'],['設備名称','Machine'],['型番','M%_'],['メーカー','SNK']])await page.getByLabel(label,{exact:true}).fill(value)
  await page.getByRole('button',{name:'検索',exact:true}).click()
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/business-exports').at(-1)?.params.get('manufacturer')).toBe('SNK')
  await page.getByRole('tab',{name:'インボイス',exact:true}).click()
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/business-exports').at(-1)?.params.get('type')).toBe('invoice')
  let params=state.requests.filter(r=>r.path==='/api/business-exports').at(-1)!.params
  expect(params.get('contract')).toBe('C-001');expect(params.get('model')).toBe('M%_');expect(params.get('equipment')).toBe('Machine')
  await page.getByLabel('契約番号',{exact:true}).fill('UNSUBMITTED')
  await page.locator('.el-pagination .el-pager').getByText('2',{exact:true}).click()
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/business-exports').at(-1)?.params.get('page')).toBe('1')
  params=state.requests.filter(r=>r.path==='/api/business-exports').at(-1)!.params;expect(params.get('contract')).toBe('C-001')
  await page.getByRole('button',{name:'クリア',exact:true}).click()
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/business-exports').at(-1)?.params.get('page')).toBe('0')
  params=state.requests.filter(r=>r.path==='/api/business-exports').at(-1)!.params
  for(const key of ['contract','equipment','model','manufacturer'])expect(params.has(key)).toBe(false)
  await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click()
  await page.getByRole('button',{name:'詳細',exact:true}).click()
  await expect(page).toHaveURL(/\/exports\/results\/registration\/31$/)
  await expect(page.locator('.business-detail')).toContainText('DETAIL-ONLY MAKER')
  await expect(page.locator('.detail-provenance')).toContainText('登録者')
  await expect(page.locator('.business-detail')).not.toContainText('created_by')
  await page.getByRole('button',{name:'一覧に戻る',exact:true}).click()
  await expect(page.getByRole('tab',{name:'パッキングリスト',exact:true})).toHaveAttribute('aria-selected','true')
  expect(state.errors).toEqual([])
})

for(const direction of [{from:'packing',to:'invoice',batch:'8',tab:'インボイス'},{from:'invoice',to:'packing',batch:'7',tab:'パッキングリスト'}])test(`${direction.from} batch scope clears on switching to independent ${direction.to} data`,async({page})=>{
 const state=await setup(page);await page.goto(`/exports?type=${direction.from}&source=${direction.from}&batch=${direction.batch}`);await expect(page.locator('.batch-scope')).toBeVisible();await page.getByLabel('契約番号',{exact:true}).fill('SCN024');await page.getByLabel('設備名称',{exact:true}).fill('Machine');await page.getByRole('button',{name:'検索',exact:true}).click();await page.getByRole('tab',{name:direction.tab,exact:true}).click();await expect.poll(()=>state.requests.filter(r=>r.path==='/api/business-exports').at(-1)?.params.get('type')).toBe(direction.to);const q=state.requests.filter(r=>r.path==='/api/business-exports').at(-1)!.params;expect(q.get('contract')).toBe('SCN024');expect(q.get('equipment')).toBe('Machine');expect(q.has('source')).toBe(false);expect(q.has('batch')).toBe(false);await expect(page.locator('.batch-scope')).toHaveCount(0);expect(state.errors).toEqual([])
})

test('an old URL cannot apply a Packing batch to the independent Invoice results',async({page})=>{
 const state=await setup(page);await page.goto('/exports?type=invoice&source=packing&batch=8');await expect(page.locator('.invoice-results')).toBeVisible();const q=state.requests.filter(r=>r.path==='/api/business-exports').at(-1)!.params;expect(q.get('type')).toBe('invoice');expect(q.has('source')).toBe(false);expect(q.has('batch')).toBe(false);await expect(page.locator('.batch-scope')).toHaveCount(0)
})

test('result views match the requested grouped packing and invoice columns and keep additional fields in details',async({page})=>{
  const state=await setup(page)
  await page.goto('/exports?type=packing')
  const packing=page.locator('.packing-results')
  await expect(packing).toBeVisible()
  for(const label of ['No.','契約番号','設備情報','設備名称','型番','分解部名称','数量','外寸（mm）','幅（W）','奥行（D）','高さ（H）','重量（kg）','体積（m³）','コンテナ','出発港','目的港','運送費','操作'])await expect(packing.getByRole('columnheader',{name:label,exact:true})).toBeVisible()
  await expect(packing.getByRole('columnheader',{name:'メーカー',exact:true})).toHaveCount(0)
  await expect(packing.getByRole('columnheader',{name:'原資料ファイル',exact:true})).toHaveCount(0)
  await page.getByRole('tab',{name:'インボイス',exact:true}).click()
  const invoice=page.locator('.invoice-results')
  await expect(invoice).toBeVisible()
  await expect(packing).toHaveCount(0)
  for(const label of ['No.','契約番号','商品名','型番','メーカー','製造年月','数量','単価（円）','明細金額（円）','契約総額','契約先','操作'])await expect(invoice.getByRole('columnheader',{name:label,exact:true})).toBeVisible()
  await expect(invoice).toContainText('4,500,000.00')
  await expect(invoice).toContainText('—')
  expect(state.errors).toEqual([])
})

test('mixed invoice currencies and quantity units stay explicit and are never relabelled as JPY or SET',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/business-exports?*',route=>route.fulfill({json:{rows:[
    {kind:'invoice',record_id:1,contract_no:'A',equipment_name:'JPY goods',quantity:'1.000',quantity_unit:'SET',unit_price:'4500000.00',line_amount:'4500000.00',currency_code:'JPY'},
    {kind:'invoice',record_id:2,contract_no:'B',equipment_name:'USD goods',quantity:'2.000',quantity_unit:'PCS',unit_price:'1.23',line_amount:'2.46',currency_code:'USD'}
  ],total:2}}))
  await page.goto('/exports?type=invoice')
  const table=page.locator('.invoice-results')
  await expect(table.getByRole('columnheader',{name:'単価（原通貨）',exact:true})).toBeVisible()
  await expect(table.getByRole('columnheader',{name:'数量',exact:true})).toBeVisible()
  await expect(table.locator('.el-table__body-wrapper')).toContainText('4,500,000.00 円')
  await expect(table.locator('.el-table__body-wrapper')).toContainText('1.23 米ドル')
  await expect(table.locator('.el-table__body-wrapper')).toContainText('2.000 個')
  expect(state.errors).toEqual([])
})

test('compact packing view shows more business fields, keeps long values accessible and works on narrow screens',async({page},info)=>{
  const state=await setup(page)
  const equipment='数控放電加工機 / EDM Machine・長い設備名称の表示確認'
  await page.route('**/api/business-exports?*',route=>route.fulfill({json:{rows:Array.from({length:20},(_,i)=>({kind:'registration',record_id:31+i,contract_no:'SCN023',sequence_no:String(i+1),equipment_name:equipment,model_no:'AP3L（S/N.: N026）',part_name:'本体 / MAIN BODY',quantity:'1',quantity_unit:'PCS',width_mm:'1500',depth_mm:'2100',height_mm:'1970',weight_kg:'4000',volume_m3:'6.2054999999999998',container_text:'40HQ*1',departure_port:'YOKOHAMA',destination_port:'Shanghai'})),total:20}}))
  await page.goto('/exports?type=packing')
  const table=page.locator('.packing-results')
  await expect(table).toContainText(equipment)
  expect(await table.locator('.el-table__header-wrapper th .cell').evaluateAll(cells=>cells.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.textContent))).toEqual([])
  expect(await page.locator('.export-search-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(4)
  expect((await page.locator('.export-search').boundingBox())!.height).toBeLessThan(270)
  const firstRow=table.locator('.el-table__body-wrapper tbody tr').first()
  const cell=firstRow.locator('td').nth(3)
  await cell.hover()
  await expect(page.getByRole('tooltip').filter({hasText:equipment})).toBeVisible()
  await page.mouse.move(0,0)
  const wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap')
  await wrap.evaluate(el=>{el.scrollLeft=700})
  const volume=firstRow.locator('td').filter({hasText:'6.2054999999999998'})
  await volume.hover()
  await expect(page.getByRole('tooltip').filter({hasText:'6.2054999999999998'})).toBeVisible()
  // Even when visually shortened, the exact stored value is preserved.
  await expect(volume).toContainText('6.2054999999999998')
  await wrap.evaluate(el=>{el.scrollLeft=0})
  await page.mouse.move(0,0)
  await page.screenshot({path:info.outputPath('compact-packing-desktop.png')})
  for(const width of [1920,768,390,320]){
    await page.setViewportSize({width,height:1000})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    expect(await page.locator('.content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
    expect(await table.getByRole('columnheader',{name:'No.',exact:true}).locator('.cell').evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(25)
  }
  await page.screenshot({path:info.outputPath('compact-packing-mobile.png')})
  await table.getByRole('button',{name:'詳細',exact:true}).first().click()
  await expect(page).toHaveURL(/\/exports\/results\/registration\/31$/)
  await expect(page.locator('.business-detail')).toContainText('DETAIL-ONLY MAKER')
  expect(state.errors).toEqual([])
})

test('packing scrolls freight normally while only the action column is fixed on the right',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/business-exports?*',route=>route.fulfill({json:{rows:[{kind:'registration',record_id:31,contract_no:'C-001',equipment_name:'Machine',freight_amount:'12345.67'}],total:1}}))
  await page.goto('/exports?type=packing')
  const table=page.locator('.packing-results'),freight=table.getByRole('columnheader',{name:'運送費',exact:true}),actions=table.getByRole('columnheader',{name:'操作',exact:true}),wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap')
  for(const width of [1920,1440,1024,768,390,320]){
    await page.setViewportSize({width,height:1000});await wrap.evaluate(el=>{el.scrollLeft=0})
    await expect.poll(()=>freight.evaluate(el=>getComputedStyle(el).position)).not.toBe('sticky');await expect.poll(()=>actions.evaluate(el=>getComputedStyle(el).position)).toBe('sticky')
    await expect(table.locator('thead th.el-table-fixed-column--right')).toHaveText(['操作'])
    const before=(await freight.boundingBox())!,actionBefore=(await actions.boundingBox())!,overflow=await wrap.evaluate(el=>el.scrollWidth-el.clientWidth)
    await wrap.evaluate(el=>{el.scrollLeft=el.scrollWidth})
    if(overflow>1)await expect.poll(async()=>(await freight.boundingBox())!.x).toBeLessThan(before.x-1)
    await expect.poll(async()=>Math.abs((await actions.boundingBox())!.x-actionBefore.x)).toBeLessThan(2)
    await expect.poll(async()=>{const f=(await freight.boundingBox())!,a=(await actions.boundingBox())!;return f.x+f.width<=a.x+1}).toBe(true)
    await expect(table.locator('.el-table__body-wrapper td.freight-column')).toHaveText('12345.67')
    expect(await page.locator('.content').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true)
  }
  expect(state.errors).toEqual([])
})

test('wide result tables have a usable drag rail clear of the last row',async({page})=>{
 await setup(page)
 await page.route('**/api/business-exports?*',r=>r.fulfill({json:{rows:Array.from({length:20},(_,i)=>({kind:'invoice-source',record_id:i+1,contract_no:'SCN'+i,equipment_name:'Machine',quantity:'1',unit_price:'100',line_amount:'100'})),total:20}}))
 await page.goto('/exports?type=packing')
 for(const type of ['packing','invoice']){
  if(type==='invoice')await page.getByRole('tab',{name:'インボイス',exact:true}).click()
  const table=page.locator(type==='packing'?'.packing-results':'.invoice-results'),wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap'),rail=page.getByRole('slider',{name:'表を左右に移動'})
  for(const width of [1024,390,320]){
   await page.setViewportSize({width,height:1000});await table.scrollIntoViewIfNeeded();await wrap.evaluate(el=>{el.scrollLeft=0;el.scrollTop=el.scrollHeight})
   await expect(rail).toBeVisible();expect((await rail.boundingBox())!.height).toBeGreaterThanOrEqual(20)
   expect(await rail.locator('..').evaluate(el=>getComputedStyle(el).borderTopWidth)).toBe('0px')
   expect(await rail.locator('..').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
   await expect(table.locator('.el-scrollbar__bar.is-horizontal')).toBeHidden()
   const end=(await table.locator('tbody tr').last().boundingBox())!,bar=(await rail.boundingBox())!;expect(end.y+end.height).toBeLessThanOrEqual(bar.y+1)
   await rail.evaluate(el=>el.scrollIntoView({block:'center'}));const handle=(await rail.boundingBox())!;await page.mouse.move(handle.x+24,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+94,handle.y+handle.height/2,{steps:5});await page.mouse.up()
   await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
   await rail.focus();await page.keyboard.press('Home');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0)
   await page.mouse.move(handle.x+24,handle.y+12);await page.mouse.down();await page.mouse.move(handle.x+handle.width+10,handle.y+12,{steps:8});await page.mouse.up()
   await expect.poll(()=>wrap.evaluate(el=>Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft))).toBeLessThanOrEqual(1)
   const header=(await table.locator('thead th.el-table-fixed-column--right').boundingBox())!,cell=(await table.locator('tbody tr').last().locator('td').last().boundingBox())!;expect(Math.abs(header.x-cell.x)).toBeLessThan(2)
   await page.mouse.move(handle.x+handle.width-24,handle.y+12);await page.mouse.down();await page.mouse.move(handle.x-10,handle.y+12,{steps:8});await page.mouse.up();await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0)
   await table.locator('.el-table__body-wrapper').hover();await page.mouse.wheel(200,0);await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
   await wrap.evaluate(el=>{el.scrollLeft=0});await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur()});await table.locator('.el-table__body-wrapper').hover();await page.keyboard.press('ArrowRight');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
   await page.keyboard.press('ArrowLeft');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0)
   const fold=page.locator('.export-search .search-card-toggle[aria-expanded="false"]');if(await fold.count())await fold.click();await page.getByLabel('契約番号',{exact:true}).focus();await expect(page.getByLabel('契約番号',{exact:true})).toBeFocused();await table.locator('.el-table__body-wrapper').hover();await page.keyboard.press('ArrowRight');expect(await wrap.evaluate(el=>el.scrollLeft)).toBe(0)
   await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur()});await page.locator('.module-title').hover();await page.keyboard.press('ArrowRight');expect(await wrap.evaluate(el=>el.scrollLeft)).toBe(0)
   await expect(table.locator('thead th.el-table-fixed-column--right')).toHaveText(['操作'])
  }
  await page.setViewportSize({width:5000,height:1000});await expect(rail).toBeHidden()
 }
})

test('held hover arrow keys scroll per frame and stop on release, pointer leave and blur',async({page})=>{
 await page.emulateMedia({reducedMotion:'no-preference'})
 await setup(page);await page.setViewportSize({width:1024,height:1000});await page.goto('/exports?type=packing')
 const table=page.locator('.packing-results'),wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap')
 await table.locator('.el-table__body-wrapper').hover();await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur()});await wrap.evaluate(el=>el.scrollLeft=0)
 const sample=()=>wrap.evaluate(el=>new Promise<number[]>(resolve=>{const values:number[]=[];function frame(){values.push(el.scrollLeft);if(values.length===16)resolve(values);else requestAnimationFrame(frame)}requestAnimationFrame(frame)}))
 await page.keyboard.down('ArrowRight');const positions=await sample();expect(positions.at(-1)!-positions[0]!).toBeGreaterThan(70);const steps=positions.slice(1).map((n,i)=>n-positions[i]!);expect(steps.filter(n=>n>0).length).toBeGreaterThan(8);expect(Math.max(...steps)).toBeLessThan(25)
 await page.keyboard.down('ArrowRight');await page.keyboard.up('ArrowRight');const stopped=await sample();expect(Math.max(...stopped)-Math.min(...stopped)).toBeLessThanOrEqual(1)
 await page.keyboard.down('ArrowLeft');await sample();await page.locator('.module-title').hover();const left=await sample();expect(Math.max(...left)-Math.min(...left)).toBeLessThanOrEqual(1);await page.keyboard.up('ArrowLeft')
 await table.locator('.el-table__body-wrapper').hover();await page.keyboard.down('ArrowRight');await sample();await page.evaluate(()=>window.dispatchEvent(new Event('blur')));const blurred=await sample();expect(Math.max(...blurred)-Math.min(...blurred)).toBeLessThanOrEqual(1);await page.keyboard.up('ArrowRight')
})

test('rapid result switching discards a late invoice response instead of mixing result types',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/business-exports?*',async route=>{
    const invoice=new URL(route.request().url()).searchParams.get('type')==='invoice'
    if(invoice)await new Promise(resolve=>setTimeout(resolve,250))
    await route.fulfill({json:{rows:[{kind:invoice?'invoice':'registration',record_id:1,equipment_name:invoice?'LATE INVOICE':'CURRENT PACKING'}],total:1}})
  })
  await page.goto('/exports?type=packing')
  await expect(page.locator('.packing-results')).toContainText('CURRENT PACKING')
  const late=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/business-exports'&&new URL(r.url()).searchParams.get('type')==='invoice')
  await page.getByRole('tab',{name:'インボイス',exact:true}).click()
  await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click()
  await late
  await expect(page.locator('.packing-results')).toContainText('CURRENT PACKING')
  await expect(page.locator('.packing-results')).not.toContainText('LATE INVOICE')
  await expect(page.locator('.invoice-results')).toHaveCount(0)
  expect(state.errors).toEqual([])
})

test('source details show readable Japanese business groups, exact values and notices without raw JSON or technical columns',async({page},info)=>{
  const state=await setup(page)
  const detail={kind:'source',view:'packing',record:{kind:'source',record_id:'23',contract_no:'SCN023',sequence_no:'1',equipment_name:'数控放电加工机\n/EDM Machine',model_no:'AP3L\n（S/N.: N026)',part_name:'本体',quantity:'1',quantity_unit:'PCS',width_mm:'1500',depth_mm:'2100',height_mm:'1970',weight_kg:'4000',volume_m3:'6.2054999999999998',container_text:'40HQ*1',departure_port:'YOKOHAMA',destination_port:'Shanghai',freight_amount:null},sections:[
    {key:'source',title:'包装原資料（全列・元セル）',rows:[{source_id:'23',batch_id:'8',source_row:'2180',needs_review:'true',data:JSON.stringify({partCode:'A1',volumeM3:6.2055,warnings:['I2180: 外部参照の保存値です。参照元を確認してください','G/H列の数量と包装番号を入替えて読込みました。元資料を確認してください'],rawCells:{M:{value:'6.2054999999999998',formula:'ROUNDUP(I2180*K2180*J2180/1000000000,4)',mergedRange:''}}})}]},
    {key:'batch',title:'取込み情報（全列）',rows:[{file_name:'packing.xlsx',sheet_name:'Packing List',file_sha256:'secret-technical-hash',parser_version:'v3',created_by:'test-admin'}]}
  ]}
  await page.route('**/api/business-exports/details/source/23',route=>route.fulfill({json:detail}))
  await page.goto('/exports/results/source/23')
  const content=page.locator('.business-detail')
  for(const label of ['設備・包装情報','数量・寸法・重量','輸送情報','原資料の確認事項','資料・登録情報'])await expect(content.getByRole('heading',{name:label,exact:true})).toBeVisible()
  for(const value of ['AP3L','本体','A1','1500','2100','1970','4000','6.2054999999999998','40HQ*1','Shanghai','packing.xlsx','幅：外部参照','数量と包装番号の位置を入れ替え'])await expect(content).toContainText(value)
  for(const technical of ['rawCells','depthMm','source_id','needs_review','file_sha256','parser_version','ROUNDUP','mergedRange','secret-technical-hash','I2180','G/H列'])expect(await content.innerText()).not.toContain(technical)
  await expect(content.locator('pre')).toHaveCount(0)
  await page.screenshot({path:info.outputPath('readable-detail-desktop.png'),fullPage:true})
  for(const width of [320,390,768,1920]){
    await page.setViewportSize({width,height:900})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  }
  await page.setViewportSize({width:390,height:844})
  await page.screenshot({path:info.outputPath('readable-detail-mobile.png'),fullPage:true})
  // The old source-detail URL remains valid and uses the same readable presentation.
  await page.goto('/exports/sources/23')
  await expect(content).toContainText('A1')
  await expect(content).not.toContainText('rawCells')
  expect(state.errors).toEqual([])
})

test('invoice details separate contract signatory, invoice recipient and related business information',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/business-exports/details/invoice/44',route=>route.fulfill({json:{kind:'invoice',view:'invoice',record:{contract_no:'C-001',equipment_name:'商品A',model_no:'M1',manufacturer:'メーカーA',manufacturing_date:null,quantity:'2.000',quantity_unit:'SET',unit_price:'1.2300',line_amount:'2.4600',currency_code:'USD',contract_party:'契約会社A',contract_total:null},sections:[{key:'invoice',title:'インボイス情報（全列）',rows:[{invoice_id:'44',invoice_no:'INV-001',to_party:'宛先会社B',currency_code:'USD',total_amount:'2.4600',export_permit_no:'P-100'}]},{key:'containers',title:'コンテナ記録（全列・記録根拠）',rows:[{export_container_id:'8',container_type:'40HQ',record_basis:'DOCUMENTED',container_qty:'1'}]}]}}))
  await page.goto('/exports/results/invoice/44')
  const content=page.locator('.business-detail')
  await expect(content).toContainText('契約会社A')
  await expect(content).toContainText('米ドル')
  await expect(content).toContainText('セット')
  await expect(content).toContainText('1.2300')
  await page.getByRole('button',{name:'関連する書類・補足情報',exact:true}).click()
  for(const value of ['インボイス宛先','宛先会社B','輸出許可番号','P-100','コンテナ情報の区分','書類記載'])await expect(content).toContainText(value)
  for(const key of ['invoice_id','export_container_id','record_basis','（全列）'])await expect(content).not.toContainText(key)
  expect(state.errors).toEqual([])
})

test('malformed source metadata does not leak JSON or hide the business record',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/business-exports/details/source/24',route=>route.fulfill({json:{kind:'source',view:'packing',record:{contract_no:'C-24',equipment_name:'読取り可能な設備',quantity:'1'},sections:[{key:'source',title:'原資料',rows:[{data:'{"rawCells":invalid-json'}]}]}}))
  await page.goto('/exports/results/source/24')
  await expect(page.locator('.business-detail')).toContainText('読取り可能な設備')
  await expect(page.locator('.detail-notices')).toContainText('資料の確認事項を読み込めませんでした')
  await expect(page.locator('.business-detail')).not.toContainText('rawCells')
  expect(state.errors).toEqual([])
})

test('registration validates, preserves input on failure, creates and edits by ID/version without rounding',async({page})=>{
  const state=await setup(page)
  await page.goto('/registration?type=packing')
  await page.getByRole('button',{name:'登録',exact:true}).click()
  await expect(page.getByText('契約番号を入力してください',{exact:true})).toBeVisible()
  expect(writes(state)).toHaveLength(0)
  await page.getByLabel('契約番号',{exact:true}).fill('C-001')
  await page.getByLabel('設備名称',{exact:true}).fill('Machine')
  await page.getByLabel('数量',{exact:true}).fill('1e3')
  await page.getByRole('button',{name:'登録',exact:true}).click()
  expect(writes(state)).toHaveLength(0)
  await page.getByLabel('数量',{exact:true}).fill('1.250000')
  await page.getByLabel('体積（m³）',{exact:true}).fill('0.123456')
  state.failSave=true
  await page.getByRole('button',{name:'登録',exact:true}).click()
  await expect(page.locator('.el-alert')).toContainText('同じ契約番号')
  await expect(page.getByLabel('数量',{exact:true})).toHaveValue('1.250000')
  state.failSave=false
  await page.getByRole('button',{name:'登録',exact:true}).click()
  await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
  expect(writes(state).at(-1)!.body.weightKg).toBe('')
  await page.getByRole('button',{name:'編集',exact:true}).click()
  await expect(page).toHaveURL(/\/registrations\/31\/edit\?from=registration$/)
  await expect(page.getByLabel('数量',{exact:true})).toHaveValue('1.250000')
  await page.getByLabel('メーカー',{exact:true}).fill('SNK')
  await page.getByRole('button',{name:'更新',exact:true}).click()
  await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
  expect(writes(state).at(-1)).toMatchObject({path:'/api/export-registrations/31',method:'PUT',body:{version:1,manufacturer:'SNK',quantity:'1.250000',volumeM3:'0.123456'}})
  expect(state.errors).toEqual([])
})

test('latest Excel imports retain preview/review/results and readable failure details',async({page})=>{
  const state=await setup(page)
  await page.goto('/import?type=packing')
  await expect(page.getByRole('radio',{name:'パッキングリスト集計',exact:true})).toBeChecked()
  await page.getByLabel('パッキングリストExcel').setInputFiles({name:'packing.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('transport fixture')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true}).click()
  await expect(page.getByRole('button',{name:'原資料として保存',exact:true})).toBeDisabled()
  await page.locator('.review-actions .el-checkbox').click()
  await page.getByRole('button',{name:'原資料として保存',exact:true}).click()
  await expect(page.locator('.import-result').filter({hasText:'取込管理番号：5'})).toBeVisible()
  expect(state.requests.filter(r=>r.path==='/api/imports/csv')).toHaveLength(0)
  await page.locator('.el-radio-button').filter({hasText:'5年間監視データ'}).click()
  await page.getByLabel('期限管理表Excel').setInputFiles({name:'deadline.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('invalid test file')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true}).click()
  await expect(page.locator('.el-alert').filter({hasText:'行5：有効期限の形式を確認してください'})).toBeVisible()
  expect(state.errors).toEqual([])
})

test('monitor shows original annual records, supports details and import; expiry keeps return destination',async({page})=>{
  const state=await setup(page)
  const legacyRequests:string[]=[]
  page.on('request',request=>{if(new URL(request.url()).pathname==='/api/records/monitoring')legacyRequests.push(request.url())})
  await page.goto('/monitor')
  await expect(page.getByRole('tab')).toHaveCount(0)
  expect(legacyRequests).toHaveLength(0)
  await expect(page.getByText('原文の年間記載',{exact:false})).toBeVisible()
  await expect(page.locator('.el-table')).toContainText('2027-02-03')
  await expect(page.getByText('次回確認日',{exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'監視データを取り込む',exact:true})).toHaveCount(0)
  await page.locator('.main-menu').getByRole('menuitem',{name:'データ取込み',exact:true}).click()
  await page.locator('.import-type-switch .el-radio-button').filter({hasText:'5年間監視データ'}).click()
  await expect(page.getByRole('radio',{name:'5年間監視データ',exact:true})).toBeChecked()
  await page.goto('/exports?type=packing')
  await expect(page.getByRole('button',{name:'検索',exact:true})).toBeEnabled()
  await expect(page.locator('.el-table')).toContainText('C-001')
  state.expireQuery=true
  await page.getByRole('button',{name:'検索',exact:true}).click()
  await expect(page).toHaveURL(/\/login\?.*expired=1/)
  await expect(page.getByText('セッションが切れました。再度ログインしてください。',{exact:true})).toBeVisible()
  expect(state.errors).toEqual([])
})

test('home becomes a single column and wide tables stay inside the mobile viewport',async({page},info)=>{
  const state=await setup(page)
  await page.setViewportSize({width:390,height:844})
  await page.goto('/home')
  expect(await page.locator('.business-cards').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(1)
  await page.screenshot({path:info.outputPath('home-mobile.png'),fullPage:true})
  for(const path of ['/exports','/registration','/monitor','/import']){
    await page.goto(path)
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await expect(page.getByRole('navigation',{name:'現在の位置'}).getByText('ホーム',{exact:true})).toBeVisible()
  }
  expect(state.errors).toEqual([])
})

test('audit: import type follows URL and survives leaving and returning',async({page})=>{
  await setup(page)
  await page.goto('/import?type=exports')
  await page.locator('.el-radio-button').filter({hasText:'5年間監視データ'}).click()
  await expect(page).toHaveURL(/\/import\?type=monitor$/,{timeout:1500})
  await page.getByRole('navigation',{name:'現在の位置'}).getByText('ホーム',{exact:true}).click()
  await expect(page).toHaveURL(/\/home$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/import\?type=monitor$/)
  await expect(page.getByRole('radio',{name:'5年間監視データ',exact:true})).toBeChecked()
})

test('audit: cached container tabs respect a new source link',async({page})=>{
  await setup(page)
  await page.goto('/containers?view=records')
  await expect(page.getByRole('tab',{name:/^登録済みコンテナ/})).toHaveAttribute('aria-selected','true')
  await page.getByRole('menuitem',{name:'データ取込み',exact:true}).click()
  await expect(page.getByRole('button',{name:'コンテナ記載を検索',exact:true})).toHaveCount(0)
  await page.goto('/containers?view=packing')
  await expect(page).toHaveURL(/\/containers\?view=packing$/)
  await expect(page.getByRole('tab',{name:/^Excel取込資料/})).toHaveAttribute('aria-selected','true',{timeout:1500})
})

test('audit: deadline file selection rejects unsupported formats before preview',async({page})=>{
  const state=await setup(page)
  await page.goto('/import?type=monitor')
  await page.getByLabel('期限管理表Excel').setInputFiles({name:'not-supported.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a spreadsheet')})
  await expect(page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true})).toBeDisabled({timeout:1500})
  expect(state.requests.filter(r=>r.path==='/api/imports/deadlines/preview')).toHaveLength(0)
})

test('audit: missing monitor dates and status stay empty rather than inferred',async({page})=>{
  await setup(page)
  await page.route('**/api/deadlines/9',route=>route.fulfill({json:{record:{contract_no:'C-001',product_name:'Machine',source_data:{}},years:[{year_no:1,source_text:'記録なし'}],attachments:[]}}))
  await page.goto('/monitor/9')
  await expect(page.locator('.el-descriptions').first()).toContainText('C-001')
  await expect(page.getByText('次回確認日',{exact:true})).toHaveCount(0,{timeout:1500})
  await expect(page.locator('.el-table').first()).not.toContainText('要確認',{timeout:1500})
  await expect(page.locator('.el-table').first()).toContainText('—')
})

test('audit: viewer cannot expose import or registration write controls',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/auth/me',route=>route.fulfill({json:{username:'viewer',roles:['ROLE_USER']}}))
  await page.goto('/registration?type=packing')
  await expect(page.getByRole('button',{name:'登録',exact:true})).toBeDisabled()
  await expect(page.getByRole('button',{name:'戻る',exact:true})).toBeEnabled()
  await page.goto('/import?type=packing')
  await expect(page.locator('input[type="file"]')).toHaveCount(0)
  expect(writes(state)).toHaveLength(0)
})

test('audit: native Enter submits the associated registration form once',async({page})=>{
  const state=await setup(page)
  await page.goto('/registration?type=packing')
  await page.getByLabel('契約番号',{exact:true}).fill('C-001')
  await page.getByLabel('設備名称',{exact:true}).fill('Machine')
  await page.getByLabel('数量',{exact:true}).fill('1.250000')
  await page.getByLabel('数量',{exact:true}).press('Enter')
  await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
  expect(writes(state)).toHaveLength(1)
})

test('audit: readable deadline preview retains conditions and original cells without JSON',async({page},info)=>{
  const state=await setup(page)
  await page.route('**/api/imports/deadlines/preview',route=>route.fulfill({json:{recordCount:1,newCount:1,existingCount:0,errorCount:0,alreadyImported:false,previewToken:'review-token',rows:[{invalid:false,action:'ADD',existingId:null,data:{sourceRow:5,endRow:5,contractNo:'C-REVIEW',productName:'Review machine',modelNo:'AP3L',permitDate:null,validUntil:null,reportDueDate:null,conditions:'原文の条件内容',warnings:[],errors:[],years:[{year:1,rawText:'年度の原文'}],rawCells:{R5:'原文の条件内容'},formulas:{},merges:[]}}]}}))
  await page.goto('/import?type=monitor')
  await page.getByLabel('期限管理表Excel').setInputFiles({name:'review.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('transport fixture')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).filter({visible:true}).click()
  await page.getByRole('button',{name:'詳細',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'解析結果・原文',exact:true})
  await dialog.getByRole('button',{name:'取込み項目・元資料',exact:true}).click()
  await expect(dialog.locator('.deadline-source-fields')).toContainText('原文の条件内容')
  await expect(dialog.locator('pre')).toHaveCount(0)
  await expect(dialog).not.toContainText('rawCells')
  await dialog.getByRole('button',{name:'元セル・数式・結合範囲',exact:true}).click()
  await expect(dialog).toContainText('R5')
  await page.screenshot({path:info.outputPath('deadline-review-readable.png')})
  for(const width of [390,320]){
    await page.setViewportSize({width,height:900})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  }
  expect(state.errors).toEqual([])
})

test('audit: monitor detail failure offers retry and list return',async({page})=>{
  await setup(page);let attempts=0
  await page.route('**/api/deadlines/10',route=>route.fulfill(++attempts===1?{status:503,json:{error:'一時的に読み込めません'}}:{json:{record:{contract_no:'C-RETRY',source_data:{}},years:[],attachments:[]}}))
  await page.goto('/monitor/10')
  await expect(page.locator('.el-alert')).toContainText('一時的に読み込めません')
  await page.getByRole('button',{name:'再試行',exact:true}).click()
  await expect(page.locator('.el-descriptions').first()).toContainText('C-RETRY')
  expect(attempts).toBe(2)
  await page.getByRole('button',{name:'一覧に戻る',exact:true}).click()
  await expect(page).toHaveURL(/\/monitor$/)
})

test('audit: query errors can retry without logging out or losing the submitted filters',async({page})=>{
  const state=await setup(page);let fail=true
  await page.route('**/api/business-exports?*',route=>route.fulfill(fail?{status:503,json:{error:'一時的な検索エラー'}}:{json:{rows:[{kind:'source',record_id:1,contract_no:'SCN023',equipment_name:'Recovered machine'}],total:1}}))
  await page.goto('/exports?type=packing')
  await expect(page.locator('.el-alert')).toContainText('一時的な検索エラー')
  await page.getByLabel('契約番号',{exact:true}).fill('SCN02')
  await page.getByRole('button',{name:'検索',exact:true}).click()
  await expect(page.getByRole('button',{name:'再試行',exact:true})).toBeVisible()
  fail=false
  await page.getByRole('button',{name:'再試行',exact:true}).click()
  await expect(page.locator('.packing-results')).toContainText('Recovered machine')
  await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('SCN02')
  await expect(page).toHaveURL(/\/exports\?type=packing$/)
  expect(state.loggedIn).toBe(true);expect(state.errors).toEqual([])
})

test('audit: missing original PDF shows a readable error and can retry',async({page})=>{
  const state=await setup(page);let missing=true
  await page.route('**/api/exports/7',route=>route.fulfill({json:{documents:[{document_id:1,document_type:'OTHER',file_name:'audit.pdf'}]}}))
  await page.route('**/api/documents/1/content',route=>route.fulfill(missing?{status:404,json:{error:'Stored file is missing'}}:{contentType:'application/pdf',body:'%PDF-1.4 audit fixture'}))
  await page.goto('/exports/7/documents')
  await expect(page.getByText('原票を読み込めません',{exact:true})).toBeVisible({timeout:1500})
  await expect(page.getByRole('button',{name:'印刷',exact:true})).toBeDisabled()
  missing=false
  await page.getByRole('button',{name:'再試行',exact:true}).click()
  await expect(page.locator('.pdf-frame')).toHaveAttribute('src',/^blob:/)
  await expect(page.getByRole('button',{name:'印刷',exact:true})).toBeEnabled()
  expect(state.errors).toEqual([])
})

test('audit: last import choice wins while the route authentication check is delayed',async({page})=>{
  await setup(page);let slow=false
  await page.route('**/api/auth/me',async route=>{if(slow)await new Promise(r=>setTimeout(r,250));await route.fulfill({json:{username:'test-admin',roles:['ROLE_ADMIN']}})})
  await page.goto('/import?type=exports');slow=true
  await page.locator('.el-radio-button').filter({hasText:'5年間監視データ'}).click()
  await page.locator('.el-radio-button').filter({hasText:'パッキングリスト集計'}).click()
  await page.waitForLoadState('networkidle')
  await expect(page).toHaveURL(/\/import\?type=packing$/)
  await expect(page.getByRole('radio',{name:'パッキングリスト集計',exact:true})).toBeChecked()
})

test('audit: last result view wins while route authentication is delayed',async({page})=>{
  await setup(page);let slow=false
  await page.route('**/api/auth/me',async route=>{if(slow)await new Promise(r=>setTimeout(r,250));await route.fulfill({json:{username:'test-admin',roles:['ROLE_ADMIN']}})})
  await page.goto('/exports?type=packing')
  await expect(page.locator('.packing-results')).toContainText('Machine');slow=true
  await page.getByRole('tab',{name:'インボイス',exact:true}).click()
  await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click()
  await page.waitForLoadState('networkidle')
  await expect(page).toHaveURL(/\/exports\?type=packing$/)
  await expect(page.getByRole('tab',{name:'パッキングリスト',exact:true})).toHaveAttribute('aria-selected','true')
})

test('audit: PDF preview uses the existing expired-session redirect',async({page})=>{
  const state=await setup(page)
  await page.route('**/api/exports/7',route=>route.fulfill({json:{documents:[{document_id:2,document_type:'OTHER',file_name:'expired.pdf'}]}}))
  await page.route('**/api/documents/2/content',route=>{state.loggedIn=false;return route.fulfill({status:401,json:{error:'session expired'}})})
  await page.goto('/exports/7/documents')
  await expect(page).toHaveURL(/\/login\?.*expired=1/)
  await expect(page.getByText('セッションが切れました。再度ログインしてください。',{exact:true})).toBeVisible()
})

test('design: leaving a dirty form can keep input or discard it explicitly',async({page})=>{
  const state=await setup(page)
  await page.goto('/registration?type=packing')
  await page.getByLabel('設備名称',{exact:true}).fill('Unsaved machine')
  await page.getByRole('navigation',{name:'現在の位置'}).getByText('ホーム',{exact:true}).click()
  const prompt=page.getByRole('dialog',{name:'未保存の変更',exact:true})
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button',{name:'入力を続ける',exact:true}).click()
  await expect(page).toHaveURL(/\/registration\?type=packing$/)
  await expect(page.getByLabel('設備名称',{exact:true})).toHaveValue('Unsaved machine')
  await page.getByRole('button',{name:'戻る',exact:true}).click()
  await prompt.getByRole('button',{name:'移動する',exact:true}).click()
  await expect(page).toHaveURL(/\/home$/)
  expect(state.requests.filter(r=>r.path==='/api/export-registrations'&&r.method==='POST')).toHaveLength(0)
  expect(state.errors).toEqual([])
})

test('design: untouched edit and logout do not trigger unsaved prompts',async({page})=>{
  const state=await setup(page)
  await page.goto('/registrations/31/edit')
  await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('C-001')
  await page.getByRole('button',{name:'戻る',exact:true}).click()
  await expect(page).toHaveURL(/\/registrations\/31$/)
  await page.goto('/registration?type=packing')
  await page.getByLabel('設備名称',{exact:true}).fill('Unsaved before logout')
  await page.getByRole('button',{name:'ログアウト',exact:true}).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(state.loggedIn).toBe(false);expect(state.errors).toEqual([])
})

test('design: validation focuses the first invalid field and rapid Enter saves once',async({page})=>{
  const state=await setup(page)
  await page.goto('/registration?type=packing')
  await page.getByRole('button',{name:'登録',exact:true}).click()
  await expect(page.getByLabel('契約番号',{exact:true})).toBeFocused()
  await page.getByLabel('契約番号',{exact:true}).fill('C-NEW')
  await page.getByLabel('設備名称',{exact:true}).fill('New machine')
  await page.getByLabel('数量',{exact:true}).fill('2.500000')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/registrations\/31\?from=registration$/)
  expect(state.requests.filter(r=>r.path==='/api/export-registrations'&&r.method==='POST')).toHaveLength(1)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(state.errors).toEqual([])
})

test('design: import types load only when visited and retain selected file and preview',async({page})=>{
  const state=await setup(page)
  await page.goto('/import?type=packing')
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/imports/packing/batches').length).toBe(1)
  expect(state.requests.filter(r=>r.path==='/api/imports/deadlines/history')).toHaveLength(0)
  await page.getByLabel('パッキングリストExcel').setInputFiles({name:'keep-preview.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('transport fixture')})
  await page.getByRole('button',{name:'プレビュー',exact:true}).click()
  await expect(page.locator('.preview-summary')).toContainText('1 行')
  await page.locator('.el-radio-button').filter({hasText:'5年間監視データ'}).click()
  await expect.poll(()=>state.requests.filter(r=>r.path==='/api/imports/deadlines/history').length).toBe(1)
  await page.locator('.el-radio-button').filter({hasText:'パッキングリスト集計'}).click()
  await expect(page.locator('.preview-summary')).toBeVisible()
  await expect(page.locator('.import-file-picker').first()).toContainText('keep-preview.xlsx')
  expect(state.requests.filter(r=>r.path==='/api/imports/packing/batches')).toHaveLength(1)
  expect(state.requests.filter(r=>r.path==='/api/imports/packing/preview')).toHaveLength(1)
  expect(state.errors).toEqual([])
})

test('design: slow navigation shows progress while keeping the current page available',async({page})=>{
  const state=await setup(page);let slow=false
  await page.route('**/api/auth/me',async route=>{if(slow)await new Promise(r=>setTimeout(r,550));await route.fulfill({json:{username:'test-admin',roles:['ROLE_ADMIN']}})})
  await page.goto('/home');slow=true
  await page.locator('.business-card').filter({hasText:'輸出案件の検索'}).click()
  await expect(page.getByRole('status',{name:'ページを読み込んでいます',exact:true})).toBeVisible()
  await expect(page.getByRole('heading',{name:'業務メニュー',exact:true})).toBeVisible()
  await expect(page).toHaveURL(/\/exports$/)
  await expect(page.locator('.content')).toHaveAttribute('aria-busy','false')
  await expect(page.getByRole('status',{name:'ページを読み込んでいます',exact:true})).toHaveCount(0)
  expect(state.errors).toEqual([])
})

test('design: expired session closes an open unsaved prompt and reaches login',async({page})=>{
  const state=await setup(page)
  await page.goto('/registration?type=packing')
  await page.getByLabel('設備名称',{exact:true}).fill('Private unsaved input')
  await page.getByRole('button',{name:'戻る',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'未保存の変更',exact:true})).toBeVisible()
  state.loggedIn=false
  await page.evaluate(()=>window.dispatchEvent(new Event('session-expired')))
  await expect(page).toHaveURL(/\/login\?.*expired=1/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('セッションが切れました。再度ログインしてください。',{exact:true})).toBeVisible()
  expect(state.requests.filter(r=>r.path==='/api/export-registrations'&&r.method==='POST')).toHaveLength(0)
  expect(state.errors).toEqual([])
})

test('design: native reload protects unsaved input and normal-motion navigation stays usable',async({page})=>{
  const state=await setup(page)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/registration?type=packing')
  const equipment=page.getByLabel('設備名称',{exact:true})
  await equipment.click();await equipment.fill('Keep this through a cancelled reload')
  let warned=false
  const dismiss=async(dialog:import('@playwright/test').Dialog)=>{warned=dialog.type()==='beforeunload';await dialog.dismiss()}
  page.once('dialog',dismiss)
  // A cancelled reload emits no load event; bound that expected wait.
  await page.reload({timeout:2000}).catch(()=>undefined)
  expect(warned).toBe(true)
  await expect(equipment).toHaveValue('Keep this through a cancelled reload')
  await page.getByRole('button',{name:'クリア',exact:true}).click()
  await page.getByRole('button',{name:'戻る',exact:true}).click()
  await expect(page).toHaveURL(/\/home$/)
  await page.locator('.business-card').filter({hasText:'輸出案件の検索'}).click()
  await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click()
  await page.getByRole('button',{name:'詳細',exact:true}).click()
  await expect(page).toHaveURL(/\/exports\/results\/registration\/31$/)
  await page.getByRole('button',{name:'一覧に戻る',exact:true}).click()
  await expect(page.locator('.packing-results')).toContainText('Machine')
  expect(state.errors).toEqual([])
})


test('import defaults to Invoice first and keeps selected files when switching types',async({page})=>{
 await setup(page);await page.goto('/import');await expect(page.locator('.import-type-switch .el-radio-button')).toHaveText(['インボイス集計','パッキングリスト集計','5年間監視データ']);await expect(page.getByRole('radio',{name:'インボイス集計',exact:true})).toBeChecked();await page.getByLabel('インボイスExcel',{exact:true}).setInputFiles({name:'invoice.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('transport fixture')});await page.locator('.import-type-switch .el-radio-button').filter({hasText:'パッキングリスト集計'}).click();await expect(page.getByLabel('パッキングリストExcel',{exact:true})).toBeVisible();await expect(page).toHaveURL(/[?&]type=packing(&|$)/);await page.reload();await expect(page.getByRole('radio',{name:'パッキングリスト集計',exact:true})).toBeChecked();await page.goto('/import?type=invoice');for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
})
