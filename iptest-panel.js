/*
 * Surge IP 面板：分别显示 XBuding 原始风险分、IPTest Scamalytics 欺诈值和 IPTest 综合分。
 * 风险分按来源原样展示，不将不同网站的分数混合平均。
 */
const API_XBUDING = 'https://ip.xbuding.com/api/ip?format=json'
const API_IPTEST_IP = 'https://iptest.us/api/ip'
const API_IPTEST_LOOKUP = 'https://iptest.us/api/lookup'
const API_IPTEST_ENRICH = 'https://iptest.us/api/enrich'

function request(url, method, body) {
  return new Promise((resolve, reject) => {
    const options = { url: url, method: method || 'GET', headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json' } }
    if (body) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body) }
    $httpClient.get(options, function (error, response, data) {
      if (error) return reject(error)
      if (!response || response.status < 200 || response.status >= 300) return reject(new Error('HTTP ' + (response && response.status)))
      try { resolve(JSON.parse(data)) } catch (e) { reject(e) }
    })
  })
}
function post(url, body) {
  return new Promise((resolve, reject) => {
    $httpClient.post({ url: url, headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, function (error, response, data) {
      if (error) return reject(error)
      if (!response || response.status < 200 || response.status >= 300) return reject(new Error('HTTP ' + (response && response.status)))
      try { resolve(JSON.parse(data)) } catch (e) { reject(e) }
    })
  })
}
function optional(promise) { return promise.catch(function () { return null }) }
function row(label, value) { let l = label; while (l.length < 4) l += ' '; return l + '  ' + value }
function countryFlag(code) {
  if (!code || code.length !== 2) return ''
  return String.fromCodePoint.apply(null, code.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0) }))
}
;(async () => {
  const panel = { title: 'IP 双源检测', content: '请刷新面板', icon: 'shield', 'icon-color': '#22C55E' }
  try {
    // 两家都分别检查 Surge 当前出口，不把任一家的 IP 当另一家的评分对象。
    const results = await Promise.all([
      optional(request(API_XBUDING)),
      optional(request(API_IPTEST_IP)),
    ])
    const xbudingResponse = results[0]
    const iptestIpResponse = results[1]
    const xb = xbudingResponse && (xbudingResponse.report || xbudingResponse)
    let iptest = null
    if (iptestIpResponse && iptestIpResponse.ip) {
      iptest = await optional(post(API_IPTEST_LOOKUP, { checkyourip: iptestIpResponse.ip }))
    }
    if (iptest && iptest.ip) {
      const risk = iptest.risk || {}
      const enrich = await optional(post(API_IPTEST_ENRICH, {
        ip: iptest.ip,
        cc: (iptest.geo && iptest.geo.countryCode) || (iptestIpResponse.geo && iptestIpResponse.geo.countryCode) || '',
        proxy: risk.proxy ? '1' : '0', hosting: risk.hosting ? '1' : '0',
        tor: risk.tor ? '1' : '0', relay: risk.relay ? '1' : '0',
      }))
      if (enrich) iptest.enrich = enrich
    }

    const xbIp = xb && xb.ip
    const iptIp = iptest && iptest.ip
    const ip = xbIp || iptIp || (iptestIpResponse && iptestIpResponse.ip) || '未知'
    const xbSameIp = !!(xbIp && iptIp && xbIp === iptIp)
    const xbRisk = xb && typeof xb.riskScore === 'number' ? xb.riskScore + '% ' + (xb.riskLevel || '') : ''
    const iptRisk = iptest && iptest.enrich && typeof iptest.enrich.composite === 'number' ? iptest.enrich.composite + '% (综合评分)' : ''
    const iptFraud = iptest && iptest.risk && typeof iptest.risk.score === 'number' ? iptest.risk.score + '% (Scamalytics 欺诈值)' : ''
    const xbCountry = xb && (xb.countryName || xb.country)
    const iptCountry = iptest && iptest.geo && iptest.geo.country
    const xbLocation = xb ? [xbCountry, xb.region, xb.city].filter(Boolean).join(' / ') : ''
    const iptLocation = iptest && iptest.geo ? [iptest.geo.country, iptest.geo.city].filter(Boolean).join(' / ') : ''
    const xbAsn = xb && xb.asn ? String(xb.asn) : ''
    const iptAsn = iptest && iptest.network && (iptest.network.asnText || (iptest.network.asn ? 'AS' + iptest.network.asn : ''))
    const iptRiskFlags = iptest && iptest.risk ? ['vpn','proxy','tor','relay','hosting'].filter(function (k) { return iptest.risk[k] }).map(function (k) { return ({vpn:'VPN',proxy:'代理',tor:'Tor',relay:'中继',hosting:'机房'})[k] }) : []
    const lines = [
      row('出口IP', ip),
      row('IP 一致', xbIp && iptIp ? (xbSameIp ? '是' : '否（两站检测到不同出口）') : '无法核对'),
      row('XB 风险', xbRisk || '未返回'),
      row('XB 类型', xb ? [xb.ipType, xb.isNative === true ? '原生' : xb.isNative === false ? '广播' : ''].filter(Boolean).join(' / ') || '—' : '请求失败'),
      row('XB 位置', xbLocation || '未返回'),
      row('XB ASN', xbAsn || '未返回'),
      row('IP 欺诈', iptFraud || '未返回'),
      row('IP 综合', iptRisk || '未返回'),
      row('IP 类型', iptest && iptest.type ? [iptest.type.kind, iptest.type.origin].filter(Boolean).join(' / ') : '未返回'),
      row('IP 标记', iptRiskFlags.length ? iptRiskFlags.join(' · ') : '无 / 未返回'),
      row('IP 位置', iptLocation || '未返回'),
      row('IP ASN', iptAsn || '未返回'),
      row('测试源', 'XBuding / IPTest · 分数不混算'),
    ]
    panel.title = xbRisk && iptRisk ? 'IP 双源检测 · 已完成' : 'IP 双源检测 · 部分结果'
    panel.content = lines.join('\n')
    panel['icon-color'] = xbRisk && iptRisk ? '#22C55E' : '#EAB308'
  } catch (e) {
    panel.title = 'IP 双源检测 · 检测失败'
    panel.content = '请检查网络和 Surge 策略后刷新面板'
    panel['icon-color'] = '#EF4444'
  } finally { $done(panel) }
})()
