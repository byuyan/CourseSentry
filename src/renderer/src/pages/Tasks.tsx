import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../context'
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Field,
  Modal,
  cx,
  useToast
} from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate, relativeDue } from '../lib/format'
import type { TaskRow } from '../types'

type Filter = 'all' | 'todo' | 'soon' | 'done' | 'conflict'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'todo', label: '待办' },
  { key: 'soon', label: '临期' },
  { key: 'conflict', label: '有冲突' },
  { key: 'done', label: '已完成' }
]

function bucketOf(t: TaskRow): 'overdue' | 'soon' | 'later' | 'none' | 'done' {
  if (t.status === 'done') return 'done'
  if (!t.due_at) return 'none'
  const due = new Date(t.due_at).getTime()
  const now = Date.now()
  if (due < now) return 'overdue'
  if (due < now + 48 * 3600 * 1000) return 'soon'
  return 'later'
}

const GROUP_LABEL: Record<string, string> = {
  overdue: '已逾期',
  soon: '今天与明天',
  later: '之后',
  none: '没有截止时间',
  done: '已完成'
}

function parseSteps(raw: string): string[] {
  try {
    const v = JSON.parse(raw || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim().length >= 4) : []
  } catch {
    return []
  }
}

export default function Tasks({ initialFilter }: { initialFilter?: Filter }): React.ReactElement {
  const { tasks, reload, toast, navigate, settings, conflicts } = useApp()
  const [filter, setFilter] = useState<Filter>(initialFilter || 'all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<TaskRow | null>(null)
  const [deleting, setDeleting] = useState<TaskRow | null>(null)
  const [evidence, setEvidence] = useState<any>(null)
  const [evidenceOpen, setEvidenceOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<any>({})
  const [saving, setSaving] = useState(false)
  const [deletedTask, setDeletedTask] = useState<TaskRow | null>(null)
  const [completing, setCompleting] = useState<TaskRow | null>(null)

  useEffect(() => {
    if (initialFilter) setFilter(initialFilter)
  }, [initialFilter])

  useEffect(() => {
    if (!deletedTask) return
    const timer = window.setTimeout(() => setDeletedTask(null), 10_000)
    return () => window.clearTimeout(timer)
  }, [deletedTask])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return tasks.filter((t) => {
      if (q && !`${t.title}${t.course}${t.location}`.toLowerCase().includes(q)) return false
      if (filter === 'todo') return t.status !== 'done'
      if (filter === 'done') return t.status === 'done'
      if (filter === 'soon') {
        if (t.status === 'done' || !t.due_at) return false
        return new Date(t.due_at).getTime() - Date.now() < 48 * 3600 * 1000
      }
      if (filter === 'conflict') return !!t.conflict_ids?.length
      return true
    })
  }, [tasks, filter, query])

  const groups = useMemo(() => {
    const order: ('overdue' | 'soon' | 'later' | 'none' | 'done')[] = ['overdue', 'soon', 'later', 'none', 'done']
    const map = new Map<string, TaskRow[]>()
    for (const t of filtered) {
      const b = bucketOf(t)
      if (!map.has(b)) map.set(b, [])
      map.get(b)!.push(t)
    }
    return order.filter((k) => map.has(k)).map((k) => ({ key: k, list: map.get(k)! }))
  }, [filtered])

  const toggle = async (id: string, message: string): Promise<boolean> => {
    try {
      await window.api.tasks.toggle(id)
      await reload()
      toast(message)
      return true
    } catch (e: any) {
      toast(e.message, 'error')
      return false
    }
  }

  const handleCheck = async (t: TaskRow): Promise<void> => {
    if (t.status === 'done') {
      await toggle(t.id, '已恢复为待办')
      return
    }
    setCompleting(t)
  }

  const confirmComplete = async (): Promise<void> => {
    if (!completing) return
    if (await toggle(completing.id, '已标记完成')) setCompleting(null)
  }

  const openEdit = (t: TaskRow): void => {
    setEditing(t)
    setForm({
      title: t.title,
      course: t.course,
      due_at: t.due_at || '',
      location: t.location || '',
      priority: t.priority || 1
    })
  }

  const saveEdit = async (): Promise<void> => {
    if (!editing) return
    if (!String(form.title || '').trim()) {
      toast('任务名不能为空', 'error')
      return
    }
    setSaving(true)
    try {
      await window.api.tasks.update(editing.id, {
        title: form.title.trim(),
        course: form.course,
        due_at: form.due_at || null,
        location: form.location,
        priority: Number(form.priority)
      })
      await reload()
      setEditing(null)
      toast('任务已更新')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const doDelete = async (): Promise<void> => {
    if (!deleting) return
    try {
      const target = deleting
      await window.api.tasks.delete(target.id)
      await reload()
      setDeleting(null)
      setDeletedTask(target)
      toast('任务已删除，10 秒内可以撤销', 'info')
    } catch (e: any) {
      toast(e.message, 'error')
    }
  }

  const undoDelete = async (): Promise<void> => {
    if (!deletedTask) return
    try {
      await window.api.tasks.restore(deletedTask.id)
      await reload()
      setDeletedTask(null)
      toast('已撤销删除')
    } catch (e: any) {
      toast(e.message, 'error')
    }
  }

  const openEvidence = async (t: TaskRow): Promise<void> => {
    try {
      const d = await window.api.notice.get(t.notice_id)
      setEvidence(d)
      setEvidenceOpen(true)
    } catch (e: any) {
      toast(e.message, 'error')
    }
  }

  const createTask = async (): Promise<void> => {
    if (!String(form.title || '').trim()) {
      toast('任务名不能为空', 'error')
      return
    }
    setSaving(true)
    try {
      await window.api.tasks.createManual({
        title: form.title.trim(),
        course: form.course,
        due_at: form.due_at || null,
        due_text: '',
        location: form.location,
        kind: '作业'
      })
      await reload()
      setCreating(false)
      setForm({})
      toast('任务已添加')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const counts = {
    all: tasks.length,
    todo: tasks.filter((t) => t.status !== 'done').length,
    soon: tasks.filter((t) => t.status !== 'done' && t.due_at && new Date(t.due_at).getTime() - Date.now() < 48 * 3600 * 1000)
      .length,
    done: tasks.filter((t) => t.status === 'done').length,
    conflict: tasks.filter((t) => !!t.conflict_ids?.length).length
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">任务板</h1>
          <div className="page-desc">
            {counts.todo} 项待办 · {counts.conflict} 项有冲突
          </div>
        </div>
        <div className="page-actions">
          <Button variant="ghost" icon="clock" onClick={async () => {
            try {
              const res = await window.api.calendar.export()
              if (res.saved) toast(`已导出 ${res.count} 条任务到日历`)
            } catch (e: any) {
              toast(e.message, 'error')
            }
          }}>
            导出日历
          </Button>
          <Button
            variant="default"
            icon="plus"
            onClick={() => {
              setForm({ title: '', course: '', due_at: '', location: '' })
              setCreating(true)
            }}
          >
            手动添加
          </Button>
          <Button variant="primary" icon="import" onClick={() => navigate('import')}>
            导入通知
          </Button>
        </div>
      </div>

      <div className="toolbar">
        <div className="chips">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={cx('chip', filter === f.key && 'is-active')}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
              <span style={{ marginLeft: 5, color: filter === f.key ? 'var(--ink-3)' : 'var(--ink-3)', fontSize: 11 }}>
                {counts[f.key]}
              </span>
            </button>
          ))}
        </div>
        <div className="search-box">
          <Icon name="search" size={14} />
          <input
            className="input"
            placeholder="搜任务、课程、地点"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {deletedTask ? (
        <div className="warn-strip is-info" style={{ marginBottom: 12 }}>
          <Icon name="trash" size={15} />
          <span style={{ flex: 1 }}>「{deletedTask.title}」已删除，原文和版本记录还留着。</span>
          <Button size="sm" variant="default" onClick={undoDelete}>
            撤销删除
          </Button>
        </div>
      ) : null}

      {filter === 'conflict' && conflicts.length ? (
        <div className="warn-strip" style={{ marginBottom: 12 }}>
          <Icon name="alert" size={15} />
          <span style={{ flex: 1 }}>
            <b>{conflicts.length} 组时间撞车：</b>
            {conflicts
              .map((c) => {
                const a = tasks.find((t) => t.id === c.a)
                const b = tasks.find((t) => t.id === c.b)
                return `${a?.title || '未知任务'} ↔ ${b?.title || '未知任务'}（相隔 ${c.minutes} 分钟）`
              })
              .join('；')}
            。同一时段只能顾一头，建议先做掉其中一个。
          </span>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={query ? 'search' : filter === 'done' ? 'check' : 'tasks'}
            title={
              query
                ? '没有找到相关任务'
                : filter === 'done'
                  ? '还没有完成的任务'
                  : filter === 'conflict'
                    ? '没有时间冲突，安排得挺稳'
                    : tasks.length === 0
                      ? '还没有任何任务'
                      : '这个筛选下没有任务'
            }
            desc={
              query
                ? '换个关键词试试，或者清空搜索框。'
                : '导入一条课程通知，任务会自动出现在这里；也可以手动添加。'
            }
            action={
              query ? (
                <Button variant="default" onClick={() => setQuery('')}>
                  清空搜索
                </Button>
              ) : (
                <Button variant="primary" icon="import" onClick={() => navigate('import')}>
                  导入通知
                </Button>
              )
            }
          />
        </Card>
      ) : (
        groups.map((g) => (
          <div key={g.key}>
            <div className="task-group-title">
              {GROUP_LABEL[g.key]}
              <span className="count">{g.list.length}</span>
            </div>
            <Card className="task-list">
              {g.list.map((t) => {
                const rel = relativeDue(t.due_at)
                const steps = parseSteps(t.ai_steps)
                return (
                  <div key={t.id} className={cx('task-row', t.status === 'done' && 'is-done')}>
                    <button
                      className="task-check"
                      onClick={() => handleCheck(t)}
                      aria-label={t.status === 'done' ? '恢复为待办' : '标记完成，需确认'}
                    >
                      <Icon name="check" size={11} strokeWidth={2.6} />
                    </button>
                    <div className="task-main">
                      <div className="task-title">{t.title}</div>
                      <div className="task-meta">
                        {t.course ? (
                          <Badge tone="neutral" icon="layer">
                            {t.course}
                          </Badge>
                        ) : null}
                        {t.due_at ? (
                          <span className={cx('due', `due-${t.status === 'done' ? 'muted' : rel.tone}`)}>
                            {fmtDate(t.due_at, true)}
                            {t.status === 'done' ? ' · 已完成' : ` · ${rel.text}`}
                          </span>
                        ) : (
                          <span className="due due-muted">没有截止时间</span>
                        )}
                        {t.location ? (
                          <span>
                            <Icon name="link" size={10} /> {t.location}
                          </span>
                        ) : null}
                        {steps.length ? (
                          <span className="ai-plan-chip" title={t.ai_next_action || steps[0]}>
                            <Icon name="sparkles" size={10} /> {steps.length} 步 · 约 {t.ai_effort_min || 30} 分钟
                          </span>
                        ) : null}
                        {t.conflict_label ? (
                          <span className="task-flag" title={t.conflict_label}>
                            <Icon name="alert" size={10} /> 时间冲突
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="task-actions">
                      <button className="icon-btn" title="查看原文证据" onClick={() => openEvidence(t)}>
                        <Icon name="file" size={15} />
                      </button>
                      <button className="icon-btn" title="编辑" onClick={() => openEdit(t)}>
                        <Icon name="edit" size={15} />
                      </button>
                      <button className="icon-btn" title="删除" onClick={() => setDeleting(t)}>
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </Card>
          </div>
        ))
      )}

      <Drawer
        open={!!editing}
        title="编辑任务"
        onClose={() => setEditing(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} onClick={saveEdit}>
              保存修改
            </Button>
          </>
        }
      >
        <Field label="任务名">
          <input className="input" value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Field label="课程">
          <input className="input" value={form.course || ''} onChange={(e) => setForm({ ...form, course: e.target.value })} />
        </Field>
        <Field label="截止时间" hint="留空表示待定，任务会归到“没有截止时间”">
          <input
            type="datetime-local"
            className="input"
            value={form.due_at || ''}
            onChange={(e) => setForm({ ...form, due_at: e.target.value })}
          />
        </Field>
        <Field label="地点">
          <input className="input" value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} />
        </Field>
        <Field label="优先级">
          <select className="select" value={form.priority || 2} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            <option value={2}>高（考试、答辩）</option>
            <option value={1}>普通</option>
          </select>
        </Field>
        {editing ? (
          <div className="hint-line">
            创建于 {editing.created_at.replace('T', ' ')} · 最近修改 {editing.updated_at.replace('T', ' ')}
          </div>
        ) : null}
        {editing && parseSteps(editing.ai_steps).length ? (
          <div className="ai-plan-drawer">
            <div className="ai-plan-head">
              <span className="ai-plan-title">
                <Icon name="sparkles" size={13} /> AI 执行拆解
              </span>
              <span className="ai-plan-estimate">约 {editing.ai_effort_min || 30} 分钟</span>
            </div>
            <ol className="ai-plan-steps">
              {parseSteps(editing.ai_steps).map((s, i) => (
                <li key={i}>
                  <span>{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
            {editing.ai_next_action ? <div className="ai-plan-next">现在先做：{editing.ai_next_action}</div> : null}
          </div>
        ) : null}
      </Drawer>

      <Modal
        open={!!deleting}
        title="删除这条任务？"
        desc={deleting ? `「${deleting.title}」将被删除，原文和版本记录会保留。` : ''}
        onClose={() => setDeleting(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button variant="danger" icon="trash" onClick={doDelete}>
              确认删除
            </Button>
          </>
        }
      />

      <Modal
        open={!!completing}
        title="这条任务做完了？"
        desc={
          completing
            ? `「${completing.title}」会移到“已完成”。记录不会丢，点错了再点一次就能恢复。`
            : ''
        }
        onClose={() => setCompleting(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCompleting(null)}>
              还没做完
            </Button>
            <Button variant="primary" icon="check" onClick={confirmComplete}>
              确认完成
            </Button>
          </>
        }
      />

      <Modal
        open={creating}
        title="手动添加任务"
        desc="有些通知在纸上、在口头，也可以直接记进来。"
        onClose={() => setCreating(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} onClick={createTask}>
              添加任务
            </Button>
          </>
        }
      >
        <Field label="任务名">
          <input
            className="input"
            placeholder="例如：交《平台经济调研报告》"
            value={form.title || ''}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </Field>
        <div className="form-grid">
          <Field label="课程">
            <input className="input" value={form.course || ''} onChange={(e) => setForm({ ...form, course: e.target.value })} />
          </Field>
          <Field label="截止时间">
            <input
              type="datetime-local"
              className="input"
              value={form.due_at || ''}
              onChange={(e) => setForm({ ...form, due_at: e.target.value })}
            />
          </Field>
        </div>
        <Field label="地点（可选）">
          <input className="input" value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} />
        </Field>
      </Modal>

      <Drawer
        open={evidenceOpen}
        title="原文证据"
        onClose={() => setEvidenceOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEvidenceOpen(false)}>
              关闭
            </Button>
            {evidence?.notice?.id ? (
              <Button
                variant="default"
                icon="arrowRight"
                onClick={() => {
                  setEvidenceOpen(false)
                  navigate('review', { noticeId: evidence.notice.id })
                }}
              >
                打开识别确认页
              </Button>
            ) : null}
          </>
        }
      >
        {evidence ? (
          <>
            <div className="inline" style={{ flexWrap: 'wrap' }}>
              <Badge tone="neutral" icon={evidence.source?.kind === 'image' ? 'image' : 'file'}>
                {evidence.source?.file_name || '粘贴文本'}
              </Badge>
              <Badge tone={evidence.notice.status === 'confirmed' ? 'success' : 'warn'}>
                {evidence.notice.status === 'confirmed' ? '已入库' : '待确认'}
              </Badge>
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                {evidence.notice.posted_at?.replace('T', ' ')}
              </span>
            </div>
            <div
              style={{
                whiteSpace: 'pre-wrap',
                fontSize: 12.8,
                lineHeight: 1.9,
                color: 'var(--ink-2)',
                background: 'var(--surface-2)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                padding: 14,
                maxHeight: 360,
                overflowY: 'auto'
              }}
            >
              {evidence.notice.raw_text}
            </div>
            <div>
              <div className="section-title" style={{ marginBottom: 6 }}>
                版本记录 · {evidence.versions?.length || 1} 版
              </div>
              {(evidence.versions || []).map((v: any) => (
                <div key={v.id} style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.9 }}>
                  v{v.version_no} · {v.summary} · {v.created_at.replace('T', ' ')}
                </div>
              ))}
            </div>
            <div>
              <div className="section-title" style={{ marginBottom: 6 }}>
                当时的识别结果
              </div>
              {(evidence.items || []).map((it: any) => (
                <div key={it.id} style={{ fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.9 }}>
                  {it.title} · 置信度 {Math.round((it.confidence || 0) * 100)} · {it.due_text || '无时间'}
                </div>
              ))}
            </div>
            {settings?.privacyMask ? (
              <div className="hint-line">隐私遮罩已开启，截图分享前建议核对一遍原文。</div>
            ) : null}
          </>
        ) : (
          <div className="hint-line">正在读取…</div>
        )}
      </Drawer>
    </div>
  )
}
