import { useState } from 'react'

const COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6']

export default function NewTagModal({ onClose, onCreate }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [error, setError] = useState('')

  function submit(e) {
    e.preventDefault()
    if (!name.trim()) return setError('请输入标签名')
    onCreate(name.trim(), color).then(() => onClose()).catch(err => setError(err.message))
  }

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal sm">
        <form onSubmit={submit}>
          <div className="modal-head">
            <h3>新建标签</h3>
            <button type="button" className="close" onClick={onClose}>×</button>
          </div>
          <div className="modal-body">
            <div className="form-field">
              <label>标签名称</label>
              <input autoFocus value={name} onChange={e => { setName(e.target.value); setError('') }} placeholder="例如：旅行、家人、工作" maxLength={40} />
            </div>
            <div className="form-field">
              <label>颜色</label>
              <div className="color-picker">
                {COLORS.map(c => (
                  <div key={c} className={'color-opt' + (color === c ? ' active' : '')}
                    style={{ background: c }} onClick={() => setColor(c)} />
                ))}
              </div>
            </div>
            {error && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{error}</div>}
          </div>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button type="submit" className="btn primary">创建标签</button>
          </div>
        </form>
      </div>
    </div>
  )
}
