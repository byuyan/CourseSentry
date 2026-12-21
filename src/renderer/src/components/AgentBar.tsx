import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, cx } from './ui'
import { Icon } from './icons'
import type { AgentRunResult } from '../types'

const TOOL_ICON: Record<string, string> = {
  list_tasks: 'search',
  week_stats: 'weekly',
  find_conflicts: 'alert',
  parse_time: 'clock',
  create_task: 'plus',
  update_task_due: 'edit',
  complete_task: 'check',
  delete_task: 'trash'
}

function truncate(text: string, n: number): string {
  const s = String(text || '')
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/**
 * 首页「一句话指挥」条：用户说一句人话，主进程里的 Agent 自己决定调用哪些本机工具。
 * 只读工具自动跑；会改数据的写操作会停在一张确认卡上，用户点“确认执行”才写库。
 */
export default function AgentBar(): React.ReactElement {
  const { tasks, settings, navigate, reload, toast } = useApp()
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [deciding, setDeciding] = useState(false)
  const [result, setResult] = useState<AgentRunResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    window.api.ai
      .agentState()
      .then((st: AgentRunResult | null) => {
        if (alive && st) setResult(st)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const hasKey = !!settings?.hasKey
  const awaiting = result?.status === 'awaiting_confirm' && !!result.pending
  const locked = busy || deciding || awaiting || !hasKey

  const openTasks = tasks.filter((t) => t.status !== 'done')
  const sortedOpen = [...openTasks].sort((a, b) => (a.due_at || '9999').localeCompare(b.due_at || '9999'))
  const target = sortedOpen.find((t) => !!t.due_at) || sortedOpen[0]

  const rawSugg: { label: string; text: string }[] = [
    { label: '今天最急的三件事？', text: '今天最急的三件事是什么？' },
    { label: '这周有哪些逾期或冲突？', text: '这周有哪些逾期或冲突？' }
  ]
  if (target) {
    rawSugg.push({
      label: `把「${truncate(target.title, 12)}」改到明天 12 点`,
      text: `把任务「${target.title}」的截止时间改到明天 12 点`
    })
  }
  rawSugg.push({ label: '帮我建个任务', text: '帮我建一个任务：概率论 P78 习题，本周五 23:59 截止' })
  const suggestions = rawSugg.filter((s, i) => rawSugg.findIndex((x) => x.text === s.text) === i)

  const run = async (preset?: string): Promise<void> => {
    const text = (preset !== undefined ? preset : input).trim()
    if (!text || busy || deciding || awaiting || !hasKey) return
    setBusy(true)
    setError(null)
    try {
      const res: AgentRunResult = await window.api.ai.agentRun(text)
      setResult(res)
      if (preset === undefined) setInput('')
      if (res.writes > 0) await reload()
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
    } catch (e: any) {
      setError(e?.message || '智能体没有跑起来，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  const decide = async (approve: boolean): Promise<void> => {
    if (!result || !result.pending || deciding) return
    const beforeWrites = result.writes
    setDeciding(true)
    setError(null)
    try {
      const res: AgentRunResult = await window.api.ai.agentConfirm(result.id, approve)
      setResult(res)
      if (res.writes > beforeWrites) await reload()
      if (res.status === 'done' && res.writes > beforeWrites) toast('已确认并执行')
      else if (res.status === 'done' && !approve) toast('已取消，没有改动任何数据', 'info')
      else if (res.status === 'done' && approve && res.writes === beforeWrites) toast('这一步没有执行成功，请看执行轨迹', 'error')
    } catch (e: any) {
      setError(e?.message || '确认没有成功，请重试')
    } finally {
      setDeciding(false)
    }
  }

  return (
    <Card className="agent-card stagger">
      <div className="agent-head">
        <div>
          <div className="agent-title">
            <span className="agent-orb">
              <Icon name="sparkles" size={15} />
            </span>
            一句话指挥
            <Badge tone="violet" icon="sparkles">智能体 · Agent</Badge>
          </div>
          <div className="agent-desc">
            模型自己决定查任务、查冲突还是改截止；查数据自动跑，会改数据的操作一定先停下来等你点确认。
          </div>
        </div>
        <div className="agent-flow" aria-hidden="true">
          <span>你说一句</span>
          <Icon name="arrowRight" size={12} />
          <span>模型调工具</span>
          <Icon name="arrowRight" size={12} />
          <span>你确认写入</span>
        </div>
      </div>

      <form
        className="agent-bar"
        onSubmit={(e) => {
          e.preventDefault()
          run()
        }}
      >
        <span className="agent-bar-ic">
          <Icon name="terminal" size={16} />
        </span>
        <input
          ref={inputRef}
          className="agent-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={locked}
          maxLength={500}
          placeholder={
            hasKey
              ? '试试：今天最急的三件事是什么？ / 把「实验四上机」改到明天 12 点'
              : '先在「设置 → AI 识别」里填好模型 API Key'
          }
          aria-label="一句话指挥"
        />
        <Button
          type="submit"
          variant="primary"
          icon="sparkles"
          loading={busy}
          disabled={!input.trim() || locked}
          className="agent-run-btn"
        >
          {busy ? '智能体思考中' : '执行'}
        </Button>
      </form>

      {!hasKey ? (
        <div className="agent-need-key">
          <span>
            <Icon name="lock" size={13} /> 还没有配置模型 Key，智能体跑不起来。
          </span>
          <Button size="sm" variant="default" icon="settings" onClick={() => navigate('settings')}>
            去设置
          </Button>
        </div>
      ) : (
        <div className="agent-suggests">
          <span className="agent-suggests-label">试试：</span>
          {suggestions.map((s) => (
            <button
              key={s.text}
              type="button"
              className="agent-suggest"
              disabled={locked}
              onClick={() => run(s.text)}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {error ? (
        <div className="warn-strip is-danger agent-error">
          <Icon name="alert" size={15} />
          <span>{error}</span>
        </div>
      ) : null}

      {result ? (
        <div className="agent-result" ref={resultRef}>
          <div className="agent-trace-head">
            <div className="agent-trace-title">
              <Icon name="terminal" size={13} /> 执行轨迹
              <span className="agent-trace-input">「{truncate(result.input, 36)}」</span>
            </div>
            <div className="agent-trace-meta">
              {result.status === 'awaiting_confirm' ? <Badge tone="warn" icon="lock">等你确认</Badge> : null}
              {result.status === 'done' ? <Badge tone="success" icon="check">已收尾</Badge> : null}
              {result.status === 'error' ? <Badge tone="danger" icon="alert">出错停下</Badge> : null}
              {result.status === 'cancelled' ? <Badge tone="neutral">已取消</Badge> : null}
              <span>
                {result.steps.length} 步 · {(result.latencyMs / 1000).toFixed(1)} 秒 · {result.model}
              </span>
            </div>
          </div>

          <ol className="agent-steps">
            {result.steps.map((st, i) => (
              <li key={st.id} className={cx('agent-step', `is-${st.status}`, st.read && 'is-read')}>
                <span className="agent-step-dot">
                  <Icon name={st.read ? TOOL_ICON[st.tool] || 'search' : st.status === 'pending' ? 'lock' : TOOL_ICON[st.tool] || 'edit'} size={13} />
                </span>
                <div className="agent-step-main">
                  <div className="agent-step-line">
                    <span className="agent-step-n">{i + 1}</span>
                    <span className="agent-step-title">{st.title}</span>
                    {st.status === 'pending' ? <Badge tone="warn" icon="lock">等你确认</Badge> : null}
                    {st.status === 'denied' ? <Badge tone="neutral">已取消</Badge> : null}
                    {st.status === 'error' ? <Badge tone="danger" icon="alert">没成功</Badge> : null}
                    {st.status === 'ok' ? (
                      <Badge tone={st.read ? 'neutral' : 'success'} icon={st.read ? 'eye' : 'check'}>
                        {st.read ? '只读 · 自动执行' : '你已确认 · 已写入'}
                      </Badge>
                    ) : null}
                  </div>
                  {st.argsText ? <div className="agent-step-args">{st.argsText}</div> : null}
                  <div className="agent-step-result">{st.result}</div>
                </div>
              </li>
            ))}
          </ol>

          {result.pending ? (
            <div className={cx('agent-confirm', result.pending.danger && 'is-danger')}>
              <div className="agent-confirm-head">
                <span className="agent-confirm-ic">
                  <Icon name={result.pending.danger ? 'alert' : 'lock'} size={14} />
                </span>
                <div>
                  <div className="agent-confirm-title">需要你确认 · {result.pending.title}</div>
                  <div className="agent-confirm-desc">{result.pending.summary}</div>
                </div>
              </div>
              <div className="agent-changes">
                {result.pending.changes.map((c, i) => (
                  <div className="agent-change" key={i}>
                    <span className="agent-change-label">{c.label}</span>
                    <div className="agent-change-values">
                      {c.before && c.before !== '—' && c.before !== '（新任务）' ? (
                        <>
                          <span className="agent-before">{c.before}</span>
                          <Icon name="arrowRight" size={12} className="agent-change-arrow" />
                        </>
                      ) : null}
                      <span className="agent-after">{c.after}</span>
                    </div>
                  </div>
                ))}
              </div>
              {result.pending.note ? (
                <div className="agent-confirm-note">
                  <Icon name="info" size={12} /> {result.pending.note}
                </div>
              ) : null}
              <div className="agent-confirm-actions">
                <Button
                  variant={result.pending.danger ? 'danger' : 'primary'}
                  icon="check"
                  loading={deciding}
                  onClick={() => decide(true)}
                  className="agent-confirm-ok"
                >
                  {result.pending.danger ? '确认删除' : '确认执行'}
                </Button>
                <Button variant="quiet" disabled={deciding} onClick={() => decide(false)} className="agent-confirm-deny">
                  不执行
                </Button>
                <span className="agent-confirm-hint">点确认之前不会改任何数据</span>
              </div>
            </div>
          ) : null}

          {result.answer ? (
            <div className="agent-answer">
              <span className="agent-answer-ic">
                <Icon name="sparkles" size={14} />
              </span>
              <div className="agent-answer-text">{result.answer}</div>
            </div>
          ) : null}

          {result.error ? (
            <div className="warn-strip is-danger agent-error">
              <Icon name="alert" size={15} />
              <span>{result.error}</span>
            </div>
          ) : null}

          <div className="agent-meta">
            <Badge tone="violet" icon="sparkles">模型决定步骤 · 代码守住边界</Badge>
            <span>
              {result.steps.filter((s) => s.status === 'ok' && !s.read).length} 次写入 · {result.steps.length} 步工具调用 ·{' '}
              {(result.latencyMs / 1000).toFixed(1)} 秒
            </span>
            {result.runId ? <span className="agent-runid">运行记录 {result.runId.slice(0, 8)}</span> : null}
            <button type="button" className="tonight-link" onClick={() => navigate('admin')}>
              去后台看审计
            </button>
          </div>
        </div>
      ) : null}
    </Card>
  )
}