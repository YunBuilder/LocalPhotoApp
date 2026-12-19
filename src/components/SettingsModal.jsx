import { useState, useEffect } from 'react'
import { api } from '../api'

const PRESETS = [1, 5, 15, 30]
const MAX_MINUTES = 1440

/** 系统设置弹框：可选的开机密码（设置 / 修改 / 取消 / 立即锁定）与自动锁定超时 */
export default function SettingsModal({
  configured, autoLockMinutes, onConfigChanged, onAutoLockChanged,
  onLock, onClose, toast
}) {
  const [mode, setMode] = useState('main') // main | set | change | disable
  const [oldPassword, setOldPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [lockDraft, setLockDraft] = useState(String(autoLockMinutes || 0))
  const [lockError, setLockError] = useState('')
  const [lockBusy, setLockBusy] = useState(false)

  useEffect(() => { setLockDraft(String(autoLockMinutes || 0)) }, [autoLockMinutes])

  function switchMode(next) {
    setMode(next); setOldPassword(''); setPassword(''); setConfirm(''); setError('')
  }

  function checkFields(needOld) {
    if (needOld && !oldPassword) { setError('请输入当前/旧密码'); return false }
    if (password.length < 4) { setError('密码至少需要 4 位'); return false }
    if (password !== confirm) { setError('两次输入的密码不一致'); return false }
    return true
  }

  async function savePassword(e) {
    e.preventDefault()
    if (busy) return
    if (!checkFields(mode === 'change')) return
    setBusy(true); setError('')
    try {
      const r = await api.settingsSetPassword(password, mode === 'change' ? oldPassword : undefined)
      // 首次设置/修改后后端返回有效令牌，保持当前会话不中断
      onConfigChanged(true, r.token)
      toast(mode === 'change' ? '开机密码已修改' : '开机密码已设置，下次打开软件需要输入')
      switchMode('main')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  async function disablePassword(e) {
    e.preventDefault()
    if (busy) return
    if (!oldPassword) return setError('请输入当前开机密码')
    setBusy(true); setError('')
    try {
      await api.settingsDisablePassword(oldPassword)
      onConfigChanged(false, null)
      toast('已取消开机密码')
      switchMode('main')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  async function saveAutoLock(value) {
    if (lockBusy || !configured) return
    if (String(value).trim() === '') return setLockError('请输入超时分钟数（0 表示关闭）')
    const n = Number(value)
    if (!Number.isInteger(n) || n < 0 || n > MAX_MINUTES) {
      return setLockError(`请输入 0～${MAX_MINUTES} 之间的整数分钟（0 表示关闭）`)
    }
    setLockBusy(true); setLockError('')
    try {
      const r = await api.settingsSetAutoLock(n)
      const saved = Number(r.autoLockMinutes ?? n) || 0
      onAutoLockChanged(saved)
      setLockDraft(String(saved))
      toast(saved ? `已设置：无操作 ${saved} 分钟后自动锁定` : '已关闭自动锁定')
    } catch (err) { setLockError(err.message) }
    finally { setLockBusy(false) }
  }

  async function lockNow() {
    if (!window.confirm('立即锁定软件？\n\n将回到开机密码界面，需要重新输入密码才能进入。')) return
    try { await api.settingsLock() } catch (err) { toast(err.message, 'error') }
    onLock()
  }

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy && !lockBusy) onClose() }}>
      <div className="modal sm">
        <div className="modal-head">
          <h3>⚙ 系统设置</h3>
          <button className="close" onClick={onClose} disabled={busy || lockBusy} title="关闭">×</button>
        </div>
        <div className="modal-body">
          <div className="settings-section">
            <div className="settings-section-head">
              <div>
                <h4>开机密码</h4>
                <div className="settings-desc">可选。启用后每次打开软件都需要输入密码才能进入。</div>
              </div>
              <span className={'settings-status' + (configured ? ' on' : '')}>
                {configured ? '已启用' : '未启用'}
              </span>
            </div>

            {mode === 'main' && (
              <div className="settings-actions">
                {!configured ? (
                  <button className="btn primary" onClick={() => switchMode('set')}>设置开机密码</button>
                ) : (
                  <>
                    <button className="btn" onClick={() => switchMode('change')}>修改密码</button>
                    <button className="btn" onClick={() => switchMode('disable')}>取消开机密码</button>
                    <button className="btn" onClick={lockNow}>立即锁定</button>
                  </>
                )}
              </div>
            )}

            {(mode === 'set' || mode === 'change') && (
              <form onSubmit={savePassword}>
                {mode === 'change' && (
                  <div className="form-field">
                    <label>当前密码</label>
                    <input type="password" autoFocus value={oldPassword}
                      onChange={e => { setOldPassword(e.target.value); setError('') }}
                      placeholder="请输入当前开机密码" maxLength={128} disabled={busy} />
                  </div>
                )}
                <div className="form-field">
                  <label>新密码（至少 4 位）</label>
                  <input type="password" autoFocus={mode === 'set'} value={password}
                    onChange={e => { setPassword(e.target.value); setError('') }}
                    placeholder="请输入新密码" maxLength={128} disabled={busy} />
                </div>
                <div className="form-field">
                  <label>确认新密码</label>
                  <input type="password" value={confirm}
                    onChange={e => { setConfirm(e.target.value); setError('') }}
                    placeholder="请再次输入新密码" maxLength={128} disabled={busy} />
                </div>
                {error && <div className="vault-error">{error}</div>}
                <div className="settings-actions">
                  <button type="button" className="btn" onClick={() => switchMode('main')} disabled={busy}>取消</button>
                  <button type="submit" className="btn primary" disabled={busy}>
                    {busy ? '保存中…' : '保存'}
                  </button>
                </div>
              </form>
            )}

            {mode === 'disable' && (
              <form onSubmit={disablePassword}>
                <div className="form-field">
                  <label>当前开机密码</label>
                  <input type="password" autoFocus value={oldPassword}
                    onChange={e => { setOldPassword(e.target.value); setError('') }}
                    placeholder="请输入当前开机密码" maxLength={128} disabled={busy} />
                </div>
                {error && <div className="vault-error">{error}</div>}
                <div className="settings-actions">
                  <button type="button" className="btn" onClick={() => switchMode('main')} disabled={busy}>取消</button>
                  <button type="submit" className="btn danger" disabled={busy}>
                    {busy ? '处理中…' : '确认取消开机密码'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="settings-section settings-block">
            <div className="settings-section-head">
              <div>
                <h4>自动锁定</h4>
                <div className="settings-desc">
                  设置开机密码后有效。在设定时长内无任何操作（鼠标、键盘、触摸、滚动）时自动回到开机密码界面；全屏预览的自动播放模式不计时。
                </div>
              </div>
              <span className={'settings-status' + (configured && autoLockMinutes ? ' on' : '')}>
                {!configured ? '需开机密码' : autoLockMinutes ? `${autoLockMinutes} 分钟` : '已关闭'}
              </span>
            </div>

            {!configured ? (
              <div className="settings-hint">请先在上方设置开机密码，才能启用自动锁定。</div>
            ) : (
              <>
                <div className="settings-presets">
                  <span>快捷设置</span>
                  {PRESETS.map(n => (
                    <button key={n} className={'settings-chip' + (autoLockMinutes === n ? ' active' : '')}
                      disabled={lockBusy} onClick={() => saveAutoLock(n)}>{n} 分钟</button>
                  ))}
                  <button className={'settings-chip' + (!autoLockMinutes ? ' active' : '')}
                    disabled={lockBusy} onClick={() => saveAutoLock(0)}>关闭</button>
                </div>
                <div className="settings-inline">
                  <label>自定义超时</label>
                  <input type="number" min="0" max={MAX_MINUTES} step="1" value={lockDraft}
                    onChange={e => { setLockDraft(e.target.value); setLockError('') }} disabled={lockBusy} />
                  <span className="settings-unit">分钟（0 = 关闭，最大 {MAX_MINUTES}）</span>
                  <button className="btn primary" disabled={lockBusy} onClick={() => saveAutoLock(lockDraft)}>
                    {lockBusy ? '保存中…' : '保存'}
                  </button>
                </div>
                {lockError && <div className="vault-error">{lockError}</div>}
              </>
            )}
          </div>

          <div className="vault-note">
            密码只以加盐哈希保存在本机数据库，不会上传；忘记密码无法在软件内找回，请务必牢记。<br />
            启用后，浏览器地址直接访问接口或图片也会被拦截；服务重启后需重新输入密码。<br />
            自动锁定会清除本机服务会话，所有已打开窗口都需要重新输入开机密码。
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose} disabled={busy || lockBusy}>关闭</button>
        </div>
      </div>
    </div>
  )
}
