import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, Drawer, EmptyState, SectionHead, Spinner, cx, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { fmtDate, fmtShort } from '../lib/format'
import type { AdminSnapshot, TaskRow } from '../types'

type Tab = 'overview' | 'notices' | 'items' | 'tasks' | 'audit' | 'runs' | 'sources'

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'overview', label: '总览', hint: '表与文件' },
  { key: 'notices', label: '通知库', hint: '含版本' },
  { key: 'items', label: '提取项', hint: '置信度' },
  { key: 'tasks', label: '任务库', hint: '状态' },
  { key: 'audit', label: '审计日志', hint: '谁改了什么' },
  { key: 'runs', label: 'AI 运行', hint: '模式与耗时' },
  { key: 'sources', label: '数据源', hint: '文件指纹' }
]

const TABLE_META: { key: string; name: string; desc: string }[] = [
  { key: 'sources', name: 'sources', desc: '导入的文件与指纹' },
  { key: 'notices', name: 'notices', desc: '通知原文与状态' },
  { key: 'notice_versions', name: 'notice_versions', desc: '原文版本，改期留档' },
  { key: 'extracted_items', name: 'extracted_items', desc: '模型抽出的候选任务' },
  { key: 'tasks', name: 'tasks', desc: '确认后的可执行任务' },
  { key: 'audit_logs', name: 'audit_logs', desc: '每次写操作的轨迹' },
  { key: 'ai_runs', name: 'ai_runs', desc: '抽取调用的输入输出' }
]

function bytes(n: number): string {
  if (!n) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

function statusTone(s: string): 'success' | 'warn' | 'neutral' | 'danger' | 'accent' {
  if (s === 'confirmed' || s === 'done' || s === 'success') return 'success'
  if (s === 'pending' || s === 'todo') return 'warn'
  if (s === 'ignored' || s === 'merged' || s === 'cancelled') return 'neutral'
  if (s === 'error') return 'danger'
  return 'accent'
}

const STATUS_TEXT: Record<string, string> = {
  confirmed: '已入库',
  pending: '待确认',
  ignored: '已忽略',
  merged: '已合并',
  todo: '待办',
  done: '已完成',
  success: '成功',
  error: '失败',
  cancelled: '已取消'
}

export default function Admin(): React.ReactElement {
  const { tasks, navigate, toast } = useApp()
  const [tab, setTab] = useState<Tab>('overview')
  const [snap, setSnap] = useState<AdminSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detail, setDetail] = useState<any>(null)
  const [openAudit, setOpenAudit] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await window.api.admin.snapshot()
      setSnap(d)
    } catch (e: any) {
      toast(e.message || '读取数据库失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!detailId) {
      setDetail(null)
      return
    }
    window.api.notice
      .get(detailId)
      .then(setDetail)
      .catch((e: any) => toast(e.message, 'error'))
  }, [detailId, toast])

  const q = query.trim().toLowerCase()
  const match = (...parts: any[]): boolean => !q || parts.join(' ').toLowerCase().includes(q)

  const notices = useMemo(
    () =>
      (snap?.notices || []).filter(
        (n) => (status === 'all' || n.status === status) && match(n.title, n.course, n.preview, n.source_kind)
      ),
    [snap, status, q]
  )
  const items = useMemo(
    () =>
      (snap?.items || []).filter(
        (i) => (status === 'all' || i.status === status) && match(i.title, i.course, i.due_text, i.notice_title)
      ),
    [snap, status, q]
  )
  const filteredTasks = useMemo(
    () => tasks.filter((t) => (status === 'all' || t.status === status) && match(t.title, t.course, t.location)),
    [tasks, status, q]
  )
  const audit = useMemo(
    () => (snap?.audit || []).filter((a) => match(a.entity, a.action, a.detail, a.entity_id)),
    [snap, q]
  )
  const runs = useMemo(
    () => (snap?.runs || []).filter((r) => (status === 'all' || r.mode === status || r.status === status) && match(r.model, r.mode, r.notice_id)),
    [snap, status, q]
  )
  const sources = useMemo(
    () => (snap?.sources || []).filter((s) => match(s.file_name, s.kind, s.sha256)),
    [snap, q]
  )

  const counts = snap?.counts || {}
  const totalRows = TABLE_META.reduce((n, t) => n + (counts[t.key] || 0), 0)

  const resetFilter = (t: Tab): void => {
    setTab(t)
    setQuery('')
    setStatus('all')
  }

  const statusOptions = (): { key: string; label: string }[] => {
    if (tab === 'notices') return [{ key: 'all', label: '全部' }, { key: 'pending', label: '待确认' }, { key: 'confirmed', label: '已入库' }, { key: 'merged', label: '已合并' }]
    if (tab === 'items') return [{ key: 'all', label: '全部' }, { key: 'pending', label: '待确认' }, { key: 'confirmed', label: '已确认' }, { key: 'ignored', label: '已忽略' }]
    if (tab === 'tasks') return [{ key: 'all', label: '全部' }, { key: 'todo', label: '待办' }, { key: 'done', label: '已完成' }]
    if (tab === 'runs') return [{ key: 'all', label: '全部' }, { key: 'agent', label: '智能体' }, { key: 'live', label: '模型' }, { key: 'demo', label: '旧规则记录' }, { key: 'success', label: '成功' }]
    return []
  }

  return (
    <div className="page admin-page">
      <div className="page-head">
        <div>
          <div className="page-eyebrow">
            <span className="eyebrow-dot" /> CONTROL ROOM · 本机数据库
          </div>
          <h1 className="page-title">后台管理</h1>
          <div className="page-desc">
            七张表的原始记录，只读浏览。写操作全部留痕，关掉也不丢。
          </div>
        </div>
        <div className="page-actions">
          {tab !== 'overview' ? (
            <Button
              variant="quiet"
              icon="file"
              onClick={async () => {
                try {
                  const res = await window.api.admin.exportTable(tab)
                  if (res.saved) toast(`已导出 ${res.rows} 行 CSV`)
                } catch (e: any) {
                  toast(e.message, 'error')
                }
              }}
            >
              导出本表
            </Button>
          ) : null}
          <Button variant="default" icon="refresh" onClick={load} loading={loading}>
            刷新
          </Button>
          <Button variant="quiet" icon="database" onClick={() => window.api.app.openDataDir()}>
            打开数据目录
          </Button>
        </div>
      </div>

      <div className="admin-metrics stagger">
        {[
          { k: 'notices', label: '通知', icon: 'file', tone: 'a' },
          { k: 'tasks', label: '任务', icon: 'tasks', tone: 'b' },
          { k: 'extracted_items', label: '提取项', icon: 'sparkles', tone: 'c' },
          { k: 'audit_logs', label: '审计事件', icon: 'seal', tone: 'd' }
        ].map((m, i) => (
          <div key={m.k} className={cx('admin-metric', `tone-${m.tone}`)} style={{ ['--i' as any]: i }}>
            <div className="am-top">
              <span className="am-icon">
                <Icon name={m.icon} size={14} />
              </span>
              <span>{m.label}</span>
            </div>
            <div className="am-value">{counts[m.k] ?? 0}</div>
            <div className="am-foot">
              <span className="mono">{m.k}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="admin-tabs">
        {TABS.map((t) => (
          <button key={t.key} className={cx('admin-tab', tab === t.key && 'is-active')} onClick={() => resetFilter(t.key)}>
            <span>{t.label}</span>
            <em>{t.hint}</em>
          </button>
        ))}
      </div>

      {(tab === 'notices' || tab === 'items' || tab === 'tasks' || tab === 'runs') && (
        <div className="admin-toolbar">
          <div className="admin-search">
            <Icon name="search" size={15} />
            <input
              value={query}
              placeholder={
                tab === 'tasks'
                  ? '搜索任务、课程、地点…'
                  : tab === 'runs'
                    ? '搜索模型、模式、通知 ID…'
                    : '搜索标题、课程、原文、ID…'
              }
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button className="admin-search-clear" onClick={() => setQuery('')} aria-label="清空">
                <Icon name="x" size={13} />
              </button>
            ) : null}
          </div>
          <div className="admin-chips">
            {statusOptions().map((s) => (
              <button key={s.key} className={cx('admin-chip', status === s.key && 'is-on')} onClick={() => setStatus(s.key)}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="admin-count">
            {tab === 'notices' ? notices.length : tab === 'items' ? items.length : tab === 'tasks' ? filteredTasks.length : runs.length} 条
          </div>
        </div>
      )}

      <Card className="admin-panel">
        {loading ? (
          <div className="admin-loading">
            <Spinner size={18} />
            <span>正在读数据库…</span>
          </div>
        ) : tab === 'overview' ? (
          <div className="admin-overview">
            <div className="ao-left">
              <SectionHead title="七张表" desc={`共 ${totalRows} 行，全部落在同一个 SQLite 文件里`} />
              {TABLE_META.map((t) => {
                const n = counts[t.key] || 0
                const pct = totalRows ? Math.max(4, (n / totalRows) * 100) : 4
                return (
                  <div key={t.key} className="ao-table-row">
                    <div className="ao-table-name">
                      <span className="mono">{t.name}</span>
                      <em>{t.desc}</em>
                    </div>
                    <div className="ao-bar">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                    <div className="ao-num mono">{n}</div>
                  </div>
                )
              })}
            </div>
            <div className="ao-right">
              <div className="ao-file">
                <div className="ao-file-top">
                  <Icon name="database" size={15} />
                  <span>数据库文件</span>
                  <Badge tone="success">已落盘</Badge>
                </div>
                <div className="ao-file-size">
                  {bytes(snap?.file.size || 0)}
                  <em>SQLite · sql.js</em>
                </div>
                <div className="ao-file-path mono" title={snap?.file.path}>
                  {snap?.file.path || '—'}
                </div>
                <div className="ao-file-meta">
                  <span>最近写入：{snap?.file.mtime ? fmtShort(snap.file.mtime) : '—'}</span>
                  <span>版本 1.1.2</span>
                </div>
              </div>

              <div className="ao-feed">
                <div className="ao-feed-head">
                  <span>最近事件</span>
                  <button className="linkish" onClick={() => resetFilter('audit')}>
                    全部日志
                  </button>
                </div>
                {(snap?.audit || []).slice(0, 7).map((a) => (
                  <div key={a.id} className="ao-feed-row">
                    <span className={cx('ao-dot', `entity-${a.entity}`)} />
                    <div>
                      <div className="ao-feed-title">
                        <b>{ACTION_TEXT[a.action] || a.action}</b>
                        <span className="mono">{a.entity}</span>
                      </div>
                      <div className="ao-feed-meta">
                        {fmtShort(a.created_at)} · {a.actor === 'user' ? '本人操作' : a.actor}
                      </div>
                    </div>
                  </div>
                ))}
                {!snap?.audit.length ? <div className="ao-empty">还没有写操作记录</div> : null}
              </div>
            </div>
          </div>
        ) : tab === 'notices' ? (
          notices.length === 0 ? (
            <EmptyState icon="file" title="没有匹配的通知" desc="换个关键词，或把状态切回“全部”。" />
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th style={{ width: 96 }}>导入时间</th>
                    <th>通知标题 / 原文摘要</th>
                    <th style={{ width: 128 }}>课程</th>
                    <th style={{ width: 84 }}>来源</th>
                    <th style={{ width: 56 }} className="ta-c">版本</th>
                    <th style={{ width: 56 }} className="ta-c">任务</th>
                    <th style={{ width: 82 }}>状态</th>
                    <th style={{ width: 28 }} />
                  </tr>
                </thead>
                <tbody>
                  {notices.map((n) => (
                    <tr key={n.id} onClick={() => setDetailId(n.id)}>
                      <td className="mono muted">{fmtShort(n.created_at)}</td>
                      <td>
                        <div className="cell-title">{n.title || '（未命名通知）'}</div>
                        <div className="cell-sub">{n.preview}</div>
                      </td>
                      <td>{n.course || '—'}</td>
                      <td>
                        <span className="kind-chip">{n.source_kind || 'manual'}</span>
                      </td>
                      <td className="ta-c mono">{n.version_count}</td>
                      <td className="ta-c mono">{n.task_count}</td>
                      <td>
                        <Badge tone={statusTone(n.status)}>{STATUS_TEXT[n.status] || n.status}</Badge>
                      </td>
                      <td className="ta-c">
                        <Icon name="chevronRight" size={13} className="muted-icon" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'items' ? (
          items.length === 0 ? (
            <EmptyState icon="sparkles" title="没有匹配的提取项" desc="导入一条通知并执行识别后，这里会出现候选任务。" />
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>候选任务</th>
                    <th style={{ width: 118 }}>课程</th>
                    <th style={{ width: 150 }}>原文时间</th>
                    <th style={{ width: 132 }}>解析结果</th>
                    <th style={{ width: 74 }}>置信度</th>
                    <th style={{ width: 78 }}>状态</th>
                    <th style={{ width: 96 }}>所属通知</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <div className="cell-title">{i.title || '（空）'}</div>
                        <div className="cell-sub mono">{i.id}</div>
                      </td>
                      <td>{i.course || '—'}</td>
                      <td className="muted">{i.due_text || '—'}</td>
                      <td className="mono">{i.due_at ? i.due_at.replace('T', ' ') : '未解析'}</td>
                      <td>
                        <div className="mini-conf">
                          <span style={{ width: `${Math.round(i.confidence * 100)}%` }} />
                          <em>{Math.round(i.confidence * 100)}</em>
                        </div>
                      </td>
                      <td>
                        <Badge tone={statusTone(i.status)}>{STATUS_TEXT[i.status] || i.status}</Badge>
                      </td>
                      <td className="muted clip" title={i.notice_title || ''}>
                        {i.notice_title || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'tasks' ? (
          filteredTasks.length === 0 ? (
            <EmptyState icon="tasks" title="没有匹配的任务" desc="任务板里还没有这类任务。" />
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>任务</th>
                    <th style={{ width: 118 }}>课程</th>
                    <th style={{ width: 146 }}>截止</th>
                    <th style={{ width: 76 }}>优先级</th>
                    <th style={{ width: 78 }}>状态</th>
                    <th style={{ width: 132 }}>完成时间</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTasks.map((t: TaskRow) => (
                    <tr key={t.id} className={cx(t.status === 'done' && 'is-done-row')}>
                      <td>
                        <div className="cell-title">{t.title}</div>
                        <div className="cell-sub mono">{t.id}</div>
                      </td>
                      <td>{t.course || '—'}</td>
                      <td className="mono">{t.due_at ? t.due_at.replace('T', ' ') : '—'}</td>
                      <td>{t.priority >= 2 ? <Badge tone="danger">考试</Badge> : <span className="muted">普通</span>}</td>
                      <td>
                        <Badge tone={statusTone(t.status)}>{STATUS_TEXT[t.status]}</Badge>
                      </td>
                      <td className="mono muted">{t.done_at ? fmtShort(t.done_at) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'audit' ? (
          <div className="admin-audit">
            <div className="admin-audit-head">
              <div className="admin-search" style={{ flex: 1, maxWidth: 360 }}>
                <Icon name="search" size={15} />
                <input value={query} placeholder="搜索实体、动作、详情…" onChange={(e) => setQuery(e.target.value)} />
              </div>
              <span className="admin-count">{audit.length} 条</span>
            </div>
            {audit.length === 0 ? (
              <EmptyState icon="seal" title="没有匹配的日志" desc="确认、改期、删除都会自动写一条。" />
            ) : (
              audit.map((a) => (
                <div
                  key={a.id}
                  className={cx('audit-row', openAudit === a.id && 'is-open')}
                  onClick={() => setOpenAudit(openAudit === a.id ? null : a.id)}
                >
                  <span className={cx('audit-entity', `entity-${a.entity}`)}>{a.entity}</span>
                  <div className="audit-main">
                    <div className="audit-title">
                      <b>{ACTION_TEXT[a.action] || a.action}</b>
                      <span className="audit-id mono">{a.entity_id?.slice(0, 10)}</span>
                    </div>
                    <div className={cx('audit-detail mono', openAudit === a.id && 'is-open')}>{pretty(a.detail)}</div>
                  </div>
                  <div className="audit-time mono">{fmtShort(a.created_at)}</div>
                </div>
              ))
            )}
          </div>
        ) : tab === 'runs' ? (
          runs.length === 0 ? (
            <EmptyState icon="terminal" title="还没有 AI 运行记录" desc="执行一次识别后，模型、耗时、输入字数都会写在这里。" />
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th style={{ width: 92 }}>时间</th>
                    <th style={{ width: 78 }}>模式</th>
                    <th>模型 / Provider</th>
                    <th style={{ width: 70 }} className="ta-c">输入字数</th>
                    <th style={{ width: 76 }} className="ta-c">耗时</th>
                    <th style={{ width: 76 }}>状态</th>
                    <th style={{ width: 120 }}>通知</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td className="mono muted">{fmtShort(r.created_at)}</td>
                      <td>
                        <span className={cx('mode-chip', r.mode === 'live' || r.mode === 'agent' ? 'is-live' : 'is-demo')}>
                          {r.mode === 'live' ? '模型' : r.mode === 'agent' ? '智能体' : '旧规则'}
                        </span>
                      </td>
                      <td>
                        <div className="cell-title mono">{r.model || '—'}</div>
                        <div className="cell-sub">{r.provider || '—'}</div>
                      </td>
                      <td className="ta-c mono">{r.input_chars}</td>
                      <td className="ta-c mono">{r.latency_ms} ms</td>
                      <td>
                        <Badge tone={statusTone(r.status)}>{STATUS_TEXT[r.status] || r.status}</Badge>
                      </td>
                      <td className="mono muted clip">{r.notice_id?.slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'sources' ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: 86 }}>类型</th>
                  <th>文件名</th>
                  <th style={{ width: 92 }}>大小</th>
                  <th style={{ width: 150 }}>指纹</th>
                  <th style={{ width: 70 }} className="ta-c">关联通知</th>
                  <th style={{ width: 100 }}>导入时间</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="kind-chip">{s.kind}</span>
                    </td>
                    <td>
                      <div className="cell-title">{s.file_name || '（未命名）'}</div>
                      <div className="cell-sub mono" title={s.file_path}>
                        {s.file_path || s.id}
                      </div>
                    </td>
                    <td className="mono">{bytes(s.size)}</td>
                    <td className="mono muted">{s.sha256.slice(0, 12)}…</td>
                    <td className="ta-c mono">{s.notice_count}</td>
                    <td className="mono muted">{fmtShort(s.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sources.length === 0 ? <EmptyState icon="database" title="还没有数据源" /> : null}
          </div>
        ) : null}
      </Card>

      <div className="admin-note">
        <Icon name="info" size={13} />
        <span>
          这里只读。要改任务去「任务板」，要重新识别去「导入通知」。审计日志由主进程写入，界面改不了，这也是它能当证据的原因。
        </span>
      </div>

      <Drawer open={!!detailId} title="通知详情" onClose={() => setDetailId(null)} width={520}>
        {!detail ? (
          <div className="admin-loading">
            <Spinner size={16} />
          </div>
        ) : (
          <div className="nd">
            <div className="nd-title">{detail.notice.title || '（未命名通知）'}</div>
            <div className="nd-meta">
              <Badge tone={statusTone(detail.notice.status)}>{STATUS_TEXT[detail.notice.status] || detail.notice.status}</Badge>
              <span>{detail.notice.course || '未标课程'}</span>
              <span className="mono">{detail.notice.created_at.replace('T', ' ')}</span>
            </div>

            <div className="nd-block">
              <div className="nd-block-title">
                原文 <span className="mono">{detail.notice.raw_text.length} 字</span>
              </div>
              <pre className="nd-raw">{detail.notice.raw_text}</pre>
            </div>

            <div className="nd-block">
              <div className="nd-block-title">
                版本 <span className="mono">{detail.versions.length}</span>
              </div>
              {detail.versions.map((v: any) => (
                <div key={v.id} className="nd-version">
                  <span className="nd-v-no">v{v.version_no}</span>
                  <div>
                    <div className="nd-v-sum">{v.summary || '原文'}</div>
                    <div className="nd-v-time mono">{v.created_at.replace('T', ' ')}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="nd-block">
              <div className="nd-block-title">
                提取项 <span className="mono">{detail.items.length}</span>
              </div>
              {detail.items.map((i: any) => (
                <div key={i.id} className="nd-item">
                  <div className="nd-item-title">{i.title}</div>
                  <div className="nd-item-meta">
                    <span>{i.due_text || '无时间短语'}</span>
                    <span className="mono">{i.due_at ? i.due_at.replace('T', ' ') : '未解析'}</span>
                    <Badge tone={i.confidence >= 0.82 ? 'success' : i.confidence >= 0.6 ? 'warn' : 'danger'}>
                      {Math.round(i.confidence * 100)}%
                    </Badge>
                  </div>
                </div>
              ))}
              {!detail.items.length ? <div className="nd-empty">还没有执行抽取</div> : null}
            </div>

            <div className="nd-block">
              <div className="nd-block-title">
                生成的任务 <span className="mono">{detail.tasks.length}</span>
              </div>
              {detail.tasks.map((t: any) => (
                <div key={t.id} className="nd-task">
                  <Icon name="check" size={13} />
                  <span>{t.title}</span>
                  <em className="mono">{t.due_at ? t.due_at.replace('T', ' ') : '—'}</em>
                </div>
              ))}
              {!detail.tasks.length ? <div className="nd-empty">还没有确认成任务</div> : null}
            </div>

            <div className="nd-block">
              <div className="nd-block-title">
                AI 运行 <span className="mono">{detail.runs?.length ?? 0}</span>
              </div>
              {(detail.runs ?? []).map((r: any) => (
                <div key={r.id} className="nd-run">
                  <span className={cx('mode-chip', r.mode === 'live' || r.mode === 'agent' ? 'is-live' : 'is-demo')}>
                    {r.mode === 'live' ? '模型' : r.mode === 'agent' ? '智能体' : '旧规则'}
                  </span>
                  <div className="nd-run-main">
                    <b className="mono">{r.model}</b>
                    <span>
                      {r.provider} · 输入 {r.input_chars} 字
                    </span>
                  </div>
                  <em className="mono">{r.latency_ms} ms</em>
                </div>
              ))}
              {!detail.runs?.length ? <div className="nd-empty">还没有调用记录</div> : null}
            </div>

            <div className="nd-block">
              <div className="nd-block-title">
                操作记录 <span className="mono">{detail.audit?.length ?? 0}</span>
              </div>
              {(detail.audit ?? []).map((a: any) => (
                <div key={a.id} className="nd-log">
                  <span className="nd-log-dot" />
                  <b>{ACTION_TEXT[a.action] || a.action}</b>
                  <em className="mono">{fmtShort(a.created_at)}</em>
                </div>
              ))}
              {!detail.audit?.length ? <div className="nd-empty">还没有人工操作</div> : null}
            </div>

            {detail.notice.status === 'pending' ? (
              <Button variant="primary" icon="arrowRight" onClick={() => navigate('review', { noticeId: detail.notice.id })}>
                去确认这条通知
              </Button>
            ) : null}
          </div>
        )}
      </Drawer>
    </div>
  )
}

const ACTION_TEXT: Record<string, string> = {
  ai_extract: '执行抽取',
  confirm: '确认入库',
  merge_duplicate: '合并重复',
  ignore: '忽略通知',
  revise: '修订原文',
  reschedule: '改期',
  create: '新建任务',
  update: '修改任务',
  delete: '删除任务',
  complete: '完成任务',
  reopen: '重新打开'
}

function pretty(detail: string): string {
  if (!detail) return '—'
  try {
    return JSON.stringify(JSON.parse(detail), null, 1)
  } catch {
    return detail
  }
}
