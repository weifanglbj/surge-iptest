/*
 * Surge 稳定版节点网速面板
 *
 * Surge $httpClient 不支持流式读取，因此使用一次 3 MB 完整响应测速，
 * 避免 5 MB / 10 MB 大响应在低速节点上超时或被限制。
 * 面板图标按速度变：<10 Mbps 乌龟，10-50 Mbps 兔子，>50 Mbps 闪电；
 * 图标颜色按延迟变：<150 ms 绿，150-300 ms 黄，>300 ms 红。
 * 延迟连测 3 次取最小值：单次采样受冷启动和抖动影响大，
 * ping 走 http 不走 https，避免 TLS 握手时间算进延迟。
 */

const PACKET_BYTES = 3 * 1024 * 1024
const DOWNLOAD_URL = 'https://speed.cloudflare.com/__down?bytes=' + PACKET_BYTES
const PING_URL = 'http://cp.cloudflare.com/generate_204'
const PING_COUNT = 3
const TIMEOUT = 60 // 下载超时(秒); 模块 timeout=75 覆盖 ping+下载总时长

function get(url, timeout, expectedStatus) {
  return new Promise(function (resolve, reject) {
    const started = Date.now()
    $httpClient.get({
      url: url + (url.indexOf('?') >= 0 ? '&' : '?') + 'surge_stable_speedtest=' + started,
      timeout: timeout,
      headers: {
        'User-Agent': 'Surge Stable SpeedTest',
        'Cache-Control': 'no-cache'
      }
    }, function (error, response, data) {
      const elapsed = Date.now() - started
      if (error) return reject(new Error('请求超时或网络错误'))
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

function mbps(bytes, milliseconds) {
  return bytes * 8 / milliseconds / 1000
}

function kbPerSecond(bytes, milliseconds) {
  return bytes / milliseconds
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
  const panel = {
    title: '节点网速',
    content: '正在测试 3 MB…',
    icon: 'speedometer',
    'icon-color': '#0A84FF'
  }

  try {
    const pings = []
    for (let i = 0; i < PING_COUNT; i++) {
      try {
        const ping = await get(PING_URL, 15, 204)
        pings.push(ping.elapsed)
      } catch (e) {
        // 单次 ping 失败不影响整体，取剩下几次的最小值
      }
    }
    if (!pings.length) throw new Error('延迟测试失败')
    const pingMs = Math.min.apply(null, pings)

    const download = await get(DOWNLOAD_URL, TIMEOUT)
    if (!download.data || download.data.length < PACKET_BYTES * 0.9) {
      throw new Error('测速数据不完整, 结果不可信')
    }
    const valueMbps = mbps(PACKET_BYTES, download.elapsed)
    const valueKBs = kbPerSecond(PACKET_BYTES, download.elapsed)

    panel.title = '节点网速 · ' + valueMbps.toFixed(2) + ' Mbps'
    panel.content = [
      '测速文件  3 MB',
      '下载速度  ' + valueMbps.toFixed(2) + ' Mbps（' + valueKBs.toFixed(0) + ' KB/s）',
      '延迟      ' + pingMs + ' ms',
      '耗时      ' + (download.elapsed / 1000).toFixed(2) + ' 秒',
      '',
      '测速源    Cloudflare',
      '仅下载，不上传数据'
    ].join('\n')
    panel.icon = speedIcon(valueMbps)
    panel['icon-color'] = latencyColor(pingMs)
  } catch (e) {
    panel.title = '节点网速 · 失败'
    panel['icon-color'] = '#FF453A'
    panel.content = '测速失败\n' + (e.message || '请求超时或网络错误') + '\n请切换节点后重试'
  } finally {
    $done(panel)
  }
})()
