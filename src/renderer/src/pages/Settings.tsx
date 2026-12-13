import React, { useEffect, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, Field, Modal, Switch, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate } from '../lib/format'

export default function Settings({
  auth,
  onSignOut,
  onAuthChange
}: {
  auth: { name: string; avatarSeed: number; lockEnabled: boolean; createdAt: string | null }
  onSignOut: () => Promise<void>
  onAuthChange: () => Promise<void>
}): React.ReactElement {
  const { settings, reload, toast } = useApp()
  const [form, setForm] = useState<any>({
    baseUrl: '',
    model: '',
    apiKey: '',
    demoMode: true,
    privacyMask: false,
    remindEnabled: true
  })
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(null)
  const [info, setInfo] = useState<any>(null)
  const [resetOpen, setResetOpen] = useState(false)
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
      demoMode: settings.demoMode,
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
        demoMode: form.demoMode,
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

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">设置</h1>
          <div className="page-desc">模型的钥匙只保存在这台电脑上（系统加密），不会写进源码，也不会随数据导出。</div>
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
                本机账户只负责锁住这台电脑上的应用，不联网、不同步。密码用 scrypt 加盐哈希保存，明文不落盘。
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
            desc="关闭后打开应用直接进入，适合自己电脑随手记；演示时建议保持开启。"
          />

          <div className="inline" style={{ marginTop: 10 }}>
            <Button variant="ghost" icon="logout" onClick={onSignOut}>
              退出并锁定
            </Button>
            <span className="hint-line" style={{ margin: 0 }}>
              退出后应用回到登录页，数据不动。
            </span>
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="sparkles" size={15} /> AI 识别
          </div>
          <div className="settings-desc">
            应用通过 OpenAI 兼容接口调用模型。演示模式不联网，用本地规则抽取，适合没配 Key 或断网时把流程跑通；
            正式交作业前建议关掉演示模式，用真模型跑一遍。
          </div>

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
            <Field label={`API Key（${settings?.keyHint || '未配置'}）`} hint="保存后只显示状态，不回显明文">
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

          <div style={{ marginTop: 6 }}>
            <Switch
              checked={!!form.demoMode}
              onChange={(v) => setForm({ ...form, demoMode: v })}
              label="演示模式（本地规则抽取，不调用模型）"
              desc="开启后，识别结果由内置规则生成，界面上会明确标注“演示模式”。截图和离线演示时用，正式验收请关闭。"
            />
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="bell" size={15} /> 提醒
          </div>
          <div className="settings-desc">任务在 24 小时内到期时，应用会用 Windows 系统通知提醒一次。只在应用运行期间生效，不做后台常驻。</div>
          <Switch
            checked={!!form.remindEnabled}
            onChange={(v) => setForm({ ...form, remindEnabled: v })}
            label="开启临期提醒"
            desc="关闭后不再弹系统通知，任务仍然会出现在任务板里。"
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
              导出全部数据（JSON）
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
            数据目录：<span className="mono">{info?.dataDir || '读取中…'}</span>
          </div>
        </Card>

        <Card className="settings-card">
          <div className="settings-title">
            <Icon name="info" size={15} /> 关于与已知限制
          </div>
          <div className="settings-desc">
            课讯哨兵 CourseSentry v1.1.2 · Electron {info?.electron || '—'} · Node {info?.node || '—'} ·{' '}
            {info?.platform || '—'}
          </div>
          <ul className="limit-list">
            <li>不支持云端同步，换电脑需要手动导出/导入数据。</li>
            <li>OCR 只针对中文截图调优，手写体、严重反光、竖排文字识别率会明显下降。</li>
            <li>PDF 只支持文本型；扫描件请用截图识别或粘贴文本。</li>
            <li>模型调用失败时会保存原文并提示重试，不会清空你已经编辑的内容。</li>
            <li>时间冲突按"截止时间相差 2 小时内"判定，不涉及课程表节次。</li>
            <li>本机账户是启动锁，不是云账号：忘记密码只能重置账户，数据会保留。</li>
            <li>「后台管理」页是只读的数据库视图，不能在那里改任务，避免绕过审计。</li>
            <li>安装包未做代码签名，首次运行 Windows 可能提示"已保护你的电脑"，选择"更多信息 → 仍要运行"即可。</li>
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
    </div>
  )
}
