const express = require('express')
const crypto = require('crypto')

/**
 * 系统设置模块（开机密码）
 * - 开机密码为可选项，以 scrypt 加盐哈希保存在 app_settings 表中
 * - 设置密码后，所有 /api/* 与 /media/* 请求都必须携带有效的会话令牌
 *   （请求头 X-Startup-Token 或查询参数 startupToken，后者供 <img src> 使用）
 * - 令牌仅存在于服务进程内存中：软件/服务重启后自动失效，需重新输入密码
 * - GET /api/settings/status 与 POST /api/settings/unlock 为公开接口，供锁屏使用
 * - auto_lock_minutes：自动锁定超时（分钟，0 = 关闭，最大 1440），仅在开机密码启用后有效
 */
function createSettings(ctx) {
  const { db, ok, fail } = ctx
  const router = express.Router()
  const sessions = new Set()
  const AUTO_LOCK_MAX = 1440 // 24 小时

  db.prepare('INSERT OR IGNORE INTO app_settings(id, startup_password_hash, startup_salt, updated_at) VALUES (1, NULL, NULL, NULL)').run()

  // 页面关闭时的保险箱锁定通知（sendBeacon 无法带自定义头），允许无条件通过
  const PUBLIC_PATHS = new Set([
    '/api/settings/status', '/api/settings/unlock', '/api/health', '/api/vault/lock'
  ])

  function config() {
    return db.prepare('SELECT * FROM app_settings WHERE id = 1').get()
  }

  function isAuthEnabled() {
    const c = config()
    return !!(c && c.startup_password_hash && c.startup_salt)
  }

  /** 自动锁定超时（分钟）；0 表示关闭，异常值按关闭处理 */
  function autoLockMinutes() {
    const n = Number(config()?.auto_lock_minutes || 0)
    return Number.isInteger(n) && n > 0 && n <= AUTO_LOCK_MAX ? n : 0
  }

  function hashPassword(password, salt) {
    return crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex')
  }

  function verifyPassword(password, row) {
    if (!row || !row.startup_password_hash || !row.startup_salt) return false
    const hash = Buffer.from(hashPassword(password, row.startup_salt), 'hex')
    const stored = Buffer.from(row.startup_password_hash, 'hex')
    return hash.length === stored.length && crypto.timingSafeEqual(hash, stored)
  }

  function tokenFromReq(req) {
    const h = req.headers && req.headers['x-startup-token']
    if (h) return String(h)
    if (req.query && req.query.startupToken) return String(req.query.startupToken)
    return null
  }

  function isValidToken(t) {
    return !!t && sessions.has(String(t))
  }

  function createSession() {
    const token = crypto.randomBytes(32).toString('hex')
    sessions.add(token)
    return token
  }

  /** 全局门禁：开机密码启用后，除公开接口外的 API 与媒体流都需要有效令牌 */
  function guard(req, res, next) {
    const p = req.path
    if (!p.startsWith('/api/') && !p.startsWith('/media/')) return next()
    if (PUBLIC_PATHS.has(p)) return next()
    if (!isAuthEnabled()) return next()
    if (isValidToken(tokenFromReq(req))) return next()
    return res.status(401).json({
      ok: false,
      code: 'STARTUP_LOCKED',
      error: '需要输入开机密码才能进入软件'
    })
  }

  // ---------- 接口 ----------
  router.get('/status', (req, res) => {
    ok(res, {
      configured: isAuthEnabled(),
      unlocked: isValidToken(tokenFromReq(req)),
      autoLockMinutes: autoLockMinutes()
    })
  })

  router.post('/unlock', (req, res) => {
    const row = config()
    if (!isAuthEnabled()) return fail(res, 400, '尚未设置开机密码')
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    if (!verifyPassword(password, row)) return fail(res, 401, '开机密码错误')
    ok(res, { token: createSession(), configured: true, unlocked: true })
  })

  // 首次设置 / 修改开机密码（修改时需已解锁并提供旧密码）
  router.post('/startup-password', (req, res) => {
    const row = config()
    const enabled = isAuthEnabled()
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    if (password.length < 4) return fail(res, 400, '密码至少需要 4 位')
    if (password.length > 128) return fail(res, 400, '密码过长（最多 128 位）')
    if (enabled) {
      if (!isValidToken(tokenFromReq(req))) {
        return res.status(401).json({ ok: false, code: 'STARTUP_LOCKED', error: '需要先输入开机密码' })
      }
      const oldPassword = typeof req.body.oldPassword === 'string' ? req.body.oldPassword : ''
      if (!verifyPassword(oldPassword, row)) return fail(res, 401, '旧密码错误')
    }
    const salt = crypto.randomBytes(16).toString('hex')
    const hash = hashPassword(password, salt)
    db.prepare('UPDATE app_settings SET startup_password_hash = ?, startup_salt = ?, updated_at = ? WHERE id = 1')
      .run(hash, salt, Date.now())
    // 首次设置后直接签发令牌，避免刚设完密码就被锁在门外
    ok(res, { configured: true, token: createSession() })
  })

  // 取消开机密码（需已解锁并提供当前密码）
  router.delete('/startup-password', (req, res) => {
    if (!isAuthEnabled()) return fail(res, 400, '尚未设置开机密码')
    if (!isValidToken(tokenFromReq(req))) {
      return res.status(401).json({ ok: false, code: 'STARTUP_LOCKED', error: '需要先输入开机密码' })
    }
    const oldPassword = typeof req.body.password === 'string' ? req.body.password : ''
    if (!verifyPassword(oldPassword, config())) return fail(res, 401, '密码错误')
    db.prepare('UPDATE app_settings SET startup_password_hash = NULL, startup_salt = NULL, updated_at = ? WHERE id = 1')
      .run(Date.now())
    sessions.clear()
    ok(res, { configured: false, disabled: true })
  })

  // ---------- 自动锁定超时 ----------
  // 设置仅在开机密码启用后有效；具体空闲计时由前端完成（自动播放模式不计时），
  // 到时调用 /api/settings/lock 清除服务端会话，使所有窗口/接口立即失效。
  router.get('/auto-lock', (req, res) => {
    ok(res, { autoLockMinutes: autoLockMinutes(), maxMinutes: AUTO_LOCK_MAX })
  })

  router.put('/auto-lock', (req, res) => {
    if (!isAuthEnabled()) return fail(res, 400, '请先设置开机密码，再设置自动锁定')
    const raw = req.body && req.body.minutes
    const minutes = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > AUTO_LOCK_MAX) {
      return fail(res, 400, `超时时间需为 0～${AUTO_LOCK_MAX} 之间的整数分钟（0 表示关闭）`)
    }
    db.prepare('UPDATE app_settings SET auto_lock_minutes = ?, updated_at = ? WHERE id = 1')
      .run(minutes, Date.now())
    ok(res, { autoLockMinutes: minutes, enabled: minutes > 0 })
  })

  // 立即锁定（下次请求需重新输入开机密码）
  router.post('/lock', (req, res) => {
    sessions.clear()
    ok(res, { locked: true })
  })

  return { router, guard, isAuthEnabled }
}

module.exports = { createSettings }
