/*
 * Surge IP 双源检测面板 v2：XBuding 与 IPTest 并行。
 * IPTest 侧改用 GET /api/lookup（直接返回当前出口 IP 的完整结果）；
 * lookup 缺 ASN/位置/运营商时，用公开 GET /api/geoip/{ip} 兜底。
 * 两站分数按原来源展示，不混算；源站无分时写明。
 */

const API_XBUDING = 'https://ip.xbuding.com/api/ip?format=json'
const API_IPTEST_IP = 'https://iptest.us/api/ip'
const API_IPTEST_LOOKUP = 'https://iptest.us/api/lookup'
const API_IPTEST_GEOIP = 'https://iptest.us/api/geoip/'

function request(url) {
  return new Promise((resolve, reject) => {
    const opts = { url: url, timeout: 14, headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json' } }
    $httpClient.get(opts, function (error, response, data) {
      if (error) return reject(new Error(String(error).slice(0, 40)))
      if (!response || response.status < 200 || response.status >= 300) return reject(new Error('HTTP ' + (response && response.status)))
      try { resolve(JSON.parse(data)) } catch (e) { reject(new Error('返回非JSON')) }
    })
  })
}

function postJson(url, body) {
  return new Promise((resolve, reject) => {
    const opts = { url: url, timeout: 14, headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    $httpClient.post(opts, function (error, response, data) {
      if (error) return reject(new Error(String(error).slice(0, 40)))
      if (!response || response.status < 200 || response.status >= 300) return reject(new Error('HTTP ' + (response && response.status)))
      try { resolve(JSON.parse(data)) } catch (e) { reject(new Error('返回非JSON')) }
    })
  })
}

function attempt(fn) {
  return fn().then(
    function (v) { return { ok: true, value: v } },
    function () { return fn().then(
      function (v) { return { ok: true, value: v } },
      function (e) { return { ok: false, error: e.message || '失败' } }
    ) }
  )
}

function row(label, value) { let l = label; while (l.length < 4) l += ' '; return l + '  ' + value }

function flag(code) {
  if (!code || code.length !== 2) return ''
  return String.fromCodePoint.apply(null, code.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0) }))
}

function uniq(parts) {
  const seen = {}
  return parts.filter(function (p) { if (!p || seen[p]) return false; seen[p] = true; return true })
}

;(async () => {
  const panel = { title: 'IP 双源检测', content: '请刷新面板', icon: 'shield', 'icon-color': '#22C55E' }
  try {
    const first = await Promise.all([
      attempt(function () { return request(API_XBUDING) }),
      attempt(function () { return request(API_IPTEST_LOOKUP) }),
      attempt(function () { return request(API_IPTEST_IP) }),
    ])

    const xb = first[0].ok ? (first[0].value.report || first[0].value) : null
    let iptest = first[1].ok ? first[1].value : null
    const iptestIp = first[2].ok ? first[2].value : null
    const iptError = first[1].ok ? '' : first[1].error

    const xbIp = xb && xb.ip
    const iptIp = (iptest && iptest.ip) || (iptestIp && iptestIp.ip)
    const displayIp = xbIp || iptIp || '未知'
    const sameIp = xbIp && iptIp && xbIp === iptIp

    let geoip = null
    const needGeoip = iptIp && !(iptest && iptest.network && iptest.geo)
    if (needGeoip) {
      const g = await attempt(function () { return request(API_IPTEST_GEOIP + iptIp) })
      if (g.ok) geoip = g.value
    }

    const scoreMissing = !iptest || typeof iptest.composite !== 'number' || !(iptest.risk && typeof iptest.risk.score === 'number')
    if (iptIp && scoreMissing) {
      const p = await attempt(function () { return postJson('https://iptest.us/api/enrich', { ip: iptIp, cc: '', proxy: '0', hosting: '0', tor: '0', relay: '0' }) })
      if (p.ok && p.value && (typeof p.value.composite === 'number' || typeof p.value.score === 'number')) {
        iptest = Object.assign({}, iptest || {})
        if (typeof p.value.composite === 'number') iptest.composite = p.value.composite
        if (typeof p.value.score === 'number') iptest.risk = Object.assign({}, iptest.risk || {}, { score: p.value.score })
      }
    }
    const miss = iptError ? '未返回(' + iptError + ')' : '未返回(源站无此项)'
    const xbRisk = xb && typeof xb.riskScore === 'number' ? xb.riskScore + '% ' + (xb.riskLevel || '') : (first[0].ok ? '未返回(源站无此项)' : '未返回(' + first[0].error + ')')
    const composite = iptest && typeof iptest.composite === 'number' ? iptest.composite + '%' : miss
    const fraud = iptest && iptest.risk && typeof iptest.risk.score === 'number' ? iptest.risk.score + '%' : miss

    const xbType = xb ? [xb.ipType, xb.isNative === true ? '原生' : xb.isNative === false ? '广播' : ''].filter(Boolean).join(' · ') : ''
    const iptType = iptest && iptest.type ? [iptest.type.kind, iptest.type.origin].filter(Boolean).join(' · ') : ''

    const xbAsn = xb && xb.asn ? String(xb.asn) : ''
    const iptAsn = (iptest && iptest.network && (iptest.network.asnText || (iptest.network.asn ? 'AS' + iptest.network.asn : ''))) ||
      (geoip && (geoip.asnText || (geoip.asn ? 'AS' + geoip.asn : geoip.asn_organization || ''))) || ''

    const xbPlace = xb ? uniq([flag(xb.countryCode), xb.countryName || xb.country, xb.region, xb.city]).join(' ') : ''
    const iptGeo = iptest && iptest.geo
    const iptCc = (iptGeo && (iptGeo.countryCode || iptGeo.country_code)) ||
      (iptestIp && iptestIp.geo && iptestIp.geo.countryCode) ||
      (geoip && (geoip.countryCode || geoip.country_code)) || (xb && xb.countryCode)
    const iptPlace = iptGeo
      ? uniq([flag(iptCc), iptGeo.country, iptGeo.region, iptGeo.city]).join(' ')
      : geoip ? uniq([flag(iptCc), geoip.country, geoip.region, geoip.city]).join(' ') : ''

    const xbOrg = xb && (xb.isp || xb.org)
    const iptOrg = (iptest && iptest.network && (iptest.network.isp || iptest.network.org)) ||
      (geoip && (geoip.isp || geoip.org || geoip.organization)) || ''

    const markers = iptest && iptest.risk ? ['vpn', 'proxy', 'tor', 'relay', 'hosting'].filter(function (k) { return iptest.risk[k] }).map(function (k) {
      return ({ vpn: 'VPN', proxy: '代理', tor: 'Tor', relay: '中继', hosting: '机房' })[k]
    }) : []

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
