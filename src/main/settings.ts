import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'

export interface StoredSettings {
  baseUrl: string
  model: string
  apiKey: string // base64 of encrypted buffer, or plain prefixed with "plain:"
  demoMode: boolean
  privacyMask: boolean
  remindEnabled: boolean
  promptVersion: string
}

const DEFAULTS: StoredSettings = {
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
  demoMode: true,
  privacyMask: false,
  remindEnabled: true,
  promptVersion: 'v1.2'
}

let filePath = ''

export function initSettings(userDataDir: string): void {
  filePath = path.join(userDataDir, 'settings.json')
}

export function readSettings(): StoredSettings {
  try {
    if (!fs.existsSync(filePath)) return { ...DEFAULTS }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    return { ...DEFAULTS, ...raw }
  } catch {
    return { ...DEFAULTS }
  }
}

function writeSettings(s: StoredSettings): void {
  fs.writeFileSync(filePath, JSON.stringify(s, null, 2), 'utf8')
}

export function saveSettings(patch: Partial<StoredSettings> & { apiKeyPlain?: string }): StoredSettings {
  const current = readSettings()
  const next: StoredSettings = { ...current, ...patch } as StoredSettings
  delete (next as any).apiKeyPlain

  if (patch.apiKeyPlain !== undefined) {
    const plain = patch.apiKeyPlain.trim()
    if (!plain) next.apiKey = ''
    else if (safeStorage.isEncryptionAvailable()) {
      next.apiKey = 'enc:' + safeStorage.encryptString(plain).toString('base64')
    } else {
      next.apiKey = 'plain:' + plain
    }
  }
  writeSettings(next)
  return next
}

export function getApiKey(): string {
  const s = readSettings()
  if (!s.apiKey) return ''
  if (s.apiKey.startsWith('enc:')) {
    try {
      return safeStorage.decryptString(Buffer.from(s.apiKey.slice(4), 'base64'))
    } catch {
      return ''
    }
  }
  if (s.apiKey.startsWith('plain:')) return s.apiKey.slice(6)
  return s.apiKey
}

export function publicSettings(): any {
  const s = readSettings()
  return {
    baseUrl: s.baseUrl,
    model: s.model,
    hasKey: !!s.apiKey,
    keyHint: s.apiKey ? '已保存（加密存储）' : '未配置',
    demoMode: s.demoMode,
    privacyMask: s.privacyMask,
    remindEnabled: s.remindEnabled,
    promptVersion: s.promptVersion
  }
}
