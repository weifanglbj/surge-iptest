/*
 * Surge 稳定版节点网速面板 v2
 * 延迟：Google generate_204 连测 3 次取最小（cp.cloudflare.com 已 403 弃用）。
 * 下载：Cloudflare 3MB 主源，失败自动切 CacheFly 1MB 备用源；
 * 失败写明真实原因，不再只报“请求超时”。
 * 图标按速度：<10 Mbps 乌龟，10-50 兔子，>50 闪电；颜色按延迟。
 */

const PING_URL = 'http://www.gstatic.com/generate_204'
const PING_COUNT = 3
const SOURCES = [
  { name: 'Cloudflare', url: 'https://speed.cloudflare.com/__down?bytes=3145728', bytes: 3145728, timeout: 45 },
  { name: 'CacheFly', url: 'https://cachefly.cachefly.net/1mb.test', bytes: 1048576, timeout: 30 },
]

function get(url, timeout, expectedStatus) {
  return new Promise(function (resolve, reject) {
    const started = Date.now()
    $httpClient.get({
      url: url + (url.indexOf('?') >= 0 ? '&' : '?') + 'surge_speedtest=' + started,
      timeout: timeout,
      headers: { 'User-Agent': 'Surge Stable SpeedTest', 'Cache-Control': 'no-cache' }
    }, function (error, response, data) {
      const elapsed = Date.now() - started
      if (error) return reject(new Error(String(error).slice(0, 60)))
      if (!response || response.status < 200 || response.status >= 400) {
        return reject(new Error('HTTP ' + (response && response.status)))
      }
      if (expectedStatus && response.status !== expectedStatus) {
        return reject(new Error('HTTP ' + response.status + ', 期望 ' + expectedStatus))
      }
      resolve({ elapsed: elapsed, data: data || '' })
    })
  })
}

function speedIcon(value) {
  if (value >= 50) return 'bolt'
  if (value >= 10) return 'hare'
  return 'tortoise'
}

function latencyColor(ms) {
  if (ms < 150) return '#30D158'
  if (ms < 300) return '#FF9F0A'
  return '#FF453A'
}

;(async function () {
  const panel = { title: '节点网速', content: '正在测试…', icon: 'speedometer', 'icon-color': '#0A84FF' }
  try {
    const pings = []
    for (let i = 0; i < PING_COUNT; i++) {
      try {
        const ping = await get(PING_URL, 10, 204)
        pings.push(ping.elapsed)
      } catch (e) {}
    }
    const pingMs = pings.length ? Math.min.apply(null, pings) : null

    let download = null, source = null, lastError = ''
    for (let i = 0; i < SOURCES.length; i++) {
      try {
        const r = await get(SOURCES[i].url, SOURCES[i].timeout)
        if (!r.data || r.data.length < SOURCES[i].bytes * 0.9) throw new Error('数据不完整(' + r.data.length + '字节)')
        download = r; source = SOURCES[i]; break
      } catch (e) {
        lastError = SOURCES[i].name + ': ' + (e.message || '失败')
      }
    }
    if (!download) throw new Error(lastError || '下载失败')

    const valueMbps = source.bytes * 8 / download.elapsed / 1000
    const valueKBs = source.bytes / download.elapsed
    panel.title = '节点网速 · ' + valueMbps.toFixed(2) + ' Mbps'
    panel.content = [
      '测速文件  ' + (source.bytes / 1048576) + ' MB',
      '下载速度  ' + valueMbps.toFixed(2) + ' Mbps（' + valueKBs.toFixed(0) + ' KB/s）',
      '延迟      ' + (pingMs === null ? '未测得' : pingMs + ' ms'),
      '耗时      ' + (download.elapsed / 1000).toFixed(2) + ' 秒',
      '',
      '测速源    ' + source.name,
      '仅下载，不上传数据'
    ].join('\n')
    panel.icon = speedIcon(valueMbps)
    panel['icon-color'] = pingMs === null ? '#FF9F0A' : latencyColor(pingMs)
  } catch (e) {
    panel.title = '节点网速 · 失败'
    panel['icon-color'] = '#FF453A'
    panel.content = '测速失败\n' + (e.message || '请求超时或网络错误') + '\n请切换节点后重试'
  } finally {
    $done(panel)
  }
})()
