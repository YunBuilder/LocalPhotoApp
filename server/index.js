const express = require('express')
const fs = require('fs')
const path = require('path')
const { db, DB_PATH } = require('./db')
const fsUtils = require('./fsUtils')

const app = express()
const PORT = process.env.PORT || 3001
const DIST_DIR = path.join(__dirname, '..', 'dist')

app.use(express.json({ limit: '1mb' }))

// 系统设置（开机密码）：全局门禁必须在其它 API 路由之前挂载
const settings = require('./settings').createSettings({ db, ok, fail })
app.use(settings.guard)
app.use('/api/settings', settings.router)

// ---------- 工具函数 ----------
function ok(res, data) { res.json({ ok: true, data }) }
function fail(res, status, msg) { res.status(status).json({ ok: false, error: msg }) }

// 导入进度状态（单实例）。前端可轮询 /api/import/progress 显示进度，避免"卡死"错觉。
// 普通导入与保险箱导入共用同一状态，同一时间只允许一个导入任务。
const importState = { active: false, phase: 'idle', scanned: 0, images: 0, saved: 0, error: null }

// 保险箱模块（需在 importState 之后初始化，路由挂载在 /api/vault）
const vault = require('./vault').createVault({
  db, DB_PATH, fsUtils, importState, ok, fail, validateFolderDeletable
})
app.use('/api/vault', vault.router)

// 给图片附上标签数组
function attachTags(photos) {
  if (!photos.length) return []
  const ids = photos.map(p => p.id)
  const placeholders = ids.map(() => '?').join(',')
  const links = db.prepare(`
    SELECT pt.photo_id, t.id, t.name, t.color
    FROM photo_tags pt JOIN tags t ON t.id = pt.tag_id
    WHERE pt.photo_id IN (${placeholders})
  `).all(...ids)
  const map = new Map()
  for (const l of links) {
    if (!map.has(l.photo_id)) map.set(l.photo_id, [])
    map.get(l.photo_id).push({ id: l.id, name: l.name, color: l.color })
  }
  return photos.map(p => ({ ...p, tags: map.get(p.id) || [] }))
}

// ---------- 目录浏览 ----------
app.get('/api/roots', (req, res) => {
  ok(res, fsUtils.listRoots())
})

app.get('/api/dirs', (req, res) => {
  const target = req.query.path || (process.platform === 'win32' ? 'C:\\' : '/')
  try {
    ok(res, fsUtils.listDirectory(target))
  } catch (e) {
    fail(res, 400, e.message)
  }
})

// ---------- 文件夹导入 ----------
app.get('/api/import/progress', (req, res) => ok(res, { ...importState }))

app.post('/api/import', async (req, res) => {
  if (importState.active) return fail(res, 409, '已有导入任务正在进行，请稍候')
  const folderPath = req.body.path
  if (!folderPath) return fail(res, 400, '缺少文件夹路径')
  let abs
  try { abs = fsUtils.normalize(path.resolve(folderPath)) } catch (e) { return fail(res, 400, '无效路径') }
  if (!fs.existsSync(abs)) return fail(res, 400, '路径不存在: ' + abs)
  if (!fs.statSync(abs).isDirectory()) return fail(res, 400, '这不是一个文件夹')

  importState.active = true
  importState.phase = 'scan'
  importState.scanned = 0
  importState.images = 0
  importState.saved = 0
  importState.error = null

  const now = Date.now()
  let added = 0, updated = 0, skipped = 0
  try {
    let folder = db.prepare('SELECT * FROM folders WHERE path = ?').get(abs)
    // 保险箱中的文件夹仍在原位置，不能作为普通文件夹重复导入
    if (folder && folder.vault) {
      return fail(res, 400, '该文件夹已在保险箱中，请先解锁保险箱并移出后再导入')
    }
    if (!folder) {
      const r = db.prepare('INSERT INTO folders(path, name, last_scan) VALUES (?, ?, ?)')
        .run(abs, path.basename(abs) || abs, now)
      folder = { id: Number(r.lastInsertRowid), path: abs }
    }

    const upsert = db.prepare(`
      INSERT INTO photos(folder_id, path, filename, mtime, size, width, height, added_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        mtime=excluded.mtime, size=excluded.size,
        width=excluded.width, height=excluded.height
    `)
    const find = db.prepare('SELECT mtime, size FROM photos WHERE path = ?')

    // 异步分批扫描：每处理若干目录让出事件循环，主进程保持响应，窗口不会假死
    const scan = await fsUtils.scanImagesAsync(abs, p => {
      importState.scanned = p.scanned
      importState.images = p.images
    })

    // 分批事务入库：每 300 条提交一次，批间让出事件循环。
    // 即使中途被中断，已提交批次仍保留，重新导入走增量（不会前功尽弃）。
    importState.phase = 'saving'
    const BATCH = 300
    for (let i = 0; i < scan.images.length; i += BATCH) {
      const slice = scan.images.slice(i, i + BATCH)
      db.transaction(() => {
        for (const img of slice) {
          const exist = find.get(img.path)
          if (exist && exist.mtime === img.mtime && exist.size === img.size) { skipped++; continue }
          upsert.run(folder.id, img.path, img.filename, img.mtime, img.size, img.width, img.height, now)
          exist ? updated++ : added++
        }
      })()
      importState.saved = Math.min(i + BATCH, scan.images.length)
      await new Promise(resolve => setImmediate(resolve))
    }
    db.prepare('UPDATE folders SET last_scan = ? WHERE id = ?').run(now, folder.id)

    importState.phase = 'done'
    ok(res, {
      folder: { id: folder.id, path: abs, name: path.basename(abs) || abs },
      added, updated, skipped, total: scan.images.length, scanned: scan.scanned
    })
  } catch (e) {
    importState.error = e.message
    importState.phase = 'error'
    console.error('[相册] 导入失败:', e.stack || e.message)
    if (!res.headersSent) fail(res, 500, '导入失败: ' + (e.message || e))
  } finally {
    importState.active = false
  }
})

// ---------- 已导入文件夹 ----------
app.get('/api/folders', (req, res) => {
  const rows = db.prepare(`
    SELECT f.*, COUNT(p.id) AS photo_count
    FROM folders f LEFT JOIN photos p ON p.folder_id = f.id
    WHERE f.vault = 0
    GROUP BY f.id ORDER BY f.id DESC
  `).all()
  ok(res, rows)
})

app.delete('/api/folders/:id', (req, res) => {
  // 仅删除数据库中的索引，不动磁盘文件
  const id = Number(req.params.id)
  const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
  if (!folder) return fail(res, 404, '文件夹记录不存在')
  if (folder.vault) return fail(res, 403, '保险箱中的文件夹请通过保险箱界面操作')
  db.prepare('DELETE FROM folders WHERE id = ?').run(id) // 外键级联删除 photos 及 photo_tags
  ok(res, { deleted: true, note: '文件夹索引已移除，磁盘文件夹保留' })
})

// ---------- 文件夹磁盘删除的安全校验 ----------
const os = require('os')
function protectedPaths() {
  const list = []
  // 各盘符根目录
  if (process.platform === 'win32') {
    for (let c = 65; c <= 90; c++) list.push(String.fromCharCode(c) + ':\\')
  } else {
    list.push('/')
  }
  // 用户主目录及其常见顶层敏感目录
  const home = os.homedir()
  if (home) list.push(home)
  // 系统目录
  if (process.platform === 'win32') {
    const win = process.env.WINDIR || 'C:\\Windows'
    list.push(win)
    list.push(path.join(process.env.ProgramFiles || 'C:\\Program Files'))
    list.push(path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'))
    if (home) list.push(path.join(home, 'AppData'))
  }
  // 应用自身目录与数据目录
  list.push(path.resolve(__dirname, '..'))          // 项目/应用根
  list.push(path.resolve(path.dirname(DB_PATH)))     // 数据库所在 data 目录
  return list.map(p => path.resolve(p).toLowerCase())
}

// 校验目标文件夹是否允许删除。返回 { ok, error? }
function validateFolderDeletable(target) {
  const abs = path.resolve(target)
  const lower = abs.toLowerCase()
  const root = path.parse(abs).root.toLowerCase()
  // 1) 拒绝磁盘根目录
  if (lower === root) return { ok: false, error: '拒绝删除磁盘根目录: ' + abs }
  // 2) 目标不得等于或包含任何受保护目录
  for (const prot of protectedPaths()) {
    if (lower === prot) return { ok: false, error: '拒绝删除受保护目录: ' + abs }
    const rel = path.relative(abs, prot) // prot 相对 abs
    // rel 非空、非 .. 开头、非绝对 => prot 位于 abs 之内 => abs 是 prot 的祖先
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return { ok: false, error: '目标文件夹包含受保护目录，拒绝删除: ' + abs }
    }
  }
  return { ok: true }
}

// 磁盘删除：递归删除整个文件夹 + 级联删索引（高风险，前端需二次确认）
app.delete('/api/folders/:id/disk', (req, res) => {
  const id = Number(req.params.id)
  const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
  if (!folder) return fail(res, 404, '文件夹记录不存在')
  if (folder.vault) return fail(res, 403, '保险箱中的文件夹请通过保险箱界面操作')

  const check = validateFolderDeletable(folder.path)
  if (!check.ok) return fail(res, 400, check.error)

  const abs = path.resolve(folder.path)
  if (!fs.existsSync(abs)) {
    // 磁盘上已不存在，仅清理索引
    db.prepare('DELETE FROM folders WHERE id = ?').run(id)
    return ok(res, { deleted: true, diskDeleted: false, note: '磁盘文件夹已不存在，索引已清除' })
  }
  try {
    const stat = fs.statSync(abs)
    if (!stat.isDirectory()) return fail(res, 400, '目标不是文件夹: ' + abs)
    fs.rmSync(abs, { recursive: true, force: true })
  } catch (e) {
    return fail(res, 500, '删除磁盘文件夹失败: ' + e.message)
  }
  db.prepare('DELETE FROM folders WHERE id = ?').run(id) // 级联清 photos/photo_tags
  ok(res, { deleted: true, diskDeleted: true, note: '文件夹及其中所有文件已从磁盘永久删除' })
})

// ---------- 图片列表 + 过滤 ----------
// 保险箱中的图片默认不参与主相册浏览；只有解锁后按文件夹浏览时才可见
// 按请求校验：图片所属文件夹在保险箱中且当前请求未解锁
function photoLockedForReq(photo, req) {
  if (!photo) return false
  const folder = db.prepare('SELECT vault FROM folders WHERE id = ?').get(photo.folder_id)
  return !!folder?.vault && !vault.isUnlockedRequest(req)
}

app.get('/api/photos', (req, res) => {
  const { tags, mode, search, folder, sort } = req.query
  const tagIds = (tags ? String(tags).split(',').map(Number).filter(Boolean) : [])
  const where = []
  const args = []

  if (folder) {
    const fid = Number(folder)
    const f = db.prepare('SELECT id, vault FROM folders WHERE id = ?').get(fid)
    if (f?.vault && !vault.isUnlockedRequest(req)) return fail(res, 403, '保险箱已锁定，请先解锁')
    where.push('p.folder_id = ?'); args.push(fid)
  } else {
    // 主相册：排除保险箱中的文件夹
    where.push('p.folder_id IN (SELECT id FROM folders WHERE vault = 0)')
  }
  if (search) { where.push('p.filename LIKE ?'); args.push('%' + search + '%') }

  let sql = `SELECT p.* FROM photos p WHERE 1=1`
  if (where.length) sql += ' AND ' + where.join(' AND ')

  if (tagIds.length) {
    if (mode === 'all') {
      // 必须同时包含所有选中标签
      sql += ` AND p.id IN (
        SELECT photo_id FROM photo_tags WHERE tag_id IN (${tagIds.map(() => '?').join(',')})
        GROUP BY photo_id HAVING COUNT(DISTINCT tag_id) = ?
      )`
      args.push(...tagIds, tagIds.length)
    } else {
      // 包含任一标签
      sql += ` AND p.id IN (
        SELECT DISTINCT photo_id FROM photo_tags WHERE tag_id IN (${tagIds.map(() => '?').join(',')})
      )`
      args.push(...tagIds)
    }
  }

  const order = sort === 'name' ? 'p.filename ASC'
    : sort === 'size' ? 'p.size DESC'
    : sort === 'oldest' ? 'p.mtime ASC'
    : 'p.mtime DESC'
  sql += ' ORDER BY ' + order

  const rows = db.prepare(sql).all(...args)
  ok(res, { total: rows.length, photos: attachTags(rows) })
})

app.get('/api/photos/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM photos WHERE id = ?').get(Number(req.params.id))
  if (!p) return fail(res, 404, '图片不存在')
  if (photoLockedForReq(p, req)) return fail(res, 403, '保险箱已锁定，请先解锁')
  const folder = db.prepare('SELECT path, name, vault FROM folders WHERE id = ?').get(p.folder_id)
  ok(res, { ...attachTags([p])[0], folder })
})

// 系统内删除：仅移除数据库索引，不动磁盘文件
app.delete('/api/photos/:id', (req, res) => {
  const id = Number(req.params.id)
  const p = db.prepare('SELECT * FROM photos WHERE id = ?').get(id)
  if (!p) return fail(res, 404, '图片不存在')
  if (photoLockedForReq(p, req)) return fail(res, 403, '保险箱已锁定，请先解锁')
  db.prepare('DELETE FROM photos WHERE id = ?').run(id)
  ok(res, { deleted: true, note: '已从索引移除，磁盘文件未删除' })
})

// ---------- 删除辅助 ----------
// 从磁盘删除图片文件。返回 { ok, error? }，安全校验失败时不删除。
function deleteDiskFile(photo) {
  const target = photo.path
  if (!target || typeof target !== 'string') return { ok: false, error: '图片路径无效' }
  const abs = path.resolve(target)
  // 必须是图片扩展名，避免误删任意文件
  if (!fsUtils.isImage(abs)) return { ok: false, error: '目标不是图片文件，已拒绝删除: ' + abs }
  // 必须位于某个已导入文件夹之内，防止路径被篡改
  const folders = db.prepare('SELECT path FROM folders').all()
  const inside = folders.some(f => {
    const root = path.resolve(f.path)
    const rel = path.relative(root, abs)
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
  })
  if (!inside) return { ok: false, error: '文件不在任何已导入文件夹内，已拒绝删除: ' + abs }
  try {
    if (!fs.existsSync(abs)) return { ok: true, missing: true } // 文件已不在，视为成功清索引
    const stat = fs.statSync(abs)
    if (!stat.isFile()) return { ok: false, error: '目标不是普通文件: ' + abs }
    fs.unlinkSync(abs)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: '删除磁盘文件失败: ' + e.message }
  }
}

// 磁盘删除：同时删除磁盘文件 + 数据库索引
app.delete('/api/photos/:id/disk', (req, res) => {
  const id = Number(req.params.id)
  const p = db.prepare('SELECT * FROM photos WHERE id = ?').get(id)
  if (!p) return fail(res, 404, '图片不存在')
  if (photoLockedForReq(p, req)) return fail(res, 403, '保险箱已锁定，请先解锁')
  const result = deleteDiskFile(p)
  if (!result.ok) return fail(res, 400, result.error)
  db.prepare('DELETE FROM photos WHERE id = ?').run(id)
  ok(res, { deleted: true, diskDeleted: !result.missing, note: result.missing ? '磁盘文件已不存在，索引已清除' : '磁盘文件与索引均已删除' })
})

// 批量删除：fromDisk=false 仅移除索引；true 同时删磁盘文件
app.post('/api/photos/batch-delete', (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : [])
    .map(Number).filter(Boolean)
  const fromDisk = req.body.fromDisk === true
  if (!ids.length) return fail(res, 400, '没有选择要删除的图片')
  // 涉及保险箱图片时必须已解锁
  for (const id of ids) {
    const p = db.prepare('SELECT * FROM photos WHERE id = ?').get(id)
    if (p && photoLockedForReq(p, req)) return fail(res, 403, '保险箱已锁定，请先解锁')
  }

  let removed = 0
  let diskDeleted = 0
  const errors = []
  for (const id of ids) {
    const p = db.prepare('SELECT * FROM photos WHERE id = ?').get(id)
    if (!p) { errors.push({ id, error: '图片不存在' }); continue }
    if (fromDisk) {
      const result = deleteDiskFile(p)
      if (!result.ok) { errors.push({ id, error: result.error }); continue }
      if (!result.missing) diskDeleted++
    }
    db.prepare('DELETE FROM photos WHERE id = ?').run(id)
    removed++
  }
  ok(res, { removed, diskDeleted, failed: errors.length, errors })
})

// ---------- 媒体流（支持 Range） ----------
app.get('/media/:id', (req, res) => {
  const p = db.prepare('SELECT path, filename, size, folder_id FROM photos WHERE id = ?').get(Number(req.params.id))
  if (!p) return fail(res, 404, '图片不存在')
  const folder = db.prepare('SELECT vault FROM folders WHERE id = ?').get(p.folder_id)
  const isVault = !!folder?.vault
  if (isVault && !vault.isUnlockedRequest(req)) return fail(res, 403, '保险箱已锁定，请先解锁')
  if (!fsUtils.fileExists(p.path)) return fail(res, 404, '磁盘文件已丢失: ' + p.path)

  const ext = path.extname(p.filename).toLowerCase()
  const mime = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.gif': 'image/gif', '.bmp': 'image/bmp', '.webp': 'image/webp',
    '.avif': 'image/avif', '.tif': 'image/tiff', '.tiff': 'image/tiff'
  }[ext] || 'application/octet-stream'

  const stat = fs.statSync(p.path)
  const fileSize = stat.size
  const range = req.headers.range
  // 保险箱图片禁止缓存，锁定后不会残留可见内容
  const cacheControl = isVault ? 'no-store, private' : 'public, max-age=86400'

  if (range) {
    const parts = /bytes=(\d*)-(\d*)/.exec(range)
    if (!parts) { res.status(416).end(); return }
    let start = parts[1] ? parseInt(parts[1], 10) : 0
    let end = parts[2] ? parseInt(parts[2], 10) : fileSize - 1
    if (start >= fileSize) { res.status(416).set('Content-Range', `bytes */${fileSize}`).end(); return }
    if (end >= fileSize) end = fileSize - 1
    res.writeHead(206, {
      'Content-Type': mime,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheControl
    })
    fs.createReadStream(p.path, { start, end }).pipe(res)
  } else {
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheControl
    })
    fs.createReadStream(p.path).pipe(res)
  }
})

// 缩略图：直接使用原图（前端 CSS 缩放）；如需真正的缩略图可在此接入 sharp
app.get('/media/:id/thumb', (req, res) => {
  const q = new URLSearchParams()
  if (req.query.vaultToken) q.set('vaultToken', String(req.query.vaultToken))
  if (req.query.startupToken) q.set('startupToken', String(req.query.startupToken))
  const s = q.toString()
  res.redirect('/media/' + req.params.id + (s ? '?' + s : ''))
})

// ---------- 标签 ----------
app.get('/api/tags', (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, COUNT(pt.photo_id) AS count
    FROM tags t LEFT JOIN photo_tags pt ON pt.tag_id = t.id
    GROUP BY t.id ORDER BY count DESC, t.name ASC
  `).all()
  ok(res, rows)
})

app.post('/api/tags', (req, res) => {
  const name = String(req.body.name || '').trim()
  const color = String(req.body.color || '#6366f1').trim()
  if (!name) return fail(res, 400, '标签名不能为空')
  if (name.length > 40) return fail(res, 400, '标签名不能超过 40 个字符')
  try {
    const r = db.prepare('INSERT INTO tags(name, color, created_at) VALUES (?, ?, ?)')
      .run(name, color, Date.now())
    ok(res, { id: Number(r.lastInsertRowid), name, color, count: 0 })
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return fail(res, 409, '标签已存在')
    fail(res, 500, e.message)
  }
})

app.put('/api/tags/:id', (req, res) => {
  const id = Number(req.params.id)
  const name = String(req.body.name || '').trim()
  const color = String(req.body.color || '').trim() || undefined
  if (!name) return fail(res, 400, '标签名不能为空')
  try {
    if (color) db.prepare('UPDATE tags SET name = ?, color = ? WHERE id = ?').run(name, color, id)
    else db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(name, id)
    ok(res, db.prepare('SELECT * FROM tags WHERE id = ?').get(id))
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return fail(res, 409, '标签名已存在')
    fail(res, 500, e.message)
  }
})

app.delete('/api/tags/:id', (req, res) => {
  const id = Number(req.params.id)
  db.prepare('DELETE FROM tags WHERE id = ?').run(id)
  ok(res, { deleted: true })
})

// 给图片打标签（支持批量 ids）
app.post('/api/photos/:id/tags', (req, res) => {
  const photoId = Number(req.params.id)
  const tagIds = (Array.isArray(req.body.tagIds) ? req.body.tagIds : [req.body.tagId])
    .map(Number).filter(Boolean)
  const names = Array.isArray(req.body.names) ? req.body.names : []
  if (!tagIds.length && !names.length) return fail(res, 400, '缺少标签')

  // 允许通过名称即时创建标签
  const ensureTag = db.prepare('INSERT OR IGNORE INTO tags(name, color, created_at) VALUES (?, ?, ?)')
  const findTag = db.prepare('SELECT id FROM tags WHERE name = ? COLLATE NOCASE')
  const colors = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444']
  for (const n of names) {
    const nm = String(n).trim()
    if (!nm) continue
    ensureTag.run(nm, colors[Math.floor(Math.random() * colors.length)], Date.now())
    const t = findTag.get(nm)
    if (t) tagIds.push(t.id)
  }

  const link = db.prepare('INSERT OR IGNORE INTO photo_tags(photo_id, tag_id, created_at) VALUES (?, ?, ?)')
  const tx = db.transaction(() => { for (const tid of tagIds) link.run(photoId, tid, Date.now()) })
  tx()
  const p = db.prepare('SELECT * FROM photos WHERE id = ?').get(photoId)
  if (!p) return fail(res, 404, '图片不存在')
  ok(res, attachTags([p])[0])
})

// 批量给多张图片打标签
app.post('/api/photos/batch-tags', (req, res) => {
  const photoIds = (Array.isArray(req.body.photoIds) ? req.body.photoIds : []).map(Number).filter(Boolean)
  const tagIds = (Array.isArray(req.body.tagIds) ? req.body.tagIds : []).map(Number).filter(Boolean)
  if (!photoIds.length || !tagIds.length) return fail(res, 400, '缺少图片或标签')
  const link = db.prepare('INSERT OR IGNORE INTO photo_tags(photo_id, tag_id, created_at) VALUES (?, ?, ?)')
  const tx = db.transaction(() => {
    for (const pid of photoIds) for (const tid of tagIds) link.run(pid, tid, Date.now())
  })
  tx()
  ok(res, { updated: photoIds.length * tagIds.length })
})

app.delete('/api/photos/:id/tags/:tagId', (req, res) => {
  db.prepare('DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?')
    .run(Number(req.params.id), Number(req.params.tagId))
  ok(res, { removed: true })
})

// ---------- 统计 ----------
app.get('/api/stats', (req, res) => {
  const photos = db.prepare('SELECT COUNT(*) AS c FROM photos p WHERE p.folder_id IN (SELECT id FROM folders WHERE vault = 0)').get().c
  const folders = db.prepare('SELECT COUNT(*) AS c FROM folders WHERE vault = 0').get().c
  const tags = db.prepare('SELECT COUNT(*) AS c FROM tags').get().c
  const totalSize = db.prepare('SELECT COALESCE(SUM(p.size),0) AS s FROM photos p WHERE p.folder_id IN (SELECT id FROM folders WHERE vault = 0)').get().s
  ok(res, { photos, folders, tags, totalSize })
})

app.get('/api/health', (req, res) => {
  ok(res, { status: 'running', db: DB_PATH, node: process.version })
})

// ---------- 静态前端托管（Electron 生产模式使用） ----------
// 仅当 dist 目录存在时启用；开发模式由 Vite 提供前端，此处不干扰 API
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR))
  // SPA 回退：非 /api、非 /media 的 GET 请求返回 index.html
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) return next()
    res.sendFile(path.join(DIST_DIR, 'index.html'))
  })
}

// 统一的启动入口：返回 http.Server，供独立运行或 Electron 内嵌调用
// 端口被占用时自动顺延到下一个可用端口（最多 maxTry 个），避免 EADDRINUSE 导致进程崩溃。
// 实际监听的端口会挂在 server.actualPort 上，供调用方（Electron）加载窗口使用。
function startServer(port = PORT, options = {}) {
  const maxTry = options.maxTry ?? 20
  return new Promise((resolve, reject) => {
    let currentPort = port
    let tried = 0

    const attempt = () => {
      const srv = app.listen(currentPort)
      const onError = (err) => {
        srv.removeListener('error', onError)
        if (err && err.code === 'EADDRINUSE' && tried < maxTry) {
          tried++
          console.warn(`[相册] 端口 ${currentPort} 已被占用，尝试 ${currentPort + 1}`)
          currentPort++
          attempt()
        } else {
          // 其他错误（或重试耗尽）交给调用方处理，不再抛出未捕获异常
          reject(err)
        }
      }
      srv.once('error', onError)
      srv.once('listening', () => {
        srv.removeListener('error', onError)
        srv.actualPort = currentPort
        console.log(`相册服务已启动: http://localhost:${currentPort}`)
        console.log(`数据库: ${DB_PATH}`)
        resolve(srv)
      })
    }
    attempt()
  })
}

// 被 Electron 内嵌时（require.main !== module）不自动监听，由主进程决定
if (require.main === module) {
  startServer()
}

module.exports = { app, startServer, PORT, DB_PATH, vault, settings }
