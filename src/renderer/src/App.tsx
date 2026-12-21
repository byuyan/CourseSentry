import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { AppCtx, AppState } from './context'
import { Icon } from './components/icons'
import { ToastProvider, cx, useToast } from './components/ui'
import Dashboard from './pages/Dashboard'
import ImportPage from './pages/Import'
import Review from './pages/Review'
import Tasks from './pages/Tasks'
import Weekly from './pages/Weekly'
import Admin from './pages/Admin'
import Settings from './pages/Settings'
import Login from './pages/Login'
import type { AuthState, ConflictPair, NoticeRow, RouteName, SettingsPublic, TaskRow, WeekStats } from './types'

const NAV: { name: RouteName; label: string; icon: string }[] = [
  { name: 'dashboard', label: '战情总览', icon: 'dashboard' },
  { name: 'import', label: '导入通知', icon: 'import' },
  { name: 'tasks', label: '任务板', icon: 'tasks' },
  { name: 'weekly', label: '周报与复盘', icon: 'weekly' },
  { name: 'admin', label: '后台管理', icon: 'database' },
  { name: 'settings', label: '设置', icon: 'settings' }
]

const TITLES: Record<RouteName, string> = {
  dashboard: '战情总览',
  import: '导入通知',
  review: '识别确认',
  tasks: '任务板',
  weekly: '周报与复盘',
  admin: '后台管理',
  settings: '设置'
}

function WinControls(): React.ReactElement {
  return (
    <div className="win-controls">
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
  )
}

function Shell({
  auth,
  onSignOut,
  onAuthChange
}: {
  auth: AuthState
  onSignOut: () => Promise<void>
  onAuthChange: () => Promise<void>
}): React.ReactElement {
  const toast = useToast()
  const [route, setRoute] = useState<{ name: RouteName; params?: any }>({ name: 'dashboard' })
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [conflicts, setConflicts] = useState<ConflictPair[]>([])
  const [stats, setStats] = useState<WeekStats | null>(null)
  const [notices, setNotices] = useState<NoticeRow[]>([])
  const [settings, setSettings] = useState<SettingsPublic | null>(null)
  const [loading, setLoading] = useState(true)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('cs.sidebar.collapsed') === '1'
  )

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      localStorage.setItem('cs.sidebar.collapsed', next ? '1' : '0')
      return next
    })
  }, [])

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
    () => ({ route, navigate, tasks, conflicts, stats, notices, settings, userName: auth.name, loading, reload, toast }),
    [route, navigate, tasks, conflicts, stats, notices, settings, auth.name, loading, reload, toast]
  )

  const overdueCount = tasks.filter((t) => t.status !== 'done' && t.due_at && new Date(t.due_at).getTime() < Date.now()).length
  const openCount = tasks.filter((t) => t.status !== 'done').length
  const aiReady = !!settings?.hasKey
  const activeIndex = Math.max(
    0,
    NAV.findIndex((i) => i.name === route.name || (route.name === 'review' && i.name === 'import'))
  )

  return (
    <AppCtx.Provider value={state}>
      <div className="app" data-page={route.name} data-sidebar={sidebarCollapsed ? 'collapsed' : 'expanded'}>
        <div className="ambient" aria-hidden="true">
          <span className="ambient-a" />
          <span className="ambient-b" />
        </div>
        <div className="grain" aria-hidden="true" />

        <div className="titlebar">
          <div className="brand">
            <span className="brand-mark">
              <Icon name="shield" size={13} strokeWidth={2} />
            </span>
            课讯哨兵
            <span className="brand-sub">CourseSentry</span>
          </div>
          <div className="titlebar-right">
            <span className={cx('title-context', !aiReady && 'is-demo')}>
              <span className="ctx-dot" />
              {aiReady ? '模型已连接' : '模型未配置'}
            </span>
            <span className="brand-sub">{TITLES[route.name]}</span>
            <WinControls />
          </div>
        </div>

        <div className="shell">
          <aside
            className="sidebar"
            onPointerMove={(e) => {
              const el = e.currentTarget
              const rect = el.getBoundingClientRect()
              el.style.setProperty('--side-x', `${((e.clientX - rect.left) / rect.width) * 100}%`)
              el.style.setProperty('--side-y', `${((e.clientY - rect.top) / rect.height) * 100}%`)
            }}
            onPointerLeave={(e) => {
              e.currentTarget.style.setProperty('--side-x', '50%')
              e.currentTarget.style.setProperty('--side-y', '10%')
            }}
          >
            <span className="sidebar-sheen" aria-hidden="true" />
            <div className="side-topline">
              <span className="side-topline-label">导航</span>
              <button
                className="side-collapse"
                onClick={toggleSidebar}
                aria-label={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
                title={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
              >
                <Icon
                  name="chevronRight"
                  size={13}
                  className={cx('side-collapse-icon', sidebarCollapsed && 'is-expanded')}
                />
              </button>
            </div>
            <div className="nav-wrap">
              <div className="nav-pill" style={{ transform: `translateY(${activeIndex * 42}px)` }} />
              {NAV.map((item) => (
                <button
                  key={item.name}
                  className={cx(
                    'nav-item',
                    (route.name === item.name || (route.name === 'review' && item.name === 'import')) && 'is-active'
                  )}
                  onClick={() => navigate(item.name)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-label={item.label}
                >
                  <Icon name={item.icon} size={16} />
                  <span className="nav-label">{item.label}</span>
                  {item.name === 'tasks' && overdueCount > 0 ? <span className="nav-badge">{overdueCount}</span> : null}
                  {item.name === 'admin' ? <span className="nav-tag">READ</span> : null}
                </button>
              ))}
            </div>

            <div className="sidebar-foot">
              <div className="side-snapshot">
                <div className="ss-top">
                  <span>今日节奏</span>
                  <b>{openCount} 项待办</b>
                </div>
                <div className="ss-bar">
                  <span style={{ width: `${Math.min(100, Math.round(((stats?.doneThisWeek || 0) / Math.max(1, (stats?.doneThisWeek || 0) + openCount)) * 100))}%` }} />
                </div>
                <div className="ss-foot">
                  <span>{stats?.doneThisWeek || 0} 已完成</span>
                  <span>{stats?.conflictCount || 0} 组冲突</span>
                </div>
              </div>

              <div className="user-row">
                <button className="user-card" onClick={() => navigate('settings')}>
                  <span className="user-avatar" style={{ ['--hue' as any]: auth.avatarSeed }}>
                    {auth.name.slice(0, 1)}
                  </span>
                  <span className="user-main">
                    <span className="user-name">{auth.name}</span>
                    <span className="user-sub">
                      <Icon name="lock" size={10} /> 本机账户
                    </span>
                  </span>
                  <Icon name="chevronRight" size={13} className="user-chev" />
                </button>
                <button className="user-lock" onClick={onSignOut} title="退出并锁定" aria-label="退出并锁定">
                  <Icon name="logout" size={14} />
                </button>
              </div>
              <div className="version-line">v1.2.1 · 多账户 · 本地数据</div>
            </div>
          </aside>

          <main className="main">
            {route.name === 'dashboard' && <Dashboard />}
            {route.name === 'import' && <ImportPage />}
            {route.name === 'review' && <Review noticeId={route.params?.noticeId} relation={route.params?.relation} />}
            {route.name === 'tasks' && <Tasks initialFilter={route.params?.filter} />}
            {route.name === 'weekly' && <Weekly />}
            {route.name === 'admin' && <Admin />}
            {route.name === 'settings' && <Settings auth={auth} onSignOut={onSignOut} onAuthChange={onAuthChange} />}
          </main>
        </div>
      </div>
    </AppCtx.Provider>
  )
}

export default function App(): React.ReactElement {
  const [auth, setAuth] = useState<AuthState | null>(null)

  const refresh = useCallback(async () => {
    try {
      setAuth(await window.api.auth.state())
    } catch {
      setAuth({
        hasAccount: true,
        signedIn: true,
        lockEnabled: false,
        name: '本机用户',
        createdAt: null,
        lastLoginAt: null,
        avatarSeed: 210,
        selectedId: null,
        pending: false,
        accounts: []
      })
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    await window.api.auth.logout()
    await refresh()
  }, [refresh])

  return (
    <ToastProvider>
      {!auth ? (
        <div className="boot">
          <div className="boot-mark">
            <Icon name="shield" size={22} strokeWidth={1.8} />
          </div>
          <div className="boot-text">课讯哨兵</div>
          <div className="boot-bar">
            <span />
          </div>
        </div>
      ) : auth.signedIn ? (
        <Shell auth={auth} onSignOut={signOut} onAuthChange={refresh} />
      ) : (
        <Login state={auth} onDone={refresh} />
      )}
    </ToastProvider>
  )
}
