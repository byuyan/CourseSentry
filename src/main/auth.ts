import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/**
 * 本机多账户：账户表存在 userData/accounts.json，
 * 每个账户有自己的数据目录（coursesentry.db）。
 * 密码用 scrypt 加盐哈希落盘，明文不写文件。
 */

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

interface AccountRecord extends AccountInfo {
  salt: string
  hash: string
  lockEnabled: boolean
  dataDir: string
}

interface AccountsFile {
  currentId: string | null
  accounts: AccountRecord[]
}

let rootDir = ''
let filePath = ''
let signedIn = false
let signedInAt = 0
let failures = 0
let lockUntil = 0

function read(): AccountsFile {
  try {
    if (!filePath || !fs.existsSync(filePath)) return { currentId: null, accounts: [] }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AccountsFile
    if (!parsed || !Array.isArray(parsed.accounts)) return { currentId: null, accounts: [] }
    return parsed
  } catch {
    return { currentId: null, accounts: [] }
  }
}

function write(v: AccountsFile): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), 'utf8')
  fs.renameSync(tmp, filePath)
}

function hashOf(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex')
}

function same(a: string, b: string): boolean {
  try {
    const x = Buffer.from(a, 'hex')
    const y = Buffer.from(b, 'hex')
    if (x.length !== y.length) return false
    return crypto.timingSafeEqual(x, y)
  } catch {
    return false
  }
}

function avatarSeedOf(name: string): number {
  let n = 0
  for (const ch of name) n = (n * 31 + ch.charCodeAt(0)) % 360
  return n
}

function newId(): string {
  return `acct_${crypto.randomBytes(6).toString('hex')}`
}

function currentRecord(file: AccountsFile): AccountRecord | null {
  if (!file.accounts.length) return null
  return file.accounts.find((a) => a.id === file.currentId) || file.accounts[0]
}

function toState(file: AccountsFile): AuthState {
  const current = currentRecord(file)
  return {
    hasAccount: file.accounts.length > 0,
    signedIn: signedIn && !!current,
    lockEnabled: current ? current.lockEnabled : true,
    name: current?.name || '',
    createdAt: current?.createdAt || null,
    lastLoginAt: current?.lastLoginAt || null,
    avatarSeed: current?.avatarSeed ?? 210,
    selectedId: current?.id || null,
    pending: !!current?.pending,
    accounts: file.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      createdAt: a.createdAt,
      lastLoginAt: a.lastLoginAt,
      avatarSeed: a.avatarSeed,
      pending: !!a.pending,
      demo: !!a.demo
    }))
  }
}

/** 旧版只有一个 auth.json 的账户，自动迁进多账户注册表；旧数据库继续留在根目录。 */
function migrateLegacy(): void {
  if (fs.existsSync(filePath)) return
  const legacyPath = path.join(rootDir, 'auth.json')
  if (!fs.existsSync(legacyPath)) return
  try {
    const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8')) as any
    if (!legacy?.name || !legacy?.salt || !legacy?.hash) return
    const account: AccountRecord = {
      id: 'legacy',
      name: legacy.name,
      salt: legacy.salt,
      hash: legacy.hash,
      createdAt: legacy.createdAt || new Date().toISOString(),
      lastLoginAt: legacy.lastLoginAt || null,
      avatarSeed: legacy.avatarSeed ?? avatarSeedOf(legacy.name),
      lockEnabled: legacy.lockEnabled !== false,
      pending: false,
      demo: false,
      dataDir: '.'
    }
    write({ currentId: account.id, accounts: [account] })
  } catch (e) {
    console.warn('[auth:migrate]', e)
  }
}

export function initAuth(userDataDir: string): void {
  rootDir = userDataDir
  filePath = path.join(userDataDir, 'accounts.json')
  migrateLegacy()
}

export function accountDataDir(id: string): string {
  const file = read()
  const account = file.accounts.find((a) => a.id === id)
  if (!account) throw new Error('账户不存在')
  return path.resolve(rootDir, account.dataDir || '.')
}

export function authState(): AuthState {
  return toState(read())
}

export function isSignedIn(): boolean {
  return authState().signedIn
}

function validate(name: string, password: string): { clean: string; salt: string; hash: string } {
  const clean = String(name || '').trim()
  if (clean.length < 1) throw new Error('名字不能为空')
  if (clean.length > 12) throw new Error('名字最多 12 个字')
  if (String(password).length < 6) throw new Error('密码至少 6 位')
  const salt = crypto.randomBytes(16).toString('hex')
  return { clean, salt, hash: hashOf(password, salt) }
}

/** 新建账户；第一个账户继续用根目录数据，后面的账户各自一个子目录。 */
export function register(name: string, password: string): AuthState {
  const file = read()
  const { clean, salt, hash } = validate(name, password)
  if (file.accounts.some((a) => a.name === clean)) throw new Error('这个名字已经有账户了，换一个称呼')
  const id = newId()
  const nowIso = new Date().toISOString()
  const account: AccountRecord = {
    id,
    name: clean,
    salt,
    hash,
    createdAt: nowIso,
    lastLoginAt: nowIso,
    avatarSeed: avatarSeedOf(clean),
    lockEnabled: true,
    pending: false,
    demo: false,
    dataDir: file.accounts.length ? path.join('accounts', id) : '.'
  }
  file.accounts.push(account)
  file.currentId = id
  write(file)
  signedIn = true
  signedInAt = Date.now()
  return authState()
}

/** 兼容旧调用：没有参数时用当前账户密码；新 UI 传 (accountId, password)。 */
export function login(accountIdOrPassword: string, maybePassword?: string): AuthState {
  const file = read()
  if (!file.accounts.length) throw new Error('还没有创建本机账户')
  const id = maybePassword === undefined ? (file.currentId || file.accounts[0].id) : String(accountIdOrPassword || '')
  const password = maybePassword === undefined ? String(accountIdOrPassword || '') : String(maybePassword || '')
  const account = file.accounts.find((a) => a.id === id) || (maybePassword === undefined ? currentRecord(file) : null)
  if (!account) throw new Error('账户不存在')
  if (account.pending) throw new Error('这个账户在等重设密码')

  if (lockUntil > Date.now()) {
    const left = Math.ceil((lockUntil - Date.now()) / 1000)
    throw new Error(`密码输错次数过多，请 ${left} 秒后再试`)
  }
  const ok = same(hashOf(password, account.salt), account.hash)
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
  account.lastLoginAt = new Date().toISOString()
  file.currentId = account.id
  write(file)
  signedIn = true
  signedInAt = Date.now()
  return authState()
}

export function selectAccount(id: string): AuthState {
  const file = read()
  const account = file.accounts.find((a) => a.id === id)
  if (!account) throw new Error('账户不存在')
  file.currentId = id
  write(file)
  return authState()
}

export function logout(): AuthState {
  signedIn = false
  signedInAt = 0
  return authState()
}

function patchCurrent(patch: (a: AccountRecord) => void): AuthState {
  const file = read()
  const current = currentRecord(file)
  if (!current) throw new Error('还没有创建本机账户')
  patch(current)
  file.currentId = current.id
  write(file)
  return authState()
}

export function updateProfile(patch: { name?: string; lockEnabled?: boolean }): AuthState {
  return patchCurrent((a) => {
    if (patch.name !== undefined) {
      const clean = String(patch.name).trim()
      if (!clean) throw new Error('名字不能为空')
      if (clean.length > 12) throw new Error('名字最多 12 个字')
      a.name = clean
      a.avatarSeed = avatarSeedOf(clean)
    }
    if (patch.lockEnabled !== undefined) a.lockEnabled = !!patch.lockEnabled
  })
}

export function changePassword(current: string, next: string): AuthState {
  return patchCurrent((a) => {
    if (!same(hashOf(String(current || ''), a.salt), a.hash)) throw new Error('当前密码不对')
    if (String(next).length < 6) throw new Error('新密码至少 6 位')
    if (String(next) === String(current)) throw new Error('新密码不能和原密码一样')
    a.salt = crypto.randomBytes(16).toString('hex')
    a.hash = hashOf(next, a.salt)
  })
}

/** 忘记密码：只把这个账户标成待重设，数据目录一条不动。 */
export function resetAccount(id?: string): AuthState {
  const file = read()
  const account = id ? file.accounts.find((a) => a.id === id) : currentRecord(file)
  if (!account) throw new Error('账户不存在')
  account.pending = true
  file.currentId = account.id
  write(file)
  signedIn = false
  signedInAt = 0
  return authState()
}

/** 重设密码后继续用同一个数据目录，原来的通知和任务都还在。 */
export function resetPassword(id: string, name: string, password: string): AuthState {
  const file = read()
  const account = file.accounts.find((a) => a.id === id)
  if (!account) throw new Error('账户不存在')
  if (!account.pending) throw new Error('这个账户不需要重设')
  const { clean, salt, hash } = validate(name || account.name, password)
  if (file.accounts.some((a) => a.id !== account.id && a.name === clean)) throw new Error('这个名字已经有账户了')
  account.name = clean
  account.salt = salt
  account.hash = hash
  account.avatarSeed = avatarSeedOf(clean)
  account.pending = false
  account.lastLoginAt = new Date().toISOString()
  file.currentId = account.id
  write(file)
  signedIn = true
  signedInAt = Date.now()
  return authState()
}

/** 删掉账户注册项，数据目录保留（不物理删库），避免误删课程资料。 */
export function deleteAccount(id: string): AuthState {
  const file = read()
  if (file.accounts.length <= 1) throw new Error('至少要留一个账户')
  const index = file.accounts.findIndex((a) => a.id === id)
  if (index < 0) throw new Error('账户不存在')
  const wasCurrent = file.currentId === id
  file.accounts.splice(index, 1)
  if (wasCurrent) {
    file.currentId = file.accounts[0].id
    signedIn = false
    signedInAt = 0
  }
  write(file)
  return authState()
}

export function autoSignInIfUnlocked(): boolean {
  const file = read()
  const account = currentRecord(file)
  if (account && !account.lockEnabled && !account.pending) {
    signedIn = true
    signedInAt = Date.now()
    return true
  }
  return false
}

export function signedInDuration(): number {
  return signedIn ? Date.now() - signedInAt : 0
}
