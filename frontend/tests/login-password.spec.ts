import {test,expect,type Page} from '@playwright/test'

// Synthetic credentials only. Never call the real browser vault or a real authentication API.
async function setup(page:Page,mode:'available'|'unsupported'|'rejected'|'pending'='available'){
  await page.addInitScript(mode=>{
    const state=window as any;state.__passwordSaves=[]
    Object.defineProperty(window,'PasswordCredential',{configurable:true,value:mode==='unsupported'?undefined:class{
      id:string;password:string;type='password'
      constructor(data:{id:string;password:string}){this.id=data.id;this.password=data.password}
    }})
    Object.defineProperty(navigator,'credentials',{configurable:true,value:{store:(credential:any)=>{
      state.__passwordSaves.push({id:credential.id,password:credential.password})
      if(mode==='rejected')return Promise.reject(new DOMException('Synthetic browser refusal','NotAllowedError'))
      if(mode==='pending')return new Promise(()=>{})
      return Promise.resolve()
    }}})
  },mode)
  const state={loggedIn:false,failLogin:false,bodies:[] as string[],errors:[] as string[]}
  page.on('pageerror',e=>state.errors.push(e.message))
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname
    if(!path.startsWith('/api/'))return route.continue()
    if(path==='/api/auth/csrf')return route.fulfill({json:{token:'synthetic-csrf'}})
    if(path==='/api/auth/login'){
      state.bodies.push(route.request().postData()||'')
      if(state.failLogin)return route.fulfill({status:401,json:{error:'ユーザーIDまたはパスワードが正しくありません'}})
      state.loggedIn=true;return route.fulfill({json:{ok:true}})
    }
    if(path==='/api/auth/logout'){state.loggedIn=false;return route.fulfill({json:{ok:true}})}
    if(path==='/api/auth/me')return route.fulfill(state.loggedIn?{json:{username:'synthetic-user',roles:['ROLE_ADMIN']}}:{status:401,json:{error:'session expired'}})
    if(path.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],unreadCount:0}})
    return route.fulfill({json:{rows:[],total:0}})
  })
  await page.goto('/login')
  return state
}
async function enter(page:Page){
  await page.getByLabel('ユーザーID',{exact:true}).fill('synthetic-user')
  await page.getByLabel('パスワード',{exact:true}).fill('synthetic-only-password')
}

test('password-manager form accepts native autofill without input events and saving is opt-in',async({page})=>{
  const state=await setup(page),form=page.locator('#login-form')
  await expect(form).toHaveAttribute('action','/api/auth/login');await expect(form).toHaveAttribute('method','post')
  await expect(page.getByLabel('ユーザーID',{exact:true})).toHaveAttribute('name','username')
  await expect(page.getByLabel('ユーザーID',{exact:true})).toHaveAttribute('autocomplete','username')
  await expect(page.getByLabel('パスワード',{exact:true})).toHaveAttribute('name','password')
  await expect(page.getByLabel('パスワード',{exact:true})).toHaveAttribute('autocomplete','current-password')
  await expect(page.getByRole('checkbox',{name:'パスワードを保存'})).not.toBeChecked()
  await page.getByLabel('ユーザーID',{exact:true}).evaluate((el:HTMLInputElement)=>{el.value='synthetic-user'})
  await page.getByLabel('パスワード',{exact:true}).evaluate((el:HTMLInputElement)=>{el.value='synthetic-only-password'})
  await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
  expect(new URLSearchParams(state.bodies[0]).get('password')).toBe('synthetic-only-password')
  expect(await page.evaluate(()=>(window as any).__passwordSaves)).toEqual([])
  expect(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage})+document.cookie)).not.toContain('synthetic-only-password')
  expect(state.errors).toEqual([])
})

test('browser saving occurs only after an opted-in successful sign-in, never after failure',async({page})=>{
  const state=await setup(page);state.failLogin=true;await enter(page)
  await page.locator('.login-password-options .el-checkbox').click()
  await page.getByRole('button',{name:'ログイン',exact:true}).click()
  await expect(page.getByText('ユーザーIDまたはパスワードが正しくありません',{exact:true})).toBeVisible()
  expect(await page.evaluate(()=>(window as any).__passwordSaves)).toEqual([])
  state.failLogin=false;await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
  expect(await page.evaluate(()=>(window as any).__passwordSaves)).toEqual([{id:'synthetic-user',password:'synthetic-only-password'}])
  expect(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage})+document.cookie)).not.toContain('synthetic-only-password')
  await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByLabel('パスワード',{exact:true})).toHaveValue('')
  expect(state.errors).toEqual([])
})

for(const mode of ['rejected','pending'] as const)test(`browser save ${mode} does not block successful authentication`,async({page})=>{
  const state=await setup(page,mode);await enter(page);await page.locator('.login-password-options .el-checkbox').click()
  await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
  expect(await page.evaluate(()=>(window as any).__passwordSaves.length)).toBe(1)
  expect(state.errors).toEqual([])
})

test('unsupported browsers retain normal password-manager autofill and authentication',async({page})=>{
  const state=await setup(page,'unsupported')
  await expect(page.getByRole('checkbox',{name:'パスワードを保存'})).toHaveCount(0)
  await expect(page.locator('.password-save-help')).toContainText('ブラウザーのパスワード管理機能')
  await enter(page);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
  expect(await page.evaluate(()=>(window as any).__passwordSaves)).toEqual([])
  expect(state.errors).toEqual([])
})

test('save-password option stays readable across screen sizes',async({page})=>{
  await setup(page)
  for(const width of [320,390,768,1920]){
    await page.setViewportSize({width,height:800})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await expect(page.locator('.login-password-options .el-checkbox')).toBeVisible()
  }
})
