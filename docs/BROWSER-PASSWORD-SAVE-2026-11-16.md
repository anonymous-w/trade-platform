# 简短确认文案与浏览器保存密码（2026-11-16）

根据用户要求，确认框现在为「取込内容および要確認事項を確認しました。」。仅简化确认文字，原有来源记录模型、统计范围、关键错误/重复拦截和管理员确认保存要求不变。

登录页新增「ブラウザーにパスワードを保存」选项：

- 默认不勾选。支持 PasswordCredential / navigator.credentials.store 的安全浏览器环境中显示该选项；勾选后，只有服务器登录及身份读取成功才向浏览器密码管理器提交保存请求。
- 浏览器自行决定是否提示以及是否实际保存，须遵守其用户授权和密码管理设置。应用不把密码写入 localStorage、sessionStorage、自定义 Cookie、日志或说明文件。
- 不支持该接口的浏览器提供正常密码管理说明，仍可使用浏览器/扩展的自动填充。
- 表单提供稳定的 form id、name、POST action，以及 username/current-password autocomplete 和输入 name。提交读取原生表单值，兼容未触发 Vue input 事件的自动填充。
- 浏览器拒绝保存、用户取消或保存请求尚未结束，不阻止正常进入业务菜单。没有显示未经证实的「密码已保存」提示。
- 不请求静默登录，不添加服务器 remember-me，不延长会话；退出、过期、失败及锁定规则、CSRF 和角色权限不变。
- 密码保存针对当前站点地址。临时验收域名更换后，浏览器可能需要用户重新保存或手工选择凭据。

修改文件：

- frontend/src/views/LoginView.vue
- frontend/src/api/passwordManager.ts（新增）
- frontend/src/components/WorkbookSourceImportPanel.vue
- frontend/tests/login-password.spec.ts（新增）

验证：TypeScript/Vite 构建通过，66 项前端回归通过。新增六项测试用合成凭据和测试用浏览器接口验证默认关闭、自动填充无 input 事件、登录失败不保存、成功且勾选才请求保存、拒绝/等待不阻塞、不支持接口的回退和四种屏幕宽度；测试不调用真实密码库。

已仅更新原验收前端，后端容器和启动时间未改变。原 HTTPS 地址实际验证保存选项默认关闭、表单自动填充标记、真实登录退出以及简短确认文案。公网验证未勾选保存，不代用户把真实密码存入浏览器；未确认任何导入。实际浏览器密码库弹窗应由用户在自己的浏览器中确认，自动化验证不声称已替用户保存密码。

私有证据：`D:/platform/trade-platform-windows/backups/browser-password-save-20261116-175107`，包括 deployment.json、public-verification.json、public-login-password-option.png、public-short-confirmation.png。没有额外保存明文账号密码说明文件。

实现依据：

- https://www.chromium.org/developers/design-documents/form-styles-that-chromium-understands/
- https://www.w3.org/TR/credential-management-1/
