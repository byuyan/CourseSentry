export interface SourceRow {
  id: string
  kind: string
  file_name: string
  file_path: string
  sha256: string
  size: number
  created_at: string
}

export interface NoticeRow {
  id: string
  source_id: string
  course: string
  title: string
  raw_text: string
  posted_at: string
  status: 'pending' | 'confirmed' | 'ignored' | 'merged'
  is_demo: number
  created_at: string
  updated_at: string
  source_kind?: string
  task_count?: number
}

export interface ItemRow {
  id: string
  notice_id: string
  run_id: string
  kind: string
  title: string
  course: string
  due_text: string
  due_at: string | null
  precision: string
  location: string
  evidence: string
  confidence: number
  confidence_factors: string
  status: string
  created_at: string
}

export interface TaskRow {
  id: string
  notice_id: string
  item_id: string
  title: string
  course: string
  due_at: string | null
  due_text: string
  location: string
  status: 'todo' | 'done'
  priority: number
  remind_at: string | null
  done_at: string | null
  created_at: string
  updated_at: string
  is_demo: number
  source_kind?: string
  conflict_ids?: string[]
  conflict_label?: string
}

export interface ConflictPair {
  a: string
  b: string
  minutes: number
  label: string
}

export interface WeekStats {
  today: number
  soon: number
  overdue: number
  doneThisWeek: number
  createdThisWeek: number
  conflictCount: number
  conflictTaskIds: string[]
  open: number
  total: number
  days: { date: string; label: string; created: number; done: number }[]
  upcoming: TaskRow[]
  overdueList: TaskRow[]
}

export interface SettingsPublic {
  baseUrl: string
  model: string
  hasKey: boolean
  keyHint: string
  demoMode: boolean
  privacyMask: boolean
  remindEnabled: boolean
  promptVersion: string
}

export interface AiItemResult {
  title: string
  course: string
  kind: string
  due_text: string
  location: string
  evidence: string
  due_at: string | null
  precision: string
  confidence: number
  factors: string[]
  ambiguous: boolean
  reason: string
}

export interface AiExtractResult {
  mode: 'live' | 'demo'
  provider: string
  model: string
  latencyMs: number
  summary: string
  items: ItemRow[]
  runId: string
  relation: {
    duplicateOf: { id: string; title: string; similarity: number } | null
    updateOf: { id: string; title: string; oldDue: string | null; newDue: string | null; similarity: number } | null
  }
}

export type RouteName = 'dashboard' | 'import' | 'review' | 'tasks' | 'weekly' | 'settings'
