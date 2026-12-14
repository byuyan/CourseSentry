import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, EmptyState, Field, Ring, SkeletonRows, cx, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate } from '../lib/format'
import type { ItemRow } from '../types'

const KINDS = ['作业', '考试', '实验', '活动', '其他']

function escapeReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseSteps(raw: string): string[] {
  try {
    const v = JSON.parse(raw || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim().length >= 4) : []
  } catch {
    return []
  }
}

function Highlighted({ text, evidences }: { text: string; evidences: string[] }): React.ReactElement {
  const parts = useMemo(() => {
    const valid = evidences.filter((e) => e && e.trim().length >= 4).sort((a, b) => b.length - a.length)
    if (!valid.length) return [{ text, hit: false }]
    const re = new RegExp(`(${valid.map((e) => escapeReg(e.trim())).join('|')})`, 'g')
    return text.split(re).filter(Boolean).map((seg) => ({ text: seg, hit: valid.some((v) => v.trim() === seg) }))
  }, [text, evidences])

  return (
    <div className="source-text">
      {parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </div>
  )
}

export default function Review({
  noticeId,
  relation
}: {
  noticeId?: string
  relation?: any
}): React.ReactElement {
  const { navigate, reload, toast } = useApp()
  const [detail, setDetail] = useState<any>(null)
  const [items, setItems] = useState<ItemRow[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [mode, setMode] = useState<'new' | 'update' | 'duplicate'>(
    relation?.updateOf ? 'update' : relation?.duplicateOf ? 'duplicate' : 'new'
  )
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!noticeId) {
      setLoadError('没有指定通知')
      return
    }
    window.api.notice
      .get(noticeId)
      .then((d: any) => {
        if (!d) {
          setLoadError('这条通知不存在，可能已经被清理')
          return
        }
        setDetail(d)
        setItems(d.items || [])
        setSelected((d.items || []).filter((i: ItemRow) => i.status === 'pending').map((i: ItemRow) => i.id))
      })
      .catch((e: any) => setLoadError(e.message))
  }, [noticeId])

  const evidences = items.map((i) => i.evidence).filter(Boolean)
  const pending = detail?.notice?.status === 'pending'
  const targetTask = relation?.updateOf
  const allSelected = items.length > 0 && selected.length === items.length

  const patchItem = (id: string, patch: Partial<ItemRow>): void => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  }

  const reparse = async (item: ItemRow): Promise<void> => {
    try {
      const parsed: any = await window.api.time.parse(item.due_text, detail?.notice?.posted_at)
      patchItem(item.id, { due_at: parsed.iso, precision: parsed.precision } as any)
      if (!parsed.iso) toast('这句话里没能算出明确时间，确认时会保持"待定"', 'info')
    } catch (e: any) {
      toast(e.message, 'error')
    }
  }

  const confirm = async (): Promise<void> => {
    if (!selected.length && mode !== 'duplicate') {
      toast('至少勾选一条要生成的任务', 'error')
      return
    }
    setSaving(true)
    try {
      for (const item of items) {
        await window.api.notice.updateItem(item.id, {
          title: item.title,
          course: item.course,
          kind: item.kind,
          due_text: item.due_text,
          due_at: item.due_at,
          precision: item.precision,
          location: item.location
        })
      }
      const res = await window.api.notice.confirm({
        noticeId,
        itemIds: selected,
        mode,
        targetTaskId: targetTask?.id
      })
      await reload()
      if (mode === 'duplicate') toast('已标记为重复，没有新增任务')
      else if (mode === 'update') toast('已按新时间更新原任务，旧时间留在版本记录里')
      else toast(`已生成 ${res.created} 个任务`)
      navigate('tasks')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const ignore = async (): Promise<void> => {
    try {
      await window.api.notice.ignore(noticeId)
      await reload()
      toast('这条通知已忽略，原文仍保留在记录里', 'info')
      navigate('dashboard')
    } catch (e: any) {
      toast(e.message, 'error')
    }
  }

  if (loadError) {
    return (
      <div className="page">
        <Card style={{ marginTop: 40 }}>
          <EmptyState
            icon="alert"
            title={loadError}
            desc="回到任务板继续，或者重新导入一条通知。"
            action={
              <Button variant="primary" onClick={() => navigate('dashboard')}>
                回到总览
              </Button>
            }
          />
        </Card>
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1 className="page-title">识别确认</h1>
            <div className="page-desc">正在读取原文和识别结果…</div>
          </div>
        </div>
        <Card>
          <SkeletonRows rows={4} />
        </Card>
      </div>
    )
  }

  const run = detail.runs?.[0]
  const versions = detail.versions || []

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="inline" style={{ gap: 6, marginBottom: 4 }}>
            <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => navigate('import')}>
              <span style={{ marginLeft: -4 }}>导入通知</span>
            </Button>
            <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>/</span>
            <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>识别确认</span>
          </div>
          <h1 className="page-title">{detail.notice.course || '未命名通知'}</h1>
          <div className="page-desc">
            {items.length} 条候选任务 · 原文 {detail.notice.raw_text.length} 字 ·{' '}
            {run ? `${run.model} · ${(run.latency_ms / 1000).toFixed(1)}s` : '已归档'}
          </div>
        </div>
        <div className="page-actions">
          {detail.notice.status === 'pending' ? (
            <Badge tone="warn">待你确认</Badge>
          ) : detail.notice.status === 'merged' ? (
            <Badge tone="neutral">已合并</Badge>
          ) : (
            <Badge tone="success">已入库</Badge>
          )}
          <Badge tone="neutral" icon={detail.source?.kind === 'image' ? 'image' : 'file'}>
            {detail.source?.file_name || '粘贴文本'}
          </Badge>
        </div>
      </div>

      {relation?.updateOf ? (
        <div className="relation-box" style={{ marginBottom: 12 }}>
          <Icon name="refresh" size={16} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12.8, fontWeight: 600, color: '#6d4a0a' }}>
              这条通知看起来是「{relation.updateOf.title}」的改期
            </div>
            <div style={{ fontSize: 12, color: '#7a5a1e', marginTop: 2 }}>
              原时间 {fmtDate(relation.updateOf.oldDue, true)} → 新时间 {fmtDate(relation.updateOf.newDue, true)} ·
              文本相似度 {relation.updateOf.similarity}
            </div>
            <div className="relation-options">
              <button
                className={cx('relation-option', mode === 'update' && 'is-active')}
                onClick={() => setMode('update')}
              >
                按改期处理，更新原任务
              </button>
              <button className={cx('relation-option', mode === 'new' && 'is-active')} onClick={() => setMode('new')}>
                当作新任务
              </button>
              <button
                className={cx('relation-option', mode === 'duplicate' && 'is-active')}
                onClick={() => setMode('duplicate')}
              >
                重复，跳过
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {relation?.duplicateOf ? (
        <div className="relation-box" style={{ marginBottom: 12 }}>
          <Icon name="copy" size={16} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12.8, fontWeight: 600, color: '#6d4a0a' }}>
              疑似重复通知：「{relation.duplicateOf.title}」
            </div>
            <div style={{ fontSize: 12, color: '#7a5a1e', marginTop: 2 }}>
              原文相似度 {relation.duplicateOf.similarity}，你自己拍板。
            </div>
            <div className="relation-options">
              <button className={cx('relation-option', mode === 'new' && 'is-active')} onClick={() => setMode('new')}>
                仍然生成任务
              </button>
              <button
                className={cx('relation-option', mode === 'duplicate' && 'is-active')}
                onClick={() => setMode('duplicate')}
              >
                重复，不建了
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="review-layout">
        <Card className="source-panel">
          <div className="source-head">
            <div className="panel-title">
              <Icon name="file" size={14} /> 原文
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
              {detail.notice.posted_at ? `发布 ${detail.notice.posted_at.replace('T', ' ')}` : ''}
            </span>
          </div>
          <Highlighted text={detail.notice.raw_text} evidences={evidences} />

          {versions.length > 1 ? (
            <div style={{ borderTop: '1px solid var(--line)', padding: '10px 14px 12px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
                版本记录 · {versions.length} 版
              </div>
              {versions.map((v: any) => (
                <div key={v.id} style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.8 }}>
                  v{v.version_no} · {v.summary} · {v.created_at.replace('T', ' ')}
                </div>
              ))}
            </div>
          ) : null}

          <div className="source-foot">
            <Icon name="shield" size={12} /> 原文不会改，改的是右边任务字段
          </div>
        </Card>

        <div className="review-right">
          {items.length === 0 ? (
            <Card>
              <EmptyState
                icon="search"
                title="这条通知里没有找到可执行的任务"
                desc="可能是纯提醒、闲聊或者图片太糊。你可以回到原文核对，也可以手动添加一条任务。"
                action={
                  <div className="inline">
                    <Button variant="default" onClick={() => navigate('tasks')}>
                      去任务板手动添加
                    </Button>
                    <Button variant="ghost" onClick={ignore}>
                      忽略这条
                    </Button>
                  </div>
                }
              />
            </Card>
          ) : (
            items.map((item, idx) => {
              const factors: string[] = (() => {
                try {
                  return JSON.parse(item.confidence_factors || '[]')
                } catch {
                  return []
                }
              })()
              const checked = selected.includes(item.id)
              const steps = parseSteps(item.ai_steps)
              return (
                <Card key={item.id} className="item-card" style={{ ['--i' as any]: idx }}>
                  <div className="item-head">
                    <button
                      className={cx('task-check', checked && 'is-done')}
                      onClick={() =>
                        setSelected((prev) => (checked ? prev.filter((x) => x !== item.id) : [...prev, item.id]))
                      }
                      aria-label="选择这条任务"
                    >
                      <Icon name="check" size={11} strokeWidth={2.6} />
                    </button>
                    <span className="item-index">{idx + 1}</span>
                    <input
                      className="bare-input is-title"
                      value={item.title}
                      onChange={(e) => patchItem(item.id, { title: e.target.value })}
                    />
                    <Ring value={item.confidence} />
                  </div>

                  <div className="item-grid">
                    <Field label="课程">
                      <input
                        className="input"
                        value={item.course}
                        placeholder="如：数字经济概论"
                        onChange={(e) => patchItem(item.id, { course: e.target.value })}
                      />
                    </Field>
                    <Field label="类型">
                      <select
                        className="select"
                        value={item.kind}
                        onChange={(e) => patchItem(item.id, { kind: e.target.value })}
                      >
                        {KINDS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="原文时间短语">
                      <input
                        className="input"
                        value={item.due_text}
                        placeholder="例如：本周五 23:59"
                        onChange={(e) => patchItem(item.id, { due_text: e.target.value })}
                        onBlur={() => reparse(item)}
                      />
                    </Field>
                    <Field label="地点">
                      <input
                        className="input"
                        value={item.location}
                        placeholder="如：教四 301"
                        onChange={(e) => patchItem(item.id, { location: e.target.value })}
                      />
                    </Field>
                  </div>

                  <div className={cx('due-resolved', item.due_at ? 'is-ok' : 'is-bad')}>
                    <Icon name={item.due_at ? 'clock' : 'alert'} size={13} />
                    {item.due_at ? (
                      <>本地解析为 {fmtDate(item.due_at, true)}</>
                    ) : (
                      <>这句话解析不出确定时间，确认后任务会显示"待定"</>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => reparse(item)} style={{ marginLeft: 'auto' }}>
                      重新解析
                    </Button>
                  </div>

                  {item.evidence ? <div className="evidence">依据：{item.evidence}</div> : null}

                  {steps.length ? (
                    <div className="ai-plan">
                      <div className="ai-plan-head">
                        <span className="ai-plan-title">
                          <Icon name="sparkles" size={13} /> AI 执行拆解
                        </span>
                        <span className="ai-plan-estimate">
                          约 {item.ai_effort_min || 30} 分钟 · {steps.length} 步
                        </span>
                      </div>
                      <ol className="ai-plan-steps">
                        {steps.map((s, i) => (
                          <li key={i}>
                            <span>{i + 1}</span>
                            {s}
                          </li>
                        ))}
                      </ol>
                      {item.ai_next_action ? (
                        <div className="ai-plan-next">
                          <Icon name="arrowRight" size={12} /> 现在先做：{item.ai_next_action}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="ai-plan is-empty">
                      <Icon name="alert" size={13} /> 模型这次没给出执行拆解，可以退回上一步重新识别。
                    </div>
                  )}

                  {factors.length ? (
                    <details>
                      <summary style={{ fontSize: 11.5, color: 'var(--ink-3)', cursor: 'pointer' }}>
                        置信度 {Math.round(item.confidence * 100)} 是怎么算的
                      </summary>
                      <div className="factor-list" style={{ marginTop: 6 }}>
                        {factors.map((f, i) => (
                          <span key={i} className="factor">
                            {f}
                          </span>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </Card>
              )
            })
          )}

          {items.length > 0 && pending ? (
            <div className="action-bar">
              <button
                className={cx('task-check', allSelected && 'is-done')}
                onClick={() => setSelected(allSelected ? [] : items.map((i) => i.id))}
                aria-label="全选"
              >
                <Icon name="check" size={11} strokeWidth={2.6} />
              </button>
              <span className="action-info">
                已选 <b>{selected.length}</b> / {items.length} 条
              </span>
              <div className="action-spacer" />
              <Button variant="ghost" onClick={ignore}>
                忽略这条通知
              </Button>
              <Button variant="primary" icon="check" loading={saving} onClick={confirm}>
                {mode === 'update' ? '确认改期' : mode === 'duplicate' ? '确认重复' : '确认并生成任务'}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

