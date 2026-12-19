import { useState, useEffect } from 'react'
import { api } from '../api'
import VaultImportPicker from './VaultImportPicker'

function fmtSize(bytes) {
  if (!bytes) return '0 KB'
  if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB'
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB'
  return (bytes / 1073741824).toFixed(2) + ' GB'
}

export default function VaultModal({
  vaultInfo,
  vaultFolders,
  pendingFolderName,
  onUnlocked,
  onLockAndClose,
  onClose,
  onEnterFolder,
  onFolderGone,
  onVaultChanged,
  toast
}) {
  const [mode, setMode] = useState('list') // list | import
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pickerBusy, setPickerBusy] = useState(false)

  const unlocked = vaultInfo.unlocked

  useEffect(() => {
    if (unlocked) { setMode('list'); setPassword(''); setConfirm(''); setError('') }
  }, [unlocked])

  useEffect(() => { if (!unlocked) setMode('list') }, [unlocked])

  function closeAction() {
    if (pickerBusy) return
    if (unlocked) onLockAndClose()
    else onClose()
  }

  async function submitSetup(e) {
    e.preventDefault()
    if (busy) return
    if (password.length < 4) return setError('密码至少需要 4 位')
    if (password !== confirm) return setError('两次输入的密码不一致')
    setBusy(true); setError('')
    try {
      const r = await api.vaultSetup(password)
      onUnlocked(r.token)
    } catch (err) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  async function submitUnlock(e) {
    e.preventDefault()
    if (busy) return
    if (!password) return setError('请输入保险箱密码')
    setBusy(true); setError('')
    try {
      const r = await api.vaultUnlock(password)
      onUnlocked(r.token)
    } catch (err) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  async function toggleReveal(folder) {
    try {
      if (folder.temp_shown) {
        await api.vaultHide(folder.id)
        toast('已重新隐藏文件夹：' + folder.name)
      } else {
        const r = await api.vaultReveal(folder.id)
        toast('已在磁盘临时显示：' + (r.path || folder.path) + '（锁定保险箱时会自动隐藏）')
      }
      await onVaultChanged()
    } catch (e) { toast(e.message, 'error') }
  }

  async function moveOut(folder) {
    const msg = `将文件夹「${folder.name}」移出保险箱？\n\n文件夹仍在原位置（${folder.path}），移出时执行 attrib -s -h 取消系统+隐藏属性，使其在磁盘上正常显示，并重新回到主相册。`
    if (!window.confirm(msg)) return
    try {
      const r = await api.vaultMoveOut(folder.id)
      toast('已移出保险箱：' + r.path)
      onFolderGone(folder.id)
      await onVaultChanged()
    } catch (e) { toast(e.message, 'error') }
  }

  async function removeFolder(folder) {
    if (!window.confirm(`⚠️ 从保险箱永久删除文件夹「${folder.name}」？\n\n路径：${folder.path}\n\n该文件夹及其中所有文件都会被永久删除，不可恢复！`)) return
    if (!window.confirm('请再次确认：真的要永久删除整个文件夹吗？')) return
    try {
      const r = await api.vaultDeleteFolder(folder.id)
      toast(r?.note || '文件夹已永久删除')
      onFolderGone(folder.id)
      await onVaultChanged()
    } catch (e) { toast(e.message, 'error') }
  }

  async function handleImported(result) {
    const summary = result.added > 0
      ? `已导入保险箱：新增 ${result.added} 张图片`
      : `已移入保险箱：${result.folder?.name || '文件夹'}`
    toast(summary)
    setMode('list')
    await onVaultChanged()
  }

  const modalClass = unlocked && mode === 'import' ? 'modal lg' : (unlocked ? 'modal md' : 'modal sm')
  const title = !vaultInfo.configured
    ? '设置保险箱密码'
    : !unlocked
      ? '解锁保险箱'
      : mode === 'import'
        ? '导入到保险箱'
        : '保险箱'

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy && !pickerBusy) closeAction() }}>
      <div className={modalClass}>
        <div className="modal-head">
          <h3>
            {unlocked ? '🔐 ' : '🔒 '}{title}
            {unlocked && <span className="vault-unlocked-pill">已解锁</span>}
          </h3>
          <button className="close" onClick={closeAction} disabled={busy || pickerBusy}
            title={unlocked ? '锁定并关闭保险箱' : '关闭'}>×</button>
        </div>

        {!vaultInfo.configured && (
          <form onSubmit={submitSetup}>
            <div className="modal-body">
              <div className="vault-auth-icon">🔐</div>
              <p className="vault-auth-desc">
                首次使用保险箱需要设置一个密码。之后每次打开保险箱都需要输入该密码。
              </p>
              <div className="form-field">
                <label>设置密码（至少 4 位）</label>
                <input type="password" autoFocus value={password}
                  onChange={e => { setPassword(e.target.value); setError('') }}
                  placeholder="请输入密码" maxLength={128} />
              </div>
              <div className="form-field">
                <label>确认密码</label>
                <input type="password" value={confirm}
                  onChange={e => { setConfirm(e.target.value); setError('') }}
                  placeholder="请再次输入密码" maxLength={128} />
              </div>
              {pendingFolderName && (
                <div className="vault-pending-hint">设置完成后将自动把文件夹「{pendingFolderName}」移入保险箱</div>
              )}
              {error && <div className="vault-error">{error}</div>}
              <div className="vault-note">
                密码仅以加盐哈希形式保存在本机数据库，不会上传；忘记密码无法找回，请务必牢记。
              </div>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? '设置中…' : '设置并进入保险箱'}</button>
            </div>
          </form>
        )}

        {vaultInfo.configured && !unlocked && (
          <form onSubmit={submitUnlock}>
            <div className="modal-body">
              <div className="vault-auth-icon">🔒</div>
              <p className="vault-auth-desc">保险箱已锁定，请输入密码解锁。</p>
              <div className="form-field">
                <label>保险箱密码</label>
                <input type="password" autoFocus value={password}
                  onChange={e => { setPassword(e.target.value); setError('') }}
                  placeholder="请输入保险箱密码" maxLength={128} />
              </div>
              {pendingFolderName && (
                <div className="vault-pending-hint">解锁后将自动把文件夹「{pendingFolderName}」移入保险箱</div>
              )}
              {error && <div className="vault-error">{error}</div>}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? '验证中…' : '解锁'}</button>
            </div>
          </form>
        )}

        {unlocked && mode === 'import' && (
          <VaultImportPicker
            onBack={() => setMode('list')}
            onImported={handleImported}
            onBusyChange={setPickerBusy}
            toast={toast}
          />
        )}

        {unlocked && mode === 'list' && (
          <>
            <div className="modal-body">
              {vaultFolders.length === 0 ? (
                <div className="vault-empty">
                  <div className="big">🗄</div>
                  <h4>保险箱还是空的</h4>
                  <p>可以点击下方「导入到保险箱」直接从磁盘导入文件/文件夹，或在主相册的文件夹上点击 🔒 移入保险箱。</p>
                </div>
              ) : (
                <div className="vault-list">
                  {vaultFolders.map(f => (
                    <div className="vault-row" key={f.id}>
                      <div className="vault-row-main">
                        <div className="vault-folder-name" title={f.path}>
                          📁 {f.name}
                          {f.temp_shown ? <span className="reveal-badge">磁盘已临时显示</span> : <span className="hidden-badge">系统+隐藏</span>}
                        </div>
                        <div className="vault-folder-meta">{f.photo_count} 张图片 · {fmtSize(f.total_size)}</div>
                        <div className="vault-folder-path" title={f.path}>{f.path}</div>
                        {f.origin_path && <div className="vault-folder-origin" title={f.origin_path}>原位置：{f.origin_path}</div>}
                      </div>
                      <div className="vault-row-actions">
                        <button className="btn" onClick={() => onEnterFolder(f)}>浏览图片</button>
                        <button className={'btn' + (f.temp_shown ? ' on' : '')} onClick={() => toggleReveal(f)}>
                          {f.temp_shown ? '重新隐藏' : '临时显示'}
                        </button>
                        <button className="btn" onClick={() => moveOut(f)}>移出保险箱</button>
                        <button className="btn danger" onClick={() => removeFolder(f)}>删除</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="vault-note" style={{ marginTop: 14 }}>
                「临时显示」会使用 attrib -s -h 在磁盘上暂时显示该文件夹；锁定或关闭保险箱时会自动执行 attrib +s +h 重新隐藏。<br />
                「移出保险箱」不会移动文件夹位置，只取消系统+隐藏属性并恢复在主相册显示。
              </div>
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => onLockAndClose()}>锁定保险箱</button>
              <div style={{ flex: 1 }} />
              <button className="btn" onClick={closeAction}>关闭</button>
              <button className="btn primary" onClick={() => setMode('import')}>＋ 导入到保险箱</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
