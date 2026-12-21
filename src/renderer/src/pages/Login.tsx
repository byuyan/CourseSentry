import React, { useMemo, useState } from 'react'
import { Icon } from '../components/icons'
import { Button, Modal, cx } from '../components/ui'
import { fmtDate } from '../lib/format'
import type { AuthState } from '../types'

/**
 * 登录页：本机多账户。左侧深色情报台 + 雷达，右侧账户卡与解锁表单。
 * 首次进入是建号；之后可以选账户、切账户、新建、忘记密码重设。
 */
export default function Login({
  state,
  onDone
}: {
  state: AuthState
  onDone: () => Promise<void>
}): React.ReactElement {
  const accounts = state.accounts || []
  const setup = accounts.length === 0
  const [selectedId, setSelectedId] = useState<string | null>(state.selectedId || accounts[0]?.id || null)
  const [register, setRegister] = useState(false)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shake, setShake] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetWord, setResetWord] = useState('')

  const selected = useMemo(
    () => accounts.find((a) => a.id === selectedId) || accounts[0] || null,
    [accounts, selectedId]
  )
  const pending = !!selected?.pending && !register
  const mode = setup ? 'setup' : register ? 'register' : pending ? 'reset' : 'login'

  const fail = (msg: string): void => {
    setError(msg)
    setShake(true)
    window.setTimeout(() => setShake(false), 460)
  }

  const choose = (id: string): void => {
    setSelectedId(id)
    setRegister(false)
    setPassword('')
    setConfirm('')
    setError(null)
  }

  const openRegister = (): void => {
    setRegister(true)
    setSelectedId(null)
    setName('')
    setPassword('')
    setConfirm('')
    setError(null)
  }

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (mode === 'setup' || mode === 'register' || mode === 'reset') {
      if (name.trim().length < 1) return fail('先写一个名字')
      if (password.length < 6) return fail('密码至少 6 位')
      if (password !== confirm) return fail('两次密码对不上')
    } else if (!password) {
      return fail('密码还没填')
    }
    setBusy(true)
    try {
      if (mode === 'setup') await window.api.auth.setup(name, password)
      else if (mode === 'register') await window.api.auth.register(name, password)
      else if (mode === 'reset' && selected) await window.api.auth.resetPassword(selected.id, name, password)
      else if (selected) await window.api.auth.login(selected.id, password)
      await onDone()
    } catch (err: any) {
      setBusy(false)
      fail(err.message || '操作失败')
    }
  }

  const doReset = async (): Promise<void> => {
    if (resetWord.trim() !== '重置' || !selected) return fail('请输入“重置”两个字')
    try {
      await window.api.auth.resetAccount(selected.id)
      setResetOpen(false)
      setResetWord('')
      setName(selected.name)
      setPassword('')
      setConfirm('')
      await onDone()
    } catch (e: any) {
      fail(e.message)
    }
  }

  const title =
    mode === 'setup'
      ? '先建一个本机账户'
      : mode === 'register'
        ? '再开一个账户'
        : mode === 'reset'
          ? `重设「${selected?.name || ''}」`
          : `欢迎回来，${selected?.name || ''}`

  const subtitle =
    mode === 'login' && selected
      ? `${fmtDate(selected.lastLoginAt || selected.createdAt, true)} 上次进来`
      : mode === 'reset'
        ? '密码清了，东西都还在。'
        : mode === 'register'
          ? '换个身份用。'
          : '先认识一下。'

  return (
    <div className="login">
      <div className="login-bar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shield" size={13} strokeWidth={2} />
          </span>
          课讯哨兵
          <span className="brand-sub">CourseSentry</span>
        </div>
        <div className="win-controls login-win">
          <button className="win-btn" onClick={() => window.api.win.minimize()} aria-label="最小化" tabIndex={-1}>
            <Icon name="minus" size={14} strokeWidth={1.8} />
          </button>
          <button className="win-btn" onClick={() => window.api.win.maximize()} aria-label="最大化" tabIndex={-1}>
            <Icon name="square" size={12} strokeWidth={1.8} />
          </button>
          <button className="win-btn is-close" onClick={() => window.api.win.close()} aria-label="关闭" tabIndex={-1}>
            <Icon name="x" size={15} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div className="login-stage">
        <section className="login-visual">
          <div className="lv-grid" />
          <div className="lv-glow" />
          <div className="lv-rings" aria-hidden="true">
            <span className="lv-ring" />
            <span className="lv-ring" />
            <span className="lv-ring" />
            <span className="lv-ring" />
            <span className="lv-sweep" />
            <span className="lv-core">
              <Icon name="shield" size={26} strokeWidth={1.6} />
            </span>
          </div>

          <div className="lv-copy">
            <div className="lv-eyebrow">
              <span className="lv-dot" /> COURSE SENTRY · 本机多账户
            </div>
            <h1 className="lv-title">
              群里的通知，
              <br />
              变成今晚
              <br />
              <em>要做的事。</em>
            </h1>
            <div className="lv-marks">
              <span>
                <Icon name="database" size={12} /> 多账户
              </span>
              <span>
                <Icon name="lock" size={12} /> 本机数据
              </span>
              <span>
                <Icon name="shield" size={12} /> 各用各的
              </span>
            </div>
          </div>

          <div className="lv-foot">
            <span>v1.3.0 · Windows 桌面端</span>
            <span>2025 级数字经济 · 个人成果</span>
          </div>
        </section>

        <section className="login-panel">
          <form className={cx('lp-form', shake && 'is-shaking')} onSubmit={submit}>
            <div className="lp-eyebrow">
              {mode === 'setup' ? 'FIRST RUN · 第一次打开' : mode === 'register' ? 'NEW ACCOUNT · 新账户' : 'WELCOME BACK · 本机账户'}
            </div>
            <h2 className="lp-title">{title}</h2>
            <p className="lp-sub">{subtitle}</p>

            {!setup && !register ? (
              <div className="acct-strip" aria-label="本机账户列表">
                {accounts
                  .filter((a) => mode !== 'login' || a.id !== selected?.id)
                  .map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    className={cx('acct-chip', a.id === selected?.id && 'is-on')}
                    onClick={() => choose(a.id)}
                  >
                    <span className="acct-chip-avatar" style={{ ['--hue' as any]: a.avatarSeed }}>
                      {a.name.slice(0, 1)}
                    </span>
                    <span className="acct-chip-main">
                      <span className="acct-chip-name">{a.name}</span>
                      <span className="acct-chip-meta">
                        {a.pending ? '待重设密码' : a.lastLoginAt ? `${fmtDate(a.lastLoginAt, true)} 进来过` : '本机账户'}
                      </span>
                    </span>
                    {a.pending ? <span className="acct-chip-tag">重设</span> : null}
                  </button>
                ))}
                <button type="button" className="acct-chip acct-chip-add" onClick={openRegister}>
                  <span className="acct-chip-plus">
                    <Icon name="plus" size={15} />
                  </span>
                  <span className="acct-chip-main">
                    <span className="acct-chip-name">新建账户</span>
                  </span>
                </button>
              </div>
            ) : null}

            {(mode === 'setup' || mode === 'register' || mode === 'reset') ? (
              <label className="lp-field">
                <span>名字</span>
                <div className="lp-input">
                  <Icon name="user" size={15} />
                  <input
                    autoFocus
                    value={name}
                    maxLength={12}
                    placeholder="你希望它怎么称呼你"
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </label>
            ) : null}

            {mode === 'login' && selected ? (
              <div className="lp-identity">
                <span className="lp-avatar" style={{ ['--hue' as any]: selected.avatarSeed }}>
                  {selected.name.slice(0, 1)}
                </span>
                <div>
                  <div className="lp-id-name">{selected.name}</div>
                  <div className="lp-id-meta">
                    <Icon name="lock" size={11} /> 本机账户
                  </div>
                </div>
              </div>
            ) : null}

            <label className="lp-field">
              <span>{mode === 'login' ? '密码' : mode === 'reset' ? '新密码' : '设置密码'}</span>
              <div className="lp-input">
                <Icon name="lock" size={15} />
                <input
                  type={show ? 'text' : 'password'}
                  autoFocus={mode === 'login'}
                  value={password}
                  placeholder={mode === 'login' ? '输入密码解锁' : '至少 6 位'}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button type="button" className="lp-eye" onClick={() => setShow((v) => !v)} aria-label="显示密码">
                  <Icon name={show ? 'eyeOff' : 'eye'} size={15} />
                </button>
              </div>
            </label>

            {(mode === 'setup' || mode === 'register' || mode === 'reset') ? (
              <label className="lp-field">
                <span>再输一次</span>
                <div className="lp-input">
                  <Icon name="check" size={15} strokeWidth={2} />
                  <input
                    type={show ? 'text' : 'password'}
                    value={confirm}
                    placeholder="确认密码"
                    onChange={(e) => setConfirm(e.target.value)}
                  />
                </div>
              </label>
            ) : null}

            {error ? (
              <div className="lp-error">
                <Icon name="alert" size={14} />
                <span>{error}</span>
              </div>
            ) : null}

            <button className="lp-submit" type="submit" disabled={busy}>
              {busy ? <span className="spinner" /> : null}
              <span>
                {mode === 'setup'
                  ? '创建并进入'
                  : mode === 'register'
                    ? '创建账户并进入'
                    : mode === 'reset'
                      ? '重设并进入'
                      : '进入课讯哨兵'}
              </span>
              {!busy ? <Icon name="arrowRight" size={16} /> : null}
            </button>

            <div className="lp-foot">
              {mode === 'login' ? (
                <>
                  <button type="button" className="lp-link" onClick={() => setResetOpen(true)}>
                    忘记密码？
                  </button>
                  <span className="lp-sep" />
                  <button type="button" className="lp-link" onClick={openRegister}>
                    再开一个账户
                  </button>
                </>
              ) : mode === 'register' && accounts.length ? (
                <button
                  type="button"
                  className="lp-link"
                  onClick={() => {
                    setRegister(false)
                    setSelectedId(accounts[0]?.id || null)
                    setError(null)
                  }}
                >
                  返回账户列表
                </button>
              ) : (
                <span />
              )}
            </div>
          </form>
        </section>
      </div>

      <Modal
        open={resetOpen}
        title="重设这个账户的密码"
        desc="只清密码，通知、任务、审计记录一条不动。重设后还用原来那套数据。"
        onClose={() => setResetOpen(false)}
        width={420}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              算了
            </Button>
            <Button variant="danger" onClick={doReset} disabled={resetWord.trim() !== '重置'}>
              确认重置
            </Button>
          </>
        }
      >
        <div className="reset-warn">
          <div className="reset-warn-title">没有云端找回，这是唯一的方式</div>
          <div className="reset-warn-desc">输入“重置”两个字确认。账户会回到重设状态，数据不删。</div>
          <input
            className="input"
            value={resetWord}
            placeholder="重置"
            onChange={(e) => setResetWord(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  )
}
