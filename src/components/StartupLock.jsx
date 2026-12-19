import { useState } from 'react'
import { api } from '../api'

/** 开机密码锁屏：未通过验证前不渲染主界面，也不发起任何业务接口请求 */
export default function StartupLock({ onUnlocked, reason }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    if (!password) return setError('请输入开机密码')
    setBusy(true); setError('')
    try {
      const r = await api.settingsUnlock(password)
      onUnlocked(r.token)
    } catch (err) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="startup-lock">
      <div className="startup-card">
        <div className="startup-icon">🔒</div>
        <h1>相册系统</h1>
        <p className={'startup-desc' + (reason ? ' auto-locked' : '')}>
          {reason || '已启用开机密码，请输入密码后进入软件。'}
        </p>
        <form onSubmit={submit}>
          <div className="form-field">
            <label>开机密码</label>
            <input type="password" autoFocus value={password}
              onChange={e => { setPassword(e.target.value); setError('') }}
              placeholder="请输入开机密码" maxLength={128} disabled={busy} />
          </div>
          {error && <div className="vault-error">{error}</div>}
          <button className="btn primary startup-submit" type="submit" disabled={busy}>
            {busy ? '验证中…' : '进入相册系统'}
          </button>
        </form>
        <div className="vault-note">
          密码仅以加盐哈希形式保存在本机数据库，不会上传；忘记密码无法在软件内找回，请务必牢记。
        </div>
      </div>
    </div>
  )
}
