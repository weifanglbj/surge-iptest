/*
 * Surge IP 双源检测面板：紧凑旧版两列排版，分别显示 XBuding 与 IPTest 的真实结果。
 * 两站风险分、欺诈值、综合分均按原来源展示，不混算。
 */
const API_XBUDING = 'https://ip.xbuding.com/api/ip?format=json'
const API_IPTEST_IP = 'https://iptest.us/api/ip'
const API_IPTEST_LOOKUP = 'https://iptest.us/api/lookup'
const API_IPTEST_ENRICH = 'https://iptest.us/api/enrich'

function get(url) {
  return new Promise((resolve, reject) => {
    $httpClient.get({ url: url, headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json' } }, function (error, response, data) {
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
function flag(code) {
  if (!code || code.length !== 2) return ''
  return String.fromCodePoint.apply(null, code.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0) }))
}
;(async () => {
  const panel = { title: 'IP 双源检测', content: '请刷新面板', icon: 'shield', 'icon-color': '#22C55E' }
  try {
    const responses = await Promise.all([optional(get(API_XBUDING)), optional(get(API_IPTEST_IP))])
    const xbResponse = responses[0]
    const iptestIp = responses[1]
    const xb = xbResponse && (xbResponse.report || xbResponse)
    let iptest = null
    if (iptestIp && iptestIp.ip) {
      iptest = await optional(post(API_IPTEST_LOOKUP, { checkyourip: iptestIp.ip }))
      if (iptest && iptest.ip) {
        const r = iptest.risk || {}
        iptest.enrich = await optional(post(API_IPTEST_ENRICH, {
          ip: iptest.ip,
          cc: (iptest.geo && iptest.geo.countryCode) || (iptestIp.geo && iptestIp.geo.countryCode) || '',
          proxy: r.proxy ? '1' : '0', hosting: r.hosting ? '1' : '0', tor: r.tor ? '1' : '0', relay: r.relay ? '1' : '0',
        }))
      }
    }
    const xbIp = xb && xb.ip
    const iptIp = iptest && iptest.ip
    const displayIp = xbIp || iptIp || (iptestIp && iptestIp.ip) || '未知'
    const sameIp = xbIp && iptIp && xbIp === iptIp
    const xbRisk = xb && typeof xb.riskScore === 'number' ? xb.riskScore + '% ' + (xb.riskLevel || '') : '未返回'
    const composite = iptest && iptest.enrich && typeof iptest.enrich.composite === 'number' ? iptest.enrich.composite + '%' : '未返回'
    const fraud = iptest && iptest.risk && typeof iptest.risk.score === 'number' ? iptest.risk.score + '%' : '未返回'
    const xbType = xb ? [xb.ipType, xb.isNative === true ? '原生' : xb.isNative === false ? '广播' : ''].filter(Boolean).join(' · ') : '请求失败'
    const iptType = iptest && iptest.type ? [iptest.type.kind, iptest.type.origin].filter(Boolean).join(' · ') : '未返回'
    const xbAsn = xb && xb.asn ? String(xb.asn) : ''
    const iptAsn = iptest && iptest.network && (iptest.network.asnText || (iptest.network.asn ? 'AS' + iptest.network.asn : ''))
    const xbPlace = xb ? [flag(xb.countryCode), xb.countryName || xb.country, xb.region, xb.city].filter(Boolean).join(' ') : ''
    const iptGeo = iptest && iptest.geo
    const iptPlace = iptGeo ? [flag(iptGeo.countryCode), iptGeo.country, iptGeo.city].filter(Boolean).join(' ') : ''
    const xbOrg = xb && (xb.isp || xb.org)
    const iptOrg = iptest && iptest.network && (iptest.network.isp || iptest.network.org)
    const markers = iptest && iptest.risk ? ['vpn','proxy','tor','relay','hosting'].filter(function (k) { return iptest.risk[k] }).map(function (k) { return ({vpn:'VPN',proxy:'代理',tor:'Tor',relay:'中继',hosting:'机房'})[k] }) : []
    const version = (xb && xb.ipVersion) || (iptest && iptest.ipVersion) || (iptestIp && iptestIp.ipVersion)
    const lines = [
      row(version === 6 || version === '6' ? 'IPv6' : 'IPv4', displayIp),
      row('纯净度', 'XB ' + xbRisk + ' · IP综合 ' + composite),
      row('欺诈值', 'IP ' + fraud + ' (Scamalytics)'),
      row('属性', 'XB ' + xbType + ' · IP ' + iptType),
      row('ASN', 'XB ' + (xbAsn || '—') + (iptAsn ? ' · IP ' + iptAsn : '')),
      row('位置', sameIp ? (xbPlace || iptPlace || '未返回') : 'XB ' + (xbPlace || '未返回') + ' · IP ' + (iptPlace || '未返回')),
      row('运营商', 'XB ' + (xbOrg || '—') + (iptOrg ? ' · IP ' + iptOrg : '')),
    ]
    if (markers.length) lines.push(row('标记', markers.join(' · ')))
    if (xbIp && iptIp && !sameIp) lines.splice(1, 0, row('出口IP', '两站不同，请核对分流'))
    lines.push(row('测试源', 'XBuding / IPTest · 分数不混算'))
    panel.title = xb && iptest ? 'IP 双源检测' : 'IP 双源检测 · 部分结果'
    panel.content = lines.join('\n')
    panel['icon-color'] = xb && iptest ? '#22C55E' : '#EAB308'
  } catch (e) {
    panel.title = 'IP 双源检测 · 检测失败'
    panel.content = '请检查网络和 Surge 策略后刷新面板'
    panel['icon-color'] = '#EF4444'
  } finally { $done(panel) }
})()
