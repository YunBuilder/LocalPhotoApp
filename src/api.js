const BASE = ''

// 保险箱解锁后保存在内存中的会话令牌（同时写入 sessionStorage 以便刷新恢复）
let vaultToken = null
// 开机密码解锁后的会话令牌（同样写入 sessionStorage 以便刷新恢复）
let startupToken = null

async function request(url, options = {}) {
  let res
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (vaultToken) headers['X-Vault-Token'] = vaultToken
  if (startupToken) headers['X-Startup-Token'] = startupToken
  try {
    res = await fetch(BASE + url, {
      ...options,
      headers
    })
  } catch (e) {
    throw new Error('无法连接到相册服务，请确认后端已启动（双击运行「一键启动.bat」）')
  }
  let body
  try { body = await res.json() } catch (e) { body = { ok: false, error: '服务器响应异常' } }
  // 服务重启等导致开机会话失效时，通知界面回到锁屏
  if (res.status === 401 && body.code === 'STARTUP_LOCKED') {
    startupToken = null
    try { sessionStorage.removeItem('startup_token') } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('startup-locked')) } catch (e) {}
  }
  if (!res.ok || body.ok === false) throw new Error(body.error || `请求失败 (${res.status})`)
  return body.data
}

export const api = {
  // 目录
  roots: () => request('/api/roots'),
  dirs: (p) => request('/api/dirs?path=' + encodeURIComponent(p)),
  importFolder: (path) => request('/api/import', { method: 'POST', body: JSON.stringify({ path }) }),
  importProgress: () => request('/api/import/progress'),
  folders: () => request('/api/folders'),
  // 仅移除文件夹索引，保留磁盘文件夹
  deleteFolder: (id) => request('/api/folders/' + id, { method: 'DELETE' }),
  // 递归删除整个磁盘文件夹 + 索引
  deleteFolderFromDisk: (id) => request('/api/folders/' + id + '/disk', { method: 'DELETE' }),

  // 图片
  photos: ({ tags, mode, search, folder, sort } = {}) => {
    const q = new URLSearchParams()
    if (tags && tags.length) q.set('tags', tags.join(','))
    if (mode) q.set('mode', mode)
    if (search) q.set('search', search)
    if (folder) q.set('folder', folder)
    if (sort) q.set('sort', sort)
    return request('/api/photos?' + q.toString())
  },
  photo: (id) => request('/api/photos/' + id),
  deletePhoto: (id) => request('/api/photos/' + id, { method: 'DELETE' }),
  // 系统内删除（仅移除索引）
  deletePhotoIndex: (id) => request('/api/photos/' + id, { method: 'DELETE' }),
  // 磁盘删除（同时删磁盘文件 + 索引）
  deletePhotoFromDisk: (id) => request('/api/photos/' + id + '/disk', { method: 'DELETE' }),
  // 批量删除：fromDisk=false 仅移除索引；true 同时删磁盘文件
  batchDeletePhotos: (ids, fromDisk) => request('/api/photos/batch-delete', {
    method: 'POST', body: JSON.stringify({ ids, fromDisk })
  }),

  // 标签
  tags: () => request('/api/tags'),
  createTag: (name, color) => request('/api/tags', { method: 'POST', body: JSON.stringify({ name, color }) }),
  updateTag: (id, name, color) => request('/api/tags/' + id, { method: 'PUT', body: JSON.stringify({ name, color }) }),
  deleteTag: (id) => request('/api/tags/' + id, { method: 'DELETE' }),
  addTagsToPhoto: (id, tagIds, names) => request('/api/photos/' + id + '/tags', {
    method: 'POST', body: JSON.stringify({ tagIds, names })
  }),
  batchAddTags: (photoIds, tagIds) => request('/api/photos/batch-tags', {
    method: 'POST', body: JSON.stringify({ photoIds, tagIds })
  }),
  removeTagFromPhoto: (photoId, tagId) => request('/api/photos/' + photoId + '/tags/' + tagId, { method: 'DELETE' }),

  // 保险箱
  setVaultToken: (token) => { vaultToken = token || null },
  getVaultToken: () => vaultToken,
  vaultStatus: () => request('/api/vault/status'),
  vaultSetup: (password) => request('/api/vault/setup', { method: 'POST', body: JSON.stringify({ password }) }),
  vaultUnlock: (password) => request('/api/vault/unlock', { method: 'POST', body: JSON.stringify({ password }) }),
  vaultLock: () => request('/api/vault/lock', { method: 'POST' }),
  vaultFolders: () => request('/api/vault/folders'),
  vaultMoveIn: (id) => request('/api/vault/move-in/' + id, { method: 'POST' }),
  vaultMoveOut: (id) => request('/api/vault/move-out/' + id, { method: 'POST' }),
  vaultReveal: (id) => request('/api/vault/folders/' + id + '/reveal', { method: 'POST' }),
  vaultHide: (id) => request('/api/vault/folders/' + id + '/hide', { method: 'POST' }),
  vaultDeleteFolder: (id) => request('/api/vault/folders/' + id, { method: 'DELETE' }),
  vaultImportFolder: (path) => request('/api/vault/import-folder', { method: 'POST', body: JSON.stringify({ path }) }),
  vaultImportFiles: (paths) => request('/api/vault/import-files', { method: 'POST', body: JSON.stringify({ paths }) }),

  // 系统设置（开机密码）
  setStartupToken: (token) => { startupToken = token || null },
  getStartupToken: () => startupToken,
  settingsStatus: () => request('/api/settings/status'),
  settingsUnlock: (password) => request('/api/settings/unlock', { method: 'POST', body: JSON.stringify({ password }) }),
  settingsSetPassword: (password, oldPassword) => request('/api/settings/startup-password', {
    method: 'POST', body: JSON.stringify(oldPassword ? { password, oldPassword } : { password })
  }),
  settingsDisablePassword: (password) => request('/api/settings/startup-password', {
    method: 'DELETE', body: JSON.stringify({ password })
  }),
  settingsLock: () => request('/api/settings/lock', { method: 'POST' }),
  settingsAutoLock: () => request('/api/settings/auto-lock'),
  settingsSetAutoLock: (minutes) => request('/api/settings/auto-lock', {
    method: 'PUT', body: JSON.stringify({ minutes })
  }),

  // 其它
  stats: () => request('/api/stats'),
  mediaUrl: (id) => {
    const q = new URLSearchParams()
    if (vaultToken) q.set('vaultToken', vaultToken)
    if (startupToken) q.set('startupToken', startupToken)
    const s = q.toString()
    return '/media/' + id + (s ? '?' + s : '')
  }
}
