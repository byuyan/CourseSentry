import React, { useState } from 'react'
import { Icon } from '../components/icons'
import { Button, Modal, cx } from '../components/ui'
import { fmtDate } from '../lib/format'
import type { AuthState } from '../types'

/**
 * 登录页：本机账户，不联网。首次进入是"创建账户"，之后是"解锁"。
 * 视觉上刻意和主界面拉开距离：左侧深色情报台 + 雷达，右侧浅色表单。
 */
export default function Login({
  state,
  onDone
}: {
  state: AuthState
  onDone: () => Promise<void>
}): React.ReactElement {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shake, setShake] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetWord, setResetWord] = useState('')

  const setup = !state.hasAccount

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (setup) {
      if (name.trim().length < 1) return fail('先写一个名字，登录后会显示在首页问候里')
      if (password.length < 6) return fail('密码至少 6 位，这是进门的唯一钥匙')
      if (password !== confirm) return fail('两次密码对不上，再检查一下')
    } else if (!password) {
      return fail('密码还没填')
    }
    setBusy(true)
    try {
      if (setup) await window.api.auth.setup(name, password)
      else await window.api.auth.login(password)
      await onDone()
    } catch (err: any) {
      setBusy(false)
      fail(err.message || '操作失败')
    }
  }

  const fail = (msg: string): void => {
    setError(msg)
    setShake(true)
    window.setTimeout(() => setShake(false), 460)
  }

  const doReset = async (): Promise<void> => {
    if (resetWord.trim() !== '重置') return fail('请输入“重置”两个字')
    try {
      await window.api.auth.resetAccount()
      setResetOpen(false)
      setResetWord('')
      setName(state.name || '')
      await onDone()
    } catch (e: any) {
      fail(e.message)
    }
  }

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
              <span className="lv-dot" /> COURSE SENTRY · 本机运行
            </div>
            <h1 className="lv-title">
              群里的通知，
              <br />
              变成今晚
              <br />
              <em>要做的事。</em>
            </h1>
            <p className="lv-desc">
              截图丢进来，本机 OCR 认字，模型只抽要素，日期由代码算。改期、撞车、逾期，在变成麻烦之前先看见。
            </p>
            <div className="lv-marks">
              <span>
                <Icon name="lock" size={12} /> 截图不上传
              </span>
              <span>
                <Icon name="database" size={12} /> 7 张本地表
              </span>
              <span>
                <Icon name="shield" size={12} /> 本机账户
              </span>
            </div>
          </div>

          <div className="lv-foot">
            <span>v1.1.1 · Windows 桌面端</span>
            <span>2025 级数字经济 · 个人成果</span>
          </div>
        </section>

        <section className="login-panel">
          <form className={cx('lp-form', shake && 'is-shaking')} onSubmit={submit}>
            <div className="lp-eyebrow">{setup ? 'FIRST RUN · 第一次打开' : 'WELCOME BACK · 本机账户'}</div>
            <h2 className="lp-title">{setup ? '先建一个本机账户' : `欢迎回来，${state.name}`}</h2>
            <p className="lp-sub">
              {setup
                ? '名字和密码只留在这台电脑，用来挡住随手翻你电脑的人。忘了密码可以重置，通知和任务都还在。'
                : `${fmtDate(state.lastLoginAt, true)} 上次进来 · 密码只存在这台电脑里`}
            </p>

            {setup ? (
              <label className="lp-field">
                <span>你的名字</span>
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
            ) : (
              <div className="lp-identity">
                <span className="lp-avatar" style={{ ['--hue' as any]: state.avatarSeed }}>
                  {state.name.slice(0, 1)}
                </span>
                <div>
                  <div className="lp-id-name">{state.name}</div>
                  <div className="lp-id-meta">
                    <Icon name="lock" size={11} /> 本机账户 · 数据不出这台电脑
                  </div>
                </div>
              </div>
            )}

            <label className="lp-field">
              <span>{setup ? '设置密码' : '密码'}</span>
              <div className="lp-input">
                <Icon name="lock" size={15} />
                <input
                  type={show ? 'text' : 'password'}
                  autoFocus={!setup}
                  value={password}
                  placeholder={setup ? '至少 6 位' : '输入密码解锁'}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button type="button" className="lp-eye" onClick={() => setShow((v) => !v)} aria-label="显示密码">
                  <Icon name={show ? 'eyeOff' : 'eye'} size={15} />
                </button>
              </div>
            </label>

            {setup ? (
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
              <span>{setup ? '创建并进入' : '进入课讯哨兵'}</span>
              {!busy ? <Icon name="arrowRight" size={16} /> : null}
            </button>

            <div className="lp-foot">
              {setup ? (
                <span>密码只存加密结果，原文不落盘</span>
              ) : (
                <button type="button" className="lp-link" onClick={() => setResetOpen(true)}>
                  忘记密码？
                </button>
              )}
              <span className="lp-sep" />
              <button
                type="button"
                className="lp-link"
                onClick={() => {
                  setName('')
                  setPassword('')
                  setConfirm('')
                  setError(null)
                }}
              >
                清空输入
              </button>
            </div>
          </form>

          <div className="lp-side-note">
            <Icon name="info" size={13} />
            <span>这是这台电脑的启动锁，不是云账号；换电脑要自己把数据带走。</span>
          </div>
        </section>
      </div>

      <Modal
        open={resetOpen}
        title="重置本机账户"
        desc="只清名字和密码，通知、任务、审计记录一条不动。重建账户后，原来的数据还在。"
        onClose={() => setResetOpen(false)}
        width={420}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              算了
            </Button>
            <Button variant="danger" onClick={doReset} disabled={resetWord.trim() !== '重置'}>
              确认重置账户
            </Button>
          </>
        }
      >
        <div className="reset-warn">
          <div className="reset-warn-title">没有云端找回，这是唯一的方式</div>
          <div className="reset-warn-desc">输入“重置”两个字确认。此操作不会删除任何课程通知或任务。</div>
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
