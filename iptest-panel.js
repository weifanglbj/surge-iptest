/*
 * Surge IP 双源检测面板：XBuding 与 IPTest 两源并行请求，失败重试一次。
 * 两站风险分、欺诈值、综合分均按原来源展示，不混算。
 */
const API_XBUDING = 'https://ip.xbuding.com/api/ip?format=json'
const API_IPTEST_IP = 'https://iptest.us/api/ip'
const API_IPTEST_LOOKUP = 'https://iptest.us/api/lookup'
const API_IPTEST_ENRICH = 'https://iptest.us/api/enrich'

function request(method, url, body) {
  return new Promise((resolve, reject) => {
    const opts = { url: url, timeout: 12, headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json' } }
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body) }
    $httpClient[method](opts, function (error, response, data) {
      if (error) return reject(new Error(String(error).slice(0, 40)))
      if (!response || response.status < 200 || response.status >= 300) return reject(new Error('HTTP ' + (response && response.status)))
      try { resolve(JSON.parse(data)) } catch (e) { reject(new Error('返回非JSON')) }
    })
  })
}
function get(url) { return request('get', url) }
function post(url, body) { return request('post', url, body) }
function retry(fn) { return fn().catch(function () { return fn() }) }
function attempt(fn) {
  return retry(fn).then(function (v) { return { ok: true, value: v } }, function (e) { return { ok: false, error: e.message || '失败' } })
}
function row(label, value) { let l = label; while (l.length < 4) l += ' '; return l + '  ' + value }
function flag(code) {
  if (!code || code.length !== 2) return ''
  return String.fromCodePoint.apply(null, code.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0) }))
}
;(async () => {
  const panel = { title: 'IP 双源检测', content: '请刷新面板', icon: 'shield', 'icon-color': '#22C55E' }
  try {
    const first = await Promise.all([
      attempt(function () { return get(API_XBUDING) }),
      attempt(function () { return get(API_IPTEST_IP) }),
    ])
    const xb = first[0].ok ? (first[0].value.report || first[0].value) : null
    const iptestIp = first[1].ok ? first[1].value : null
    const lookupIp = (iptestIp && iptestIp.ip) || (xb && xb.ip)
    let iptest = null, enrich = null, iptError = first[1].ok ? '' : first[1].error
    if (lookupIp) {
      const cc = (iptestIp && iptestIp.geo && iptestIp.geo.countryCode) || (xb && xb.countryCode) || ''
      const second = await Promise.all([
        attempt(function () { return post(API_IPTEST_LOOKUP, { checkyourip: lookupIp }) }),
        attempt(function () { return post(API_IPTEST_ENRICH, { ip: lookupIp, cc: cc, proxy: '0', hosting: '0', tor: '0', relay: '0' }) }),
      ])
      if (second[0].ok) iptest = second[0].value; else iptError = second[0].error
      if (second[1].ok) enrich = second[1].value
    }
    const xbIp = xb && xb.ip
    const iptIp = iptest && iptest.ip
    const displayIp = xbIp || iptIp || lookupIp || '未知'
    const sameIp = xbIp && iptIp && xbIp === iptIp
    const miss = iptError ? '未返回(' + iptError + ')' : '未返回'
    const xbRisk = xb && typeof xb.riskScore === 'number' ? xb.riskScore + '% ' + (xb.riskLevel || '') : (first[0].ok ? '未返回' : '未返回(' + first[0].error + ')')
    const composite = enrich && typeof enrich.composite === 'number' ? enrich.composite + '%' : miss
    const fraud = iptest && iptest.risk && typeof iptest.risk.score === 'number' ? iptest.risk.score + '%' : miss
    const xbType = xb ? [xb.ipType, xb.isNative === true ? '原生' : xb.isNative === false ? '广播' : ''].filter(Boolean).join(' · ') : ''
    const iptType = iptest && iptest.type ? [iptest.type.kind, iptest.type.origin].filter(Boolean).join(' · ') : ''
    const xbAsn = xb && xb.asn ? String(xb.asn) : ''
    const iptAsn = iptest && iptest.network && (iptest.network.asnText || (iptest.network.asn ? 'AS' + iptest.network.asn : ''))
    const xbPlace = xb ? [flag(xb.countryCode), xb.countryName || xb.country, xb.region, xb.city].filter(Boolean).join(' ') : ''
    const iptGeo = iptest && iptest.geo
    const iptCc = (iptGeo && iptGeo.countryCode) || (iptestIp && iptestIp.geo && iptestIp.geo.countryCode) || (xb && xb.countryCode)
    const iptPlace = iptGeo ? [flag(iptCc), iptGeo.country, iptGeo.city].filter(Boolean).join(' ') : ''
    const xbOrg = xb && (xb.isp || xb.org)
    const iptOrg = iptest && iptest.network && (iptest.network.isp || iptest.network.org)
    const markers = iptest && iptest.risk ? ['vpn','proxy','tor','relay','hosting'].filter(function (k) { return iptest.risk[k] }).map(function (k) { return ({vpn:'VPN',proxy:'代理',tor:'Tor',relay:'中继',hosting:'机房'})[k] }) : []
    const version = (xb && xb.ipVersion) || (iptest && iptest.ipVersion) || (iptestIp && iptestIp.ipVersion)
    const lines = [
      row(version === 6 || version === '6' ? 'IPv6' : 'IPv4', displayIp),
      row('纯净度', xbRisk + '（xb） ' + composite + '（IP综合）'),
      row('欺诈值', fraud + '（IP / Scamalytics）'),
      row('属性', (xbType || '未返回') + '（xb） ' + (iptType || miss) + '（IP）'),
      row('ASN', (xbAsn || '未返回') + '（xb） ' + (iptAsn || miss) + '（IP）'),
      row('位置', (xbPlace || '未返回') + '（xb） ' + (iptPlace || miss) + '（IP）'),
      row('运营商', (xbOrg || '未返回') + '（xb） ' + (iptOrg || miss) + '（IP）'),
    ]
    if (markers.length) lines.push(row('标记', markers.join(' · ') + '（IP）'))
    if (xbIp && iptIp && !sameIp) lines.splice(1, 0, row('出口IP', '两站不同，请核对分流'))
    lines.push(row('测试源', 'XBuding / IPTest'))
    panel.title = xb && iptest ? 'IP 双源检测' : 'IP 双源检测 · 部分结果'
    panel.content = lines.join('\n')
    panel['icon-color'] = xb && iptest ? '#22C55E' : '#EAB308'
  } catch (e) {
    panel.title = 'IP 双源检测 · 检测失败'
    panel.content = '请检查网络和 Surge 策略后刷新面板'
    panel['icon-color'] = '#EF4444'
  } finally { $done(panel) }
})()
