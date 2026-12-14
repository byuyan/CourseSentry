import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, EmptyState, SectionHead, cx, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate, fmtShort, copyText, relativeDue } from '../lib/format'

export default function Weekly(): React.ReactElement {
  const { stats, tasks, conflicts, navigate, reload, toast } = useApp()
  const [summary, setSummary] = useState('')
  const [summaryMode, setSummaryMode] = useState<'live' | 'demo' | ''>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const generate = async (silent = false): Promise<void> => {
    if (!stats) return
    setLoading(true)
    setError(null)
    try {
      const res = await window.api.ai.weekSummary(stats)
      setSummary(res.text)
      setSummaryMode(res.mode)
      if (!silent) toast('周报已生成')
    } catch (e: any) {
      setError(e.message || '生成失败')
      if (!silent) toast(e.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (stats && !summary) generate(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats])

  const titleOf = (id: string): string => tasks.find((t) => t.id === id)?.title || '未知任务'
  const maxBar = Math.max(1, ...(stats?.days || []).map((d) => Math.max(d.created, d.done)))

  const top3 = useMemo(() => {
    const now = Date.now()
    const score = (t: any): number => {
      const due = t.due_at ? new Date(t.due_at).getTime() : 0
      let n = (t.priority || 1) * 100
      if (t.conflict_ids?.length) n += 60
      if (/考试|答辩|闭卷|提交/.test(`${t.kind}${t.title}`)) n += 30
      if (due && due < now) return 1_000_000 + (now - due) / 3_600_000
      if (due) return n + 1_000_000 / (1 + Math.max(0, due - now) / 3_600_000)
      return n
    }
    return tasks
      .filter((t) => t.status !== 'done')
      .sort((a, b) => score(b) - score(a))
      .slice(0, 3)
  }, [tasks])

  const markdown = useMemo(() => {
    if (!stats) return ''
    const lines: string[] = []
    const today = new Date()
    lines.push(`# 本周课程任务周报（${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}）`)
    lines.push('')
    lines.push(`- 本周新增 ${stats.createdThisWeek} 项，完成 ${stats.doneThisWeek} 项，待办 ${stats.open} 项`)
    lines.push(`- 已逾期 ${stats.overdue} 项，48 小时内到期 ${stats.soon} 项`)
    lines.push(`- 时间冲突 ${stats.conflictCount} 组`)
    if (conflicts.length) {
      lines.push('')
      lines.push('## 冲突')
      for (const c of conflicts) lines.push(`- 「${titleOf(c.a)}」与「${titleOf(c.b)}」${c.label}`)
    }
    if (stats.upcoming.length) {
      lines.push('')
      lines.push('## 接下来 48 小时')
      for (const t of stats.upcoming) lines.push(`- ${fmtDate(t.due_at, true)}｜${t.course}｜${t.title}`)
    }
    if (top3.length) {
      lines.push('')
      lines.push('## 先做这三件')
      top3.forEach((t, i) => lines.push(`${i + 1}. ${t.title}｜${t.course || '未标课程'}｜${relativeDue(t.due_at).text}`))
    }
    if (summary) {
      lines.push('')
      lines.push('## 复盘')
      lines.push(summary)
    }
    return lines.join('\n')
  }, [stats, conflicts, summary, tasks])

  if (!stats) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1 className="page-title">周报与复盘</h1>
            <div className="page-desc">正在统计本周数据…</div>
          </div>
        </div>
        <Card>
          <div className="empty">
            <div className="empty-title">读取中</div>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">周报与复盘</h1>
          <div className="page-desc">先看这周欠了什么，再决定今天做哪三件。</div>
        </div>
        <div className="page-actions">
          <Button
            variant="default"
            icon="copy"
            onClick={async () => {
              try {
                await copyText(markdown)
                toast('周报已复制为 Markdown')
              } catch {
                toast('复制失败，可以手动选择文字', 'error')
              }
            }}
          >
            复制周报
          </Button>
          <Button variant="primary" icon="sparkles" loading={loading} onClick={() => generate(false)}>
            重新生成
          </Button>
        </div>
      </div>

      <div className="week-grid stagger">
        <Card className="stat is-accent" style={{ ['--i' as any]: 0 }}>
          <div className="stat-label">
            <Icon name="plus" size={14} /> 本周新增
          </div>
          <div className="stat-value">{stats.createdThisWeek}</div>
          <div className="stat-sub">来自 {stats.createdThisWeek > 0 ? '导入与手动添加' : '暂无新任务'}</div>
        </Card>
        <Card className="stat" style={{ ['--i' as any]: 1 }}>
          <div className="stat-label">
            <Icon name="check" size={14} /> 本周完成
          </div>
          <div className="stat-value">{stats.doneThisWeek}</div>
          <div className="stat-sub">按打勾时间统计</div>
        </Card>
        <Card className={cx('stat', stats.overdue > 0 && 'is-danger')} style={{ ['--i' as any]: 2 }}>
          <div className="stat-label">
            <Icon name="alert" size={14} /> 逾期未处理
          </div>
          <div className="stat-value">{stats.overdue}</div>
          <div className="stat-sub">越早处理，损失越小</div>
        </Card>
        <Card className={cx('stat', stats.conflictCount > 0 && 'is-warn')} style={{ ['--i' as any]: 3 }}>
          <div className="stat-label">
            <Icon name="clock" size={14} /> 时间冲突
          </div>
          <div className="stat-value">{stats.conflictCount}</div>
          <div className="stat-sub">2 小时内撞车的任务对</div>
        </Card>
      </div>

      <Card className="priority-card">
        <SectionHead
          title="这周先做这三件"
          desc="不按心情排，按逾期、优先级、临期和撞车算"
          action={<Button size="sm" variant="ghost" onClick={() => navigate('tasks')}>去任务板</Button>}
        />
        {top3.length === 0 ? (
          <EmptyState icon="check" title="没有待办" desc="任务板已经清空，这周可以喘口气。" />
        ) : (
          <div className="priority-list">
            {top3.map((t, i) => {
              const rel = relativeDue(t.due_at)
              return (
                <button key={t.id} className="priority-item" onClick={() => navigate('tasks')}>
                  <span className="priority-num">{i + 1}</span>
                  <span className="priority-main">
                    <span className="priority-title">{t.title}</span>
                    <span className="priority-meta">
                      {t.course || '未标课程'}
                      {t.conflict_ids?.length ? ' · 有撞车' : ''}
                    </span>
                  </span>
                  <span className={cx('due', `due-${rel.tone}`)}>{rel.text}</span>
                  <Icon name="chevronRight" size={13} />
                </button>
              )
            })}
          </div>
        )}
      </Card>

      <div className="dash-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Card className="summary-card">
            <SectionHead
              title="本周 AI 复盘"
              desc={summaryMode === 'demo' ? '没连上模型，先用本地模板' : summaryMode === 'live' ? '模型按统计写：进展、风险、下周动作' : '点“重新生成”，让模型写三句话'}
              action={
                <Badge tone={summaryMode === 'live' ? 'success' : 'warn'} icon="sparkles">
                  {summaryMode === 'live' ? 'AI' : summaryMode === 'demo' ? '本地' : '未生成'}
                </Badge>
              }
            />
            {error ? (
              <div className="warn-strip is-danger">
                <Icon name="alert" size={15} />
                <span>{error}</span>
              </div>
            ) : null}
            <div className="summary-text">{loading ? '正在整理这一周…' : summary || '还没有复盘，点右上角“重新生成”。'}</div>
            <div className="summary-meta">
              <Icon name="database" size={13} />
              共 {stats.total} 条任务
            </div>
          </Card>

          <Card className="panel">
            <div className="panel-head">
              <div className="panel-title">
                <Icon name="clock" size={15} /> 本周节奏
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>新增 / 完成</span>
            </div>
            <div className="week-bars" style={{ height: 128 }}>
              {stats.days.map((d) => (
                <div key={d.date} className="bar-col">
                  <div className="bar-pair" style={{ height: 92 }}>
                    <div className="bar" style={{ height: `${Math.max(4, (d.created / maxBar) * 92)}px` }} />
                    <div className="bar bar-done" style={{ height: `${Math.max(4, (d.done / maxBar) * 92)}px` }} />
                  </div>
                  <span className="bar-label">{d.label}</span>
                </div>
              ))}
            </div>
            <div className="bar-legend">
              <span>
                <i className="legend-dot" style={{ background: 'var(--accent)' }} />
                新增
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#9fd8c4' }} />
                完成
              </span>
            </div>
          </Card>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Card className="panel">
            <div className="panel-head">
              <div className="panel-title">
                <Icon name="alert" size={15} /> 冲突清单
              </div>
              <Button size="sm" variant="ghost" onClick={() => navigate('tasks', { filter: 'conflict' })}>
                去处理
              </Button>
            </div>
            {conflicts.length === 0 ? (
              <EmptyState icon="check" title="没有时间冲突" desc="最近两天没有挤在一起的任务，节奏不错。" />
            ) : (
              conflicts.map((c, i) => {
                const a = tasks.find((t) => t.id === c.a)
                return (
                  <div key={i} className="conflict-item">
                    <Icon name="clock" size={15} className="muted-icon" />
                    <div className="conflict-pair">
                      <div className="cp-line">
                        <b>{a?.title || titleOf(c.a)}</b>
                      </div>
                      <div className="cp-line">
                        <span className="cp-and">与</span> <b>{titleOf(c.b)}</b>
                      </div>
                      <div className="cp-meta">
                        {a?.due_at ? `${fmtShort(a.due_at)} 开始` : '时间重叠'}
                      </div>
                    </div>
                    <div style={{ marginLeft: 'auto' }}>
                      <Badge tone="danger">相隔 {c.minutes} 分钟</Badge>
                    </div>
                  </div>
                )
              })
            )}
          </Card>

          <Card className="panel">
            <div className="panel-head">
              <div className="panel-title">
                <Icon name="bell" size={15} /> 接下来 48 小时
              </div>
            </div>
            {stats.upcoming.length === 0 ? (
              <EmptyState icon="check" title="这两天比较空" desc="没有临近截止的任务，可以提前做后面的事。" />
            ) : (
              stats.upcoming.map((t) => {
                const rel = relativeDue(t.due_at)
                return (
                  <div key={t.id} className="task-mini">
                    <Icon name="clock" size={15} className={cx(`due-${rel.tone}`)} />
                    <div className="mini-main">
                      <div className="mini-title">{t.title}</div>
                      <div className="mini-meta">
                        <span>{t.course || '未标课程'}</span>
                        <span className={cx('due', `due-${rel.tone}`)}>{rel.text}</span>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </Card>

          <Card className="panel" style={{ padding: 14 }}>
            <div className="panel-title" style={{ marginBottom: 6 }}>
              <Icon name="info" size={14} /> 统计口径
            </div>
            <div style={{ fontSize: 11.8, color: 'var(--ink-3)', lineHeight: 1.9 }}>
              "本周"按最近 7 天算；逾期只统计未打勾且已过截止时间的任务；冲突指两个未完成任务的截止时间相差不超过 120 分钟。
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
