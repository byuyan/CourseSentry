import React, { useState } from 'react'
import { useApp } from '../context'
import { Badge, Button, Card, SectionHead, cx, useToast } from '../components/ui'
import { Icon } from '../components/icons'

const SAMPLES = [
  {
    label: '作业通知',
    text: '【概率论与数理统计】第三章作业：下周一 18:00 前把 P78 习题 3.5—3.12 做在作业本上，周三课上交，不接受电子版。'
  },
  {
    label: '实验安排',
    text: '【云计算技术】实验四安排：下周三下午 3:00 在鉴湖校区实验楼 A-302 上机，实验报告需在实验结束后三天内提交。请提前安装 Docker。'
  },
  {
    label: '讲座改期',
    text: '@全体成员 数字经济概论课程原定今晚 19:00 的讲座因故调整，改到明天下午 5:30，地点不变（图书馆报告厅）。'
  }
]

interface IngestResult {
  sourceId: string
  kind: string
  fileName: string
  text: string
  ocr?: { confidence: number; ms: number }
  pages?: number
  warning?: string
}

export default function ImportPage(): React.ReactElement {
  const { navigate, reload, toast, settings, notices } = useApp()
  const [mode, setMode] = useState<'file' | 'text'>('file')
  const [phase, setPhase] = useState<'idle' | 'reading' | 'preview' | 'extracting'>('idle')
  const [ingest, setIngest] = useState<IngestResult | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const aiReady = !!settings?.hasKey

  const busy = phase === 'reading' || phase === 'extracting'

  const handlePick = async (): Promise<void> => {
    setError(null)
    try {
      const picked = await window.api.file.pick()
      if (picked.canceled) return
      setPhase('reading')
      const res = await window.api.ingest.file(picked.filePath)
      setIngest(res)
      setDraft(res.text || '')
      setPhase('preview')
      if (res.warning) toast(res.warning, 'info')
    } catch (e: any) {
      setPhase('idle')
      setError(e.message || '文件读取失败')
    }
  }

  const handleDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    setError(null)
    setPhase('reading')
    try {
      const bytes = await file.arrayBuffer()
      const res = await window.api.ingest.buffer(bytes, file.name)
      setIngest(res)
      setDraft(res.text || '')
      setPhase('preview')
      if (res.warning) toast(res.warning, 'info')
    } catch (err: any) {
      setPhase('idle')
      setError(err.message || '文件读取失败')
    }
  }

  const useSample = (text: string): void => {
    setMode('text')
    setIngest(null)
    setDraft(text)
    setPhase('preview')
    setError(null)
  }

  const useClipboard = async (): Promise<void> => {
    try {
      const text = await window.api.clipboard.readText()
      if (!text.trim()) {
        toast('剪贴板里没有文字，先在微信里复制通知', 'error')
        return
      }
      setMode('text')
      setIngest(null)
      setDraft(text.trim())
      setPhase('preview')
      setError(null)
      toast('已从剪贴板读取，确认一下再识别', 'ok')
    } catch (e: any) {
      toast(e.message || '读剪贴板失败', 'error')
    }
  }

  const startExtract = async (): Promise<void> => {
    if (!settings?.hasKey) {
      setError('还没有配置模型 API Key。主线就是 AI 解析通知；没有模型，这一步无法生成任务。去「设置 → AI 识别」填好再回来。')
      return
    }
    if (draft.trim().length < 6) {
      toast('通知内容太短，至少写一句完整的话', 'error')
      return
    }
    setPhase('extracting')
    setError(null)
    try {
      let sourceId = ingest?.sourceId
      if (!sourceId) {
        const res = await window.api.ingest.text(draft, '粘贴的文本')
        sourceId = res.sourceId
      }
      const notice = await window.api.notice.create({
        sourceId,
        rawText: draft,
        title: '',
        postedAt: new Date().toISOString().slice(0, 16).replace('T', 'T')
      })
      const result = await window.api.ai.extract({
        noticeId: notice.id,
        rawText: draft,
        postedAt: notice.posted_at
      })
      await reload()
      toast(`识别完成：${result.items.length} 个任务，请逐条确认`, 'ok')
      navigate('review', { noticeId: notice.id, relation: result.relation })
    } catch (e: any) {
      setPhase('preview')
      setError(e.message || '识别失败，请检查模型配置或网络')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">导入通知</h1>
          <div className="page-desc">
            截图丢进来，AI 先拆成能动手的步骤，你再点头。
          </div>
          <div className="page-tags">
            <span>
              <Icon name="image" size={12} /> 截图 OCR · 本机
            </span>
            <span>
              <Icon name="sparkles" size={12} /> AI 拆解 + 时间估算
            </span>
            <span>
              <Icon name="edit" size={12} /> 粘贴文本
            </span>
          </div>
        </div>
        <div className="page-actions">
          {aiReady ? (
            <Badge tone="success" icon="sparkles">
              模型：{settings?.model}
            </Badge>
          ) : (
            <Badge tone="warn" icon="alert">
              未配置模型
            </Badge>
          )}
        </div>
      </div>

      {!aiReady ? (
        <div className="warn-strip is-danger" style={{ marginBottom: 12 }}>
          <Icon name="alert" size={15} />
          <span style={{ flex: 1 }}>
            还没有配置模型。课讯哨兵的主线是 AI 解析通知，没有模型就不能生成任务。
          </span>
          <Button size="sm" variant="default" onClick={() => navigate('settings')}>
            去设置
          </Button>
        </div>
      ) : null}

      <Card className="panel" style={{ padding: 18 }}>
        <SectionHead
          title="选择来源"
          desc="支持截图、图片、文本型 PDF 和一段文字"
          action={
            <div className="segmented">
              <button className={cx(mode === 'file' && 'is-active')} onClick={() => setMode('file')}>
                <Icon name="image" size={14} /> 截图 / 文件
              </button>
              <button className={cx(mode === 'text' && 'is-active')} onClick={() => setMode('text')}>
                <Icon name="edit" size={14} /> 粘贴文本
              </button>
            </div>
          }
        />

        {mode === 'file' ? (
          <div
            className={cx('dropzone', dragOver && 'is-over')}
            onClick={busy ? undefined : handlePick}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            <div className="dropzone-icon">
              <Icon name={phase === 'reading' ? 'refresh' : 'import'} size={24} />
            </div>
            <div className="dropzone-title">{phase === 'reading' ? '正在读取并识别…' : '把通知截图拖到这里，或点击选择文件'}</div>
            <div className="dropzone-desc">支持截图、图片和文本型 PDF。</div>
          </div>
        ) : (
          <div>
            <textarea
              className="textarea"
              style={{ minHeight: 150 }}
              placeholder="把课程群里的通知文字粘进来，例如：本周五 23:59 前提交《平台经济调研报告》…"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                setPhase('preview')
                setIngest(null)
              }}
            />
            <div className="sample-row">
              <button className="sample-chip is-accent" onClick={useClipboard}>
                <Icon name="copy" size={12} />
                读剪贴板
              </button>
              <span style={{ fontSize: 12, color: 'var(--ink-3)', alignSelf: 'center' }}>没准备好？试试：</span>
              {SAMPLES.map((s) => (
                <button key={s.label} className="sample-chip" onClick={() => useSample(s.text)}>
                  <Icon name="sparkles" size={12} />
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {phase === 'reading' ? (
          <div className="ocr-progress" style={{ marginTop: 14 }}>
            <Icon name="refresh" size={15} />
            <span>正在本地识别截图（首次加载中文语言包会慢一些，大约 10-30 秒）</span>
            <div className="progress-track">
              <div className="progress-fill" />
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="warn-strip is-danger" style={{ marginTop: 14 }}>
            <Icon name="alert" size={15} />
            <div style={{ flex: 1 }}>
              <b>这一步没有成功：</b>
              {error}
              <div style={{ marginTop: 4, opacity: 0.85 }}>
                原文还在，检查模型配置或网络后再试。
              </div>
            </div>
            <div className="inline">
              {!aiReady ? (
                <Button size="sm" variant="default" onClick={() => navigate('settings')}>
                  去设置
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => setError(null)}>
                知道了
              </Button>
            </div>
          </div>
        ) : null}

        {(phase === 'preview' || phase === 'extracting') && draft ? (
          <div className="ingest-preview">
            <div className="inline" style={{ flexWrap: 'wrap' }}>
              {ingest ? (
                <>
                  <Badge tone="neutral" icon={ingest.kind === 'image' ? 'image' : ingest.kind === 'pdf' ? 'file' : 'file'}>
                    {ingest.fileName}
                  </Badge>
                  {ingest.ocr ? (
                    <Badge tone={ingest.ocr.confidence > 75 ? 'success' : 'warn'}>
                      OCR 置信度 {ingest.ocr.confidence}% · {(ingest.ocr.ms / 1000).toFixed(1)}s
                    </Badge>
                  ) : null}
                  {ingest.pages ? <Badge tone="neutral">{ingest.pages} 页</Badge> : null}
                </>
              ) : (
                <Badge tone="neutral" icon="edit">
                  粘贴的文本
                </Badge>
              )}
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                {draft.length} 字 · {ingest ? '可以在这里直接修正错字' : '需要改的话，直接改上面的输入框'}
              </span>
            </div>

            {ingest?.warning ? (
              <div className="warn-strip">
                <Icon name="alert" size={15} />
                <span>{ingest.warning}</span>
              </div>
            ) : null}

            {phase === 'extracting' ? (
              <div className="ocr-progress" style={{ marginTop: 4 }}>
                <Icon name="sparkles" size={15} />
                <span>正在抽取任务要素、拆解执行步骤并估算耗时…</span>
                <div className="progress-track">
                  <div className="progress-fill" />
                </div>
              </div>
            ) : null}

            {ingest ? (
              <textarea
                className="textarea"
                style={{ minHeight: 170 }}
                value={draft}
                disabled={phase === 'extracting'}
                onChange={(e) => setDraft(e.target.value)}
              />
            ) : null}

            <div className="inline" style={{ justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                下一步：核对一下，再生成任务。
              </span>
              <div className="inline">
                <Button
                  variant="ghost"
                  disabled={phase === 'extracting'}
                  onClick={() => {
                    setIngest(null)
                    setDraft('')
                    setPhase('idle')
                  }}
                >
                  重来
                </Button>
                <Button variant="primary" icon="sparkles" loading={phase === 'extracting'} onClick={startExtract}>
                  交给 AI 识别
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      <div style={{ marginTop: 14 }}>
        <Card className="panel" style={{ padding: 18 }}>
          <SectionHead
            title="最近导入"
            desc="点进去能回到确认页"
            action={
              notices.length ? (
                <Button size="sm" variant="ghost" onClick={() => navigate('admin')}>
                  打开数据后台
                </Button>
              ) : null
            }
          />
          {notices.length === 0 ? (
            <div className="import-empty-line">
              <Icon name="file" size={14} />
              <span>还没有导入记录。拖一张群通知截图进来，或者点上面的“粘贴文本”试一段。</span>
            </div>
          ) : (
            notices.slice(0, 4).map((n) => (
              <div key={n.id} className="notice-row" onClick={() => navigate('review', { noticeId: n.id })}>
                <div className="notice-icon">
                  <Icon
                    name={n.source_kind === 'image' ? 'image' : n.source_kind === 'manual' ? 'edit' : 'file'}
                    size={15}
                  />
                </div>
                <div className="notice-main">
                  <div className="notice-title">{n.title || n.raw_text.slice(0, 28)}</div>
                  <div className="notice-meta">
                    {n.course || '未标课程'} · {n.created_at.slice(5, 10).replace('-', '/')} 导入 · 生成{' '}
                    {n.task_count || 0} 个任务
                  </div>
                </div>
                {n.status === 'pending' ? (
                  <Badge tone="warn">待确认</Badge>
                ) : n.status === 'merged' ? (
                  <Badge tone="neutral">已合并</Badge>
                ) : (
                  <Badge tone="success">已入库</Badge>
                )}
              </div>
            ))
          )}
        </Card>
      </div>
    </div>
  )
}
