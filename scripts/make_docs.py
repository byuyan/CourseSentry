# -*- coding: utf-8 -*-
"""生成《课讯哨兵》作品说明文档与 AI 使用说明。"""
import os
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.section import WD_SECTION
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots')
OUT = os.path.join(ROOT, 'docs')
os.makedirs(OUT, exist_ok=True)

HEI = '黑体'
SONG = '宋体'
KAI = '楷体'
LATIN = 'Times New Roman'


def set_run_font(run, cn=SONG, size=12, bold=False, color=(0, 0, 0)):
    run.font.name = LATIN
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor(*color)
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn('w:rFonts'))
    if rFonts is None:
        rFonts = OxmlElement('w:rFonts')
        rPr.append(rFonts)
    rFonts.set(qn('w:eastAsia'), cn)
    rFonts.set(qn('w:ascii'), LATIN)
    rFonts.set(qn('w:hAnsi'), LATIN)


def style_normal(doc):
    st = doc.styles['Normal']
    st.font.name = LATIN
    st.font.size = Pt(12)
    st.element.rPr.rFonts.set(qn('w:eastAsia'), SONG)
    pf = st.paragraph_format
    pf.line_spacing = 1.5
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.first_line_indent = Pt(24)


def body(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    p.paragraph_format.first_line_indent = Pt(24)
    p.paragraph_format.line_spacing = 1.5
    r = p.add_run(text)
    set_run_font(r, SONG, 12)
    return p


def bullet(doc, text):
    p = doc.add_paragraph(style='List Bullet')
    p.paragraph_format.line_spacing = 1.5
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(text)
    set_run_font(r, SONG, 12)
    return p


def heading(doc, text, level=1):
    p = doc.add_heading('', level=level)
    pf = p.paragraph_format
    if level == 1:
        pf.space_before = Pt(14)
        pf.space_after = Pt(6)
        size = 16
    elif level == 2:
        pf.space_before = Pt(11)
        pf.space_after = Pt(5)
        size = 14
    else:
        pf.space_before = Pt(9)
        pf.space_after = Pt(4)
        size = 12
    pf.keep_with_next = True
    r = p.add_run(text)
    set_run_font(r, HEI, size, bold=True)
    return p


def caption(doc, text, above=False):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4 if not above else 6)
    p.paragraph_format.space_after = Pt(4 if above else 6)
    r = p.add_run(text)
    set_run_font(r, SONG, 10.5)


def picture(doc, filename, cap, width=14.2):
    path = os.path.join(SHOTS, filename)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(path, width=Cm(width))
    caption(doc, cap)


def _shade(cell, color='F2F2F2'):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), color)
    tcPr.append(shd)


def _no_split(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement('w:cantSplit')
    trPr.append(el)


def table(doc, cap, headers, rows, widths=None, align=None):
    caption(doc, cap, above=True)
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = 'Table Grid'
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = True
    hdr = t.rows[0]
    _no_split(hdr)
    trPr = hdr._tr.get_or_add_trPr()
    th = OxmlElement('w:tblHeader')
    trPr.append(th)
    for i, h in enumerate(headers):
        c = hdr.cells[i]
        c.text = ''
        p = c.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.line_spacing = 1
        r = p.add_run(h)
        set_run_font(r, SONG, 10.5, bold=True)
        c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        _shade(c)
    for row in rows:
        cells = t.add_row().cells
        _no_split(t.rows[-1])
        for i, val in enumerate(row):
            c = cells[i]
            c.text = ''
            p = c.paragraphs[0]
            p.paragraph_format.first_line_indent = Pt(0)
            p.paragraph_format.line_spacing = 1
            a = WD_ALIGN_PARAGRAPH.LEFT
            if i == 0:
                a = WD_ALIGN_PARAGRAPH.CENTER
            elif align and i < len(align):
                a = align[i]
            p.alignment = a
            r = p.add_run(str(val))
            set_run_font(r, SONG, 10.5)
            c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    if widths:
        for i, w in enumerate(widths):
            for row in t.rows:
                row.cells[i].width = Cm(w)


def add_toc(doc):
    p = doc.add_paragraph()
    run = p.add_run()
    fld = OxmlElement('w:fldChar')
    fld.set(qn('w:fldCharType'), 'begin')
    instr = OxmlElement('w:instrText')
    instr.set(qn('xml:space'), 'preserve')
    instr.text = 'TOC \\o "1-2" \\h \\z \\u'
    sep = OxmlElement('w:fldChar')
    sep.set(qn('w:fldCharType'), 'separate')
    t = OxmlElement('w:t')
    t.text = '在 Word 中右键此处选择“更新域”生成目录'
    end = OxmlElement('w:fldChar')
    end.set(qn('w:fldCharType'), 'end')
    for el in (fld, instr, sep, t, end):
        run._r.append(el)


def setup(doc):
    sec = doc.sections[0]
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.5)
    sec.bottom_margin = Cm(2.5)
    sec.left_margin = Cm(2.5)
    sec.right_margin = Cm(2.5)
    style_normal(doc)
    settings = doc.settings.element
    u = OxmlElement('w:updateFields')
    u.set(qn('w:val'), 'true')
    settings.append(u)


# ---------------- 主文档 ----------------
doc = Document()
setup(doc)

for _ in range(3):
    doc.add_paragraph()

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('课讯哨兵 CourseSentry')
set_run_font(r, HEI, 26, bold=True)

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_before = Pt(6)
r = p.add_run('把课程通知变成可执行任务的桌面应用')
set_run_font(r, KAI, 15)

for _ in range(4):
    doc.add_paragraph()

for line in [
    '课程名称：数智编程技术基础及应用',
    '个人标志性成果 · 作品说明文档',
    '姓名：郑宇彬',
    '学号：1025007584',
    '专业：数字经济（2025 级）',
    '完成日期：2026 年 12 月 14 日',
]:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(6)
    r = p.add_run(line)
    set_run_font(r, SONG, 12)

doc.add_page_break()

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('目  录')
set_run_font(r, HEI, 16, bold=True)
add_toc(doc)
doc.add_page_break()

# 一
heading(doc, '一、问题与用户', 1)
body(doc, '这学期我同时上六门专业课，课程通知散在五个微信群、学习通作业区和 QQ 群里。真正麻烦的不是“看不见通知”，而是看见之后还要自己判断：这件事要不要做、什么时候交、和已有的安排撞不撞。')
body(doc, '十一月的周五晚上，我在整理下周安排时发现两件事挤在一起：周二 15:00 要交实验报告，同一时间还有一场讲座签到。两条消息分别在两个群，都沉到了聊天记录中部。我翻了两百多条消息才把时间对上，最后报告是凌晨赶完的。')
body(doc, '现在我的凑合办法是截图存相册，再往备忘录抄一行“某某作业，周五”。问题有三个：截图里的话没有结构，抄进备忘录时经常漏掉地点和截止时间；通知改期后，旧的备忘录不会跟着变；抄完就忘，直到截止当天才想起来。')
body(doc, '这套工具面向的就是这类同时处理多门课程通知的大学生，尤其是“一周内有三个以上截止时间、通知主要来自截图和群消息”的人。它要解决的事很具体：把一条乱糟糟的通知，变成任务板上一条带截止时间、带原文依据、能改能删的记录，并在改期和撞车时提醒我。')
body(doc, '三个用户故事：')
bullet(doc, '陈同学在群里看到一张截图，通知“下周五 23:59 前提交调研报告”。她把截图拖进课讯哨兵，本地 OCR 读出原文，AI 抽出任务名和时间，她核对一眼确认，任务进入任务板。')
bullet(doc, '李同学收到“讲座改到明天下午 5:30”的消息。导入后系统认出这是已有讲座的改期，给出“原时间 12 月 14 日 16:00 → 新时间 17:30”，她点“按改期处理”，原任务被更新，版本记录留档。')
bullet(doc, '周五晚上，任务板提示两组任务相隔不到两小时。他打开“有冲突”筛选，看到具体是哪两条撞车，决定把报告提前到下午做。')
body(doc, '把 AI 拿掉会怎样：只用关键词也能认出“下周五”，但一条群通知里常混着讲座、报名、补课三件事，规则分不清哪句是要做的事、哪句只是背景，更写不出“先做 P78 的 3.5-3.8，再做 3.9-3.12”这种具体步骤。这个产品的核心不是“存任务”，而是把非结构化通知拆成可执行任务和步骤；没有模型，导入主线直接停下。后面的日期换算、冲突、周报排序由代码做，模型只负责语义抽取和写复盘文案，不替人拍板。')

# 二
heading(doc, '二、设计内容', 1)
heading(doc, '（一）需求说明', 2)
body(doc, '用户是每周处理多门课程通知的本科生。核心场景是“收到通知—判断要做什么—记下截止时间—在截止前完成”。现有做法靠截图和备忘录，信息不成结构、不随改期更新、不会主动比对冲突。产品把这条链路做成：导入原文、抽取要素、人工确认、进入任务板、改期与冲突处理、周报复盘。')
body(doc, '需求按优先级分三层。必须有的：截图/文本/PDF 导入、本地 OCR、AI 抽取与执行拆解、人工确认、任务的增删改查、本地持久化、改期识别、时间冲突提示。应该有的：周报统计、搜索与筛选、完成状态、原文证据回看。可以没有的：多人协作、云端同步、手机端。')

heading(doc, '（二）范围界定', 2)
body(doc, '第一版刻意做小：只服务一台电脑、不联网，本机可以有多账户，但每个账户各存各的数据。范围外的功能不是“以后再说”的借口，而是明确判断过不该在当前版本做。')
table(doc, '表 1  做与不做清单', ['做', '不做', '判断依据'], [
    ['截图、粘贴文本、文本型 PDF、剪贴板导入', '扫描版 PDF、手写体识别', '扫描件需要版面分析，成本和收益不成比例'],
    ['本地 OCR + 模型抽取 + 人工确认', '全自动入库不让人看', '通知里常有“待定”“另行通知”，必须留人工兜底'],
    ['改期、重复、时间冲突检测', '日历双向同步', '本地数据已能闭环，导出 .ics 是单向的，避免回写冲突'],
    ['任务板、周报、设置、数据导出', '多人协作、评论、提醒推送', '单机工具，先把一个人的流程做顺'],
    ['本机多账户、每账户独立数据目录', '云账号、跨设备同步', '可以换人用，但数据不出这台电脑'],
], widths=[4.6, 4.6, 6.2])

heading(doc, '（三）功能结构', 2)
body(doc, '应用分七个模块，模块之间通过本地数据库和统一的 IPC 接口连接；账户门禁在主进程做拦截，后台控制台只读。')
table(doc, '表 2  功能模块', ['模块', '包含功能', '与其他模块的关系'], [
    ['录入', '拖拽截图、选择文件、粘贴文本、读剪贴板、OCR、PDF 取文、原文预览与修正', '产出通知原文，交给识别模块'],
    ['识别', '模型抽取、执行拆解与耗时估算、字段置信度、改期与重复判断、人工确认', '读取录入结果，写入候选任务'],
    ['任务', '分组列表、筛选搜索、完成打勾、编辑、删除与撤销、导出 .ics、原文证据、AI 拆解回看、冲突提示', '消费确认后的任务，回写状态'],
    ['复盘', '本周统计、节奏柱状图、冲突清单、48 小时清单、先做哪三件、AI 复盘文本', '只读汇总，可复制导出'],
    ['账户', '首次建号、多账户切换/新建/删除、登录、退出锁定、改密码、忘记密码重设、启动锁定开关', '未登录时除登录相关外的 IPC 全部拒绝；每个账户独立数据目录'],
    ['后台', '七张表浏览、搜索、通知详情抽屉、审计日志、AI 运行、CSV 导出', '只读，写操作仍走主流程，避免绕过审计'],
    ['设置', '模型配置、无 Key 阻断提示、提醒开关、数据目录、账户管理、种子数据、清空', '影响识别与提醒行为；模型设置是这台电脑共用'],
], widths=[2.2, 7.2, 6.0])

heading(doc, '（四）界面与导航', 2)
body(doc, '七个界面：战情总览、导入通知、识别确认、任务板、周报与复盘、后台管理、设置，外面再加一层登录/建号页。左侧固定导航，右侧内容区，窗口使用自绘标题栏；登录页与主界面分开渲染，未登录时主界面根本不挂载。')
body(doc, '视觉上做了三轮：第一轮取 Linear 的信息密度和 Things 3 的克制；第二轮针对“界面单调”重做六套页面主题色（总览蓝、导入与确认青、任务紫、周报绿、后台铜金、设置石墨），背景加缓慢漂移的环境光斑和纸纹，首页用深色“哨兵卡”装倒计时、雷达环和“哨兵监控中”；第三轮针对“登录页文案像 AI 在解释功能”删掉长段说明，改成“群里的通知，变成今晚要做的事”和账户卡，账户名从当前登录用户读取，不再写死示例。')
body(doc, '动效按“衔接”而不是“炫技”来做：导航胶囊在行间平移，切换页面时整页 320 毫秒进场，卡片依次上浮；数字滚动进入，柱状图从零生长，雷达环持续呼吸；登录页左侧有四圈雷达波纹和旋转扫描，右侧表单在错误时轻微抖动；后台切标签时下划线滑动，抽屉从右侧推入。所有动效都遵守 prefers-reduced-motion。')
body(doc, '空状态和错误提示按位置设计：首次打开首页给三步引导和“载入内置示例”；任务板无数据时说明“导入一条通知”而不是留白；OCR 失败时保留已输入内容并提示改用粘贴文本；设置页测试连接失败时显示具体原因（未填 Key、401、429、超时）；后台无匹配数据时给对应空状态。')
body(doc, '视觉规范写在前面，后面所有页面都按它做：字体用 Segoe UI / 微软雅黑，标题 20–28，正文 14，辅助 12；间距以 4px 为基数，卡片内 20，模块间 28，页面左右 32；圆角卡片 14、输入 10、按钮 10。七个页面各一个主色（总览蓝、导入与确认青、任务紫、周报绿、后台铜金、设置石墨），状态色固定：成功 #34D399、警告 #FBBF24、错误 #F87171。界面原型和跳转见附录“附图 3”。')

heading(doc, '（五）数据设计', 2)
body(doc, '本地 SQLite 共七张表。时间统一存本地朴素字符串（YYYY-MM-DDTHH:mm），可以直接做字典序比较，避免时区换算带来的歧义。每次写操作后把内存数据库导出为字节流，先写临时文件再原子替换，保证异常退出不损坏数据。账户不塞进数据库，单独存 accounts.json：每个账户记录 id、名字、salt/hash、独立数据目录、启动锁定状态和待重设标记；密码用 scrypt 加盐哈希、64 字节派生密钥、timingSafeEqual 比较，明文不落盘。第一个账户使用根目录的 coursesentry.db，后续账户使用 accounts/<id>/coursesentry.db；删除账户只移除注册项，数据目录保留。')
table(doc, '表 3  数据表', ['表名', '作用', '关键字段'], [
    ['sources', '记录一次导入的来源', 'kind（image/pdf/text）、file_name、created_at'],
    ['notices', '一条通知的当前版本', 'course、title、raw_text、posted_at、source_id'],
    ['notice_versions', '通知的历史版本', 'notice_id、version_no、summary、raw_text'],
    ['extracted_items', '模型抽出的候选项（含拆解与耗时）', 'title、due_text、due_at、confidence、evidence、ai_steps、ai_effort_min、ai_next_action、status'],
    ['tasks', '确认后的任务（含拆解与耗时）', 'title、course、notice_id、item_id、due_at、ai_steps、ai_effort_min、status、done_at'],
    ['audit_logs', '关键动作留痕', 'action、target_id、detail、created_at'],
    ['ai_runs', '每次识别的调用记录', 'mode、provider、model、latency_ms、prompt_version、raw'],
], widths=[3.2, 5.6, 6.6])
body(doc, 'SQLite 之外还有两份本机文件：accounts.json 保存账户注册表和加密后的密码，settings.json 保存模型 Key 与提醒开关。模型设置是这台电脑共用一份，任务、通知、版本、审计、AI 运行记录按账户隔离；切换账户时主进程先落盘旧库、关闭旧连接，再打开新账户目录的数据库。')

heading(doc, '（六）AI 流程设计', 2)
body(doc, '这条流程里，代码、模型和人各管一段，边界写死，不让模型碰它不擅长的部分。')
body(doc, '代码负责：读文件、调用 OCR、校验模型返回的 JSON、把“下周五 23:59”换算成具体日期、查重、算冲突、落库。模型负责两件事：从原文里认出“这是一个什么任务、时间短语原文是什么、地点是什么、依据是哪一句”，再把它拆成 2-4 个能直接动手的步骤、估算耗时、给出“现在先做”的第一动作。人不负责打字，只负责判断：低置信度的项目、改期还是重复、要不要入库。')
body(doc, '这样切的原因是可验证。日期换算是纯函数，能写测试，错了能复现；模型只输出原文短语，不输出它推算的日期，避免了模型把“下周五”算错却看不出来。执行步骤则必须依赖语义，比如从“P78 习题 3.5—3.12”里拆出先做哪几题，固定规则只能生成“打开作业、完成作业”这种空话。置信度也不让模型自评，而是按字段完整性、时间精度、是否有歧义词、是否有待定词打分，分数可以逐项解释。')
body(doc, '提示词策略：系统提示固定九条约束——只抽取原文明确写出的任务、due_text 必须原样摘抄、不确定的字段留空、改期通知只取改后的新时间、步骤必须引用题号/章节/平台/地点、耗时给 5-480 分钟的整数、下一步必须能马上做、全中文、只输出 JSON。失败时先去掉 response_format 重试一次；再失败就保留原文并提示重试，不生成任务，也不退回规则。模型调用超时 45 秒，401、429、404 分别映射成中文提示。')
body(doc, '失败路径：图片读不出文字时提示换角度或改用粘贴；没有 Key 时导入页直接说明“主线是 AI 解析通知”，给“去设置”，不生成任务；模型超时、401、429、JSON 不合法时保留原文和已输入内容，提示重试；任何一步失败都不丢已输入的内容。')
body(doc, '把 AI 换成固定规则，效果差在哪：同一段 P78 通知，规则版能给出标题“【数字经济概论】作业通知”和时间“下周五 23:59”，但给不出“先做 3.5-3.8、再做 3.9-3.12、最后装书包”这三步，也给不出 45 分钟和“现在先做”；任务板上就只剩一条光秃秃的标题。模型版多出来的正是“今晚从哪一题开始”这块信息，所以固定规则替代后效果明显下降。')

heading(doc, '（七）技术选型', 2)
table(doc, '表 4  技术选型与理由', ['部分', '选择', '理由与备选'], [
    ['桌面壳', 'Electron 33 + electron-vite', '能直接用本地文件、SQLite、系统通知；备选 Tauri 体积更小，但 Rust 侧 OCR 集成成本高'],
    ['界面', 'React 18 + TypeScript + 手写 CSS', '状态多、交互细，组件化后好维护；没有引入 UI 框架，避免模板感'],
    ['数据库', 'sql.js（WASM SQLite）', '真实 .db 文件，免去 better-sqlite3 的 VS Build Tools 原生编译；代价是每次写操作要整体落盘'],
    ['OCR', 'tesseract.js 5 + chi_sim 4.0.0', '纯本地、不联网、可打包；识别一张 901×1631 的群通知截图约 1 秒'],
    ['PDF', 'pdfjs-dist', '只取文本层，扫描件明确提示不支持'],
    ['模型', 'OpenAI 兼容接口', '可接自建中转；默认 gpt-4o-mini，JSON 模式'],
    ['账户', 'Node crypto scrypt + accounts.json 多账户注册表', '不引入第三方账号服务，纯本机；每个账户独立 salt/hash 与数据目录；比较用常量时间'],
    ['打包', 'electron-builder + NSIS', '生成带安装向导的 exe，支持自选安装目录'],
], widths=[2.6, 4.4, 8.4])

heading(doc, '（八）迭代计划', 2)
table(doc, '表 5  七轮迭代计划', ['轮次', '目标', '验收标准'], [
    ['第一轮', '打通主流程：导入—识别—确认—任务板', '能从一张截图生成一条任务，关掉再开数据还在'],
    ['第二轮', '处理真实问题：抽取质量、改期、冲突、空状态', '用十条真实通知跑一遍，主要字段不出错；三个异常场景有提示'],
    ['第三轮', '打包与交付：安装包、截图、文档、演示脚本', '在干净目录安装后能完成一次完整演示'],
    ['第四轮', '补账户与后台、重做视觉：登录、后台控制台、六套主题色、动效', '未登录不能调业务 IPC；后台能查七张表；截图无报错'],
    ['第五轮', '交付后修订登录页：称呼示例、页脚署名、口语化提示、时间显示；修复首次启动无窗口', '换一个账户名登录，标题与身份卡同步变化；安装版首次启动能出窗口并带演示数据'],
    ['第六轮', '多账户与日常使用：切换/新建/删除账户、剪贴板导入、撤销删除、周报先做哪三件、导出 .ics', '两个账户互相看不到对方任务；删除后 10 秒内能撤销；任务板能导出日历；43 张截图无报错'],
    ['第七轮', '把 AI 从“可替代的抽取”改成“不可替代的主线”：删掉本地规则兜底与演示模式；模型增加执行拆解、耗时估算和下一步；确认页与任务板显示步骤', '没有 Key 时导入主线被挡住；用本地 mock 模型走通识别—确认—任务板；安装版复测 45 分钟、3 步的拆解结果'],
], widths=[2.2, 7.0, 6.2])

doc.add_page_break()

# 三
heading(doc, '三、方案与功能', 1)
body(doc, '最终交付的是一个可安装的 Windows 桌面应用，版本 1.2.0，安装包约 139 MB，首次启动自带示例通知和任务，新用户不必面对空白界面。应用没有云端服务器，所有通知、任务和账户都在本机；这不是缩水，而是这门作业明确要求的本地数据库能力。')
body(doc, '第一次打开先创建本机账户；之后可以新建第二个账户、在登录页选账户、在设置里点“切换”。名字和密码只在这台电脑上，密码用 scrypt 加盐哈希保存，明文不落盘。账户的称呼从 accounts.json 读取，不再写死“宇彬”；截图里的“欢迎回来，宇彬”“欢迎回来，林一”分别对应两个真实测试账户。输错密码会抖动并提示剩余次数，连续错 5 次锁 30 秒；忘记密码可以重设，只换密码，通知和任务一条不丢。')
picture(doc, 'v12-25-login-dynamic.png', '图 1  登录页：欢迎回来，林一；账户卡里还有宇彬，可切换或新建')
body(doc, '首页把所有“现在要处理的事”压在一屏：深色哨兵卡里的实时倒计时、今天截止/48 小时内/已逾期/本周完成四个数字、冲突横幅、接下来要交的清单和本周节奏图。任务行整行可点，跳到任务板；左侧复选框单独响应打勾，不会误触跳转。')
picture(doc, 'v12-01-dashboard.png', '图 2  战情总览：深色哨兵卡、倒计时、统计与冲突提示')
body(doc, '导入页支持拖拽截图、选择文件、粘贴文本、读剪贴板四种入口。图片在主进程用 tesseract.js 识别，先按宽度放大再送识别，识别结果给出置信度和耗时，原文可以直接修改。读剪贴板是为“微信里刚复制了一条通知”准备的：点一下就读进输入框，不用先存成文件。')
picture(doc, 'v12-13-ocr-result.png', '图 3  截图导入：本地 OCR 识别出 211 字，置信度 93%，耗时约 1 秒')
body(doc, '没有配置模型 Key 时，导入页不会假装还能识别：顶部直接出现红色说明“主线是 AI 解析通知，没有模型就不能生成任务”，旁边给“去设置”；点识别也会报同样的原因并保留原文。这个阻断是这一版最重要的产品决定，宁可少一个“无网也能用”的卖点，也不让固定规则替 AI 把主线走完。')
picture(doc, 'v13-03-ai-required.png', '图 4  无 Key 阻断：导入页明确说明主线需要模型，并给出去设置的入口')
body(doc, '识别确认页左边是原文，命中的依据句高亮；右边是候选项，可以修改课程、类型、时间短语、地点，修改后本地重新解析日期。每条候选都有置信度环和“置信度是怎么算的”展开项。底部操作条固定在视口下方，支持逐条勾选。')
picture(doc, 'v12-14-ocr-review.png', '图 5  识别确认：一张截图抽出两条任务，原文依据同步高亮')
body(doc, '每条候选下面还有一张“AI 执行拆解”卡片：模型把任务拆成 2-4 个具体动作，给出预计耗时和“现在先做”的第一步。比如 P78 的习题，它不会写“完成作业”这种空话，而是写“先做 3.5-3.8，再做 3.9-3.12 并核对答案，最后把作业本装进书包”。这段拆解随任务一起入库，任务板也能回看；没有拆解的旧任务会提示重新识别。')
picture(doc, 'v13-01-ai-plan-review.png', '图 6  AI 执行拆解：约 45 分钟、3 步、现在先做 P78 的 3.5-3.8')
body(doc, '改期是这套工具和普通待办清单最大的差别。导入一条改期通知时，系统把它和已有通知比对：课程一致、时间变了、标题或原文高度相似，就给出“按改期处理”的选项，并显示原时间与新时间；用户确认后更新原任务，同时写入版本记录，旧时间不会悄悄消失。')
picture(doc, 'v12-10-review-update.png', '图 7  改期识别：原时间 16:00 → 新时间 17:30，由人确认后更新原任务')
body(doc, '任务板按今天与明天、之后、已完成分组，支持全部/待办/临期/有冲突/已完成筛选和关键词搜索。“有冲突”筛选顶部会直接列出哪两组任务撞车、相隔多少分钟。冲突由代码计算：两条未完成任务截止时间相差不超过 120 分钟即判定，最终仍由人决定先做哪个。')
picture(doc, 'v12-05-tasks.png', '图 8  任务板：冲突标签、原文证据、编辑与删除')
body(doc, '删除任务不是直接消失：确认删除后顶部出现撤销条，10 秒内可以恢复；恢复时从审计日志里取回删除前的整行，原文和版本记录都还在。任务板右上角的“导出日历”会生成 .ics 文件，带 24 小时和 2 小时两个 VALARM，可以直接导入 Windows 日历或手机日历。')
body(doc, '周报页给出本周新增、完成、逾期、冲突四个数字，顶部新增“这周先做这三件”：按逾期、优先级、临期和撞车打分，直接给出顺序，不再只给一张统计表。下面是一段 AI 复盘：模型按统计写三句话——本周完成了什么、最需要关注的风险、下周一个具体动作；徽标显示“AI”，没 Key 或调用失败才退回本地模板并明确标“本地”。再下面是七天的新增/完成柱状图和冲突清单。所有统计都来自当前账户的本地数据库，关掉应用不会丢。')
picture(doc, 'v12-06-weekly-top3.png', '图 9  周报与复盘：先做哪三件、统计、节奏图、冲突清单')
body(doc, '设置页把账户与安全、模型配置、提醒开关、数据目录放在一处。账户卡下面列出本机所有账户，当前账户标“当前”，其他账户有“切换”；也可以“新建另一个账户”或删除，删除只移除注册项，数据库文件保留。没有填 Key 时，AI 卡片会直接提示“导入页生成不了任务”，导入页也会给出“去设置”，而不是转圈或崩溃。密钥用系统安全存储加密，只在本地保存。')
picture(doc, 'v12-08-settings-error.png', '图 10  错误提示：未配置 Key 时测试连接给出明确原因')
body(doc, '后台管理是一个只读控制台：四张指标卡、七个标签页、七张表的原始记录、审计日志、AI 运行和数据源。页面顶部写明“只读浏览”，导入、抽取、确认、改期、删除仍走主流程，后台不提供直接改库的入口，避免绕开审计。点通知行会打开右侧抽屉，看到原文、版本时间线、提取项置信度、生成任务、AI 运行和人工操作记录。')
picture(doc, 'v12-18-admin-overview.png', '图 11  后台总览：四张指标、七张表的行数占比、数据库文件与最近事件')
picture(doc, 'v12-20-admin-detail.png', '图 12  通知详情抽屉：原文、版本、提取项、生成任务、AI 运行与操作记录')
body(doc, '空状态不是一句“暂无数据”。首次打开首页给三步引导和“载入内置示例”，任务板为空时告诉用户下一步该做什么。')
picture(doc, 'v12-11-empty-dashboard.png', '图 13  首次打开：引导、示例数据入口与空状态')

# 四
heading(doc, '四、安装与运行', 1)
body(doc, '支持 Windows 10/11 64 位。安装包为 CourseSentry-Setup-1.2.0.exe，双击后按向导选择安装目录，默认安装到当前用户目录，不需要管理员权限。安装完成后桌面和开始菜单会出现“课讯哨兵”。')
picture(doc, 'v12-15-packaged-dashboard.png', '图 14  安装版启动：打包后的应用可直接运行，登录后进入主界面')
body(doc, '首次启动约 3 秒进入建号页，建好账户后进入主界面，自带示例数据。实测静默安装多次为 34.9–39.3 秒（最终包 36.6 秒），新安装目录首次启动到窗口 2.3 秒，装完到能操作约 37–42 秒，低于课程要求的 1 分钟。若要接入真实模型：设置 → 填写 Base URL、模型名、API Key → 保存设置 → 测试连接。没有 Key 时导入页直接挡住，不生成任务；这不是故障，是这版刻意把 AI 设成主线的必经步骤。')
body(doc, '安装版里也实测了 OCR：截图导入后语言包从应用资源解出，worker 能启动，一张群通知截图识别出 93% 置信度，没有出现“语言包被当 URL”的打包问题。')
picture(doc, 'v12-16-packaged-ocr.png', '图 15  安装版 OCR：在打包环境中识别成功，置信度 93%')
body(doc, '数据保存在 %APPDATA%\\CourseSentryData：第一个账户的 coursesentry.db 在根目录，后续账户在 accounts\\<id>\\coursesentry.db；账户注册表是 accounts.json，模型设置在 settings.json，Chromium 缓存在 chromium 子目录，OCR 语言缓存在 tess-cache。设置页可以直接打开当前账户的数据目录，卸载应用不会删除数据。旧版 auth.json 会在首次启动时自动迁移成一个 legacy 账户，原数据库继续留在根目录，升级不会把已有通知冲掉。')
body(doc, '已知限制：扫描版 PDF 不支持；OCR 对手机状态栏、表情和图标会有噪声，已做截断和清洗，但仍建议导入后扫一眼原文；提醒只在应用运行时生效，不做后台常驻；账户是本机锁，不是云账号，换电脑要手动导出数据；后台只读，不提供直接改库的入口。')

# 五
heading(doc, '五、源码与视频', 1)
body(doc, '源码仓库：https://github.com/byuyan/CourseSentry（仓库内含七轮迭代记录）。')
body(doc, '演示视频：待补。脚本见 docs/演示视频脚本.md，时长约 2 分 55 秒，从双击安装包开始，包含登录、接口不通的错误场景和后台浏览；按课程要求需由本人出声录制，录完后把链接填到这里。')
body(doc, '仓库根目录的 README.md 写明环境要求、启动命令、打包命令和目录结构；docs 目录存放本文档、AI 使用说明和演示脚本。')

# 六
heading(doc, '六、工具说明', 1)
table(doc, '表 6  开发工具与技术栈', ['工具/技术', '用途', '选择原因'], [
    ['Electron 33 + electron-vite', '桌面壳、主进程与渲染进程构建', '本地文件、SQLite、系统通知都能直接用'],
    ['React 18 + TypeScript', '界面与状态管理', '类型约束减少字段错漏，组件化便于统一视觉'],
    ['sql.js', '本地 SQLite', '免原生编译，仍是标准 .db 文件'],
    ['tesseract.js + chi_sim', '本地中文 OCR', '离线、可打包、不把通知上传'],
    ['pdfjs-dist', 'PDF 文本层提取', '轻量，满足文本型 PDF'],
    ['OpenAI 兼容接口', '通知语义抽取、周报生成', '可替换服务商，JSON 模式稳定'],
    ['electron-builder + NSIS', '生成 Windows 安装包', '一键安装、可选目录、带卸载'],
    ['Git / GitHub', '版本管理与提交记录', '课程要求，也方便回滚'],
    ['豆包（桌面智能体）', '需求梳理、代码生成、调试、截图脚本', '能在本机执行命令、跑应用、看截图，形成闭环'],
], widths=[4.2, 5.6, 5.6])
body(doc, 'AI 工具与模型：开发阶段主要使用豆包桌面智能体（豆包大模型），通过自然语言描述需求、贴运行截图、贴报错让它改代码；产品内部的 AI 能力走 OpenAI 兼容接口，默认模型 gpt-4o-mini，可替换为其他兼容服务。OCR 使用开源 Tesseract 中文模型，不调用云端。')

# 七
heading(doc, '七、AI 使用', 1)
body(doc, '这个项目里 AI 参与得很深，边界也需要说清楚。')
body(doc, '由 AI 生成的部分：Electron 工程脚手架、主进程 IPC、七张表的建表与读写、本机账户（scrypt 哈希与登录门禁）、只读后台控制台、OCR/PDF 调用、React 页面与大部分 CSS、Playwright 截图脚本、本文档的初稿。生成方式不是“一句话生成整个应用”，而是按模块给约束：先定技术栈、数据表、界面规范，再逐页生成；每轮把真实运行截图和报错贴回去，让它针对问题改。')
body(doc, '本人做的判断与修改：第一，数据库没有用常见的 better-sqlite3，而是选 sql.js，原因是教室和宿舍的电脑不一定装了 VS Build Tools，原生编译会卡住安装；代价是每次写操作要整体落盘，这个取舍由我决定。第二，日期换算全部放回代码，模型只输出原文时间短语，避免模型算错日期还看不出来。第三，置信度不用模型自评，改成规则打分，分数能逐项解释。第四，页面数量改过两次：第一版从最初设想的七个砍到五个，把“通知详情”“关于”并进现有页面；1.1 因为“界面单调、缺登录和后台”的反馈，又补回登录和后台两个页面，并重做视觉。第五，后台坚持只读：可以查七张表、导出 CSV，但不能在后台直接改任务，否则审计可以绕开。第六，演示视频的异常场景选“接口地址不通时测试连接失败”，因为它真实、可复现，也能说明错误处理。')
body(doc, '提示词策略上有三点：给角色和边界（只做抽取，不做日期换算）；给输出结构（固定 JSON 字段）；给反例（“各位同学好”不是任务名、“今晚 19:00”在改期通知里是旧时间）。每次模型返回不合格，不直接改提示词堆形容词，而是先看是输入问题还是约束缺失。')
body(doc, '需要说明的是，AI 生成的代码我并非全部照收：跑不通的、和我预期交互不一致的，会让它重写；关键路径（日期解析、查重、冲突）我会用固定样例手工验算。文章里的截图都来自本机真实运行，不是设计稿。')

# 八
heading(doc, '八、迭代过程', 1)
body(doc, '七轮迭代都留下了可复现的问题记录。下面的“证据”指当时的截图、控制台输出或手写记录。')
table(doc, '表 7  七轮迭代记录', ['轮次', '发现的问题', '改了什么', '效果'], [
    ['第一轮', '主流程能跑，但界面只有骨架；窗口没有最小化/关闭按钮；示例数据把“本周五”解析成已过去的日期', '确定五个界面与视觉规范；自绘窗口按钮；示例时间改成“下周五/明天/今晚”等相对表述', '五个页面可用，截图无控制台报错'],
    ['第二轮', '演示模式把“【数字经济概论】各位同学好”当成任务名；改期通知被误判为重复；冲突标签太长导致行高不齐；周报柱状图过细', '规则抽取改为按逗号切句、剥离问候语与“前把”；改期判断加入“原文高度相似 + 同课程 + 时间变化”；冲突标签改成短标签加悬浮详情；柱状图加宽并加网格线', '同一批样例的标题、时间、地点基本正确；改期能正确给出新旧时间'],
    ['第三轮', '打包后 OCR 初始化失败（语言包被当成 URL 去 fetch）；安装包缺少图标；首次使用没有引导', '把语言包预置到 OCR 缓存目录；补应用图标；加首次引导与示例数据；打包后实测 OCR', '安装版可启动，OCR 在安装版中识别成功，置信度 93%'],
    ['第四轮', '界面被评价“单调”，缺少账户与后台；首页深色卡变成浅灰、白字几乎看不见（背景用了非法的 rgba 写法）；后台表格的数字出现灰块；页面滚动后打开抽屉，抽屉跑到标题栏上沿', '加本机账户、登录页与只读后台；六套页面主题色、环境光、深色哨兵卡、雷达与数字动效；修正 rgba 写法、清掉 .mono 的 chip 样式、去掉页面动画的 fill 保持并把抽屉限制在标题栏下方', '24 张截图逐张目检通过：登录、后台、抽屉、空状态均正常，未登录时业务 IPC 被拒绝'],
    ['第五轮', '登录页示例写“例如：宇彬”、页脚署名“郑宇彬”，容易被误认为账户名写死；称呼是否跟随账户没有实测；账户时间按 UTC 显示，比本地慢 8 小时；安装后双击只出进程、不出窗口，空库上逐条写示例数据时卡住', '示例改成“你希望它怎么称呼你”，页脚改成“2025 级数字经济 · 个人成果”；用“林小满”账户退出重开，标题与身份卡同步；提示语改口语；修正 parseLocal 对带时区时间的处理；把数据与 Chromium 缓存迁到 CourseSentryData，首次启动复制预置演示库，空库自动替换，不再跑运行期 seed', '登录页显示“欢迎回来，林小满”，上次进入时间为本地；安装版能正常出窗口，首屏有 8 条演示通知；25 张截图与安装包同步为 v1.1.2'],
    ['第六轮', '账户只有一套；登录页不能切换/新建；从微信复制通知还要先存文件；任务删了找不回；周报只给统计不给行动顺序；日历只能看不能带走；切换账户时 select 先置未登录、紧接着 logout 被门禁拒绝，页面停在设置', 'accounts.json 多账户注册表 + 每账户独立数据目录；登录页账户卡、新建、忘记密码重设；设置页切换/删除；主进程加剪贴板读取、审计日志恢复任务、.ics 导出；周报按逾期/优先级/临期/撞车打分；修复 select 与 logout 的顺序冲突', '两个账户互相看不到对方任务；删除后 10 秒内可撤销；任务板出现“导出日历”；旧安装的 auth.json 自动迁移后仍能登录；43 张 v1.2.0 截图无报错'],
    ['第七轮', '旧版留着“没 Key 就本地规则抽取”的演示模式，AI 可以被固定规则替代，不符合课程“拿掉 AI 主线走不通”的要求；通知只变成任务名和时间，没有执行步骤', '删掉规则兜底与演示模式；没有 Key 时导入页直接挡住；提示词增加 steps、effort_min、next_action；SQLite 与任务板增加对应三列；确认页显示 AI 执行拆解、耗时和“现在先做”', '开发版与安装版都用本地 mock 模型走通识别—确认—任务板；同一段 P78 通知得到 3 步、约 45 分钟；没有 Key 时截图显示主线被阻断，不生成任务'],
], widths=[2.0, 5.2, 5.6, 4.8])
body(doc, '设计与成品的差异：原计划做七个界面，第一版合并为五个；1.1 又补回登录和后台两个界面，并重做视觉。原计划用 better-sqlite3，实际换成 sql.js；原计划让模型输出完整日期，实际改为只输出原文短语、日期由代码算；原计划不做账号，后来判断“本机锁”能解决共用电脑的隐私问题，改用 Node crypto 的 scrypt；1.2 又从单账户改成 accounts.json 多账户和每账户独立数据目录。五处结构改动都在上面的表里有对应原因，没有悄悄改掉；“第七轮”不是加功能，而是把 AI 从可替代的辅助改成必须经过的主线。')

# 九
heading(doc, '九、完成度对照表', 1)
body(doc, '下表逐项列出功能状态，未完成和部分完成的部分如实标注。')
table(doc, '表 8  完成度对照表', ['模块', '功能', '状态', '说明'], [
    ['录入', '拖拽/选择截图导入', '已完成', '支持 PNG/JPG，识别在本机完成'],
    ['录入', '粘贴文本导入', '已完成', '可直接修改，样例一键填入'],
    ['录入', '读剪贴板导入', '已完成', '微信复制一段通知，点一下进入输入框'],
    ['录入', '文本型 PDF 导入', '已完成', '只取文本层，扫描件提示不支持'],
    ['录入', '扫描版 PDF/手写体', '未完成', '需要版面分析与手写模型，超出当前范围'],
    ['识别', '本地 OCR（chi_sim）', '已完成', '安装版实测 93% / 1.0 秒'],
    ['识别', '模型语义抽取', '已完成', '接口、提示词、JSON 校验、本地 mock 回归已完成；未用真实 Key 做大样本回归'],
    ['识别', 'AI 执行拆解与时间估算', '已完成', '模型输出 2-4 步、5-480 分钟耗时和“现在先做”；确认页与任务板可见；安装版复测 3 步 / 约 45 分钟'],
    ['识别', '无 Key 阻断导入主线', '已完成', '没有模型 Key 时导入页红色提示并给“去设置”，不生成任务、不回退规则'],
    ['识别', '字段置信度与解释', '已完成', '规则打分，可展开看每一项'],
    ['识别', '改期识别与版本记录', '已完成', '需人工确认，旧时间保留'],
    ['识别', '重复通知判断', '已完成', '相似度阈值 + 人工选择'],
    ['任务', '增删改查、完成打勾', '已完成', '关掉再开数据仍在'],
    ['任务', '删除与撤销', '已完成', '删除写审计日志，10 秒内可从日志恢复整行'],
    ['任务', '筛选、搜索、分组', '已完成', '全部/待办/临期/有冲突/已完成'],
    ['任务', '时间冲突检测', '已完成', '120 分钟内视为冲突，代码计算'],
    ['任务', '导出 .ics 日历', '已完成', '带 24 小时和 2 小时两个 VALARM'],
    ['任务', '原文证据回看', '已完成', '高亮依据句，显示来源与版本'],
    ['复盘', '本周统计与柱状图', '已完成', '无数据时显示空状态'],
    ['复盘', '这周先做哪三件', '已完成', '按逾期、优先级、临期和撞车打分排序'],
    ['复盘', '周报 AI 复盘', '已完成', '模型写“进展/风险/下周动作”三句话；无 Key 或失败时标“本地”'],
    ['复盘', '导出为表格/图片', '未完成', '当前只支持复制周报文本和导出 .ics'],
    ['设置', '模型配置与测试连接', '已完成', '401/429/404/超时分别提示'],
    ['设置', 'API Key 加密存储', '已完成', '系统安全存储，本地保存'],
    ['设置', '系统通知提醒', '部分完成', '仅应用运行时生效，不做后台常驻'],
    ['账户', '首次建号与登录', '已完成', 'scrypt 加盐哈希，连续错 5 次锁 30 秒'],
    ['账户', '多账户切换、新建、删除', '已完成', 'accounts.json 注册表，每账户独立数据目录；删除保留数据库'],
    ['账户', '退出锁定与启动锁定', '已完成', '设置可关掉启动登录，适合个人电脑'],
    ['账户', '改密码、改显示名', '已完成', '改完下次启动用新密码'],
    ['账户', '忘记密码重设', '已完成', '只换密码，通知和任务不丢'],
    ['后台', '七张表浏览与搜索', '已完成', '通知、提取项、任务、审计、AI 运行、数据源'],
    ['后台', '通知详情抽屉', '已完成', '原文、版本、提取项、生成任务、AI 运行、操作记录'],
    ['后台', 'CSV 导出', '已完成', '带 BOM，Excel 直接打开不乱码'],
    ['后台', '写入型管理', '未完成', '刻意只读，避免绕开审计改任务'],
    ['界面', '六套页面主题与动效', '已完成', '深色哨兵卡、环境光、雷达、数字滚动、页面进场'],
    ['数据', 'SQLite 持久化', '已完成', '七张表，写操作原子落盘'],
    ['数据', '数据导出/备份', '已完成', '支持导出全部数据为 JSON、备份当前账户 .db 文件'],
    ['安装', 'Windows 安装包', '已完成', 'NSIS，自选目录，约 139 MB'],
    ['安装', '自动更新', '未完成', '不在课程要求内，未实现'],
], widths=[2.0, 5.4, 2.6, 7.4])

# 十
heading(doc, '十、复盘', 1)
body(doc, '做完这个项目，最大的变化不是会写多少代码，而是知道一个功能该由谁来决定。以前遇到“识别时间”会本能地想让模型一步到位；这次把日期换算拆回代码，反而让结果可控，出错时也知道去哪查。')
body(doc, '第二个变化是对“完成度”的理解。最初我想做七个页面，觉得页面多就是功能多；真正做起来才发现，空状态、错误提示、改期这种边角才是用户能不能用下去的关键。第一版把七个页面砍到五个，每个都做完；1.1 再按真实需求补回登录和后台，而不是一开始就铺开。')
body(doc, '中间还有一件“好看”的事：1.1 返工时先把首页最深的一块留给倒计时，其他内容退到浅色；每个页面只换一个主色，不在同一屏堆三种强调色；动效只在状态变化时出现。1.2 又把登录页的长解释删掉，只留一句“群里的通知，变成今晚要做的事”和账户卡，界面安静了，信息反而更清楚。')
body(doc, '第三个变化是对“账号”的理解。以前觉得桌面工具不需要登录，后来发现共用电脑时“本机锁”能解决隐私问题；做完单账户又发现换人用就得清数据，于是 1.2 改成多账户，每个账户独立目录。账户不是云账号，换电脑仍要自己导出，这个限制在安装与运行一节写清楚。')
body(doc, '仍然存在的问题：真实模型还没有用正式 Key 跑过大样本回归，拆解质量只在本地 mock 与几条真实通知上验证；OCR 对手机截图的顶部状态栏仍有噪声，目前靠截断处理；冲突判定只按时间窗口，没有考虑任务预计耗时；后台刻意只读，坏数据只能在主流程里删，不能在后台批量清理；账户是本机锁，换电脑要手动搬数据。')
body(doc, '下一步计划：接入一个稳定的兼容接口，用二十条真实通知做一次抽取准确率对照（规则 vs 模型）；把冲突判定加上“预计耗时”字段；给后台补一层带审计的写接口，再考虑批量操作；找三位同学试用，记录他们第一次建号、第一次导入时卡在哪。')

doc.add_page_break()
heading(doc, '附录 设计图', 1)
body(doc, '下面是功能结构图和 AI 流程图，对应第二节的功能结构和 AI 流程设计；它们不是后期补画的概念图，模块和结束条件与 v1.2.0 的代码一致。')
picture(doc, 'design-functions.png', '附图 1  功能结构：七个模块与本地数据', width=16.0)
picture(doc, 'design-ai-flow.png', '附图 2  AI 流程与控制权：模型抽字段、拆步骤、估耗时，代码算日期与冲突', width=16.0)
picture(doc, 'design-screens.png', '附图 3  界面与导航原型：七个页面、空状态、错误与反馈的落点', width=16.0)

doc.save(os.path.join(OUT, '课讯哨兵-作品说明文档.docx'))
print('saved main doc')

# ---------------- AI 使用说明 ----------------
d2 = Document()
setup(d2)
p = d2.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('课讯哨兵 CourseSentry · AI 使用说明')
set_run_font(r, HEI, 18, bold=True)
p = d2.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('郑宇彬  1025007584  数字经济 2025 级')
set_run_font(r, KAI, 12)
d2.add_paragraph()

heading(d2, '一、用了哪些 AI', 1)
body(d2, '开发阶段使用豆包桌面智能体（豆包大模型）完成需求拆解、代码生成、调试和截图脚本；产品内部的 AI 主线走 OpenAI 兼容接口，默认模型 gpt-4o-mini，可替换：模型负责抽任务字段、拆 2-4 个执行步骤、估算耗时、给出“现在先做”，并在周报里写“本周进展 / 最需关注的风险 / 下周一个动作”三句话复盘；没有 Key 时导入主线直接阻断；OCR 使用开源 Tesseract 中文模型，纯本地运行，不调用云端。')

heading(d2, '二、哪些部分由 AI 生成', 1)
body(d2, 'Electron 工程脚手架、主进程 IPC、七张表的建表与读写、本机账户（scrypt）与只读后台控制台、登录页、六套主题色与动效、OCR 与 PDF 调用、React 页面与大部分样式、Playwright 截图脚本、文档初稿。生成方式是按模块给约束，不是一句话生成整个应用：先确定技术栈、数据表、界面规范，再逐页生成；每轮把真实运行截图和报错贴回去，让它针对问题修改。第七轮把 AI 从“只抽字段”改成“抽字段 + 拆步骤 + 估耗时”：先定三列数据结构，再改提示词和确认页，最后用本地 mock 模型跑通开发版与安装版。')
body(d2, '1.2 的多账户注册表、登录页账户卡、设置页切换、剪贴板读取、删除撤销、周报“先做三件”和 .ics 导出也是同样的做法：我先写清每个动作的预期结果，再让 AI 改代码，然后用 Playwright 点一遍。AI 第一版把切换账户写成“先置未登录再调 logout”，结果被主进程门禁挡住、页面停在设置；我把点击后的截图贴回去，它才改成切换时只换数据源、不经过 logout。')
body(d2, '第七轮更典型：最初版本为了“没网也能演示”，留了本地规则兜底和“演示模式”，结果我自己也发现——把 AI 换成固定规则，应用照样能生成任务，这不就等于承认 AI 可有可无？这一版把规则兜底全删掉：没有 Key 就连导入页都过不去；模型必须拆出具体步骤、估出耗时，确认页和任务板都要显示。固定规则能认出“下周五”，但写不出“先做 P78 的 3.5-3.8，再做 3.9-3.12”，这就是效果差距。')

heading(d2, '三、提示词策略', 1)
body(d2, '第一，先给边界再给任务。例如“你只做语义抽取和执行拆解，不做日期换算，due_text 必须原样摘抄”，比“帮我识别通知”有效。第二，给固定输出结构：抽取要求只输出 JSON；周报和连接测试只要纯文本，不强制 JSON，避免模型把“三句话”写成 JSON。第三，给反例：“各位同学好”不是任务名；改期通知里“今晚 19:00”是旧时间，只能取“改到”之后的时间；步骤不能写“完成作业”，必须引用题号、章节、平台或地点。第四，反馈用证据：贴截图、贴控制台报错、贴具体字段错在哪，而不是说“不好看”“再优化一下”。')

heading(d2, '四、本人做的判断与修改', 1)
body(d2, '数据库选 sql.js 而不是 better-sqlite3，避免原生编译卡住安装；日期换算全部放回代码，模型只输出原文短语；置信度改成规则打分，不用模型自评；页面数量先由七个合并为五个，1.1 又补回登录和后台；后台坚持只读，写入仍走主流程；演示视频的异常场景选“未填 Key 导致导入阻断”。最重要的取舍是删掉本地规则兜底：宁可少一个“无网也能用”的卖点，也不让固定规则替 AI 把主线走完。这些取舍在作品说明文档第七节有完整说明。')
body(d2, '界面返工时也不是“再好看一点”这种指令：先指出具体问题（首页深色卡看起来是浅灰、白字看不清；后台数字有灰块；滚动后抽屉跑到标题栏上），再让它解释原因、给出改法，改完重新截图逐张看。像 rgba 写法非法导致整条 background 被丢弃、页面动画的 transform 让 fixed 定位失效，都是这样定位的。')
body(d2, 'AI 生成的代码不是全部照收：跑不通、交互不一致的会让它重写；日期解析、查重、冲突三条关键路径用固定样例手工验算。文档中的截图都来自本机真实运行。')

heading(d2, '五、学术诚信说明', 1)
body(d2, '本项目为个人独立完成，未搬运开源项目或他人代码。使用 AI 生成的部分已在本文档和作品说明文档中说明；产品内使用的开源库（Electron、React、sql.js、tesseract.js、pdfjs-dist）按其许可证使用，未冒充自研。演示数据为自编示例，不含同学真实信息。')

d2.save(os.path.join(OUT, '课讯哨兵-AI使用说明.docx'))
print('saved ai doc')




