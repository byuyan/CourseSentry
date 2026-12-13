import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Icon } from './icons'

export const cx = (...args: any[]): string => args.filter(Boolean).join(' ')

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'default' | 'ghost' | 'danger' | 'quiet'
  size?: 'sm' | 'md' | 'lg'
  icon?: string
  loading?: boolean
}

export function Spinner({ size = 14 }: { size?: number }): React.ReactElement {
  return <span className="spinner" style={{ width: size, height: size }} />
}

export function Button({
  children,
  variant = 'default',
  size = 'md',
  icon,
  loading,
  className,
  disabled,
  ...rest
}: ButtonProps): React.ReactElement {
  return (
    <button
      className={cx('btn', `btn-${variant}`, `btn-${size}`, className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Spinner size={14} /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : 16} /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  )
}

export function Card({
  children,
  className,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
  return (
    <div className={cx('card', className)} {...rest}>
      {children}
    </div>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  subtle = true,
  icon
}: {
  children: React.ReactNode
  tone?: 'neutral' | 'accent' | 'warn' | 'danger' | 'success' | 'violet'
  subtle?: boolean
  icon?: string
}): React.ReactElement {
  return (
    <span className={cx('badge', `badge-${tone}`, subtle ? 'is-subtle' : '')}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  )
}

export function EmptyState({
  icon = 'file',
  title,
  desc,
  action
}: {
  icon?: string
  title: string
  desc?: string
  action?: React.ReactNode
}): React.ReactElement {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={22} />
      </div>
      <div className="empty-title">{title}</div>
      {desc ? <div className="empty-desc">{desc}</div> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function Field({
  label,
  hint,
  children,
  className
}: {
  label: string
  hint?: React.ReactNode
  children: React.ReactNode
  className?: string
}): React.ReactElement {
  return (
    <label className={cx('field', className)}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  desc
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  desc?: string
}): React.ReactElement {
  return (
    <div className="switch-row">
      <div>
        <div className="switch-label">{label}</div>
        {desc ? <div className="switch-desc">{desc}</div> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={cx('switch', checked && 'is-on')}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  )
}

export function ConfidenceBar({ score }: { score: number }): React.ReactElement {
  const pct = Math.round(score * 100)
  const tone = score >= 0.82 ? 'high' : score >= 0.6 ? 'mid' : 'low'
  return (
    <div className={cx('conf', `conf-${tone}`)} title={`规则置信度 ${pct}%`}>
      <div className="conf-track">
        <div className="conf-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="conf-num">{pct}</span>
    </div>
  )
}

/** 置信度环：描边动画，比进度条更适合放在卡片右上角 */
export function Ring({
  value,
  size = 42,
  stroke = 3.5
}: {
  value: number
  size?: number
  stroke?: number
}): React.ReactElement {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(1, value))
  const color = pct >= 0.82 ? 'var(--success)' : pct >= 0.6 ? '#d99a2b' : 'var(--danger)'
  return (
    <svg width={size} height={size} className="ring" style={{ flex: 'none' }} aria-label={`置信度 ${Math.round(pct * 100)}%`}>
      <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
      <circle
        className="ring-fill"
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct)}
      />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="ring-text" transform={`rotate(90 ${size / 2} ${size / 2})`}>
        {Math.round(pct * 100)}
      </text>
    </svg>
  )
}

/** 数字滚动，页面进场时用，避免生硬地"跳"出一个数 */
export function CountUp({
  value,
  duration = 620,
  className
}: {
  value: number
  duration?: number
  className?: string
}): React.ReactElement {
  const [display, setDisplay] = useState(0)
  const fromRef = React.useRef(0)

  useEffect(() => {
    const from = fromRef.current
    const to = Number.isFinite(value) ? value : 0
    if (from === to) {
      setDisplay(to)
      return
    }
    let raf = 0
    const start = performance.now()
    const tick = (now: number): void => {
      const p = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - p, 3)
      const v = from + (to - from) * eased
      setDisplay(v)
      if (p < 1) raf = requestAnimationFrame(tick)
      else fromRef.current = to
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])

  return <span className={className}>{Math.round(display)}</span>
}


export function Modal({
  open,
  title,
  desc,
  children,
  footer,
  onClose,
  width = 440
}: {
  open: boolean
  title: string
  desc?: string
  children?: React.ReactNode
  footer?: React.ReactNode
  onClose: () => void
  width?: number
}): React.ReactElement | null {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width }} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {desc ? <div className="modal-desc">{desc}</div> : null}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={16} />
          </button>
        </div>
        {children ? <div className="modal-body">{children}</div> : null}
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

export function Drawer({
  open,
  title,
  onClose,
  children,
  footer,
  width = 460
}: {
  open: boolean
  title: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  width?: number
}): React.ReactElement | null {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="overlay drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer" style={{ width }} role="dialog" aria-modal="true">
        <div className="drawer-head">
          <div className="drawer-title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer ? <div className="drawer-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

// ---------------- Toast ----------------

type ToastItem = { id: number; message: string; kind: 'ok' | 'error' | 'info' }
const ToastCtx = createContext<(message: string, kind?: 'ok' | 'error' | 'info') => void>(() => undefined)

export function useToast(): (message: string, kind?: 'ok' | 'error' | 'info') => void {
  return useContext(ToastCtx)
}

export function ToastProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [items, setItems] = useState<ToastItem[]>([])

  const push = useCallback((message: string, kind: 'ok' | 'error' | 'info' = 'ok') => {
    const id = Date.now() + Math.random()
    setItems((prev) => [...prev.slice(-2), { id, message, kind }])
    setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== id)), 3600)
  }, [])

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap">
        {items.map((i) => (
          <div key={i.id} className={cx('toast', `toast-${i.kind}`)}>
            <span className="toast-icon">
              <Icon name={i.kind === 'ok' ? 'check' : i.kind === 'error' ? 'alert' : 'info'} size={14} />
            </span>
            <span>{i.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export function SectionHead({
  title,
  desc,
  action
}: {
  title: string
  desc?: string
  action?: React.ReactNode
}): React.ReactElement {
  return (
    <div className="section-head">
      <div>
        <div className="section-title">{title}</div>
        {desc ? <div className="section-desc">{desc}</div> : null}
      </div>
      {action}
    </div>
  )
}

export function SkeletonRows({ rows = 3 }: { rows?: number }): React.ReactElement {
  return (
    <div className="skeleton-list">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-row">
          <div className="sk sk-dot" />
          <div className="sk-lines">
            <div className="sk sk-line" style={{ width: `${60 + (i % 3) * 10}%` }} />
            <div className="sk sk-line sk-line-sm" style={{ width: '34%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}
