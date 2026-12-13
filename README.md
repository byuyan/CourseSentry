# 课讯哨兵 CourseSentry

把课程群里的截图、通知文本、文本型 PDF，变成任务板上一条带截止时间、带原文依据、能改能删的任务。改期会更新原任务，时间撞车会提前提示。

Windows 桌面应用（Electron + React + TypeScript + SQLite），所有数据保存在本机。

## 功能

- 三种导入：拖拽截图、选择文件（PNG/JPG/PDF/TXT/MD）、粘贴文本
- 本地 OCR：tesseract.js + 中文语言包，离线识别，不上传截图
- AI 抽取：OpenAI 兼容接口，只抽任务要素；日期换算由本地代码完成
- 人工确认：字段可改、置信度可解释、原文依据高亮、改期与重复由人拍板
- 任务板：分组、筛选、搜索、完成打勾、编辑、删除、原文证据
- 改期识别：同课程 + 时间变化 + 原文高度相似，更新原任务并保留版本记录
- 冲突检测：两条未完成任务相差 ≤120 分钟即提示，代码计算
- 周报：本周新增/完成/逾期/冲突、七天节奏图、一句话复盘
- 本地持久化：7 张表，写操作原子落盘；关闭应用数据不丢
- 演示模式：没有 API Key 也能完整走通流程，界面明确标注

## 技术栈

| 部分 | 选择 |
|---|---|
| 桌面壳 | Electron 33 + electron-vite |
| 界面 | React 18 + TypeScript + 手写 CSS |
| 数据库 | sql.js（WASM SQLite，真实 .db 文件） |
| OCR | tesseract.js 5 + chi_sim 4.0.0 |
| PDF | pdfjs-dist |
| 模型 | OpenAI 兼容接口（默认 gpt-4o-mini） |
| 打包 | electron-builder + NSIS |

## 开发与运行

```bash
npm install
npm run dev      # 开发模式
npm run build    # 构建
npm run dist     # 打包 Windows 安装程序（release/）
```

环境：Node.js 18+，Windows 10/11 x64。

数据目录：`%APPDATA%\coursesentry\`（可用环境变量 `CS_DATA_DIR` 覆盖，`CS_SEED=1` 强制写入示例数据）。

## 目录结构

```
src/main/        主进程：窗口、IPC、数据库、AI、OCR、PDF、日期解析、冲突计算
src/preload/     预加载脚本，暴露受控 API
src/renderer/    React 界面：五个页面 + 组件 + 设计系统
resources/       中文语言包、示例通知截图
scripts/         冒烟测试、截图、OCR 验证、文档生成
shots/           真实运行截图（01–16）
docs/            作品说明文档、AI 使用说明、演示视频脚本
```

## 三轮迭代

1. **主流程**：五个界面、七张表、导入—识别—确认—任务板闭环。
2. **真实问题修复**：规则抽取按句切分、剥离问候语；改期判断加入原文相似度；冲突标签与周报视觉修正；窗口自绘按钮与空状态。
3. **打包交付**：应用图标、NSIS 安装包、安装版 OCR 路径适配（语言包预置缓存、核心 wasm 独立拷贝）、安装版实测。

详见 `docs/课讯哨兵-作品说明文档.docx` 第八节。

## 已知限制

- 扫描版 PDF、手写体不支持
- OCR 对手机状态栏和图标有噪声，导入后建议扫一眼原文
- 提醒只在应用运行时生效
- 仅单机单用户，无云同步
- 真实模型接口已实现，但未用正式 Key 做完整回归

## 文档

- `docs/课讯哨兵-作品说明文档.docx`
- `docs/课讯哨兵-AI使用说明.docx`
- `docs/演示视频脚本.md`
- `docs/测试与验收记录.md`（安装包哈希、静默安装/卸载、OCR 与异常场景实测结果）

## 许可

MIT。第三方库遵循其各自许可证。
