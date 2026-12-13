import { useState, useEffect, useCallback } from 'react'
import { api } from './api'
import FolderPicker from './components/FolderPicker'
import PhotoGrid from './components/PhotoGrid'
import PhotoDetail from './components/PhotoDetail'
import FullscreenViewer from './components/FullscreenViewer'
import NewTagModal from './components/NewTagModal'
import './styles.css'

function fmtSize(bytes) {
  if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB'
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB'
  return (bytes / 1073741824).toFixed(2) + ' GB'
}

export default function App() {
  const [photos, setPhotos] = useState([])
  const [tags, setTags] = useState([])
  const [folders, setFolders] = useState([])
  const [stats, setStats] = useState({ photos: 0, folders: 0, tags: 0, totalSize: 0 })
  const [selectedTags, setSelectedTags] = useState([])
  const [mode, setMode] = useState('any')
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState('newest')
  const [activeFolder, setActiveFolder] = useState(null)
  const [selected, setSelected] = useState(new Set())
  const [showPicker, setShowPicker] = useState(false)
  const [showNewTag, setShowNewTag] = useState(false)
  const [detailId, setDetailId] = useState(null)
  const [viewerId, setViewerId] = useState(null)
  const [toastMsg, setToastMsg] = useState(null)
  const [loading, setLoading] = useState(false)

  const toast = useCallback((msg, type = 'success') => {
    setToastMsg({ msg, type })
    setTimeout(() => setToastMsg(null), 2600)
  }, [])

  const loadPhotos = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.photos({ tags: selectedTags, mode, search, folder: activeFolder, sort })
      setPhotos(data.photos)
    } catch (e) { toast(e.message, 'error') }
    finally { setLoading(false) }
  }, [selectedTags, mode, search, activeFolder, sort, toast])

  const loadMeta = useCallback(async () => {
    try {
      const [t, f, s] = await Promise.all([api.tags(), api.folders(), api.stats()])
      setTags(t); setFolders(f); setStats(s)
    } catch (e) { toast(e.message, 'error') }
  }, [toast])

  useEffect(() => { loadMeta() }, [loadMeta])
  useEffect(() => { const timer = setTimeout(loadPhotos, 250); return () => clearTimeout(timer) }, [loadPhotos])

  // Electron 原生菜单触发导入
  useEffect(() => {
    if (!window.electronAPI?.onImport) return
    const off = window.electronAPI.onImport(() => setShowPicker(true))
    return () => off?.()
  }, [])
  useEffect(() => { setSearch(searchInput) }, [searchInput])

  function toggleTag(id) {
    setSelectedTags(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function toggleSelect(id) {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  async function handleImported(result) {
    setShowPicker(false)
    toast(`导入完成：新增 ${result.added}，更新 ${result.updated}，跳过 ${result.skipped}`)
    await loadMeta()
    setActiveFolder(result.folder.id)
    loadPhotos()
  }

  async function handleCreateTag(name, color) {
    await api.createTag(name, color)
    await loadMeta()
    toast('标签「' + name + '」已创建')
  }

  async function handleDeleteTag(tag) {
    if (!window.confirm(`删除标签「${tag.name}」？图片上的该标签也会一并移除。`)) return
    await api.deleteTag(tag.id)
    setSelectedTags(prev => prev.filter(x => x !== tag.id))
    await loadMeta(); loadPhotos()
    toast('标签已删除')
  }

  async function handleDeleteFolder(folder) {
    if (!window.confirm(`从相册中移除文件夹「${folder.name}」？\n\n磁盘上的文件夹和照片会保留，重新导入还能再次看到。`)) return
    try {
      await api.deleteFolder(folder.id)
      if (activeFolder === folder.id) setActiveFolder(null)
      await loadMeta(); loadPhotos()
      toast('已移除文件夹索引，磁盘文件夹保留')
    } catch (e) { toast(e.message, 'error') }
  }

  async function handleDeleteFolderDisk(folder) {
    const msg = `⚠️ 从磁盘永久删除文件夹「${folder.name}」？\n\n路径：${folder.path}\n\n该文件夹及其中的所有文件（含 ${folder.photo_count} 张已索引照片）都会被永久删除，不可恢复！`
    if (!window.confirm(msg)) return
    if (!window.confirm('请再次确认：真的要永久删除整个磁盘文件夹吗？此操作不可恢复。')) return
    try {
      const r = await api.deleteFolderFromDisk(folder.id)
      if (activeFolder === folder.id) setActiveFolder(null)
      setDetailId(null); setViewerId(null)
      await loadMeta(); loadPhotos()
      toast(r?.note || '文件夹已从磁盘永久删除')
    } catch (e) { toast(e.message, 'error') }
  }

  async function batchApply(tagId) {
    if (!tagId) return
    await api.batchAddTags([...selected], [Number(tagId)])
    setSelected(new Set())
    await loadMeta(); loadPhotos()
    toast('批量打标签完成')
  }

  async function batchRemove(fromDisk) {
    const ids = [...selected]
    if (!ids.length) return
    const msg = fromDisk
      ? `⚠️ 从磁盘永久删除选中的 ${ids.length} 张图片？\n\n将直接删除磁盘上的原文件，不可恢复！`
      : `从相册中移除选中的 ${ids.length} 张图片？\n\n磁盘文件会保留。`
    if (!window.confirm(msg)) return
    if (fromDisk && !window.confirm('请再次确认：真的要永久删除这 ' + ids.length + ' 个磁盘文件吗？')) return
    try {
      const r = await api.batchDeletePhotos(ids, fromDisk)
      setSelected(new Set())
      setDetailId(null); setViewerId(null)
      await loadMeta(); loadPhotos()
      toast(fromDisk
        ? `已删除 ${r.diskDeleted} 个磁盘文件，移除 ${r.removed} 条索引${r.failed ? '，失败 ' + r.failed + ' 个' : ''}`
        : `已从相册移除 ${r.removed} 张图片`)
    } catch (e) { toast(e.message, 'error') }
  }

  const folderName = folders.find(f => f.id === activeFolder)?.name

  // 当前详情图片在过滤后列表中的位置，用于上一张/下一张导航
  const detailIndex = detailId ? photos.findIndex(p => p.id === detailId) : -1

  // 全屏查看：以索引导航，支持自动播放循环到首尾
  const viewerIndex = viewerId ? photos.findIndex(p => p.id === viewerId) : -1
  function openViewer(id) { setDetailId(null); setViewerId(id) }
  function navigateViewer(i) {
    const p = photos[i]
    if (p) setViewerId(p.id)
  }

  return (
    <div className="app">
      {/* 侧边栏 */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">▣</div>
          <div>
            <h1>相册系统</h1>
            <span>Local Photo Album</span>
          </div>
        </div>

        <div className="side-section">
          <button className="import-btn" onClick={() => setShowPicker(true)}>＋ 导入文件夹</button>
        </div>

        <div className="side-section">
          <div className="side-title">文件夹 <span className="count">{folders.length}</span></div>
          <div className="folder-item" onClick={() => setActiveFolder(null)} style={!activeFolder ? { background: 'var(--accent-soft)', color: 'var(--accent-hover)' } : {}}>
            <span>▦</span><span className="name">全部图片</span><span className="badge">{stats.photos}</span>
          </div>
          {folders.map(f => (
            <div key={f.id} className={'folder-item' + (activeFolder === f.id ? ' active' : '')} onClick={() => setActiveFolder(f.id)}>
              <span>📁</span><span className="name" title={f.path}>{f.name}</span>
              <span className="badge">{f.photo_count}</span>
              <span className="tag-actions folder-actions">
                <button onClick={e => { e.stopPropagation(); handleDeleteFolder(f) }} title="从相册移除（保留磁盘文件夹）">⊘</button>
                <button className="danger" onClick={e => { e.stopPropagation(); handleDeleteFolderDisk(f) }} title="从磁盘删除整个文件夹（不可恢复）">✕</button>
              </span>
            </div>
          ))}
        </div>

        <div className="side-section">
          <div className="side-title">
            标签 <span className="count">{tags.length}</span>
            <button className="btn" style={{ padding: '2px 7px', fontSize: 12 }} onClick={() => setShowNewTag(true)}>＋</button>
          </div>
          {tags.map(t => (
            <div key={t.id} className={'tag-item' + (selectedTags.includes(t.id) ? ' active' : '')} onClick={() => toggleTag(t.id)}>
              <i className="tag-dot" style={{ background: t.color }}></i>
              <span className="name">{t.name}</span>
              <span className="badge">{t.count}</span>
              <span className="tag-actions">
                <button onClick={e => { e.stopPropagation(); handleDeleteTag(t) }} title="删除标签">×</button>
              </span>
            </div>
          ))}
          {tags.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-faint)', padding: '4px 9px' }}>还没有标签</div>}
        </div>

        <div className="side-footer">
          <div className="stat-row"><span>图片</span><span>{stats.photos}</span></div>
          <div className="stat-row"><span>标签</span><span>{stats.tags}</span></div>
          <div className="stat-row"><span>占用</span><span>{fmtSize(stats.totalSize)}</span></div>
        </div>
      </aside>

      {/* 主区 */}
      <main className="main">
        <div className="toolbar">
          <h2>{folderName || '全部图片'}</h2>
          <span className="sub">{photos.length} 张{loading ? ' · 加载中…' : ''}</span>
          <div className="spacer" />
          <div className="search-box">
            <span className="icon">⌕</span>
            <input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder="搜索文件名…" />
          </div>
          {selectedTags.length > 1 && (
            <div className="mode-toggle">
              <button className={mode === 'any' ? 'active' : ''} onClick={() => setMode('any')}>任一</button>
              <button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>全部</button>
            </div>
          )}
          <select className="sort" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="newest">最新修改</option>
            <option value="oldest">最早修改</option>
            <option value="name">文件名</option>
            <option value="size">文件大小</option>
          </select>
        </div>

        {selectedTags.length > 0 && (
          <div className="filter-bar">
            <span className="label">筛选：</span>
            {selectedTags.map(id => {
              const t = tags.find(x => x.id === id)
              if (!t) return null
              return (
                <span className="chip active" key={id} onClick={() => toggleTag(id)}>
                  <i className="tag-dot" style={{ background: t.color }}></i>{t.name}<span className="x">×</span>
                </span>
              )
            })}
            <span className="chip" onClick={() => setSelectedTags([])}>清除全部</span>
          </div>
        )}

        <div className="grid-wrap">
          <PhotoGrid photos={photos} selected={selected} onToggle={toggleSelect} onOpen={p => setDetailId(p.id)} onOpenViewer={p => openViewer(p.id)} tags={tags} />
        </div>
      </main>

      {/* 批量操作条 */}
      {selected.size > 0 && (
        <div className="batch-bar">
          <span>已选 <span className="n">{selected.size}</span> 张</span>
          <select defaultValue="" onChange={e => { batchApply(e.target.value); e.target.value = '' }}>
            <option value="">批量添加标签…</option>
            {tags.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button className="btn" onClick={() => batchRemove(false)} title="仅移除索引，保留磁盘文件">移除索引</button>
          <button className="btn danger" onClick={() => batchRemove(true)} title="删除磁盘原文件，不可恢复">删除文件</button>
          <button className="btn" onClick={() => setSelected(new Set())}>取消选择</button>
        </div>
      )}

      {showPicker && <FolderPicker onClose={() => setShowPicker(false)} onImported={handleImported} />}
      {showNewTag && <NewTagModal onClose={() => setShowNewTag(false)} onCreate={handleCreateTag} />}
      {detailId && <PhotoDetail
        photoId={detailId}
        tags={tags}
        onClose={() => setDetailId(null)}
        onChanged={() => { loadMeta(); loadPhotos() }}
        toast={toast}
        prevId={detailIndex > 0 ? photos[detailIndex - 1].id : null}
        nextId={detailIndex >= 0 && detailIndex < photos.length - 1 ? photos[detailIndex + 1].id : null}
        position={detailIndex >= 0 ? { current: detailIndex + 1, total: photos.length } : null}
        onNavigate={id => setDetailId(id)}
        onOpenViewer={() => openViewer(detailId)}
      />}
      {viewerIndex >= 0 && <FullscreenViewer
        photos={photos}
        index={viewerIndex}
        onNavigate={navigateViewer}
        onClose={() => setViewerId(null)}
        toast={toast}
      />}
      {toastMsg && <div className={'toast ' + toastMsg.type}>{toastMsg.msg}</div>}
    </div>
  )
}
