import React, { useEffect, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, Field, Modal, Switch, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate } from '../lib/format'
import type { AuthState, EvalReport } from '../types'

export default function Settings({
  auth,
  onSignOut,
  onAuthChange
}: {
  auth: AuthState
  onSignOut: () => Promise<void>
  onAuthChange: () => Promise<void>
}): React.ReactElement {
  const { settings, reload, toast } = useApp()
  const [form, setForm] = useState<any>({
    baseUrl: '',
    model: '',
    apiKey: '',
    privacyMask: false,
    remindEnabled: true
  })
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(null)
  const [evalReport, setEvalReport] = useState<EvalReport | null>(null)
  const [evalBusy, setEvalBusy] = useState(false)
  const [evalError, setEvalError] = useState('')
  const [info, setInfo] = useState<any>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteId, setDeleteId] = useState('')
  const [backupPath, setBackupPath] = useState('')
  const [nameDraft, setNameDraft] = useState(auth.name)
  const [curPw, setCurPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [pwBusy, setPwBusy] = useState(false)

  useEffect(() => {
    if (!settings) return
    setForm({
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: '',
      privacyMask: settings.privacyMask,
      remindEnabled: settings.remindEnabled
    })
  }, [settings])

  useEffect(() => {
    window.api.app.info().then(setInfo).catch(() => undefined)
  }, [])

  const save = async (patch?: any): Promise<void> => {
    setSaving(true)
    try {
      await window.api.settings.save({
        baseUrl: form.baseUrl,
        model: form.model,
        privacyMask: form.privacyMask,
        remindEnabled: form.remindEnabled,
        ...(form.apiKey ? { apiKeyPlain: form.apiKey } : {}),
        ...(patch || {})
      })
      setForm((f: any) => ({ ...f, apiKey: '' }))
      await reload()
      toast('设置已保存')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.api.settings.test()
      setTestResult(res)
    } catch (e: any) {
      setTestResult({ ok: false, message: e.message, latencyMs: 0 })
    } finally {
      setTesting(false)
    }
  }

  const runEval = async (): Promise<void> => {
    setEvalBusy(true)
    setEvalError('')
    try {
      const res = await window.api.ai.evalRules()
      setEvalReport(res)
    } catch (e: any) {
      setEvalError(e.message || '评测没有跑完')
    } finally {
      setEvalBusy(false)
    }
  }

  const retryFailedEval = async (): Promise<void> => {
    if (!evalReport) return
    const failedIds = evalReport.cases.filter((c) => !c.aiScore).map((c) => c.id)
    if (!failedIds.length) return
    setEvalBusy(true)
    setEvalError('')
    try {
      const res = await window.api.ai.evalRules({ onlyIds: failedIds, previous: evalReport })
      setEvalReport(res)
    } catch (e: any) {
      setEvalError(e.message || '重试没有跑完')
    } finally {
      setEvalBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">设置</h1>
          <div className="page-desc">模型 Key 只填在这台电脑上，导出数据时不带它。</div>
        </div>
        <div className="page-actions">
          <Button variant="primary" loading={saving} onClick={() => save()}>
            保存设置
          </Button>
        </div>
      </div>

      <div className="settings-stack">
        <Card className="settings-card account-card">
          <div className="account-head">
            <span className="account-avatar" style={{ ['--hue' as any]: auth.avatarSeed }}>
              {auth.name.slice(0, 1)}
            </span>
            <div style={{ flex: 1 }}>
              <div className="settings-title">
                <Icon name="lock" size={15} /> 账户与安全
              </div>
              <div className="settings-desc">
                账户和密码都在这台电脑上，不联网。
              </div>
            </div>
            <Badge tone="success" icon="check">
              已登录
            </Badge>
          </div>

          <div className="form-grid">
            <Field label="显示名" hint="显示在侧边栏和登录页，最多 12 个字">
              <div className="inline" style={{ gap: 6 }}>
                <input className="input" value={nameDraft} maxLength={12} onChange={(e) => setNameDraft(e.target.value)} />
                <Button
                  variant="default"
                  size="sm"
                  onClick={async () => {
                    try {
                      await window.api.auth.update({ name: nameDraft })
                      await onAuthChange()
                      toast('名字已更新')
                    } catch (e: any) {
                      toast(e.message, 'error')
                    }
                  }}
                >
                  保存
                </Button>
              </div>
            </Field>
            <Field label="本地账户创建于">
              <input className="input" value={auth.createdAt ? fmtDate(auth.createdAt, false) : '—'} readOnly />
            </Field>
            <Field label="修改密码" className="span-2" hint="至少 6 位；改完后下次启动用新密码">
              <div className="inline" style={{ gap: 8 }}>
                <input
                  className="input"
                  type="password"
                  placeholder="当前密码"
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  style={{ maxWidth: 180 }}
                />
                <input
                  className="input"
                  type="password"
                  placeholder="新密码"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  style={{ maxWidth: 180 }}
                />
                <Button
                  variant="default"
                  loading={pwBusy}
                  onClick={async () => {
                    setPwBusy(true)
                    try {
                      await window.api.auth.changePassword(curPw, newPw)
                      setCurPw('')
                      setNewPw('')
                      toast('密码已更新')
                    } catch (e: any) {
                      toast(e.message, 'error')
                    } finally {
                      setPwBusy(false)
                    }
                  }}
                >
                  更新密码
                </Button>
              </div>
            </Field>
          </div>

          <div className="acct-manage">
            <div className="section-title">
              本机账户 <span className="count">{auth.accounts.length}</span>
            </div>
            <div className="acct-list">
              {auth.accounts.map((a) => (
                <div key={a.id} className={a.id === auth.selectedId ? 'acct-row is-on' : 'acct-row'}>
                  <span className="acct-row-avatar" style={{ ['--hue' as any]: a.avatarSeed }}>
                    {a.name.slice(0, 1)}
                  </span>
                  <div className="acct-row-main">
                    <div className="acct-row-name">
                      {a.name}
                      {a.id === auth.selectedId ? <span className="acct-row-current">当前</span> : null}
                      {a.pending ? <span className="acct-row-pending">待重设</span> : null}
                    </div>
                    <div className="acct-row-meta">
                      创建于 {fmtDate(a.createdAt, false)}
                      {a.lastLoginAt ? ` · 最近 ${fmtDate(a.lastLoginAt, true)}` : ''}
                    </div>
                  </div>
                  {a.id !== auth.selectedId ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        try {
                          await window.api.auth.select(a.id)
                          await onSignOut()
                        } catch (e: any) {
                          toast(e.message, 'error')
                        }
                      }}
                    >
                      切换
                    </Button>
                  ) : null}
                  {auth.accounts.length > 1 ? (
                    <button
                      className="icon-btn"
                      title="删除账户（数据库文件保留）"
                      onClick={() => {
                        setDeleteId(a.id)
                        setDeleteOpen(true)
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="inline" style={{ marginTop: 10 }}>
              <Button
                variant="default"
                icon="plus"
                onClick={async () => {
                  await onSignOut()
                }}
              >
                新建另一个账户
              </Button>
              <span className="hint-line" style={{ margin: 0 }}>
                每个账户各存各的数据。
              </span>
            </div>
          </div>

          <Switch
            checked={auth.lockEnabled}
            onChange={async (v) => {
              try {
                await window.api.auth.update({ lockEnabled: v })
                await onAuthChange()
                toast(v ? '下次启动需要输密码' : '下次启动直接进入', 'info')
              } catch (e: any) {
                toast(e.message, 'error')
              }
            }}
            label="启动时要求登录"
            desc="关掉就不用每次输密码；自己电脑可以关。"
          />

          <div className="inline" style={{ marginTop: 10 }}>
            <Button variant="ghost" icon="logout" onClick={onSignOut}>
              退出并锁定
            </Button>
            <span className="hint-line" style={{ margin: 0 }}>
              回登录页，数据还在。
            </span>
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="sparkles" size={15} /> AI 识别
          </div>
          <div className="settings-desc">
            填地址和 Key。没有 Key，导入通知这一步就生成不了任务。
          </div>

          {!settings?.hasKey ? (
            <div className="warn-strip is-danger" style={{ marginTop: 10 }}>
              <Icon name="alert" size={15} />
              <span>当前还没有可用的模型。配好 Key 后，导入页才能解析通知。</span>
            </div>
          ) : null}

          <div className="form-grid">
            <Field label="Base URL" className="span-2" hint="通常以 /v1 结尾，例如 https://api.openai.com/v1 或你自己的中转地址">
              <input
                className="input"
                value={form.baseUrl}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
              />
            </Field>
            <Field label="模型名">
              <input
                className="input"
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                placeholder="gpt-4o-mini"
              />
            </Field>
            <Field label={`API Key（${settings?.keyHint || '未配置'}）`} hint="保存后只显示状态">
              <input
                className="input"
                type="password"
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder="sk-..."
              />
            </Field>
          </div>

          <div className="inline" style={{ marginTop: 12 }}>
            <Button variant="default" icon="link" loading={testing} onClick={test}>
              测试连接
            </Button>
            <Button variant="ghost" onClick={() => window.api.app.openDataDir()}>
              打开数据目录
            </Button>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>提示词版本 {settings?.promptVersion}</span>
          </div>

          {testResult ? (
            <div
              className={testResult.ok ? 'warn-strip is-info' : 'warn-strip is-danger'}
              style={{ marginTop: 10 }}
            >
              <Icon name={testResult.ok ? 'check' : 'alert'} size={15} />
              <span>
                {testResult.message}
                {testResult.latencyMs ? `（${testResult.latencyMs} ms）` : ''}
              </span>
            </div>
          ) : null}

        </Card>

        <Card className="settings-card eval-card">
          <div className="settings-title">
            <Icon name="sparkles" size={15} /> AI 对照评测
            <Badge tone="violet">20 条内置样例</Badge>
          </div>
          <div className="settings-desc">
            同一批课程通知，分别让“固定规则”和“当前模型”跑一遍，看字段识别和执行拆解差多少。只读内置样例，不碰你的任务。
          </div>

          <div className="eval-run-row">
            <Button variant="default" icon="refresh" loading={evalBusy} disabled={!settings?.hasKey} onClick={runEval}>
              运行 20 条对照评测
            </Button>
            {evalReport && evalReport.failed > 0 ? (
              <Button variant="ghost" icon="refresh" loading={evalBusy} onClick={retryFailedEval}>
                只重试失败的 {evalReport.failed} 条
              </Button>
            ) : null}
            <span className="eval-run-hint">
              {!settings?.hasKey ? '先在下面配好 Key。' : '会真实调用模型 20 次，约 1–3 分钟；遇到接口限流会自动等待重试。结果只用于自查，不写业务数据。'}
            </span>
          </div>

          {evalError ? (
            <div className="warn-strip is-danger" style={{ marginTop: 10 }}>
              <Icon name="alert" size={15} />
              <span>{evalError}</span>
            </div>
          ) : null}

          {evalReport ? (
            <div className="eval-report">
              <div className="eval-summary">
                <div className="eval-score">
                  <span>固定规则</span>
                  <b>{evalReport.baseline.overall}</b>
                  <em>分</em>
                </div>
                <div className="eval-vs">VS</div>
                <div className="eval-score is-ai">
                  <span>当前模型</span>
                  <b>{evalReport.ai.overall}</b>
                  <em>分</em>
                </div>
                <div className="eval-right">
                  <span className={evalReport.failed > 0 ? 'eval-success is-partial' : 'eval-success'}>
                    成功 {evalReport.succeeded}/{evalReport.total} 条
                  </span>
                  <div className={evalReport.delta >= 0 ? 'eval-delta is-up' : 'eval-delta is-down'}>
                    {evalReport.delta >= 0 ? '+' : ''}{evalReport.delta} 分
                  </div>
                </div>
              </div>

              {evalReport.failed > 0 ? (
                <div className="warn-strip is-danger" style={{ marginTop: 10 }}>
                  <Icon name="alert" size={15} />
                  <span>
                    本次有 {evalReport.failed} 条调用失败（多为接口限流），下面的分数只按成功的 {evalReport.succeeded} 条计算，失败条目不按 0 分计入；可以点“只重试失败的 {evalReport.failed} 条”，或等一会儿重跑。
                  </span>
                </div>
              ) : null}

              <div className="eval-metrics">
                {[
                  ['课程', evalReport.baseline.course, evalReport.ai.course],
                  ['任务名', evalReport.baseline.title, evalReport.ai.title],
                  ['截止短语', evalReport.baseline.dueText, evalReport.ai.dueText],
                  ['截止日期', evalReport.baseline.dueDate, evalReport.ai.dueDate],
                  ['任务数', evalReport.baseline.itemCount, evalReport.ai.itemCount],
                  ['拆步骤', evalReport.baseline.steps, evalReport.ai.steps]
                ].map(([label, b, a]) => (
                  <div className="eval-metric" key={label as string}>
                    <span>{label}</span>
                    <div className="eval-metric-bar">
                      <i className="is-rule" style={{ width: `${b}%` }} />
                      <i className="is-ai" style={{ width: `${a}%` }} />
                    </div>
                    <div className="eval-metric-values">
                      <b>{b}%</b>
                      <em>{a}%</em>
                    </div>
                  </div>
                ))}
              </div>

              <div className="eval-table-wrap">
                <table className="eval-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>通知</th>
                      <th>规则</th>
                      <th>AI</th>
                      <th>结论</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evalReport.cases.map((c, i) => {
                      const aiScore = c.aiScore?.overall ?? null
                      const diff = aiScore === null ? null : Number((aiScore - c.baselineScore.overall).toFixed(1))
                      return (
                        <tr key={c.id} title={c.error || c.raw}>
                          <td className="eval-index">{String(i + 1).padStart(2, '0')}</td>
                          <td className="eval-label">{c.label}</td>
                          <td>{c.baselineScore.overall}</td>
                          <td className={diff !== null && diff > 0 ? 'is-better' : ''}>{aiScore === null ? '失败' : aiScore}</td>
                          <td className={diff === null ? 'is-error' : diff > 0 ? 'is-better' : diff < 0 ? 'is-worse' : 'is-tie'}>
                            {diff === null ? '调用失败' : diff > 0 ? `AI +${diff}` : diff < 0 ? `规则 +${Math.abs(diff)}` : '持平'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <div className="eval-footnote">
                分数是课程、任务名、截止短语、日期、任务数五项的字段命中率；拆步骤单独看“是否给出 2 条以上具体动作且包含关键细节”。
                本结果由当前模型真实生成（{evalReport.model}，{(evalReport.latencyMs / 1000).toFixed(1)} 秒；成功 {evalReport.succeeded}/{evalReport.total} 条），均分只按成功条目计算，失败的单条不计分也不算通过。
              </div>
            </div>
          ) : (
            <div className="eval-empty">
              <Icon name="database" size={18} />
              <div>
                <b>还没有跑过对照</b>
                <span>点上方按钮，20 条会逐条跑完，不会改你现有的任务。</span>
              </div>
            </div>
          )}
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="bell" size={15} /> 提醒
          </div>
          <div className="settings-desc">截止前 24 小时、2 小时各提醒一次；应用关掉就不提醒。</div>
          <Switch
            checked={!!form.remindEnabled}
            onChange={(v) => setForm({ ...form, remindEnabled: v })}
            label="开启临期提醒"
            desc="关掉就不弹了，任务还在。"
          />
          <div className="inline" style={{ marginTop: 10 }}>
            <Button
              variant="default"
              icon="bell"
              onClick={async () => {
                try {
                  const res = await window.api.settings.notifyTest()
                  toast(res.shown ? '已发送一条测试通知，看右下角' : res.reason || '系统不支持通知', res.shown ? 'ok' : 'error')
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              发一条测试通知
            </Button>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Windows 通知需要系统允许本应用弹出</span>
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="shield" size={15} /> 隐私
          </div>
          <div className="settings-desc">
            所有通知原文、任务、日志都存在本机 SQLite 文件里，不上传。录屏或截图分享时，可以打开遮罩把手机号、学号打码。
          </div>
          <Switch
            checked={!!form.privacyMask}
            onChange={(v) => setForm({ ...form, privacyMask: v })}
            label="隐私遮罩"
            desc="列表和详情里的长数字会用 **** 替代，原文本身不改。"
          />
          <div className="hint-line">
            真实试用请先把同学姓名、学号、群号脱敏；应用内不采集联系人，也不读取聊天记录。
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="database" size={15} /> 数据
          </div>
          <div className="settings-desc">
            数据库是标准 SQLite 文件，可以直接备份、导出。关闭应用再打开，数据都还在。
          </div>
          <div className="inline" style={{ flexWrap: 'wrap' }}>
            <Button
              variant="default"
              icon="file"
              onClick={async () => {
                try {
                  const res = await window.api.data.export()
                  if (res.saved) toast(`已导出到 ${res.path}`)
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              导出当前账户（JSON）
            </Button>
            <Button
              variant="default"
              icon="clock"
              onClick={async () => {
                try {
                  const res = await window.api.calendar.export()
                  if (res.saved) toast(`已导出 ${res.count} 条任务到日历`)
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              导出日历（.ics）
            </Button>
            <Button
              variant="default"
              icon="database"
              onClick={async () => {
                try {
                  const res = await window.api.data.backup()
                  if (res.saved) {
                    setBackupPath(res.path)
                    toast('数据库已备份')
                  }
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              备份数据库
            </Button>
            <Button
              variant="ghost"
              icon="layer"
              onClick={async () => {
                try {
                  await window.api.data.seed()
                  await reload()
                  toast('示例数据已重新载入')
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              重载内置示例
            </Button>
            <Button variant="danger" icon="trash" onClick={() => setResetOpen(true)}>
              清空全部数据
            </Button>
          </div>
          {backupPath ? <div className="hint-line">最近备份：{backupPath}</div> : null}
          <div className="hint-line">
            当前账户数据目录：<span className="mono">{info?.accountDir || info?.dataDir || '读取中…'}</span>
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="info" size={15} /> 关于与已知限制
          </div>
          <div className="settings-desc">
            课讯哨兵 CourseSentry v1.2.1 · Electron {info?.electron || '—'} · Node {info?.node || '—'} ·{' '}
            {info?.platform || '—'}
          </div>
          <ul className="limit-list">
            <li>本机多账户：每个账户的通知、任务、审计、AI 运行记录分开存，切换账户要重新输密码。</li>
            <li>不支持云端同步，换电脑需要手动导出/导入当前账户数据；删除账户只删注册项，数据库文件保留。</li>
            <li>提醒只在应用运行期间生效：截止前 24 小时、2 小时各一条；关闭应用后不后台常驻。</li>
            <li>OCR 只针对中文截图调优，手写体、严重反光、竖排文字识别率会明显下降。</li>
            <li>PDF 只支持文本型；扫描件请用截图识别或粘贴文本。</li>
            <li>模型调用失败时会保存原文并提示重试，不会清空你已经编辑的内容。</li>
            <li>时间冲突按"截止时间相差 2 小时内"判定，不涉及课程表节次。</li>
            <li>「后台管理」页是只读的数据库视图，不能在那里改任务，避免绕过审计。</li>
            <li>安装包未做代码签名，首次运行 Windows 可能提示"已保护你的电脑"，选择"更多信息 → 仍要运行"即可。</li>
            <li>AI 对照评测的均分只按模型成功返回的条目计算；失败条目单列并标“调用失败”，可以只重试失败条目，不会按 0 分或算通过。</li>
          </ul>
        </Card>
      </div>

      <Modal
        open={resetOpen}
        title="清空全部数据？"
        desc="通知、任务、版本记录、审计日志都会删除，操作不可撤销。建议先导出一份 JSON。"
        onClose={() => setResetOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              icon="trash"
              onClick={async () => {
                try {
                  await window.api.data.reset()
                  await reload()
                  setResetOpen(false)
                  toast('数据已清空', 'info')
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              确认清空
            </Button>
          </>
        }
      />
      <Modal
        open={deleteOpen}
        title="删除这个账户记录？"
        desc="只会从本机账户列表里移除；它的数据库文件会留在 accounts/ 目录里，之后仍可手动找回。至少保留一个账户。"
        onClose={() => setDeleteOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              icon="trash"
              onClick={async () => {
                try {
                  await window.api.auth.delete(deleteId)
                  setDeleteOpen(false)
                  await onAuthChange()
                  toast('账户记录已移除', 'info')
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              确认移除
            </Button>
          </>
        }
      >
        <div className="hint-line" style={{ margin: 0 }}>
          账户：{auth.accounts.find((a) => a.id === deleteId)?.name || deleteId}
        </div>
      </Modal>
    </div>
  )
}
