import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/**
 * 本机账户：只解决"这台电脑上的应用归谁用"的问题，不联网、不同步。
 * 口令用 scrypt 加盐哈希后落盘，明文不写文件；数据本身仍是本地 SQLite。
 */

export interface AuthState {
  hasAccount: boolean
  signedIn: boolean
  lockEnabled: boolean
  name: string
  createdAt: string | null
  lastLoginAt: string | null
  avatarSeed: number
}

interface AuthFile {
  name: string
  salt: string
  hash: string
  createdAt: string
  lastLoginAt: string | null
  lockEnabled: boolean
  avatarSeed: number
}

let filePath = ''
let signedIn = false
let signedInAt = 0
let failures = 0
let lockUntil = 0

function read(): AuthFile | null {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as AuthFile
  } catch {
    return null
  }
}

function write(v: AuthFile): void {
  const tmp = `${filePath}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), 'utf8')
  fs.renameSync(tmp, filePath)
}

function hashOf(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex')
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex')
  const y = Buffer.from(b, 'hex')
  if (x.length !== y.length) return false
  return crypto.timingSafeEqual(x, y)
}

function avatarSeedOf(name: string): number {
  let n = 0
  for (const ch of name) n = (n * 31 + ch.charCodeAt(0)) % 360
  return n
}

export function initAuth(userDataDir: string): void {
  filePath = path.join(userDataDir, 'auth.json')
}

export function authState(): AuthState {
  const a = read()
  return {
    hasAccount: !!a,
    signedIn: signedIn && !!a,
    lockEnabled: a ? a.lockEnabled : true,
    name: a?.name || '',
    createdAt: a?.createdAt || null,
    lastLoginAt: a?.lastLoginAt || null,
    avatarSeed: a?.avatarSeed ?? 210
  }
}

export function isSignedIn(): boolean {
  return authState().signedIn
}

export function setup(name: string, password: string): AuthState {
  if (read()) throw new Error('本机账户已存在')
  const clean = String(name || '').trim()
  if (clean.length < 1) throw new Error('名字不能为空')
  if (clean.length > 12) throw new Error('名字最多 12 个字')
  if (String(password).length < 6) throw new Error('密码至少 6 位')

  const salt = crypto.randomBytes(16).toString('hex')
  const nowIso = new Date().toISOString()
  const file: AuthFile = {
    name: clean,
    salt,
    hash: hashOf(password, salt),
    createdAt: nowIso,
    lastLoginAt: nowIso,
    lockEnabled: true,
    avatarSeed: avatarSeedOf(clean)
  }
  write(file)
  signedIn = true
  signedInAt = Date.now()
  return authState()
}

export function login(password: string): AuthState {
  const a = read()
  if (!a) throw new Error('还没有创建本机账户')
  if (lockUntil > Date.now()) {
    const left = Math.ceil((lockUntil - Date.now()) / 1000)
    throw new Error(`密码输错次数过多，请 ${left} 秒后再试`)
  }
  const ok = same(hashOf(String(password || ''), a.salt), a.hash)
  if (!ok) {
    failures += 1
    if (failures >= 5) {
      failures = 0
      lockUntil = Date.now() + 30_000
      throw new Error('密码错误，连续错 5 次，已锁定 30 秒')
    }
    throw new Error(`密码不对，还可以试 ${5 - failures} 次`)
  }
  failures = 0
  const next = { ...a, lastLoginAt: new Date().toISOString() }
  write(next)
  signedIn = true
  signedInAt = Date.now()
  return authState()
}

export function logout(): AuthState {
  signedIn = false
  signedInAt = 0
  return authState()
}

export function updateProfile(patch: { name?: string; lockEnabled?: boolean }): AuthState {
  const a = read()
  if (!a) throw new Error('还没有创建本机账户')
  if (patch.name !== undefined) {
    const clean = String(patch.name).trim()
    if (!clean) throw new Error('名字不能为空')
    if (clean.length > 12) throw new Error('名字最多 12 个字')
    a.name = clean
    a.avatarSeed = avatarSeedOf(clean)
  }
  if (patch.lockEnabled !== undefined) a.lockEnabled = !!patch.lockEnabled
  write(a)
  return authState()
}

export function changePassword(current: string, next: string): AuthState {
  const a = read()
  if (!a) throw new Error('还没有创建本机账户')
  if (!same(hashOf(String(current || ''), a.salt), a.hash)) throw new Error('当前密码不对')
  if (String(next).length < 6) throw new Error('新密码至少 6 位')
  if (String(next) === String(current)) throw new Error('新密码不能和原密码一样')
  a.salt = crypto.randomBytes(16).toString('hex')
  a.hash = hashOf(next, a.salt)
  write(a)
  return authState()
}

/** 忘记密码：只清账户，不动通知和任务；重建后数据还在 */
export function resetAccount(): AuthState {
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  signedIn = false
  signedInAt = 0
  return authState()
}

/** 关闭"启动时要求登录"时，开机直接放行，但仍然保留账户 */
export function autoSignInIfUnlocked(): boolean {
  const a = read()
  if (a && !a.lockEnabled) {
    signedIn = true
    signedInAt = Date.now()
    return true
  }
  return false
}

export function signedInDuration(): number {
  return signedIn ? Date.now() - signedInAt : 0
}
