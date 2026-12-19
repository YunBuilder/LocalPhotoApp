import { useState, useEffect, useRef, useCallback } from 'react'
import { api } from '../api'

const MIN_SCALE = 0.25
const MAX_SCALE = 6
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export default function FullscreenViewer({ photos, index, onNavigate, onClose, toast, onPlayingChange }) {
  const [scale, setScale] = useState(1)
  const [tx, setTx] = useState(0)
  const [ty, setTy] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [sysFull, setSysFull] = useState(false)

  const containerRef = useRef(null)
  const dragRef = useRef(null)
  const indexRef = useRef(index)
  const photosRef = useRef(photos)
  indexRef.current = index
  photosRef.current = photos

  const total = photos.length
  const current = photos[index]

  const resetView = useCallback(() => { setScale(1); setTx(0); setTy(0) }, [])

  // 切换图片时复位缩放与平移
  useEffect(() => { resetView() }, [index, resetView])

  const goTo = useCallback((i) => {
    const len = photosRef.current.length
    if (!len) return
    onNavigate(((i % len) + len) % len)
  }, [onNavigate])

  const goPrev = useCallback(() => { setPlaying(false); goTo(indexRef.current - 1) }, [goTo])
  const goNext = useCallback(() => { goTo(indexRef.current + 1) }, [goTo])

  // 自动播放：用 ref 读取最新索引，避免定时器反复重建
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => { goTo(indexRef.current + 1) }, 2800)
    return () => clearInterval(timer)
  }, [playing, goTo])

  // 向宿主上报自动播放状态：自动播放期间不启动空闲自动锁定计时
  useEffect(() => {
    onPlayingChange?.(playing)
    return () => onPlayingChange?.(false)
  }, [playing, onPlayingChange])

  // 系统全屏状态同步
  useEffect(() => {
    const onFs = () => setSysFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  function toggleSystemFullscreen() {
    try {
      if (document.fullscreenElement) document.exitFullscreen?.()
      else containerRef.current?.requestFullscreen?.().catch(() => toast?.('当前环境不支持系统全屏，已使用窗口内全屏预览', 'error'))
    } catch (e) { toast?.('当前环境不支持系统全屏', 'error') }
  }

  // 以鼠标位置为中心缩放
  function zoomAt(nextScale, cx, cy) {
    setScale(prev => {
      const s = clamp(nextScale, MIN_SCALE, MAX_SCALE)
      const ratio = s / prev
      setTx(t => cx - (cx - t) * ratio)
      setTy(t => cy - (cy - t) * ratio)
      return s
    })
  }

  function zoomButton(delta) {
    const rect = containerRef.current?.getBoundingClientRect()
    zoomAt(scale * delta, (rect?.width || 0) / 2, (rect?.height || 0) / 2)
  }

  function onWheel(e) {
    e.preventDefault()
    const rect = containerRef.current.getBoundingClientRect()
    const cx = e.clientX - rect.left - rect.width / 2
    const cy = e.clientY - rect.top - rect.height / 2
    zoomAt(scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12), cx, cy)
  }

  function onPointerDown(e) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = { sx: e.clientX - tx, sy: e.clientY - ty }
  }
  function onPointerMove(e) {
    if (!dragRef.current) return
    setTx(e.clientX - dragRef.current.sx)
    setTy(e.clientY - dragRef.current.sy)
  }
  function onPointerUp(e) {
    dragRef.current = null
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch (_) {}
  }

  function onDoubleClick(e) {
    const rect = containerRef.current.getBoundingClientRect()
    const cx = e.clientX - rect.left - rect.width / 2
    const cy = e.clientY - rect.top - rect.height / 2
    if (scale > 1.05) { setScale(1); setTx(0); setTy(0) }
    else zoomAt(2.5, cx, cy)
  }

  // 键盘快捷键
  useEffect(() => {
    function onKey(e) {
      const tag = (e.target?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return
      switch (e.key) {
        case 'Escape': e.preventDefault(); onClose(); break
        case 'ArrowLeft': e.preventDefault(); goPrev(); break
        case 'ArrowRight': e.preventDefault(); goNext(); break
        case '+': case '=': e.preventDefault(); zoomButton(1.25); break
        case '-': case '_': e.preventDefault(); zoomButton(1 / 1.25); break
        case '0': e.preventDefault(); resetView(); break
        case ' ': e.preventDefault(); setPlaying(p => !p); break
        case 'f': case 'F': e.preventDefault(); toggleSystemFullscreen(); break
        default: break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!current) return null

  return (
    <div className="fs-viewer" ref={containerRef}>
      <div className="fs-topbar">
        <div className="fs-title">
          <span className="fs-fname" title={current.filename}>{current.filename}</span>
          <span className="fs-pos">{index + 1} / {total}</span>
        </div>
        <div className="fs-tools">
          <button onClick={() => zoomButton(1 / 1.25)} title="缩小 (-)">−</button>
          <span className="fs-zoom">{Math.round(scale * 100)}%</span>
          <button onClick={() => zoomButton(1.25)} title="放大 (+)">＋</button>
          <button onClick={resetView} title="适应屏幕 (0)">⤢</button>
          <span className="fs-sep" />
          <button onClick={goPrev} title="上一张 (←)">‹</button>
          <button className={playing ? 'on' : ''} onClick={() => setPlaying(p => !p)} title="自动播放 (空格)">{playing ? '❚❚' : '▶'}</button>
          <button onClick={goNext} title="下一张 (→)">›</button>
          <span className="fs-sep" />
          <button className={sysFull ? 'on' : ''} onClick={toggleSystemFullscreen} title="系统全屏 (F)">⛶</button>
          <button className="fs-close" onClick={onClose} title="关闭 (Esc)">×</button>
        </div>
      </div>

      <div
        className="fs-stage"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        <img
          src={api.mediaUrl(current.id)}
          alt={current.filename}
          draggable={false}
          style={{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }}
        />
      </div>

      {prevHint(index, total) && (
        <button className="fs-arrow left" onClick={goPrev} title="上一张 (←)">‹</button>
      )}
      <button className="fs-arrow right" onClick={goNext} title="下一张 (→)">›</button>

      <div className="fs-hint">滚轮缩放 · 拖动移动 · 双击放大 · ← → 翻页 · 空格播放 · Esc 退出</div>
    </div>
  )
}

function prevHint(index, total) { return total > 1 && index > 0 }
