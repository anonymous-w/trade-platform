# 最新三份 Excel 的导入页面简化（2026-11-16）

用户明确表示不再兼容旧表格，最终模板即已提供的最新 Packing、Invoice 和五年监视三份工作簿。

当前「データ取込み」页面调整如下：

- 只展示「パッキングリスト集計」「インボイス集計」「5年間監視データ」三类，文件选择统一为最新 .xlsx。
- 删除 Packing 页的旧 CSV 下载/导入/确认区、集装箱查询入口、旧单据列表及单据预览入口。
- 删除三个导入页顶部重复的搜索/销售/监视跳转。保存成功后的本批次结果入口继续保留。
- 原始文件下载、批次选择、历史检索和行别日志保留在默认折叠的「取込み履歴」中，主操作区只围绕选文件、预览、复核和确认保存。
- 保留必要的结构/字段/重复检查、「要確認」顶层弹窗、失败后的输入及预览保留、来源追溯；未降低校验来隐藏实际工作簿本身的警告。
- 最新工作簿内部已有的历史合并变体、原始文字和公式缓存仍按现有真实数据规则读取。不要把「不兼容旧模板」理解为删除最新文件中的这些实际明细。
- 本次只改导入界面。其他页面内部路由、数据库和仍存在的旧后端接口没有删除；旧接口不再作为此导入页提供的导入方式。

修改文件：

- frontend/src/components/PackingImportPanel.vue
- frontend/src/components/WorkbookSourceImportPanel.vue
- frontend/src/components/DeadlineImportPanel.vue
- frontend/tests/business.spec.ts

验证：TypeScript/Vite 构建通过，58 项前端测试通过。三份实际工作簿在独立 QA 中验证预览、要确认、返回和勾选，覆盖四种屏幕尺寸，无导入保存，业务表前后相同。已更新原公网验收前端并核对三类 .xlsx 选择、旧入口不存在、历史默认折叠且可展开；未重启后端、未更改业务记录，公网页面核验未上传文件。

部署与截图证据：`D:/platform/trade-platform-windows/backups/latest-excel-import-ui-20261116-161222`。其中 public-verification.json 记录原地址结果，public-packing-simplified.png、public-invoice-simplified.png、public-monitor-simplified.png 为三类当前页面截图，deployment.json 记录后端未重启核验。

当前已打开的旧页面需刷新后才能显示简化界面；更新不会自动刷新而丢弃正在预览的文件。
