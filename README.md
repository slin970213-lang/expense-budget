# 收支预算本

按板块管理个人收入、支出和月度额度的轻量账本。项目同时包含：

- `web/`：可添加到手机主屏幕的 PWA 网页版，推荐日常使用
- 根目录：微信原生小程序版本，适合后续发布到微信

## 重要记录

- GitHub 用户名：`slin970213-lang`
- GitHub 主页：<https://github.com/slin970213-lang>
- 公开仓库：<https://github.com/slin970213-lang/expense-budget>
- GitHub Pages 手机地址（已上线）：<https://slin970213-lang.github.io/expense-budget/>

## 手机怎么使用

详细步骤见 [手机使用说明.md](./手机使用说明.md)。

最简单的日常操作：

1. 点底部“额度”，设置日常支出、房贷/还款、出差的每月额度。
2. 回到“预算”，点对应板块或中间“＋”记账。
3. 输入金额，选板块，填一句备注，点保存。
4. 点“明细”查看、筛选或修改记录。

PWA 数据保存在当前手机浏览器本地。不要清理该网站的站点数据；更换手机或浏览器后，本地记录不会自动出现。

## 已实现功能

- 预算看板：本月收入、支出、结余和总预算剩余
- 支出模块：日常支出、房贷/还款、出差
- 每个模块分别显示额度、已用、剩余、进度和超额提醒
- 收入分类：工资薪酬、奖金、副业/兼职、其他收入
- 记录、编辑、删除收支明细
- CSV/TSV 账单导入：自动识别日期、金额、收支方向和常见分类，预览后可调整并去重
- 按月份查看和设置额度，不同月份互不影响
- 明细按全部、支出、收入筛选
- 金额以“分”存储，避免小数金额误差
- PWA 支持离线打开、主屏幕图标和独立窗口运行

导入入口位于“明细”页，支持微信、支付宝和银行导出的 CSV/TSV/TXT 文本账单，也提供标准 CSV 模板。不直接支持 XLSX 或 PDF，需先在表格软件中另存为 CSV。

## 部署到 GitHub Pages

仓库创建工作流已包含在 `.github/workflows/pages.yml`。当项目推送到 `main` 分支后，工作流会把 `web/` 发布为 GitHub Pages。

首次启用时还需要在仓库中确认：

1. 进入 `Settings → Pages`。
2. 将 `Source` 选择为 `GitHub Actions`。
3. 等待 “Deploy phone app to GitHub Pages” 工作流完成。

## 本地预览 PWA

```bash
python3 -m http.server 4173 --directory web
```

浏览器打开 `http://127.0.0.1:4173`。

## 微信小程序版本

1. 打开微信开发者工具。
2. 导入本目录。
3. 测试时可使用 `touristappid`，正式真机预览需填写自己的微信小程序 AppID。

手机直接使用优先选择 GitHub Pages 的 PWA 版本，不需要配置微信 AppID。

## 测试

```bash
node tests/store.test.js
node --check web/app.js
node --check web/sw.js
```
