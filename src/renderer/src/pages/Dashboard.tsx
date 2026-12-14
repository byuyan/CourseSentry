import React, { useEffect, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, CountUp, EmptyState, SkeletonRows, cx, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate, greeting, relativeDue, todayLabel } from '../lib/format'
import type { TaskRow } from '../types'

function useTicker(active: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

function Countdown({ dueAt, now }: { dueAt: string; now: number }): React.ReactElement {
  const diff = Math.max(0, new Date(dueAt.replace('T', ' ')).getTime() - now)
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  const mins = Math.floor((diff % 3600000) / 60000)
  const secs = Math.floor((diff % 60000) / 1000)
  const urgent = diff < 24 * 3600 * 1000

  return (
    <div className="hero-countdown">
      {days > 0 ? (
        <>
          <span className={cx('hero-num', urgent && 'is-urgent')}>{days}</span>
          <span className="hero-unit">天</span>
        </>
      ) : null}
      <span className={cx('hero-num', urgent && 'is-urgent')}>{String(days > 0 ? hours : hours).padStart(2, '0')}</span>
      <span className="hero-unit">小时</span>
      <span className="hero-num">{String(mins).padStart(2, '0')}</span>
      <span className="hero-unit">分</span>
      <span className="hero-num">{String(secs).padStart(2, '0')}</span>
      <span className="hero-unit">秒</span>
    </div>
  )
}

export default function Dashboard(): React.ReactElement {
  const { tasks, stats, notices, navigate, reload, toast, userName } = useApp()

  const openTasks = tasks
    .filter((t) => t.status !== 'done' && !!t.due_at)
    .sort((a, b) => (a.due_at || '').localeCompare(b.due_at || ''))
  const next: TaskRow | undefined = openTasks[0]
  const now = useTicker(!!next)
  const listed = openTasks.slice(0, 6)
  const maxBar = Math.max(1, ...(stats?.days || []).map((d) => Math.max(d.created, d.done)))
  const isEmpty = tasks.length === 0 && notices.length === 0

  const toggle = async (id: string): Promise<void> => {
    try {
      await window.api.tasks.toggle(id)
      await reload()
    } catch (e: any) {
      toast(e.message, 'error')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{greeting()}，{userName}</h1>
          <div className="page-desc">{todayLabel()} · 今天先做哪几件，心里有数。</div>
        </div>
        <div className="page-actions">
          <Button variant="default" icon="tasks" onClick={() => navigate('tasks')}>
            任务板
          </Button>
          <Button variant="primary" icon="import" onClick={() => navigate('import')}>
            导入通知
          </Button>
        </div>
      </div>

      {isEmpty ? (
        <Card className="onboard stagger" style={{ marginBottom: 14 }}>
          <div className="onboard-art">
            <Icon name="shield" size={54} strokeWidth={1.2} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="onboard-title">还没有任何通知，先导入一条试试</div>
            <div className="onboard-desc">
              群里的截图、PDF 或一段文字，扔进来就能变成任务。
            </div>
            <div className="onboard-steps">
              <div className="onboard-step">
                <span className="step-num">1</span>
                <span className="step-text">导入课程通知截图或文本</span>
              </div>
              <div className="onboard-step">
                <span className="step-num">2</span>
                <span className="step-text">AI 抽取任务，你逐条确认</span>
              </div>
              <div className="onboard-step">
                <span className="step-num">3</span>
                <span className="step-text">入库后自动提醒、查冲突</span>
              </div>
            </div>
            <div className="inline" style={{ gap: 8 }}>
              <Button variant="primary" icon="import" onClick={() => navigate('import')}>
                导入第一条通知
              </Button>
              <Button
                variant="quiet"
                icon="layer"
                onClick={async () => {
                  try {
                    await window.api.data.seed()
                    await reload()
                    toast('已载入 5 条内置示例通知')
                  } catch (e: any) {
                    toast(e.message, 'error')
                  }
                }}
              >
                载入内置示例
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="hero">
          <div className="hero-main">
            <div className="hero-eyebrow">
              <Icon name="shield" size={12} /> SENTRY · 下一个截止
            </div>
            {next ? (
              <>
                <Countdown dueAt={next.due_at!} now={now} />
                <div className="hero-task">{next.title}</div>
                <div className="hero-meta">
                  {next.course ? <span>{next.course}</span> : null}
                  <span>·</span>
                  <span>{fmtDate(next.due_at, true)}</span>
                  {next.location ? (
                    <>
                      <span>·</span>
                      <span>{next.location}</span>
                    </>
                  ) : null}
                  {next.conflict_label ? <Badge tone="danger">时间冲突</Badge> : null}
                </div>
                {next.ai_next_action ? (
                  <div className="hero-next">
                    <Icon name="sparkles" size={12} /> 现在先做：{next.ai_next_action}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="hero-countdown">
                  <span className="hero-num" style={{ color: 'var(--success)' }}>
                    0
                  </span>
                  <span className="hero-unit">项待办</span>
                </div>
                <div className="hero-task">所有任务都清空了</div>
                <div className="hero-meta">下一次有新通知时，哨兵会在这里提醒你。</div>
              </>
            )}
            <div className="hero-actions">
              {next ? (
                <Button variant="primary" icon="arrowRight" onClick={() => navigate('tasks')}>
                  去处理
                </Button>
              ) : null}
              <Button variant="quiet" icon="import" onClick={() => navigate('import')}>
                导入新通知
              </Button>
            </div>
          </div>
          <div className="hero-side" aria-hidden="true">
            <div className="sentry">
              <div className="sentry-ring" />
              <div className="sentry-ring" />
              <div className="sentry-ring" />
              <div className="sentry-sweep" />
              <div className="sentry-core">
                <Icon name="shield" size={24} strokeWidth={1.8} />
              </div>
            </div>
            <div className="sentry-caption">
              <b>哨兵监控中</b>
              <span>LOCAL · 60S</span>
            </div>
          </div>
        </Card>
      )}

      <div className="stat-grid stagger">
        <Card className={cx('stat', (stats?.today || 0) > 0 && 'is-warn')} style={{ ['--i' as any]: 0 }}>
          <div className="stat-label">
            <Icon name="clock" size={14} /> 今天截止
          </div>
          <div className="stat-value">
            <CountUp value={stats?.today ?? 0} />
          </div>
          <div className="stat-sub">今天要交</div>
        </Card>
        <Card className={cx('stat', (stats?.soon || 0) > 0 && 'is-accent')} style={{ ['--i' as any]: 1 }}>
          <div className="stat-label">
            <Icon name="bell" size={14} /> 48 小时内
          </div>
          <div className="stat-value">
            <CountUp value={stats?.soon ?? 0} />
          </div>
          <div className="stat-sub">两天内要交</div>
        </Card>
        <Card className={cx('stat', (stats?.overdue || 0) > 0 && 'is-danger')} style={{ ['--i' as any]: 2 }}>
          <div className="stat-label">
            <Icon name="alert" size={14} /> 已逾期
          </div>
          <div className="stat-value">
            <CountUp value={stats?.overdue ?? 0} />
          </div>
          <div className="stat-sub">已经拖过了</div>
        </Card>
        <Card className="stat" style={{ ['--i' as any]: 3 }}>
          <div className="stat-label">
            <Icon name="check" size={14} /> 本周完成
          </div>
          <div className="stat-value">
            <CountUp value={stats?.doneThisWeek ?? 0} />
          </div>
          <div className="stat-sub">还有 {stats?.open ?? 0} 项待办</div>
        </Card>
      </div>

      {(stats?.conflictCount || 0) > 0 ? (
        <div className="warn-strip is-danger" style={{ marginBottom: 14, alignItems: 'center' }}>
          <Icon name="alert" size={15} />
          <span style={{ flex: 1 }}>
            <b>{stats?.conflictCount}</b> 组任务撞车了，先挑一个做。
          </span>
          <Button size="sm" variant="ghost" onClick={() => navigate('tasks', { filter: 'conflict' })}>
            查看冲突
          </Button>
        </div>
      ) : null}

      <div className="dash-grid">
        <Card className="panel">
          <div className="panel-head">
            <div className="panel-title">
              <Icon name="clock" size={15} /> 接下来要交的
            </div>
            <Button size="sm" variant="ghost" onClick={() => navigate('tasks')}>
              全部任务
            </Button>
          </div>
          {listed.length === 0 ? (
            <EmptyState icon="check" title="暂时没有待办" desc="所有任务都完成了，或者还没有导入通知。" />
          ) : (
            listed.map((t) => {
              const rel = relativeDue(t.due_at)
              return (
                <div
                  key={t.id}
                  className={cx('task-mini', t.status === 'done' && 'is-done')}
                  onClick={() => navigate('tasks')}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') navigate('tasks')
                  }}
                >
                  <button
                    className="mini-check"
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(t.id)
                    }}
                    aria-label="标记完成"
                  >
                    <Icon name="check" size={11} strokeWidth={2.6} />
                  </button>
                  <div className="mini-main">
                    <div className="mini-title">{t.title}</div>
                    <div className="mini-meta">
                      {t.course ? <span>{t.course}</span> : null}
                      <span className={cx('due', `due-${rel.tone}`)}>
                        {fmtDate(t.due_at, false)} · {rel.text}
                      </span>
                      {t.conflict_label ? (
                        <span className="task-flag">
                          <Icon name="alert" size={10} /> 冲突
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <Icon name="chevronRight" size={14} className="muted-icon" />
                </div>
              )
            })
          )}
        </Card>

        <Card className="panel">
          <div className="panel-head">
            <div className="panel-title">
              <Icon name="weekly" size={15} /> 本周节奏
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>新增 / 完成</span>
          </div>
          {!stats ? (
            <SkeletonRows rows={2} />
          ) : stats.createdThisWeek === 0 && stats.doneThisWeek === 0 ? (
            <EmptyState icon="weekly" title="本周还没有记录" desc="导入第一条通知后，这里会显示每天新增和完成的数量。" />
          ) : (
            <>
              <div className="week-bars">
                {stats.days.map((d) => (
                  <div key={d.date} className="bar-col">
                    <div className="bar-pair">
                      <div
                        className="bar"
                        style={{ height: `${Math.max(4, (d.created / maxBar) * 78)}px` }}
                        title={`新增 ${d.created}`}
                      />
                      <div
                        className="bar bar-done"
                        style={{ height: `${Math.max(4, (d.done / maxBar) * 78)}px` }}
                        title={`完成 ${d.done}`}
                      />
                    </div>
                    <span className="bar-label">{d.label}</span>
                  </div>
                ))}
              </div>
              <div className="bar-legend">
                <span>
                  <i className="legend-dot" style={{ background: 'var(--accent)' }} />
                  新增 {stats.createdThisWeek}
                </span>
                <span>
                  <i className="legend-dot" style={{ background: '#9fd8c4' }} />
                  完成 {stats.doneThisWeek}
                </span>
              </div>
            </>
          )}
        </Card>
      </div>

      <div style={{ marginTop: 14 }}>
        <Card className="panel">
          <div className="panel-head">
            <div className="panel-title">
              <Icon name="layer" size={15} /> 最近导入的通知
            </div>
            <Button size="sm" variant="ghost" onClick={() => navigate('import')}>
              继续导入
            </Button>
          </div>
          {notices.length === 0 ? (
            <EmptyState
              icon="file"
              title="还没有导入记录"
              desc="每一条通知都会留档，随时能回到原文核对。"
              action={
                <Button variant="primary" size="sm" icon="import" onClick={() => navigate('import')}>
                  导入通知
                </Button>
              }
            />
          ) : (
            notices.slice(0, 5).map((n) => (
              <div key={n.id} className="notice-row" onClick={() => navigate('review', { noticeId: n.id })}>
                <div className="notice-icon">
                  <Icon
                    name={n.source_kind === 'image' ? 'image' : n.source_kind === 'manual' ? 'edit' : 'file'}
                    size={15}
                  />
                </div>
                <div className="notice-main">
                  <div className="notice-title">{n.title || n.raw_text.slice(0, 28)}</div>
                  <div className="notice-meta">
                    {n.course || '未标课程'} · {n.created_at.slice(5, 10).replace('-', '/')} 导入 · 生成{' '}
                    {n.task_count || 0} 个任务
                  </div>
                </div>
                {n.status === 'pending' ? (
                  <Badge tone="warn">待确认</Badge>
                ) : n.status === 'merged' ? (
                  <Badge tone="neutral">已合并</Badge>
                ) : (
                  <Badge tone="success">已入库</Badge>
                )}
              </div>
            ))
          )}
        </Card>
      </div>
    </div>
  )
}

