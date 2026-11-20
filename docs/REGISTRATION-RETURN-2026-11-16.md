# 登记后返回继续登记

原因：新增保存后进入 `/registrations/:id`，详情默认模块为出口管理，且「一覧に戻る」只返回出口列表，没有继续登记入口。

修复：

- 新增保存成功后仍展示服务端保存后的详情，URL 增加固定来源 `from=registration`；面包屑和侧栏归入「データ登録」，不自动跳到出口管理。
- 详情底部主按钮「続けて登録」打开空白登记表，便于连续新增。已保存的记录保持不变，不携带旧值，不自动重复保存。
- 同时保留明确的「輸出管理一覧」按钮，可由用户选择查看列表。
- 在该流程编辑、更新、取消或点击详情面包屑时，来源上下文保留；刷新仍有效。
- 从出口列表打开既有记录进行编辑时，不添加登记来源，原「一覧に戻る」和既有检索条件/页码保留。
- 仅识别固定 `from=registration`，不接受任意返回 URL。保存失败保留原输入及校验、重复检查、版本和权限行为。

修改文件：

- `frontend/src/views/RegistrationForm.vue`：新增后来源及编辑返回。
- `frontend/src/views/RegistrationDetail.vue`：继续登记和显式列表入口。
- `frontend/src/components/RecordActions.vue`：手工记录编辑传递来源。
- `frontend/src/composables/pageNavigation.ts`：登记详情上下文。
- `frontend/src/components/PageNavigation.vue`：父详情面包屑保留来源。
- `frontend/tests/registration-return.spec.ts`（新增）、`business.spec.ts`：连续登记、刷新、编辑/取消及原查询返回验证。
- `tests/integration/registration_return_browser.mjs`、`deploy_registration_return.py`（新增）：真实隔离流程、公网只读与前端部署核验。

验证：前端构建通过，89 项前端回归通过。隔离系统实际连续新增两条记录，检查保存详情、刷新、编辑取消、返回空表单，无重复提交。部署只更新前端，不重启后端或公网隧道，不修改数据库/认证/保存接口。公网只读检查通过空白登记表和登录退出；当时未找到有效手工登记记录，未在实际系统验证保存详情的来源上下文，也未为了验证新增实际业务数据。该完整流程已在真实隔离 API 和页面中验证。

私有证据目录由 `backups/current-registration-return.txt` 指向，含真实流程截图、验证报告及部署 manifest。
