import { createContext, useContext } from 'react'
import type { ConflictPair, NoticeRow, RouteName, SettingsPublic, TaskRow, WeekStats } from './types'

export interface AppState {
  route: { name: RouteName; params?: any }
  navigate: (name: RouteName, params?: any) => void
  tasks: TaskRow[]
  conflicts: ConflictPair[]
  stats: WeekStats | null
  notices: NoticeRow[]
  settings: SettingsPublic | null
  userName: string
  loading: boolean
  reload: () => Promise<void>
  toast: (message: string, kind?: 'ok' | 'error' | 'info') => void
}

export const AppCtx = createContext<AppState>(null as any)
export const useApp = (): AppState => useContext(AppCtx)
