# Excel 原资料卡片

- 详情页折叠标题由「元セル・保存済み数式結果・結合範囲」改为「Excel原資料」。
- 使用与详情页一致的白底圆角卡片、边框、字号和内边距；增加小型文件图标，默认折叠。
- 移到「資料・登録情報」之后，先展示业务和登记资料，再提供原 Excel 核对。
- 表头「原文・保存値」简化为「Excelの値」。整列为空的公式/合并范围列不展示；存在值则继续显示。原内容、公式、合并信息不变，公式不重新计算。长文本可换行，窄屏表格内滚动。
- 修改仅涉及 `frontend/src/components/RawSourceCells.vue`、`frontend/src/views/BusinessRecordDetail.vue`。不修改后端、权限和业务数据。
- 已有详情可读性测试通过；实际 QA 浏览器检查 Packing/Invoice 在 1440、768、390、320 像素的卡片对齐、排列、默认折叠、键盘展开/收起及无页面横向溢出，检查截图。验收地址只读复查，不写入业务数据。
- 部署脚本 `tests/integration/deploy_excel_source_card.py` 仅更新前端；验证脚本 `excel_source_card_browser.mjs`。报告与截图见 `backups/current-excel-source-card.txt` 指向目录。
