const express = require('express')
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')
const { execFileSync } = require('child_process')

/**
 * 保险箱模块
 * - 首次使用设置密码（加盐 scrypt 哈希入库）
 * - 解锁后在内存中签发会话令牌（X-Vault-Token 或媒体流 vaultToken 查询参数）
 * - 移入/直接导入的文件夹保留在原磁盘位置，仅在数据库中标记并执行 attrib +s +h 隐藏
 * - 直接导入的零散图片文件仍移入数据目录 .vault 下的汇总文件夹并隐藏
 * - 可临时显示某个文件夹（attrib -s -h），锁定保险箱时统一重新隐藏
 * - 移出保险箱时执行 attrib -s -h 恢复显示（不移动文件夹位置）
 */
function createVault(ctx) {
  const { db, DB_PATH, fsUtils, importState, ok, fail, validateFolderDeletable } = ctx
  const DATA_DIR = path.dirname(DB_PATH)
  const VAULT_DIR = path.resolve(process.env.ALBUM_VAULT_DIR || path.join(DATA_DIR, '.vault'))
  const isWin = process.platform === 'win32'
  const sessions = new Set()
  const router = express.Router()

  // ---------- 基础工具 ----------
  function attribExe() {
    const winDir = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    const full = path.join(winDir, 'System32', 'attrib.exe')
    return fs.existsSync(full) ? full : 'attrib'
  }

  /** 执行 attrib 命令；非 Windows 平台直接跳过（仅做标记） */
  function runAttrib(flags, target) {
    if (!isWin) return { ok: true, skipped: true }
    try {
      const args = []
      // attrib 的参数顺序：属性开关在前，目标路径在后
      for (const f of flags) args.push(f)
      execFileSync(attribExe(), [...args, target], { windowsHide: true, stdio: 'ignore', timeout: 15000 })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message || String(e) }
    }
  }

  function hashPassword(password, salt) {
    return crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex')
  }

  function createSession() {
    const token = crypto.randomBytes(32).toString('hex')
    sessions.add(token)
    return token
  }

  function tokenFromReq(req) {
    const h = req.headers && req.headers['x-vault-token']
    if (h) return String(h)
    if (req.query && req.query.vaultToken) return String(req.query.vaultToken)
    return null
  }

  function isUnlockedRequest(req) {
    const t = tokenFromReq(req)
    return !!t && sessions.has(t)
  }

  function requireUnlocked(req, res, next) {
    if (!isUnlockedRequest(req)) return fail(res, 401, '保险箱已锁定，请先解锁')
    next()
  }

  /** 判断路径是否位于保险箱目录内部（不含保险箱目录本身） */
  function isInsideVault(target) {
    const rel = path.relative(VAULT_DIR, path.resolve(target))
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
  }

  function uniquePath(dir, baseName) {
    let candidate = path.join(dir, baseName)
    if (!fs.existsSync(candidate)) return candidate
    let i = 2
    while (fs.existsSync(path.join(dir, `${baseName} (${i})`))) i++
    return path.join(dir, `${baseName} (${i})`)
  }

  function uniqueFilePath(dir, fileName) {
    let candidate = path.join(dir, fileName)
    if (!fs.existsSync(candidate)) return candidate
    const ext = path.extname(fileName)
    const stem = ext ? fileName.slice(0, -ext.length) : fileName
    let i = 2
    while (fs.existsSync(path.join(dir, `${stem} (${i})${ext}`))) i++
    return path.join(dir, `${stem} (${i})${ext}`)
  }

  /** 递归删除目录或文件（逐项清理系统/隐藏/只读属性后删除，避免隐藏属性导致删除失败） */
  function removeTree(target) {
    if (!fs.existsSync(target)) return
    let st
    try { st = fs.lstatSync(target) } catch (e) { return }
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(target)) removeTree(path.join(target, name))
      runAttrib(['-s', '-h', '-r'], target)
      fs.rmdirSync(target)
    } else {
      runAttrib(['-s', '-h', '-r'], target)
      fs.unlinkSync(target)
    }
  }

  function sleepSync(ms) {
    try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) } catch (e) {}
  }

  /**
   * Windows 下刚导入/刚复制过的图片可能被杀毒软件或系统缩略图短暂占用，
   * 立即移动目录会报 EPERM/EBUSY。这里短暂重试几次，避免移入保险箱莫名失败。
   */
  function renameWithRetry(src, dest) {
    const retryable = new Set(['EPERM', 'EACCES', 'EBUSY'])
    let lastErr
    for (let i = 0; i < 30; i++) {
      try {
        fs.renameSync(src, dest)
        return
      } catch (e) {
        lastErr = e
        if (!retryable.has(e.code)) throw e
        sleepSync(150)
      }
    }
    throw lastErr
  }

  function moveDir(src, dest) {
    try {
      renameWithRetry(src, dest)
    } catch (e) {
      if (e.code !== 'EXDEV') throw e
      fs.cpSync(src, dest, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false })
      removeTree(src)
    }
  }

  function moveFile(src, dest) {
    try {
      renameWithRetry(src, dest)
    } catch (e) {
      if (e.code !== 'EXDEV') throw e
      fs.copyFileSync(src, dest)
      fs.unlinkSync(src)
    }
  }

  function ensureVaultDir() {
    if (!fs.existsSync(VAULT_DIR)) fs.mkdirSync(VAULT_DIR, { recursive: true })
    // 注意：不要给保险箱根目录本身加 系统+隐藏 属性。
    // Windows 下向带系统/隐藏属性的父目录移入或创建条目可能被拒绝（EPERM），
    // 因此只对移入/导入的每个目标文件夹执行 attrib +s +h。
  }

  /** 隐藏所有“临时显示”的文件夹（启动时 / 锁定时调用） */
  function hideAllTempShown() {
    let rows = []
    try {
      rows = db.prepare('SELECT id, path FROM folders WHERE vault = 1 AND temp_shown = 1').all()
    } catch (e) {
      return []
    }
    for (const f of rows) {
      const r = runAttrib(['+s', '+h'], f.path)
      if (!r.ok) console.warn('[保险箱] 重新隐藏失败:', f.path, r.error)
      try { db.prepare('UPDATE folders SET temp_shown = 0 WHERE id = ?').run(f.id) } catch (e) {}
    }
    return rows
  }

  /**
   * 改写文件夹及其下所有图片的磁盘路径，并更新文件夹记录。
   * extraSetSql / extraArgs 用于同时更新 vault、origin_path、temp_shown 等字段。
   */
  function moveFolderInDb(folderId, oldPrefix, newPrefix, extraSetSql, extraArgs) {
    const tx = db.transaction(() => {
      const photos = db.prepare('SELECT id, path FROM photos WHERE folder_id = ?').all(folderId)
      const upd = db.prepare('UPDATE photos SET path = ? WHERE id = ?')
      for (const p of photos) {
        const rest = p.path.slice(oldPrefix.length)
        const next = rest.startsWith(path.sep) || rest.startsWith('/') ? newPrefix + rest : path.join(newPrefix, rest)
        upd.run(next, p.id)
      }
      db.prepare(`UPDATE folders SET path = ?, ${extraSetSql} WHERE id = ?`).run(newPrefix, ...extraArgs, folderId)
    })
    tx()
  }

  /** 将相册中已导入的文件夹移入保险箱（不改变文件夹物理位置，仅原地设置系统+隐藏属性并标记） */
  function moveRecordIntoVault(folder) {
    const abs = path.resolve(folder.path)
    if (!fs.existsSync(abs)) return { ok: false, error: '磁盘上找不到该文件夹: ' + abs }
    let stat
    try { stat = fs.statSync(abs) } catch (e) { return { ok: false, error: '无法访问文件夹: ' + e.message } }
    if (!stat.isDirectory()) return { ok: false, error: '目标不是文件夹: ' + abs }
    const guard = validateFolderDeletable(abs)
    if (!guard.ok) return { ok: false, error: guard.error.replace('删除', '移入') }

    // 原地隐藏：不移动文件夹，直接对原路径执行 attrib +s +h
    const attr = runAttrib(['+s', '+h'], abs)
    if (!attr.ok) return { ok: false, error: '设置系统+隐藏属性失败: ' + attr.error }
    try {
      db.prepare('UPDATE folders SET vault = 1, origin_path = NULL, temp_shown = 0 WHERE id = ?').run(folder.id)
    } catch (e) {
      try { runAttrib(['-s', '-h'], abs) } catch (_) {}
      return { ok: false, error: '更新索引失败: ' + e.message }
    }
    const updated = db.prepare('SELECT * FROM folders WHERE id = ?').get(folder.id)
    return { ok: true, data: { folder: updated, path: abs, hidden: true } }
  }

  /** 扫描保险箱文件夹并写入图片索引 */
  async function indexVaultFolder(folderId, rootPath, now) {
    const upsert = db.prepare(`
      INSERT INTO photos(folder_id, path, filename, mtime, size, width, height, added_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        mtime=excluded.mtime, size=excluded.size,
        width=excluded.width, height=excluded.height
    `)
    const find = db.prepare('SELECT mtime, size FROM photos WHERE path = ?')
    let added = 0, updated = 0, skipped = 0

    const scan = await fsUtils.scanImagesAsync(rootPath, p => {
      importState.scanned = p.scanned
      importState.images = p.images
    })

    importState.phase = 'saving'
    const BATCH = 300
    for (let i = 0; i < scan.images.length; i += BATCH) {
      const slice = scan.images.slice(i, i + BATCH)
      db.transaction(() => {
        for (const img of slice) {
          const exist = find.get(img.path)
          if (exist && exist.mtime === img.mtime && exist.size === img.size) { skipped++; continue }
          upsert.run(folderId, img.path, img.filename, img.mtime, img.size, img.width, img.height, now)
          exist ? updated++ : added++
        }
      })()
      importState.saved = Math.min(i + BATCH, scan.images.length)
      await new Promise(resolve => setImmediate(resolve))
    }
    db.prepare('UPDATE folders SET last_scan = ? WHERE id = ?').run(now, folderId)
    return { added, updated, skipped, total: scan.images.length, scanned: scan.scanned }
  }

  function resetImportState() {
    importState.phase = 'scan'
    importState.scanned = 0
    importState.images = 0
    importState.saved = 0
    importState.error = null
  }

  // ---------- 密码与会话 ----------
  router.get('/status', (req, res) => {
    const configured = !!db.prepare('SELECT id FROM vault_config WHERE id = 1').get()
    ok(res, { configured, unlocked: isUnlockedRequest(req) })
  })

  router.post('/setup', (req, res) => {
    const existing = db.prepare('SELECT id FROM vault_config WHERE id = 1').get()
    if (existing) return fail(res, 409, '保险箱密码已设置，请直接解锁')
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    if (password.length < 4) return fail(res, 400, '密码至少需要 4 位')
    if (password.length > 128) return fail(res, 400, '密码过长（最多 128 位）')
    const salt = crypto.randomBytes(16).toString('hex')
    const hash = hashPassword(password, salt)
    const now = Date.now()
    db.prepare('INSERT INTO vault_config(id, password_hash, salt, created_at, updated_at) VALUES (1, ?, ?, ?, ?)')
      .run(hash, salt, now, now)
    ensureVaultDir()
    const token = createSession()
    ok(res, { token, configured: true, unlocked: true })
  })

  router.post('/unlock', (req, res) => {
    const cfg = db.prepare('SELECT * FROM vault_config WHERE id = 1').get()
    if (!cfg) return fail(res, 400, '尚未设置保险箱密码')
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    const hash = Buffer.from(hashPassword(password, cfg.salt), 'hex')
    const stored = Buffer.from(cfg.password_hash, 'hex')
    if (hash.length !== stored.length || !crypto.timingSafeEqual(hash, stored)) {
      return fail(res, 401, '密码错误')
    }
    ensureVaultDir()
    const token = createSession()
    ok(res, { token, configured: true, unlocked: true })
  })

  router.post('/lock', (req, res) => {
    const revealed = hideAllTempShown()
    sessions.clear()
    ok(res, { locked: true, hidden: revealed.map(r => r.path) })
  })

  // ---------- 保险箱文件夹 ----------
  router.get('/folders', requireUnlocked, (req, res) => {
    const rows = db.prepare(`
      SELECT f.*, COUNT(p.id) AS photo_count, COALESCE(SUM(p.size), 0) AS total_size
      FROM folders f LEFT JOIN photos p ON p.folder_id = f.id
      WHERE f.vault = 1
      GROUP BY f.id ORDER BY f.id DESC
    `).all()
    ok(res, rows)
  })

  // 将主相册中已导入的文件夹移入保险箱
  router.post('/move-in/:id', requireUnlocked, (req, res) => {
    const id = Number(req.params.id)
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
    if (!folder) return fail(res, 404, '文件夹记录不存在')
    if (folder.vault) return fail(res, 400, '该文件夹已在保险箱中')
    const result = moveRecordIntoVault(folder)
    if (!result.ok) return fail(res, 400, result.error)
    ok(res, result.data)
  })

  // 将保险箱中的文件夹移出：文件夹保留原位置，仅取消系统+隐藏属性并恢复主相册显示
  router.post('/move-out/:id', requireUnlocked, (req, res) => {
    const id = Number(req.params.id)
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
    if (!folder) return fail(res, 404, '文件夹记录不存在')
    if (!folder.vault) return fail(res, 400, '该文件夹不在保险箱中')
    const abs = path.resolve(folder.path)
    if (!isInsideVault(abs)) {
      // 常规情况：文件夹从未移动过物理位置
      if (!fs.existsSync(abs)) return fail(res, 400, '文件夹在磁盘上已丢失: ' + abs)
      const attr = runAttrib(['-s', '-h'], abs)
      if (!attr.ok) return fail(res, 500, '取消系统+隐藏属性失败: ' + attr.error)
      db.prepare('UPDATE folders SET vault = 0, origin_path = NULL, temp_shown = 0 WHERE id = ?').run(id)
      const updated = db.prepare('SELECT * FROM folders WHERE id = ?').get(folder.id)
      return ok(res, { folder: updated, path: abs, visible: true })
    }

    // 兼容旧数据：此前已移动到 .vault 目录中的文件夹，移出时再移动回原位置
    if (!fs.existsSync(abs)) return fail(res, 400, '保险箱中的文件夹已丢失: ' + abs)

    let dest = folder.origin_path ? path.resolve(folder.origin_path) : path.join(os.homedir(), '相册保险箱恢复', folder.name || path.basename(abs))
    if (isInsideVault(dest) || dest === VAULT_DIR) {
      dest = path.join(os.homedir(), '相册保险箱恢复', folder.name || path.basename(abs))
    }
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      if (fs.existsSync(dest)) dest = uniquePath(path.dirname(dest), path.basename(dest))
      // 移出前先取消隐藏属性，移出后再执行一次 attrib -s -h 确保目标可见
      runAttrib(['-s', '-h'], abs)
      moveDir(abs, dest)
      try {
        moveFolderInDb(folder.id, abs, dest, 'vault = 0, origin_path = NULL, temp_shown = 0', [])
      } catch (e) {
        try { moveDir(dest, abs) } catch (_) {}
        throw e
      }
      const attr = runAttrib(['-s', '-h'], dest)
      if (!attr.ok) console.warn('[保险箱] 取消隐藏属性失败:', dest, attr.error)
      const updated = db.prepare('SELECT * FROM folders WHERE id = ?').get(folder.id)
      ok(res, {
        folder: updated,
        path: dest,
        visible: attr.ok,
        warning: attr.ok ? undefined : '已移出，但取消系统+隐藏属性失败：' + attr.error
      })
    } catch (e) {
      fail(res, 500, '移出保险箱失败: ' + e.message)
    }
  })

  // 临时在磁盘显示（attrib -s -h）
  router.post('/folders/:id/reveal', requireUnlocked, (req, res) => {
    const id = Number(req.params.id)
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
    if (!folder || !folder.vault) return fail(res, 404, '保险箱文件夹不存在')
    if (!fs.existsSync(folder.path)) return fail(res, 400, '磁盘上找不到该文件夹: ' + folder.path)
    const attr = runAttrib(['-s', '-h'], folder.path)
    if (!attr.ok) return fail(res, 500, '设置临时显示失败: ' + attr.error)
    db.prepare('UPDATE folders SET temp_shown = 1 WHERE id = ?').run(id)
    ok(res, { revealed: true, path: folder.path })
  })

  // 手动重新隐藏（attrib +s +h）
  router.post('/folders/:id/hide', requireUnlocked, (req, res) => {
    const id = Number(req.params.id)
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
    if (!folder || !folder.vault) return fail(res, 404, '保险箱文件夹不存在')
    const attr = runAttrib(['+s', '+h'], folder.path)
    if (!attr.ok) return fail(res, 500, '隐藏失败: ' + attr.error)
    db.prepare('UPDATE folders SET temp_shown = 0 WHERE id = ?').run(id)
    ok(res, { hidden: true })
  })

  // 从磁盘永久删除保险箱文件夹
  router.delete('/folders/:id', requireUnlocked, (req, res) => {
    const id = Number(req.params.id)
    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
    if (!folder || !folder.vault) return fail(res, 404, '保险箱文件夹不存在')
    const abs = path.resolve(folder.path)
    // 旧数据位于 .vault 内；新数据文件夹保留在原位置，原位置同样需要通过安全校验
    if (!isInsideVault(abs)) {
      const guard = validateFolderDeletable(abs)
      if (!guard.ok) return fail(res, 400, guard.error)
    }
    if (fs.existsSync(abs)) {
      runAttrib(['-s', '-h'], abs)
      try {
        removeTree(abs)
      } catch (e) {
        return fail(res, 500, '删除保险箱文件夹失败: ' + e.message)
      }
    }
    db.prepare('DELETE FROM folders WHERE id = ?').run(id)
    ok(res, { deleted: true, note: '文件夹及其中的所有文件已从磁盘永久删除' })
  })

  // ---------- 直接导入到保险箱 ----------
  router.post('/import-folder', requireUnlocked, async (req, res) => {
    if (importState.active) return fail(res, 409, '已有导入任务正在进行，请稍候')
    const raw = req.body.path
    if (!raw) return fail(res, 400, '缺少文件夹路径')
    let abs
    try { abs = fsUtils.normalize(path.resolve(raw)) } catch (e) { return fail(res, 400, '无效路径') }
    if (!fs.existsSync(abs)) return fail(res, 400, '路径不存在: ' + abs)
    if (!fs.statSync(abs).isDirectory()) return fail(res, 400, '这不是一个文件夹')
    const guard = validateFolderDeletable(abs)
    if (!guard.ok) return fail(res, 400, guard.error.replace('删除', '导入'))

    // 已经导入过：若在主相册中则直接移入保险箱
    const existing = db.prepare('SELECT * FROM folders WHERE path = ?').get(abs)
    if (existing) {
      if (existing.vault) return fail(res, 400, '该文件夹已在保险箱中')
      const moved = moveRecordIntoVault(existing)
      if (!moved.ok) return fail(res, 400, moved.error)
      return ok(res, { folder: moved.data.folder, added: 0, updated: 0, skipped: 0, total: 0, scanned: 0 })
    }

    // 直接导入文件夹：不移动物理位置，原地设置系统+隐藏属性并入保险箱
    const name = path.basename(abs) || abs
    importState.active = true
    resetImportState()
    let hidden = false
    let folderId = null
    try {
      const attr = runAttrib(['+s', '+h'], abs)
      if (!attr.ok) throw new Error('设置系统+隐藏属性失败: ' + attr.error)
      hidden = true
      const now = Date.now()
      const r = db.prepare('INSERT INTO folders(path, name, last_scan, vault, origin_path, temp_shown) VALUES (?, ?, ?, 1, NULL, 0)')
        .run(abs, name, now)
      folderId = Number(r.lastInsertRowid)
      const stats = await indexVaultFolder(folderId, abs, now)
      importState.phase = 'done'
      const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(folderId)
      ok(res, { folder, ...stats })
    } catch (e) {
      importState.error = e.message
      importState.phase = 'error'
      if (folderId) { try { db.prepare('DELETE FROM folders WHERE id = ?').run(folderId) } catch (_) {} }
      if (hidden) {
        try { runAttrib(['-s', '-h'], abs) } catch (_) {}
      }
      console.error('[保险箱] 导入文件夹失败:', e.stack || e.message)
      if (!res.headersSent) fail(res, 500, '导入保险箱失败: ' + (e.message || e))
    } finally {
      importState.active = false
    }
  })

  router.post('/import-files', requireUnlocked, async (req, res) => {
    if (importState.active) return fail(res, 409, '已有导入任务正在进行，请稍候')
    const raw = Array.isArray(req.body.paths) ? req.body.paths : []
    const uniq = [...new Set(
      raw.filter(x => typeof x === 'string' && x.trim()).map(x => path.resolve(x))
    )]
    if (!uniq.length) return fail(res, 400, '没有选择要导入的文件')

    for (const p of uniq) {
      let st
      try { st = fs.statSync(p) } catch (e) { return fail(res, 400, '文件不存在: ' + p) }
      if (!st.isFile()) return fail(res, 400, '不是普通文件: ' + p)
      if (!fsUtils.isImage(p)) return fail(res, 400, '仅支持导入图片文件: ' + path.basename(p))
    }

    ensureVaultDir()
    const d = new Date()
    const pad = n => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
    const target = uniquePath(VAULT_DIR, `直接导入-${stamp}`)
    const folderName = path.basename(target)
    const parents = new Set(uniq.map(p => path.dirname(p)))
    const commonParent = parents.size === 1 ? [...parents][0] : null
    const origin = commonParent
      ? uniquePath(commonParent, folderName)
      : path.join(os.homedir(), '相册保险箱恢复', folderName)

    importState.active = true
    resetImportState()
    const movedPairs = []
    let folderId = null
    try {
      fs.mkdirSync(target, { recursive: true })
      for (const src of uniq) {
        const dest = uniqueFilePath(target, path.basename(src))
        moveFile(src, dest)
        movedPairs.push({ src, dest })
        importState.scanned = movedPairs.length
        importState.images = movedPairs.length
      }
      runAttrib(['+s', '+h'], target)
      const now = Date.now()
      const r = db.prepare('INSERT INTO folders(path, name, last_scan, vault, origin_path, temp_shown) VALUES (?, ?, ?, 1, ?, 0)')
        .run(target, folderName, now, origin)
      folderId = Number(r.lastInsertRowid)
      const stats = await indexVaultFolder(folderId, target, now)
      importState.phase = 'done'
      const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(folderId)
      ok(res, { folder, ...stats })
    } catch (e) {
      importState.error = e.message
      importState.phase = 'error'
      if (folderId) { try { db.prepare('DELETE FROM folders WHERE id = ?').run(folderId) } catch (_) {} }
      if (movedPairs.length) {
        try { runAttrib(['-s', '-h'], target) } catch (_) {}
        for (const pair of movedPairs.reverse()) {
          try { if (fs.existsSync(pair.dest) && !fs.existsSync(pair.src)) moveFile(pair.dest, pair.src) } catch (_) {}
        }
        try { removeTree(target) } catch (_) {}
      }
      console.error('[保险箱] 导入文件失败:', e.stack || e.message)
      if (!res.headersSent) fail(res, 500, '导入保险箱失败: ' + (e.message || e))
    } finally {
      importState.active = false
    }
  })

  // 模块初始化：确保保险箱目录存在并隐藏，清理上次异常退出遗留的临时显示状态
  try {
    ensureVaultDir()
    hideAllTempShown()
  } catch (e) {
    console.warn('[保险箱] 初始化提示:', e.message)
  }

  return {
    router,
    isUnlockedRequest,
    VAULT_DIR,
    hideAllTempShown,
    runAttrib
  }
}

module.exports = { createVault }
