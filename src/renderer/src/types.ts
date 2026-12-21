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
  ai_steps: string
  ai_effort_min: number
  ai_next_action: string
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
  ai_steps: string
  ai_effort_min: number
  ai_next_action: string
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
  steps: string[]
  effort_min: number
  next_action: string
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

export interface TonightBlock {
  start: string
  end: string
  taskId: string
  title: string
  action: string
  reason: string
}

export interface TonightPlan {
  mode: 'live'
  provider: string
  model: string
  latencyMs: number
  headline: string
  blocks: TonightBlock[]
  closing: string
  runId: string
}

export interface EvalScore {
  course: boolean
  title: boolean
  dueText: boolean
  dueDate: boolean | null
  itemCount: boolean
  steps: boolean
  overall: number
  stepsScore: number
}

export interface EvalPrediction {
  items: number
  course: string
  title: string
  dueText: string
  dueDate: string | null
  steps: string[]
  effortMin: number
  nextAction: string
  evidence: string
}

export interface EvalCaseResult {
  id: string
  label: string
  raw: string
  expected: {
    course: string
    titleKeywords: string[]
    dueKeywords: string[]
    date?: string
    items: number
    stepKeywords: string[]
  }
  baseline: EvalPrediction
  ai: EvalPrediction | null
  baselineScore: EvalScore
  aiScore: EvalScore | null
  error?: string
}

export interface EvalMetrics {
  course: number
  title: number
  dueText: number
  dueDate: number
  itemCount: number
  overall: number
  steps: number
  nextAction: number
}

export interface EvalReport {
  mode: 'live'
  provider: string
  model: string
  latencyMs: number
  total: number
  succeeded: number
  failed: number
  cases: EvalCaseResult[]
  baseline: EvalMetrics
  ai: EvalMetrics
  delta: number
  wins: number
  losses: number
  ties: number
}

export interface AccountInfo {
  id: string
  name: string
  createdAt: string
  lastLoginAt: string | null
  avatarSeed: number
  pending: boolean
  demo: boolean
}

export interface AuthState {
  hasAccount: boolean
  signedIn: boolean
  lockEnabled: boolean
  name: string
  createdAt: string | null
  lastLoginAt: string | null
  avatarSeed: number
  selectedId: string | null
  pending: boolean
  accounts: AccountInfo[]
}

export interface AdminNotice {
  id: string
  course: string
  title: string
  status: string
  is_demo: number
  posted_at: string
  created_at: string
  updated_at: string
  preview: string
  source_kind: string | null
  version_count: number
  item_count: number
  task_count: number
}

export interface AdminItem {
  id: string
  notice_id: string
  kind: string
  title: string
  course: string
  due_text: string
  due_at: string | null
  precision: string
  location: string
  confidence: number
  status: string
  created_at: string
  notice_title: string | null
}

export interface AdminAudit {
  id: string
  entity: string
  entity_id: string
  action: string
  detail: string
  actor: string
  created_at: string
}

export interface AdminRun {
  id: string
  notice_id: string
  provider: string
  model: string
  mode: string
  prompt_version: string
  input_chars: number
  status: string
  error: string
  latency_ms: number
  created_at: string
}

export interface AdminSource {
  id: string
  kind: string
  file_name: string
  file_path: string
  sha256: string
  size: number
  created_at: string
  notice_count: number
}

export interface AdminSnapshot {
  counts: Record<string, number>
  file: { path: string; size: number; mtime: string }
  sources: AdminSource[]
  notices: AdminNotice[]
  items: AdminItem[]
  audit: AdminAudit[]
  runs: AdminRun[]
}

export interface AgentStep {
  id: string
  tool: string
  title: string
  argsText: string
  result: string
  status: 'ok' | 'error' | 'pending' | 'denied'
  read: boolean
  at: number
}

export interface AgentPendingAction {
  id: string
  tool: string
  title: string
  summary: string
  changes: { label: string; before: string; after: string }[]
  note?: string
  danger?: boolean
}

export interface AgentRunResult {
  id: string
  status: 'running' | 'awaiting_confirm' | 'done' | 'error' | 'cancelled'
  input: string
  model: string
  provider: string
  latencyMs: number
  steps: AgentStep[]
  pending?: AgentPendingAction
  answer?: string
  error?: string
  runId?: string
  writes: number
}

export type RouteName = 'dashboard' | 'import' | 'review' | 'tasks' | 'weekly' | 'admin' | 'settings'
