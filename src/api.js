const BASE = ''

async function request(url, options = {}) {
  let res
  try {
    res = await fetch(BASE + url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    })
  } catch (e) {
    throw new Error('无法连接到相册服务，请确认后端已启动（双击运行「一键启动.bat」）')
  }
  let body
  try { body = await res.json() } catch (e) { body = { ok: false, error: '服务器响应异常' } }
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

  // 其它
  stats: () => request('/api/stats'),
  mediaUrl: (id) => '/media/' + id
}
