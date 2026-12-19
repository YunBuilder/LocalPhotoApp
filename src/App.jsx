import { useState, useEffect, useCallback } from 'react'
import { api } from './api'
import FolderPicker from './components/FolderPicker'
import PhotoGrid from './components/PhotoGrid'
import PhotoDetail from './components/PhotoDetail'
import FullscreenViewer from './components/FullscreenViewer'
import NewTagModal from './components/NewTagModal'
import VaultModal from './components/VaultModal'
import SettingsModal from './components/SettingsModal'
import StartupLock from './components/StartupLock'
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
  // 保险箱
  const [vaultInfo, setVaultInfo] = useState({ configured: false, unlocked: false })
  const [vaultFolders, setVaultFolders] = useState([])
  const [showVault, setShowVault] = useState(false)
  const [pendingVaultFolder, setPendingVaultFolder] = useState(null)
  // 开机密码：checking -> locked | ready
  const [bootState, setBootState] = useState('checking')
  const [startupConfigured, setStartupConfigured] = useState(false)
  const [lockReason, setLockReason] = useState('')
  const [autoLockMinutes, setAutoLockMinutes] = useState(0)
  const [autoPlayActive, setAutoPlayActive] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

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

  const loadVaultFolders = useCallback(async () => {
    try {
      setVaultFolders(await api.vaultFolders())
    } catch (e) {
      setVaultFolders([])
    }
  }, [])

  // 启动校验：仅在通过开机密码后才加载业务数据，避免锁屏期间发出被拒绝的请求
  useEffect(() => {
    const saved = sessionStorage.getItem('startup_token')
    if (saved) api.setStartupToken(saved)
    api.settingsStatus().then(s => {
      setStartupConfigured(!!s.configured)
      setAutoLockMinutes(Number(s.autoLockMinutes) || 0)
      if (s.configured && !s.unlocked) {
        api.setStartupToken(null)
        sessionStorage.removeItem('startup_token')
        setBootState('locked')
      } else {
        setBootState('ready')
      }
    }).catch(() => {
      // 服务不可用时仍显示主界面，由业务请求给出连接错误提示
      setBootState('ready')
    })
  }, [])

  function handleStartupUnlocked(token) {
    api.setStartupToken(token)
    sessionStorage.setItem('startup_token', token)
    setStartupConfigured(true)
    setLockReason('')
    setBootState('ready')
    toast('欢迎回来')
  }

  // 服务重启等导致开机会话失效时回到锁屏
  useEffect(() => {
    const onLocked = () => {
      setStartupConfigured(true)
      setBootState('locked')
      setShowSettings(false)
      setShowVault(false)
    }
    window.addEventListener('startup-locked', onLocked)
    return () => window.removeEventListener('startup-locked', onLocked)
  }, [])

  useEffect(() => { if (bootState === 'ready') loadMeta() }, [loadMeta, bootState])
  useEffect(() => {
    if (bootState !== 'ready') return
    const timer = setTimeout(loadPhotos, 250)
    return () => clearTimeout(timer)
  }, [loadPhotos, bootState])

  // 启动时恢复保险箱会话（仅当前标签页/窗口有效）
  useEffect(() => {
    if (bootState !== 'ready') return
    const saved = sessionStorage.getItem('vault_token')
    if (saved) api.setVaultToken(saved)
    api.vaultStatus().then(s => {
      setVaultInfo({ configured: !!s.configured, unlocked: !!s.unlocked })
      if (s.unlocked) loadVaultFolders()
      else {
        api.setVaultToken(null)
        sessionStorage.removeItem('vault_token')
      }
    }).catch(() => {})
  }, [loadVaultFolders, bootState])

  // 页面关闭/刷新时视为关闭保险箱：通知后端锁定并重新隐藏临时显示的文件夹
  useEffect(() => {
    if (!vaultInfo.unlocked) return
    const onUnload = () => {
      try {
        if (navigator.sendBeacon) navigator.sendBeacon('/api/vault/lock')
        else fetch('/api/vault/lock', { method: 'POST', keepalive: true })
      } catch (e) {}
    }
    window.addEventListener('pagehide', onUnload)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('pagehide', onUnload)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [vaultInfo.unlocked])

  // Electron 原生菜单触发导入
  useEffect(() => {
    if (!window.electronAPI?.onImport) return
    const off = window.electronAPI.onImport(() => setShowPicker(true))
    return () => off?.()
  }, [])
  useEffect(() => {
    if (!window.electronAPI?.onSettings) return
    const off = window.electronAPI.onSettings(() => setShowSettings(true))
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

  // ---------- 保险箱 ----------
  async function refreshVaultData() {
    await loadVaultFolders()
    await loadMeta()
    loadPhotos()
  }

  function handleVaultUnlocked(token) {
    api.setVaultToken(token)
    sessionStorage.setItem('vault_token', token)
    setVaultInfo({ configured: true, unlocked: true })
    loadVaultFolders()
    toast('保险箱已解锁')
  }

  async function handleVaultLock() {
    try { await api.vaultLock() } catch (e) { toast(e.message, 'error') }
    api.setVaultToken(null)
    sessionStorage.removeItem('vault_token')
    const wasVaultFolder = vaultFolders.some(f => f.id === activeFolder)
    setVaultInfo(prev => ({ configured: prev.configured, unlocked: false }))
    setVaultFolders([])
    if (wasVaultFolder) setActiveFolder(null)
    setSelected(new Set())
    setDetailId(null); setViewerId(null)
    setShowVault(false)
    setPendingVaultFolder(null)
    toast('保险箱已锁定，临时显示的文件夹已重新隐藏')
  }

  async function doMoveToVault(folder) {
    try {
      const r = await api.vaultMoveIn(folder.id)
      toast(r.warning || `已移入保险箱：${folder.name}（原位置已设为系统+隐藏）`)
      if (activeFolder === folder.id) setActiveFolder(null)
      setDetailId(null); setViewerId(null)
      await refreshVaultData()
    } catch (e) {
      toast(e.message, 'error')
    }
  }

  function handleMoveToVault(folder) {
    const msg = `将文件夹「${folder.name}」移入保险箱？\n\n文件夹保持在原位置不变，仅执行 attrib +s +h 设为系统+隐藏属性，主相册不再显示（标签保留）。\n\n位置：${folder.path}`
    if (!window.confirm(msg)) return
    if (!vaultInfo.unlocked) {
      setPendingVaultFolder(folder)
      setShowVault(true)
      return
    }
    doMoveToVault(folder)
  }

  // 解锁后自动执行此前点击的“移入保险箱”
  useEffect(() => {
    if (!vaultInfo.unlocked || !pendingVaultFolder) return
    const folder = pendingVaultFolder
    setPendingVaultFolder(null)
    doMoveToVault(folder)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultInfo.unlocked, pendingVaultFolder])

  function handleEnterVaultFolder(folder) {
    setShowVault(false)
    setSelected(new Set())
    setDetailId(null); setViewerId(null)
    setActiveFolder(folder.id)
  }

  function handleVaultFolderGone(id) {
    if (activeFolder === id) setActiveFolder(null)
    setDetailId(null); setViewerId(null)
    setSelected(new Set())
  }

  // ---------- 系统设置 ----------
  function handleStartupConfigChanged(flag, token) {
    setStartupConfigured(!!flag)
    api.setStartupToken(token || null)
    if (token) sessionStorage.setItem('startup_token', token)
    else sessionStorage.removeItem('startup_token')
  }

  function handleStartupLock() {
    api.setStartupToken(null)
    sessionStorage.removeItem('startup_token')
    api.setVaultToken(null)
    sessionStorage.removeItem('vault_token')
    setVaultInfo(prev => ({ configured: prev.configured, unlocked: false }))
    setVaultFolders([])
    setShowSettings(false); setShowVault(false)
    setDetailId(null); setViewerId(null); setSelected(new Set())
    setActiveFolder(null)
    setAutoPlayActive(false)
    setBootState('locked')
  }

  function handleAutoLockChanged(minutes) {
    setAutoLockMinutes(Number(minutes) || 0)
  }

  // 空闲自动锁定：仅在开机密码启用、设置了超时，且不在自动播放模式时计时。
  // 到时先清除服务端会话（使所有窗口/接口失效），再回到开机密码界面。
  useEffect(() => {
    if (bootState !== 'ready' || !startupConfigured || !autoLockMinutes || autoPlayActive) return
    const EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'click']
    let timer = null
    const lock = async () => {
      try { await api.settingsLock() } catch (e) {}
      setLockReason('长时间无操作，已自动锁定，请重新输入开机密码。')
      handleStartupLock()
    }
    const reset = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(lock, autoLockMinutes * 60000)
    }
    EVENTS.forEach(ev => document.addEventListener(ev, reset, { passive: true }))
    document.addEventListener('scroll', reset, true)
    window.addEventListener('focus', reset)
    reset()
    return () => {
      if (timer) clearTimeout(timer)
      EVENTS.forEach(ev => document.removeEventListener(ev, reset))
      document.removeEventListener('scroll', reset, true)
      window.removeEventListener('focus', reset)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootState, startupConfigured, autoLockMinutes, autoPlayActive])

  // 详情弹框内删除图片后不关闭弹框：自动切到下一张（无下一张则上一张，列表空了才关闭）
  function handlePhotoDeleted(id) {
    const idx = photos.findIndex(p => p.id === id)
    const next = idx >= 0 ? (photos[idx + 1] || photos[idx - 1] || null) : null
    setDetailId(next ? next.id : null)
    setSelected(prev => { const s = new Set(prev); s.delete(id); return s })
    // 先从当前列表移除，避免刷新期间上一张/下一张仍指向已删除的图片
    setPhotos(prev => prev.filter(p => p.id !== id))
    loadMeta(); loadPhotos()
  }

  const activeVaultFolder = vaultFolders.find(f => f.id === activeFolder)
  const viewingVault = !!activeVaultFolder
  const folderName = folders.find(f => f.id === activeFolder)?.name || activeVaultFolder?.name

  // 当前详情图片在过滤后列表中的位置，用于上一张/下一张导航
  const detailIndex = detailId ? photos.findIndex(p => p.id === detailId) : -1

  // 全屏查看：以索引导航，支持自动播放循环到首尾
  const viewerIndex = viewerId ? photos.findIndex(p => p.id === viewerId) : -1
  function openViewer(id) { setDetailId(null); setViewerId(id) }
  function navigateViewer(i) {
    const p = photos[i]
    if (p) setViewerId(p.id)
  }

  if (bootState === 'checking') {
    return <div className="boot-checking">正在启动相册系统…</div>
  }
  if (bootState === 'locked') {
    return <StartupLock onUnlocked={handleStartupUnlocked} reason={lockReason} />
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
                <button onClick={e => { e.stopPropagation(); handleMoveToVault(f) }} title="移入保险箱（设为系统+隐藏）">🔒</button>
                <button onClick={e => { e.stopPropagation(); handleDeleteFolder(f) }} title="从相册移除（保留磁盘文件夹）">⊘</button>
                <button className="danger" onClick={e => { e.stopPropagation(); handleDeleteFolderDisk(f) }} title="从磁盘删除整个文件夹（不可恢复）">✕</button>
              </span>
            </div>
          ))}
        </div>

        <div className="side-section vault-section">
          <div className="side-title">
            <span>保险箱</span>
            <span className="vault-title-right">
              {vaultInfo.unlocked
                ? <span className="vault-pill unlocked">已解锁</span>
                : <span className="vault-pill">已锁定</span>}
            </span>
          </div>
          {!vaultInfo.unlocked ? (
            <div className="folder-item vault-entry" onClick={() => setShowVault(true)}>
              <span>🔐</span><span className="name">打开保险箱</span>
            </div>
          ) : (
            <>
              <div className="folder-item vault-entry" onClick={() => setShowVault(true)}>
                <span>🗄</span><span className="name">管理 / 导入…</span>
              </div>
              {vaultFolders.map(f => (
                <div key={'vault-' + f.id} title={f.path}
                  className={'folder-item vault-folder' + (activeFolder === f.id ? ' active' : '')}
                  onClick={() => setActiveFolder(f.id)}>
                  <span>📁</span><span className="name">{f.name}</span>
                  <span className="badge">{f.photo_count}</span>
                </div>
              ))}
              {vaultFolders.length === 0 && <div className="vault-empty-tip">保险箱是空的</div>}
            </>
          )}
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

        <div className="side-section settings-side-section">
          <div className="side-title">系统</div>
          <div className="folder-item" onClick={() => setShowSettings(true)}>
            <span>⚙</span><span className="name">系统设置</span>
            {startupConfigured && (
              <span className="vault-pill unlocked" title={autoLockMinutes ? `无操作 ${autoLockMinutes} 分钟后自动锁定` : '开机密码已启用'}>
                {autoLockMinutes ? `自动锁定 ${autoLockMinutes}分` : '开机密码'}
              </span>
            )}
          </div>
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
          <h2>
            {viewingVault ? '🔐 ' : ''}{folderName || '全部图片'}
            {viewingVault && <span className="vault-badge">保险箱</span>}
          </h2>
          <span className="sub">{photos.length} 张{loading ? ' · 加载中…' : ''}</span>
          {viewingVault && (
            <button className="btn mini" onClick={() => { if (window.confirm('锁定保险箱？\n\n临时在磁盘显示的文件夹会被重新隐藏。')) handleVaultLock() }}>锁定保险箱</button>
          )}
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
      {showSettings && <SettingsModal
        configured={startupConfigured}
        autoLockMinutes={autoLockMinutes}
        onConfigChanged={handleStartupConfigChanged}
        onAutoLockChanged={handleAutoLockChanged}
        onLock={handleStartupLock}
        onClose={() => setShowSettings(false)}
        toast={toast}
      />}
      {showVault && <VaultModal
        vaultInfo={vaultInfo}
        vaultFolders={vaultFolders}
        pendingFolderName={pendingVaultFolder?.name}
        onUnlocked={handleVaultUnlocked}
        onLockAndClose={handleVaultLock}
        onClose={() => { setShowVault(false); setPendingVaultFolder(null) }}
        onEnterFolder={handleEnterVaultFolder}
        onFolderGone={handleVaultFolderGone}
        onVaultChanged={refreshVaultData}
        toast={toast}
      />}
      {detailId && <PhotoDetail
        photoId={detailId}
        tags={tags}
        onClose={() => setDetailId(null)}
        onChanged={() => { loadMeta(); loadPhotos() }}
        onDeleted={handlePhotoDeleted}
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
        onPlayingChange={setAutoPlayActive}
        toast={toast}
      />}
      {toastMsg && <div className={'toast ' + toastMsg.type}>{toastMsg.msg}</div>}
    </div>
  )
}
