import { contextBridge, ipcRenderer } from 'electron'

async function call(channel: string, ...args: any[]): Promise<any> {
  const res = await ipcRenderer.invoke(channel, ...args)
  if (!res || res.ok !== true) {
    throw new Error(res?.error || '操作失败，请重试')
  }
  return res.data
}

const api = {
  auth: {
    state: () => call('auth:state'),
    setup: (name: string, password: string) => call('auth:setup', name, password),
    register: (name: string, password: string) => call('auth:register', name, password),
    login: (accountId: string, password: string) => call('auth:login', accountId, password),
    select: (id: string) => call('auth:select', id),
    logout: () => call('auth:logout'),
    update: (patch: any) => call('auth:update', patch),
    changePassword: (current: string, next: string) => call('auth:changePassword', current, next),
    resetAccount: (id?: string) => call('auth:resetAccount', id),
    resetPassword: (id: string, name: string, password: string) => call('auth:resetPassword', id, name, password),
    delete: (id: string) => call('auth:delete', id)
  },
  admin: {
    snapshot: () => call('admin:snapshot'),
    exportTable: (table: string) => call('admin:exportTable', table)
  },
  settings: {
    get: () => call('settings:get'),
    save: (patch: any) => call('settings:save', patch),
    test: () => call('settings:test'),
    notifyTest: () => call('settings:notifyTest')
  },
  file: {
    pick: () => call('file:pick')
  },
  ingest: {
    file: (filePath: string) => call('ingest:file', filePath),
    buffer: (bytes: ArrayBuffer, fileName: string) => call('ingest:buffer', bytes, fileName),
    text: (text: string, label?: string) => call('ingest:text', text, label)
  },
  time: {
    parse: (phrase: string, anchor?: string) => call('time:parse', phrase, anchor)
  },
  ocr: {
    recognize: (bytes: ArrayBuffer) => call('ocr:recognizeBuffer', bytes)
  },
  notice: {
    create: (input: any) => call('notice:create', input),
    list: (limit?: number) => call('notice:list', limit),
    get: (id: string) => call('notice:get', id),
    meta: (id: string, patch: any) => call('notice:meta', id, patch),
    confirm: (input: any) => call('notice:confirm', input),
    ignore: (id: string) => call('notice:ignore', id),
    updateItem: (id: string, patch: any) => call('item:update', id, patch)
  },
  ai: {
    extract: (input: any) => call('ai:extract', input),
    weekSummary: (stats: any) => call('ai:weekSummary', stats),
    planTonight: (availableMin: number) => call('ai:planTonight', availableMin),
    evalRules: (opts?: { onlyIds?: string[]; previous?: any }) => call('ai:evalRules', opts),
    agentRun: (instruction: string) => call('ai:agentRun', instruction),
    agentConfirm: (runId: string, approve: boolean) => call('ai:agentConfirm', runId, approve),
    agentState: () => call('ai:agentState')
  },
  tasks: {
    list: () => call('tasks:list'),
    toggle: (id: string) => call('tasks:toggle', id),
    update: (id: string, patch: any) => call('tasks:update', id, patch),
    delete: (id: string) => call('tasks:delete', id),
    restore: (id: string) => call('tasks:restore', id),
    createManual: (input: any) => call('tasks:createManual', input)
  },
  clipboard: {
    readText: () => call('clipboard:readText')
  },
  stats: {
    week: () => call('stats:week')
  },
  calendar: {
    export: () => call('calendar:export')
  },
  data: {
    export: () => call('data:export'),
    backup: () => call('data:backup'),
    reset: () => call('data:reset'),
    seed: () => call('data:seed')
  },
  app: {
    info: () => call('app:info'),
    openDataDir: () => call('app:openDataDir')
  },
  win: {
    minimize: () => call('window:minimize'),
    maximize: () => call('window:maximize'),
    close: () => call('window:close')
  }
}

contextBridge.exposeInMainWorld('api', api)

export type CsApi = typeof api
