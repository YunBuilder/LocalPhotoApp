const fs = require('fs')
const path = require('path')
const os = require('os')

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.avif', '.tif', '.tiff'])

function isImage(file) {
  return IMAGE_EXTS.has(path.extname(file).toLowerCase())
}

function normalize(p) {
  return path.normalize(p).replace(/[\\/]+$/, '') || path.parse(p).root
}

/** 列出磁盘根目录（Windows 返回各盘符，其它系统返回 /） */
function listRoots() {
  if (os.platform() === 'win32') {
    const roots = []
    for (let c = 65; c <= 90; c++) {
      const drive = String.fromCharCode(c) + ':\\'
      try { if (fs.existsSync(drive)) roots.push({ name: drive, path: drive, type: 'drive' }) } catch (e) {}
    }
    return roots
  }
  return [{ name: '/', path: '/', type: 'drive' }]
}

/** 列出某个目录下的子目录和图片数量（供前端逐级浏览） */
function listDirectory(dirPath) {
  let target = dirPath
  if (!target || target === '/') target = os.platform() === 'win32' ? 'C:\\' : '/'
  target = normalize(target)

  let stat
  try { stat = fs.statSync(target) } catch (e) { throw new Error('路径不存在或无法访问: ' + target) }
  if (!stat.isDirectory()) throw new Error('这不是一个目录: ' + target)

  const entries = []
  let names = []
  try { names = fs.readdirSync(target) } catch (e) { throw new Error('无法读取目录: ' + target + '（' + e.message + '）') }

  for (const name of names) {
    if (name.startsWith('.')) continue
    const full = path.join(target, name)
    try {
      const st = fs.statSync(full)
      if (st.isDirectory()) {
        entries.push({ name, path: full, type: 'dir' })
      } else if (st.isFile() && isImage(name)) {
        entries.push({ name, path: full, type: 'image', size: st.size })
      }
    } catch (e) {
      // 跳过无权限的条目
    }
  }

  const dirs = entries.filter(e => e.type === 'dir').sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  const images = entries.filter(e => e.type === 'image').sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  const parent = path.dirname(target)
  return {
    current: target,
    parent: parent === target ? null : parent,
    dirs,
    imageCount: images.length,
    images: images.slice(0, 200) // 预览最多 200 张
  }
}

/** 读取图片尺寸，失败返回 null */
function imageSize(file) {
  try {
    const { imageSize: sizeOf } = require('image-size')
    const dim = sizeOf(file)
    return { width: dim.width || null, height: dim.height || null }
  } catch (e) {
    return { width: null, height: null }
  }
}

/** 递归扫描文件夹下所有图片，通过回调逐条返回（避免一次性占用过多内存） */
function scanImages(rootDir, onImage) {
  const results = []
  const stack = [normalize(rootDir)]
  let scanned = 0

  while (stack.length) {
    const dir = stack.pop()
    let names = []
    try { names = fs.readdirSync(dir, { withFileTypes: true }) } catch (e) { continue }
    for (const ent of names) {
      if (ent.name.startsWith('.')) continue
      const full = path.join(dir, ent.name)
      try {
        if (ent.isDirectory()) {
          stack.push(full)
        } else if (ent.isFile() && isImage(ent.name)) {
          const st = fs.statSync(full)
          const dim = imageSize(full)
          const item = {
            path: full,
            filename: ent.name,
            mtime: Math.floor(st.mtimeMs),
            size: st.size,
            width: dim.width,
            height: dim.height
          }
          results.push(item)
          if (onImage) onImage(item)
        }
      } catch (e) {}
      scanned++
    }
  }
  return { images: results, scanned }
}

/** 读取图片尺寸，使用 Buffer 异步读取文件头，避免同步 IO 阻塞事件循环 */
function imageSizeAsync(file) {
  return new Promise((resolve) => {
    fs.open(file, 'r', (err, fd) => {
      if (err) return resolve({ width: null, height: null })
      // 读取前 64KB 足够图片头解析；大文件也不受影响
      const buf = Buffer.alloc(65536)
      fs.read(fd, buf, 0, buf.length, 0, (readErr, bytesRead) => {
        // 等待文件句柄真正关闭后再返回，避免 Windows 下随后移动/重命名文件夹时出现 EPERM
        fs.close(fd, () => {
          if (readErr || !bytesRead) return resolve({ width: null, height: null })
          try {
            const { imageSize: sizeOf } = require('image-size')
            const dim = sizeOf(buf.subarray(0, bytesRead))
            resolve({ width: dim.width || null, height: dim.height || null })
          } catch (e) {
            resolve({ width: null, height: null })
          }
        })
      })
    })
  })
}

/**
 * 异步分批扫描文件夹。每处理一个目录就让出事件循环，避免阻塞 Electron 主进程导致窗口假死。
 * onProgress({ scanned, images, phase }) 用于向前端回报进度。
 */
async function scanImagesAsync(rootDir, onProgress) {
  const results = []
  const stack = [normalize(rootDir)]
  let scanned = 0
  // 每让出一次前处理的目录数（控制单次同步块的时长）
  const DIR_BUDGET = 8

  while (stack.length) {
    // 一个同步时间片：处理若干目录后 yield
    let budget = DIR_BUDGET
    while (stack.length && budget-- > 0) {
      const dir = stack.pop()
      let names = []
      try { names = fs.readdirSync(dir, { withFileTypes: true }) } catch (e) { continue }
      for (const ent of names) {
        if (ent.name.startsWith('.')) continue
        const full = path.join(dir, ent.name)
        try {
          if (ent.isDirectory()) {
            stack.push(full)
          } else if (ent.isFile() && isImage(ent.name)) {
            const st = fs.statSync(full)
            const dim = await imageSizeAsync(full)
            results.push({
              path: full,
              filename: ent.name,
              mtime: Math.floor(st.mtimeMs),
              size: st.size,
              width: dim.width,
              height: dim.height
            })
          }
        } catch (e) {}
        scanned++
      }
    }
    if (onProgress) onProgress({ scanned, images: results.length, remaining: stack.length })
    // 让出事件循环，使 UI 心跳/IPC/渲染保持响应
    await new Promise(resolve => setImmediate(resolve))
  }
  return { images: results, scanned }
}

function fileExists(p) {
  try { return fs.statSync(p).isFile() } catch (e) { return false }
}

module.exports = { listRoots, listDirectory, scanImages, scanImagesAsync, imageSize, imageSizeAsync, isImage, normalize, fileExists }
