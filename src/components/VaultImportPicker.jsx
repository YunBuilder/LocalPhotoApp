import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'

function fmtSize(bytes) {
  if (!bytes) return ''
  if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}

/**
 * 保险箱专用导入选择器：
 * - 浏览磁盘文件夹
 * - 可直接导入当前文件夹（整体移入保险箱并隐藏）
 * - 也可勾选当前目录下的图片文件直接导入（自动创建保险箱文件夹）
 */
export default function VaultImportPicker({ onBack, onImported, onBusyChange, toast }) {
  const [path, setPath] = useState('')
  const [listing, setListing] = useState(null)
  const [loading, setLoading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importMode, setImportMode] = useState('')
  const [progress, setProgress] = useState(null)
  const [selected, setSelected] = useState(new Set())
  const [error, setError] = useState('')

  useEffect(() => { onBusyChange?.(importing) }, [importing, onBusyChange])

  const browse = useCallback(async (target) => {
    setLoading(true); setError(''); setSelected(new Set())
    try {
      if (target) {
        const data = await api.dirs(target)
        setPath(data.current)
        setListing(data)
      } else {
        const roots = await api.roots()
        setPath('')
        setListing({ current: '', parent: null, dirs: roots, imageCount: 0, images: [] })
      }
    } catch (e) {
      setError(e.message)
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { browse('') }, [browse])

  function goUp() {
    if (listing?.parent) browse(listing.parent)
    else browse('')
  }

  function toggleFile(p) {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(p) ? next.delete(p) : next.add(p)
      return next
    })
  }

  function toggleAll() {
    const images = listing?.images || []
    setSelected(prev => {
      if (prev.size === images.length) return new Set()
      return new Set(images.map(img => img.path))
    })
  }

  async function runImport(mode, invoke) {
    if (importing) return
    setImporting(true); setImportMode(mode); setError(''); setProgress(null)
    const timer = setInterval(async () => {
      try { setProgress(await api.importProgress()) } catch (e) {}
    }, 300)
    try {
      const result = await invoke()
      setProgress(null)
      onImported(result)
    } catch (e) {
      setError(e.message)
    } finally {
      clearInterval(timer)
      setImporting(false); setImportMode('')
    }
  }

  function doImportFolder() {
    if (!path) return setError('请先在上方选择或输入一个文件夹路径')
    runImport('folder', () => api.vaultImportFolder(path))
  }

  function doImportFiles() {
    const paths = [...selected]
    if (!paths.length) return setError('请先勾选要导入的图片文件')
    runImport('files', () => api.vaultImportFiles(paths))
  }

  function progressText() {
    if (!progress || !progress.active) return '正在导入保险箱…'
    if (progress.phase === 'scan') return `扫描中… 已遍历 ${progress.scanned} 项，发现 ${progress.images} 张图片`
    if (progress.phase === 'saving') return `建立索引中… ${progress.saved} / ${progress.images} 张`
    return '正在导入保险箱…'
  }

  const images = listing?.images || []

  return (
    <>
      <div className="modal-body">
        <div className="path-bar">
          <input
            value={path}
            onChange={e => setPath(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !importing) browse(path) }}
            placeholder="输入文件夹路径，或从下方选择"
            disabled={importing}
          />
          <button className="btn" onClick={() => browse(path)} disabled={importing}>前往</button>
        </div>

        <div className="dir-list">
          {listing?.parent !== undefined && path && (
            <div className="dir-row" onClick={() => !importing && goUp()}>
              <span className="ico">↑</span><span className="nm">.. 上级目录</span>
            </div>
          )}
          {loading && <div className="dir-row"><span className="nm">加载中…</span></div>}
          {!loading && listing?.dirs?.map(d => (
            <div className="dir-row" key={d.path}
              onDoubleClick={() => !importing && browse(d.path)}
              onClick={() => !importing && setPath(d.path)}>
              <span className="ico">{d.type === 'drive' ? '▣' : '📁'}</span>
              <span className="nm">{d.name}</span>
              <span className="enter">双击进入 ›</span>
            </div>
          ))}
          {!loading && listing?.dirs?.length === 0 && (
            <div className="dir-row"><span className="nm" style={{ color: 'var(--text-faint)' }}>此目录下没有子文件夹</span></div>
          )}
        </div>

        {!loading && images.length > 0 && (
          <div className="vault-pick-section">
            <div className="vault-pick-head">
              <span>当前目录图片（{images.length}{listing.imageCount > images.length ? ` / 共 ${listing.imageCount}` : ''} 张，可勾选直接导入）</span>
              <button className="btn mini" onClick={toggleAll} disabled={importing}>
                {selected.size === images.length ? '取消全选' : '全选'}
              </button>
            </div>
            <div className="pick-list">
              {images.map(img => (
                <label className={'pick-row' + (selected.has(img.path) ? ' selected' : '')} key={img.path}>
                  <input
                    type="checkbox"
                    checked={selected.has(img.path)}
                    onChange={() => toggleFile(img)}
                    disabled={importing}
                  />
                  <span className="nm" title={img.path}>{img.name}</span>
                  <span className="sz">{fmtSize(img.size)}</span>
                </label>
              ))}
            </div>
          </div>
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
            {progress?.active && <div className="import-progress-note">正在导入并设置隐藏属性，请保持窗口打开。</div>}
          </div>
        )}

        {error && <div className="hint" style={{ color: 'var(--danger)' }}>{error}</div>}
        <div className="hint">
          直接导入文件夹：<strong>保留原位置</strong>，仅使用 <code>attrib +s +h</code> 设为系统+隐藏属性；<br />
          勾选图片文件：会移动汇总到保险箱数据目录下的「直接导入-时间」文件夹。移出保险箱时取消隐藏恢复显示。
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={onBack} disabled={importing}>返回保险箱</button>
        <div style={{ flex: 1 }} />
        {images.length > 0 && (
          <button className="btn" onClick={doImportFiles} disabled={importing || selected.size === 0}>
            {importing && importMode === 'files' ? '导入中…' : `导入选中文件 (${selected.size})`}
          </button>
        )}
        <button className="btn primary" onClick={doImportFolder} disabled={importing || !path}>
          {importing && importMode === 'folder' ? '导入中，请稍候…' : '导入此文件夹'}
        </button>
      </div>
    </>
  )
}
