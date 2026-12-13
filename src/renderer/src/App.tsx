import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { AppCtx, AppState } from './context'
import { Icon } from './components/icons'
import { Button, ToastProvider, useToast, cx } from './components/ui'
import Dashboard from './pages/Dashboard'
import ImportPage from './pages/Import'
import Review from './pages/Review'
import Tasks from './pages/Tasks'
import Weekly from './pages/Weekly'
import Settings from './pages/Settings'
import type { ConflictPair, NoticeRow, RouteName, SettingsPublic, TaskRow, WeekStats } from './types'

const NAV: { name: RouteName; label: string; icon: string }[] = [
  { name: 'dashboard', label: '战情总览', icon: 'dashboard' },
  { name: 'import', label: '导入通知', icon: 'import' },
  { name: 'tasks', label: '任务板', icon: 'tasks' },
  { name: 'weekly', label: '周报与复盘', icon: 'weekly' },
  { name: 'settings', label: '设置', icon: 'settings' }
]

const TITLES: Record<RouteName, string> = {
  dashboard: '战情总览',
  import: '导入通知',
  review: '识别确认',
  tasks: '任务板',
  weekly: '周报与复盘',
  settings: '设置'
}

function Shell(): React.ReactElement {
  const toast = useToast()
  const [route, setRoute] = useState<{ name: RouteName; params?: any }>({ name: 'dashboard' })
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [conflicts, setConflicts] = useState<ConflictPair[]>([])
  const [stats, setStats] = useState<WeekStats | null>(null)
  const [notices, setNotices] = useState<NoticeRow[]>([])
  const [settings, setSettings] = useState<SettingsPublic | null>(null)
  const [loading, setLoading] = useState(true)

  const navigate = useCallback((name: RouteName, params?: any) => {
    setRoute({ name, params })
    document.querySelector('.main')?.scrollTo({ top: 0 })
  }, [])

  const reload = useCallback(async () => {
    try {
      const [t, s, n, st] = await Promise.all([
        window.api.tasks.list(),
        window.api.stats.week(),
        window.api.notice.list(24),
        window.api.settings.get()
      ])
      setTasks(t.tasks)
      setConflicts(t.conflicts)
      setStats(s)
      setNotices(n)
      setSettings(st)
    } catch (e: any) {
      toast(e.message || '数据加载失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    reload()
  }, [reload])

  const state: AppState = useMemo(
    () => ({ route, navigate, tasks, conflicts, stats, notices, settings, loading, reload, toast }),
    [route, navigate, tasks, conflicts, stats, notices, settings, loading, reload, toast]
  )

  const overdueCount = tasks.filter((t) => t.status !== 'done' && t.due_at && new Date(t.due_at).getTime() < Date.now()).length
  const isDemo = settings?.demoMode ?? true

  return (
    <AppCtx.Provider value={state}>
      <div className="titlebar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shield" size={13} strokeWidth={2} />
          </span>
          课讯哨兵
          <span className="brand-sub">CourseSentry</span>
        </div>
        <div className="titlebar-right">
          <span className="brand-sub" style={{ marginRight: 4 }}>
            {TITLES[route.name]}
          </span>
          <div className="win-controls">
            <button className="win-btn" onClick={() => window.api.win.minimize()} aria-label="最小化" tabIndex={-1}>
              <Icon name="minus" size={14} strokeWidth={1.8} />
            </button>
            <button className="win-btn" onClick={() => window.api.win.maximize()} aria-label="最大化" tabIndex={-1}>
              <Icon name="square" size={12} strokeWidth={1.8} />
            </button>
            <button
              className="win-btn is-close"
              onClick={() => window.api.win.close()}
              aria-label="关闭"
              tabIndex={-1}
            >
              <Icon name="x" size={15} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </div>

      <div className="shell">
        <aside className="sidebar">
          <div className="nav-wrap">
            <div
              className="nav-pill"
              style={{
                transform: `translateY(${Math.max(
                  0,
                  NAV.findIndex((i) => i.name === route.name || (route.name === 'review' && i.name === 'import'))
                ) * 42}px)`
              }}
            />
            {NAV.map((item) => (
              <button
                key={item.name}
                className={cx(
                  'nav-item',
                  (route.name === item.name || (route.name === 'review' && item.name === 'import')) && 'is-active'
                )}
                onClick={() => navigate(item.name)}
              >
                <Icon name={item.icon} size={16} />
                <span>{item.label}</span>
                {item.name === 'tasks' && overdueCount > 0 ? <span className="nav-badge">{overdueCount}</span> : null}
              </button>
            ))}
          </div>

          <div className="sidebar-foot">
            <button className={cx('ai-chip', isDemo && 'is-demo')} onClick={() => navigate('settings')}>
              <span className="dot" />
              <div>
                <div className="ai-chip-title">{isDemo ? '演示模式' : '模型已连接'}</div>
                <div className="ai-chip-sub">{isDemo ? '本地规则抽取，未联网' : settings?.model || '模型'}</div>
              </div>
            </button>
            <div style={{ fontSize: 11, color: 'var(--ink-3)', paddingLeft: 4 }}>v1.0.0 · 本地数据</div>
          </div>
        </aside>

        <main className="main">
          {route.name === 'dashboard' && <Dashboard />}
          {route.name === 'import' && <ImportPage />}
          {route.name === 'review' && <Review noticeId={route.params?.noticeId} relation={route.params?.relation} />}
          {route.name === 'tasks' && <Tasks initialFilter={route.params?.filter} />}
          {route.name === 'weekly' && <Weekly />}
          {route.name === 'settings' && <Settings />}
        </main>
      </div>
    </AppCtx.Provider>
  )
}

export default function App(): React.ReactElement {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  )
}
