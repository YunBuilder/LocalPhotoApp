import { useState, useEffect } from 'react'
import { api } from '../api'

function fmtSize(bytes) {
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1048576).toFixed(2) + ' MB'
}

export default function PhotoDetail({ photoId, tags, onClose, onChanged, onDeleted, toast, prevId, nextId, position, onNavigate, onOpenViewer }) {
  const [photo, setPhoto] = useState(null)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api.photo(photoId)
      .then(data => { if (alive) setPhoto(data) })
      .catch(e => { if (alive) toast(e.message, 'error') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [photoId, toast])

  // 切换图片时清空标签输入框
  useEffect(() => { setInput('') }, [photoId])

  // 键盘导航：← 上一张 / → 下一张 / Esc 关闭（输入时不劫持方向键）
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') { onClose(); return }
      const tag = (e.target.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return
      if (e.key === 'ArrowLeft' && prevId) { e.preventDefault(); onNavigate(prevId) }
      if (e.key === 'ArrowRight' && nextId) { e.preventDefault(); onNavigate(nextId) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prevId, nextId, onNavigate, onClose])

  async function addExisting(tagId) {
    const updated = await api.addTagsToPhoto(photoId, [tagId])
    setPhoto(updated); onChanged()
  }

  async function addByName(e) {
    e.preventDefault()
    const name = input.trim()
    if (!name) return
    try {
      const updated = await api.addTagsToPhoto(photoId, [], [name])
      setPhoto(updated); setInput(''); onChanged(); toast('已添加标签「' + name + '」')
    } catch (err) { toast(err.message, 'error') }
  }

  async function removeTag(tagId) {
    await api.removeTagFromPhoto(photoId, tagId)
    setPhoto(p => ({ ...p, tags: p.tags.filter(t => t.id !== tagId) }))
    onChanged()
  }

  async function removeFromIndex() {
    if (!window.confirm('从相册中移除这张图片？\n\n磁盘上的原文件会保留，之后重新导入文件夹还能再次看到。')) return
    try {
      await api.deletePhotoIndex(photoId)
      toast('已从索引移除，磁盘文件保留')
      onDeleted(photoId)
    } catch (err) { toast(err.message, 'error') }
  }

  async function removeFromDisk() {
    if (!window.confirm('⚠️ 从磁盘永久删除这张图片？\n\n文件：' + (photo?.filename || '') + '\n路径：' + (photo?.path || '') + '\n\n此操作会直接删除磁盘上的原文件，不可恢复！')) return
    if (!window.confirm('请再次确认：真的要永久删除这个磁盘文件吗？')) return
    try {
      const r = await api.deletePhotoFromDisk(photoId)
      toast(r?.note || '磁盘文件与索引均已删除')
      onDeleted(photoId)
    } catch (err) { toast(err.message, 'error') }
  }

  const available = tags.filter(t => !photo?.tags.some(pt => pt.id === t.id))

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal lg">
        <div className="modal-head">
          <h3>{photo?.filename || '图片详情'}</h3>
          <div className="detail-head-actions">
            {position && <span className="detail-position">{position.current} / {position.total}</span>}
            <button className="nav-btn" onClick={() => onNavigate(prevId)} disabled={!prevId} title="上一张 (←)">‹</button>
            <button className="nav-btn" onClick={() => onNavigate(nextId)} disabled={!nextId} title="下一张 (→)">›</button>
            <button className="nav-btn fullscreen-btn" onClick={onOpenViewer} title="全屏预览">⛶</button>
            <button className="close" onClick={onClose} title="关闭 (Esc)">×</button>
          </div>
        </div>
        <div className="modal-body">
          {loading ? <div style={{ color: 'var(--text-faint)' }}>加载中…</div> : photo && (
            <div className="detail-layout">
              <div className="detail-img-wrap">
                <img src={api.mediaUrl(photo.id)} alt={photo.filename} key={photo.id} />
                {prevId && <button className="img-nav prev" onClick={() => onNavigate(prevId)} title="上一张 (←)">‹</button>}
                {nextId && <button className="img-nav next" onClick={() => onNavigate(nextId)} title="下一张 (→)">›</button>}
              </div>
              <div className="detail-side">
                <div>
                  <h4>文件信息</h4>
                  <div className="info-table">
                    <div className="row"><span className="k">文件名</span><span className="v" title={photo.filename}>{photo.filename}</span></div>
                    <div className="row"><span className="k">尺寸</span><span className="v">{photo.width && photo.height ? photo.width + ' × ' + photo.height : '未知'}</span></div>
                    <div className="row"><span className="k">大小</span><span className="v">{fmtSize(photo.size)}</span></div>
                    <div className="row"><span className="k">修改时间</span><span className="v">{new Date(photo.mtime).toLocaleString('zh-CN')}</span></div>
                    <div className="row"><span className="k">所在文件夹</span><span className="v" title={photo.folder?.path}>{photo.folder?.name || '-'}</span></div>
                  </div>
                  <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text-faint)', wordBreak: 'break-all' }}>
                    {photo.path}
                  </div>
                </div>

                <div>
                  <h4>标签</h4>
                  <div className="tag-edit">
                    {photo.tags.map(t => (
                      <span className="t" key={t.id} style={{ background: t.color + '22', color: t.color }}>
                        <i className="tag-dot" style={{ background: t.color }}></i>
                        {t.name}
                        <span className="rm" onClick={() => removeTag(t.id)}>×</span>
                      </span>
                    ))}
                    {photo.tags.length === 0 && <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>暂无标签</span>}
                  </div>
                  <form className="add-tag-row" onSubmit={addByName}>
                    <input value={input} onChange={e => setInput(e.target.value)} placeholder="输入新标签名，回车创建" list="existing-tags" />
                    <button className="btn primary" type="submit">添加</button>
                  </form>
                  <datalist id="existing-tags">
                    {available.map(t => <option key={t.id} value={t.name} />)}
                  </datalist>
                  {available.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 11, color: 'var(--text-faint)', marginBottom: 6 }}>点击添加已有标签：</div>
                      <div className="tag-edit">
                        {available.map(t => (
                          <span className="t" key={t.id} onClick={() => addExisting(t.id)} style={{ cursor: 'pointer' }}>
                            <i className="tag-dot" style={{ background: t.color }}></i>{t.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="detail-delete-actions" style={{ marginTop: 'auto' }}>
                  <button className="btn" onClick={removeFromIndex}>从相册移除（保留文件）</button>
                  <button className="btn danger" onClick={removeFromDisk}>从磁盘删除（不可恢复）</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
