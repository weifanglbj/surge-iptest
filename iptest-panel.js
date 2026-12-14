/*
 * IPTest 节点检测 · Surge 面板脚本 v8 — 在 v7 基础上加 IPPure 作第三个纯净度来源.
 * 加法: 纯净度、属性、欺诈值三处都并排显示两家, 各带来源标注 (iptest)/(ippure),
 *      如“5% 极度纯净 (iptest) 15% 很纯净 (ippure)”; 最后一行改叫“测试源”,
 *      值为 iptest.us/ippure. IPPure 的等级沿用原来的分级 (15% = 很纯净).
 * 注意: 标题栏放不下两家 (太长会被截掉, (ippure) 显示不出来), 所以标题只留
 *      iptest 的分, 双来源的纯净度放在内容第一行“纯净度”里, 内容行会自动换行,
 *      能完整显示. 属性、欺诈值两行同样是双来源并排.
 * 接口: 4) https://my.ippure.com/v1/info — 免 Key、免注册 (Beta), 返回出口 IP 的
 *      fraudScore 0-100、isResidential、isBroadcast. 只在 IPv4 出口上有欺诈分,
 *      IPv6 出口不给分, 有关的 (ippure) 一段整个省略. 面板请求走当前节点,
 *      所以拿到的是节点出口 IP 的分. 标题的综合风险不动, 仍是 iplogs + FFraud 的平均值.
 * 主 IP/归属信息由 XBuding 提供, 失败时回退到 IPTest 开放 GeoIP API.
 * IPTest 节点检测 · Surge 面板脚本 v7 草稿 — 只修 v6 被用户指出的两处错标, 纯净度打分逻辑与 v5/v6 完全一致, 未改动
 * 修 1) 位置: iptest.us 的 geo 库会把个别 IP 的城市标错 (如 187.54.52.230 标成 Tokyo, 实际是香港),
 *        改为优先用 iplogs 的 ip_info 国家/城市, iplogs 与 FFraud 都认同香港, API 查询只作后备.
 * 修 2) 属性: iplogs 同时给出 type=residential 与 is_hosting=true (机房段内、住宅型注册),
 *        v6 拼成“家庭宽带 · 机房段”容易误导. v7 有 is_hosting 时先写“机房段”, 住宅型只作补充.
 * IPTest 节点检测 · Surge 面板脚本 v6 — 参考“IP 纯净度”面板的两列对齐排版
 * 标题: IP 纯净度 · 风险% 等级, 内容左列标签、右列值, 最后一行测试来源
 * Surge 面板只能显示纯文本, 对齐靠空格补位, 不是网页表格, 只能做到近似.
 * 数据来源, 全部免 Key、免注册:
 *   1) https://ip.xbuding.com/api/ip?format=json — 出口 IP 与多源风险信息
 *   2) https://iptest.us/api/geoip — XBuding 失败时备用出口归属信息
 *   3) https://iplogs.com/v1/check/{ip} — verdict、score 0-1、is_vpn/is_proxy/is_tor/is_hosting
 *   4) https://api.ffraud.com/public/ip/{ip} — fraud_score、risk、代理与滥用信息
 *   5) https://my.ippure.com/v1/info — fraudScore、isResidential、isBroadcast
 * 综合风险 = iplogs 分数与 FFraud 欺诈分的平均值, 越低越干净.
 * 分级: 0-14 极度纯净, 15-31 很纯净, 32-47 比较干净, 48-65 一般, 66-84 较脏, 85-100 很脏
 */

const API_IP = 'https://ip.xbuding.com/api/ip?format=json'
const API_GEOIP = 'https://iptest.us/api/geoip'

function get(url) {
  return new Promise((resolve, reject) => {
    $httpClient.get(
      { url: url, headers: { 'User-Agent': 'Surge IPTest Panel', Accept: 'application/json' } },
      function (error, response, data) {
        if (error) return reject(error)
        if (!response || response.status !== 200) return reject(new Error('HTTP ' + (response && response.status)))
        try {
          resolve(JSON.parse(data))
        } catch (e) {
          reject(e)
        }
      }
    )
  })
}

function getOptional(url) {
  return get(url).catch(function () { return null })
}

function dedupe(parts) {
  const seen = {}
  return parts.filter(function (p) {
    if (!p || seen[p]) return false
    seen[p] = true
    return true
  })
}

// 左列标签补到 4 个字符宽, 再空两格放值, 尽量对齐成两列
function row(label, value) {
  let l = label
  while (l.length < 4) l += ' '
  return l + '  ' + value
}

// 风险 0-100 -> 等级、图标颜色
function grade(risk) {
  if (risk <= 14) return { label: '极度纯净', color: '#22C55E' }
  if (risk <= 31) return { label: '很纯净', color: '#22C55E' }
  if (risk <= 47) return { label: '比较干净', color: '#EAB308' }
  if (risk <= 65) return { label: '一般', color: '#EAB308' }
  if (risk <= 84) return { label: '较脏', color: '#F97316' }
  return { label: '很脏', color: '#EF4444' }
}

;(async () => {
  const panel = {
    title: 'IP 纯净度',
    content: '请刷新面板',
    icon: 'shield',
    'icon-color': '#22C55E',
  }

  try {
    let d
    try {
      d = await get(API_IP)
      if (!d || d.ok === false || !d.ip && !(d.report && d.report.ip)) throw new Error('Invalid XBuding response')
    } catch (e) {
      d = await get(API_GEOIP)
    }

    // XBuding 返回 { ok, report: { ip, countryName, ... } }；
    // IPTest /api/geoip 返回扁平结构, 统一映射到下方展示字段.
    const source = d.report || d
    const countryCode = source.countryCode || source.country_code
    d = {
      ip: source.ip,
      ipVersion: source.ipVersion,
      geo: {
        country: source.countryName || source.country,
        country_code: countryCode,
        flagEmoji: countryCode ? String.fromCodePoint.apply(null, countryCode.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0) })) : (source.flagEmoji || source.emoji),
        region: source.region,
        city: source.city,
        timezone: source.timezone,
      },
      network: {
        asn: source.asn ? String(source.asn).replace(/^AS/i, '') : undefined,
        org: source.org,
        isp: source.isp,
      },
      asn_organization: source.asn_organization,
      organization: source.org || source.isp,
      latencyMs: source.latencyMs,
    }
    const ip = d.ip || '未知'
    // 缓存: 同一出口 IP 10 分钟内不重复查三家接口, 防限流
    try {
      const cached = JSON.parse($persistentStore.read('iptest-cache') || 'null')
      if (cached && cached.ip === ip && Date.now() - cached.time < 10 * 60 * 1000) {
        panel.title = cached.title
        panel.content = cached.content
        panel['icon-color'] = cached.color
        return
      }
    } catch (e) {}
    const version = d.ipVersion ? 'IPv' + d.ipVersion : ''
    const geo = d.geo || d
    const country = geo.country || geo.country_code || '未知'
    const flag = geo.flagEmoji || geo.emoji || ''
    const place = dedupe([country, geo.region || '', geo.city || '']).join(' ')
    const net = d.network || {}
    const isp = (net.isp || net.org || d.organization || '未知').replace(/ CO\., LIMITED$/i, '').replace(/, LIMITED$/i, '')
    const asnNum = net.asn ? 'AS' + net.asn : (d.asn_organization || '未知')
    const latency = typeof d.latencyMs === 'number' ? d.latencyMs + 'ms' : ''

    // 纯净度: 三个免费接口并行查, 互相印证
    const purity = await Promise.all([
      getOptional('https://iplogs.com/v1/check/' + encodeURIComponent(ip)),
      getOptional('https://api.ffraud.com/public/ip/' + encodeURIComponent(ip)),
      getOptional('https://my.ippure.com/v1/info'),
    ])
    const logs = purity[0]
    const fraud = purity[1]
    const ippure = purity[2]

    const scores = []
    if (logs && typeof logs.score === 'number') scores.push(Math.round(logs.score * 100))
    if (fraud && typeof fraud.fraud_score === 'number') scores.push(fraud.fraud_score)
    const risk = scores.length ? Math.round(scores.reduce(function (a, b) { return a + b }, 0) / scores.length) : null
    const g = risk === null ? { label: '未查到', color: '#0EA5E9' } : grade(risk)

    const logsGeo = (logs && logs.ip_info) || null
    const logsPlace = logsGeo && logsGeo.country
      ? dedupe([logsGeo.country, logsGeo.city || '']).join(' ')
      : place
    const tags = []
    const netType = (logs && logs.ip_info && logs.ip_info.type) || ''
    const isResidential = netType === 'residential' || (fraud && fraud.connection_type === 'Residential')
    if (logs && logs.is_hosting) {
      tags.push('机房段')
      if (isResidential) tags.push('住宅型')
    } else if (isResidential) tags.push('家庭宽带')
    else if (netType === 'datacenter') tags.push('机房')
    if (logs && logs.is_vpn) tags.push('VPN')
    if (logs && logs.is_proxy) tags.push('代理')
    if (logs && logs.is_tor) tags.push('Tor')
    if (fraud && fraud.is_residential_proxy) tags.push('住宅代理')
    const fraudVal = fraud && typeof fraud.fraud_score === 'number' ? fraud.fraud_score + '%' : '—'
    const fraudWord = fraud ? ({ none: '低', low: '低', medium: '中', high: '高', critical: '极高' }[fraud.risk] || '') : ''
    const abuse = fraud ? (fraud.recent_abuse ? '有滥用' : '无滥用') : ''
    const ippureRisk = ippure && typeof ippure.fraudScore === 'number' ? ippure.fraudScore : null
    const ippureScore = ippureRisk === null ? '' : ippureRisk + '% ' + grade(ippureRisk).label + ' (ippure)'
    const ippureCast = ippure && typeof ippure.isBroadcast === 'boolean' ? (ippure.isBroadcast ? '广播 IP' : '原生 IP') : ''
    const ippureAttrParts = []
    if (ippure && ippure.isResidential) ippureAttrParts.push('住宅')
    if (ippureCast) ippureAttrParts.push(ippureCast)
    const ippureAttr = ippureAttrParts.length ? ippureAttrParts.join(' · ') + ' (ippure)' : ''

    panel.title = risk === null ? 'IP 纯净度 · 未查到' : 'IP 纯净度 · ' + risk + '% ' + g.label
    panel['icon-color'] = g.color
    const purityLine = risk === null ? '未查到' : risk + '% ' + g.label
    const lines = [
      row(version === 'IPv6' ? 'IPv6' : 'IPv4', ip),
      row('纯净度', purityLine + ' (iptest)' + (ippureScore ? ' ' + ippureScore : '')),
      row('属性', (tags.length ? tags.join(' · ') : '未知') + ' (iptest)' + (ippureAttr ? ' ' + ippureAttr : '')),
      row('ASN', asnNum),
      row('位置', (flag ? flag + ' ' : '') + logsPlace),
      row('运营商', isp),
      row('欺诈值', fraudVal + (fraudWord ? ' ' + fraudWord : '') + (abuse ? ' · ' + abuse : '') + ' (iptest)' + (ippureScore ? ' ' + ippureScore : '')),
    ]
    if (latency) lines.push(row('延迟', latency))
    lines.push(row('测试源', 'ip.xbuding.com/iptest.us · 仅供参考'))
    panel.content = lines.join('\n')
    try {
      $persistentStore.write(JSON.stringify({ ip: ip, time: Date.now(), title: panel.title, content: panel.content, color: panel['icon-color'] }), 'iptest-cache')
    } catch (e) {}
  } catch (e) {
    panel.title = 'IP 纯净度 · 检测失败'
    panel.content = 'XBuding / IPTest 请求失败\n请切换节点后点面板刷新\n稍后重试, 避免连续刷新'
  } finally {
    $done(panel)
  }
})()
