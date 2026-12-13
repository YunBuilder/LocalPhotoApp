import { api } from '../api'

function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}

export default function PhotoGrid({ photos, selected, onToggle, onOpen, onOpenViewer, tags }) {
  if (!photos.length) {
    return (
      <div className="empty">
        <div className="big">▧</div>
        <h3>没有找到图片</h3>
        <p>点击左侧「导入文件夹」来加载本地磁盘上的照片，或调整当前的筛选条件。</p>
      </div>
    )
  }

  const tagMap = new Map(tags.map(t => [t.id, t]))

  return (
    <div className="grid">
      {photos.map(p => {
        const isSel = selected.has(p.id)
        return (
          <div
            key={p.id}
            className={'card' + (isSel ? ' selected' : '')}
            onClick={e => {
              if (e.ctrlKey || e.metaKey || e.shiftKey) onToggle(p.id)
              else onOpen(p)
            }}
            title={p.path}
          >
            <div className="check" onClick={e => { e.stopPropagation(); onToggle(p.id) }}>
              {isSel ? '✓' : ''}
            </div>
            <button className="card-fullscreen" onClick={e => { e.stopPropagation(); onOpenViewer?.(p) }} title="全屏预览">⛶</button>
            <img className="thumb" src={api.mediaUrl(p.id)} alt={p.filename} loading="lazy" />
            <div className="info">
              <div className="fname">{p.filename}</div>
              <div className="meta">
                <span>{p.width && p.height ? `${p.width}×${p.height}` : fmtSize(p.size)}</span>
                <span>{new Date(p.mtime).toLocaleDateString('zh-CN')}</span>
              </div>
              <div className="tag-list">
                {p.tags.map(t => (
                  <span className="mini-tag" key={t.id}>
                    <i className="tag-dot" style={{ background: t.color }}></i>{t.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
