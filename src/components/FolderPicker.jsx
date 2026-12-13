import { useState, useEffect } from 'react'
import { api } from '../api'

export default function FolderPicker({ onClose, onImported }) {
  const [path, setPath] = useState('')
  const [listing, setListing] = useState(null)
  const [loading, setLoading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { browse('') }, [])

  async function browse(target) {
    setLoading(true); setError('')
    try {
      const data = target ? await api.dirs(target) : null
      if (target) {
        setPath(data.current)
        setListing(data)
      } else {
        const roots = await api.roots()
        setListing({ current: '', parent: null, dirs: roots, imageCount: 0, images: [] })
      }
    } catch (e) {
      setError(e.message)
    } finally { setLoading(false) }
  }

  function goUp() {
    if (listing?.parent) browse(listing.parent)
    else browse('')
  }

  async function doImport() {
    if (!path) return setError('请先在上方选择或输入一个文件夹路径')
    setImporting(true); setError(''); setProgress(null)
    // 后台轮询进度，让用户在扫描大文件夹时能看到实时反馈，避免误以为卡死
    const timer = setInterval(async () => {
      try { setProgress(await api.importProgress()) } catch (e) {}
    }, 300)
    try {
      const result = await api.importFolder(path)
      setProgress(null)
      onImported(result)
    } catch (e) {
      setError(e.message)
    } finally {
      clearInterval(timer)
      setImporting(false)
    }
  }

  function progressText() {
    if (!progress || !progress.active) return '扫描导入中…'
    if (progress.phase === 'scan') return `扫描中… 已遍历 ${progress.scanned} 项，发现 ${progress.images} 张图片`
    if (progress.phase === 'saving') return `建立索引中… ${progress.saved} / ${progress.images} 张`
    return '扫描导入中…'
  }

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !importing) onClose() }}>
      <div className="modal sm">
        <div className="modal-head">
          <h3>导入本地文件夹</h3>
          <button className="close" onClick={onClose} disabled={importing} title={importing ? '导入进行中，请稍候' : '关闭'}>×</button>
        </div>
        <div className="modal-body">
          <div className="path-bar">
            <input
              value={path}
              onChange={e => setPath(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') browse(path) }}
              placeholder="输入文件夹路径，或从下方选择"
            />
            <button className="btn" onClick={() => browse(path)}>前往</button>
          </div>

          <div className="dir-list">
            {listing?.parent !== undefined && path && (
              <div className="dir-row" onClick={goUp}>
                <span className="ico">↑</span><span className="nm">.. 上级目录</span>
              </div>
            )}
            {loading && <div className="dir-row"><span className="nm">加载中…</span></div>}
            {!loading && listing?.dirs?.map(d => (
              <div className="dir-row" key={d.path} onDoubleClick={() => browse(d.path)} onClick={() => setPath(d.path)}>
                <span className="ico">{d.type === 'drive' ? '▣' : '📁'}</span>
                <span className="nm">{d.name}</span>
                <span className="enter">双击进入 ›</span>
              </div>
            ))}
            {!loading && listing?.dirs?.length === 0 && (
              <div className="dir-row"><span className="nm" style={{ color: 'var(--text-faint)' }}>此目录下没有子文件夹</span></div>
            )}
          </div>

          {listing?.imageCount > 0 && (
            <div className="hint">当前目录直接包含 <b>{listing.imageCount}</b> 张图片</div>
          )}
          {importing && (
            <div className="import-progress">
              <div className="import-progress-label">{progressText()}</div>
              <div className="import-progress-bar">
                <div
                  className="import-progress-fill"
                  style={{ width: progress?.phase === 'saving' && progress.images
                    ? Math.round(progress.saved / progress.images * 100) + '%'
                    : (progress?.active ? '8%' : '4%') }}
                />
              </div>
              {progress?.active && <div className="import-progress-note">大文件夹首次扫描可能需要一两分钟，请保持窗口打开，不要强制关闭。</div>}
            </div>
          )}
          {error && <div className="hint" style={{ color: 'var(--danger)' }}>{error}</div>}
          <div className="hint">
            双击文件夹进入；选中后点击「导入」。<br />
            导入会递归扫描该文件夹下所有子目录的图片（jpg/png/gif/webp/bmp 等），仅建立索引，不会移动或修改磁盘文件。
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={doImport} disabled={importing}>
            {importing ? '导入中，请稍候…' : '导入此文件夹'}
          </button>
        </div>
      </div>
    </div>
  )
}
