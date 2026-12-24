const prisma = require('../../database/prisma');

const MAX_FUZZY_SCAN = 2500;
const VALID_SORT_FIELDS = new Set(['createdAt', 'user', 'role', 'ip', 'action', 'tableName', 'recordId']);

function normalizeStr(val) {
  if (val === null || val === undefined) return '';
  return String(val).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function compactCode(val) {
  return normalizeStr(val).replace(/([a-z]+)0+(\d+)/g, '$1$2');
}

function levenshteinBounded(a, b, maxDist = 2) {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  const dp = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i += 1) dp[i][0] = i;
  for (let j = 0; j <= bl; j += 1) dp[0][j] = j;
  for (let i = 1; i <= al; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= bl; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[al][bl];
}

function flattenJsonValues(obj, out = [], depth = 0) {
  if (obj === null || obj === undefined || depth > 4 || out.length > 150) return out;
  if (typeof obj === 'string' || typeof obj === 'number' || typeof obj === 'boolean') {
    const s = String(obj);
    if (s && s.length <= 240) out.push(s);
    return out;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < Math.min(obj.length, 25); i += 1) {
      flattenJsonValues(obj[i], out, depth + 1);
    }
    return out;
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (out.length > 150) break;
      out.push(k);
      flattenJsonValues(v, out, depth + 1);
    }
  }
  return out;
}

function getSearchableParts(row) {
  const actorName = row?.newValue?._actorType === 'CUSTOMER'
    ? row.newValue._actorName
    : row?.user?.name;
  const actorRole = row?.newValue?._actorType === 'CUSTOMER'
    ? 'CUSTOMER PORTAL'
    : (row?.user?.role || 'SYSTEM');
  const parts = [
    actorName,
    row?.user?.name,
    actorRole,
    actorRole.replace(/_/g, ' '),
    row?.ip,
    row?.action,
    String(row?.action || '').replace(/_/g, ' '),
    row?.tableName,
    String(row?.tableName || '').replace(/_/g, ' '),
    row?.recordId,
    row?.userId,
  ];
  flattenJsonValues(row?.oldValue, parts);
  flattenJsonValues(row?.newValue, parts);
  return parts.filter((v) => v !== null && v !== undefined && v !== '').map((v) => String(v).toLowerCase());
}

function scoreToken(tokNorm, parts, partNorms, wordTokens) {
  if (!tokNorm) return 100;
  if (partNorms.some((nf) => nf === tokNorm)) return 100;
  if (partNorms.some((nf) => nf.startsWith(tokNorm))) return 94;
  if (partNorms.some((nf) => nf.includes(tokNorm))) return 88;

  const hasDigit = /\d/.test(tokNorm);
  const tokCompact = compactCode(tokNorm);
  if (hasDigit && tokCompact) {
    const qRuns = tokNorm.match(/\d+/g) || [];
    for (const nf of partNorms) {
      if (qRuns.every((r) => nf.includes(r)) && compactCode(nf).includes(tokCompact)) {
        return 90;
      }
    }
    return 0;
  }

  // Letter-only typo tolerance
  if (tokNorm.length >= 3) {
    const maxDist = tokNorm.length >= 7 ? 2 : 1;
    let best = 0;
    for (const wt of wordTokens) {
      if (!/[a-z]/.test(wt)) continue;
      if (Math.abs(wt.length - tokNorm.length) <= maxDist) {
        const d = levenshteinBounded(tokNorm, wt, maxDist);
        if (d <= maxDist) best = Math.max(best, 80 - d * 12);
      } else if (wt.length > tokNorm.length && tokNorm.length >= 4) {
        const d = levenshteinBounded(tokNorm, wt.slice(0, tokNorm.length), maxDist);
        if (d <= maxDist) best = Math.max(best, 76 - d * 12);
      }
    }
    return best;
  }
  return parts.some((p) => p.includes(tokNorm)) ? 80 : 0;
}

function scoreAuditRowFuzzy(row, searchRaw) {
  const raw = String(searchRaw || '').toLowerCase().trim();
  if (!raw) return { matched: true, score: 100 };
  const normQuery = normalizeStr(raw);
  if (!normQuery) return { matched: true, score: 100 };

  const parts = getSearchableParts(row);
  if (!parts.length) return { matched: false, score: 0 };
  const partNorms = parts.map((p) => normalizeStr(p));

  if (parts.some((p) => p.includes(raw)) || partNorms.some((nf) => nf.includes(normQuery))) {
    return { matched: true, score: 100 };
  }

  const queryTokens = raw.split(/\s+/).filter(Boolean);
  const wordSet = new Set();
  for (const p of parts) {
    const wn = normalizeStr(p);
    if (wn.length >= 2) wordSet.add(wn);
    for (const seg of p.split(/[\s\-_/,.#:()]+/)) {
      const sn = normalizeStr(seg);
      if (sn.length >= 2) wordSet.add(sn);
    }
  }
  const wordTokens = Array.from(wordSet);

  let totalScore = 0;
  for (const tok of queryTokens) {
    const s = scoreToken(normalizeStr(tok), parts, partNorms, wordTokens);
    if (s <= 0) return { matched: false, score: 0 };
    totalScore += s;
  }
  return { matched: true, score: Math.round(totalScore / queryTokens.length) };
}

function buildOrderBy(sortBy = 'createdAt', sortOrder = 'desc') {
  const dir = String(sortOrder || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
  const field = VALID_SORT_FIELDS.has(sortBy) ? sortBy : 'createdAt';
  if (field === 'user') return [{ user: { name: dir } }, { createdAt: 'desc' }];
  if (field === 'role') return [{ user: { role: dir } }, { createdAt: 'desc' }];
  return [{ [field]: dir }, { createdAt: 'desc' }];
}

function parseDateBound(dateStr, isEnd) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).trim())) return null;
  const suffix = isEnd ? 'T23:59:59.999+05:30' : 'T00:00:00.000+05:30';
  const d = new Date(`${String(dateStr).trim()}${suffix}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function buildWhereClause(filters = {}) {
  const { dateFrom, dateTo, userId, role, action, tableName, ip } = filters;
  const and = [];

  const fromDt = parseDateBound(dateFrom, false);
  const toDt = parseDateBound(dateTo, true);
  if (fromDt || toDt) {
    const createdAt = {};
    if (fromDt) createdAt.gte = fromDt;
    if (toDt) createdAt.lte = toDt;
    and.push({ createdAt });
  }

  if (userId && userId !== 'ALL') {
    if (String(userId).startsWith('CUSTOMER:')) {
      const actorName = String(userId).slice('CUSTOMER:'.length);
      and.push({
        newValue: { path: ['_actorType'], equals: 'CUSTOMER' },
      });
      if (actorName) {
        and.push({
          newValue: { path: ['_actorName'], equals: actorName },
        });
      }
    } else {
      and.push({ userId: String(userId) });
    }
  }

  if (role && role !== 'ALL') {
    const roleUpper = String(role).toUpperCase();
    if (roleUpper === 'CUSTOMER_PORTAL') {
      and.push({ newValue: { path: ['_actorType'], equals: 'CUSTOMER' } });
    } else if (roleUpper !== 'SYSTEM') {
      and.push({ user: { role: roleUpper } });
    }
  }

  if (action && action !== 'ALL') {
    const act = String(action).trim().toUpperCase();
    if (act === 'CREATE') {
      and.push({
        OR: [
          { action: { equals: 'CREATE', mode: 'insensitive' } },
          { action: { startsWith: 'CREATE_', mode: 'insensitive' } },
          { action: { contains: 'CONVERT', mode: 'insensitive' } },
          { action: { contains: 'RAISE_', mode: 'insensitive' } },
        ],
      });
    } else if (act === 'UPDATE') {
      and.push({
        OR: [
          { action: { equals: 'UPDATE', mode: 'insensitive' } },
          { action: { startsWith: 'UPDATE_', mode: 'insensitive' } },
          { action: { contains: 'RECORD_', mode: 'insensitive' } },
          { action: { contains: 'SYNC_', mode: 'insensitive' } },
          { action: { contains: 'SEND_', mode: 'insensitive' } },
        ],
      });
    } else if (act === 'DELETE') {
      and.push({
        OR: [
          { action: { equals: 'DELETE', mode: 'insensitive' } },
          { action: { startsWith: 'DELETE_', mode: 'insensitive' } },
          { action: { contains: 'CANCEL', mode: 'insensitive' } },
          { action: { contains: 'REJECT', mode: 'insensitive' } },
          { action: { contains: 'REVERSE', mode: 'insensitive' } },
        ],
      });
    } else {
      and.push({ action: { equals: act, mode: 'insensitive' } });
    }
  }

  if (tableName && tableName !== 'ALL') {
    and.push({ tableName: { equals: String(tableName).trim(), mode: 'insensitive' } });
  }

  if (ip && ip !== 'ALL') {
    and.push({ ip: String(ip).trim() });
  }

  return and.length ? { AND: and } : {};
}

class AuditLogRepository {
  async getAuditLogs(pageOrOptions = 1, maybeLimit = 10) {
    const opts = typeof pageOrOptions === 'object' && pageOrOptions !== null
      ? pageOrOptions
      : { page: pageOrOptions, limit: maybeLimit };

    const page = Math.max(1, parseInt(opts.page, 10) || 1);
    const limit = Math.min(5000, Math.max(1, parseInt(opts.limit, 10) || 10));
    const search = String(opts.search || '').trim();
    const sortBy = VALID_SORT_FIELDS.has(opts.sortBy) ? opts.sortBy : 'createdAt';
    const sortOrder = String(opts.sortOrder || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

    const where = buildWhereClause(opts);
    const orderBy = buildOrderBy(sortBy, sortOrder);
    const include = { user: { select: { id: true, name: true, role: true } } };

    // Exclude CUSTOMER portal rows when filtering for a specific internal ERP role
    const excludeCustomerInJs = Boolean(
      opts.role && opts.role !== 'ALL' && String(opts.role).toUpperCase() !== 'CUSTOMER_PORTAL'
    );

    if (!search && !excludeCustomerInJs) {
      const skip = (page - 1) * limit;
      const [data, total] = await Promise.all([
        prisma.auditLog.findMany({ skip, take: limit, where, orderBy, include }),
        prisma.auditLog.count({ where }),
      ]);
      return {
        data,
        meta: {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
          sortBy,
          sortOrder,
        },
      };
    }

    // Fuzzy search or internal-role exclusion: scan up to MAX_FUZZY_SCAN matching rows
    const candidates = await prisma.auditLog.findMany({
      take: MAX_FUZZY_SCAN,
      where,
      orderBy,
      include,
    });

    let matched = candidates;
    if (excludeCustomerInJs) {
      matched = matched.filter((row) => row?.newValue?._actorType !== 'CUSTOMER');
    }
    if (search) {
      const scored = [];
      for (let i = 0; i < matched.length; i += 1) {
        const res = scoreAuditRowFuzzy(matched[i], search);
        if (res.matched) scored.push({ row: matched[i], score: res.score, idx: i });
      }
      // Keep user's explicit column sort if changed from default newest; otherwise rank by relevance
      if (!opts.sortBy || (opts.sortBy === 'createdAt' && sortOrder === 'desc')) {
        scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
      }
      matched = scored.map((s) => s.row);
    }

    const total = matched.length;
    const skip = (page - 1) * limit;
    const data = matched.slice(skip, skip + limit);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        sortBy,
        sortOrder,
        fuzzyApplied: Boolean(search),
      },
    };
  }

  async getFacets() {
    const [userRows, actionRows, tableRows, ipRows, customerRows] = await Promise.all([
      prisma.auditLog.findMany({
        distinct: ['userId'],
        select: { userId: true, user: { select: { id: true, name: true, role: true } } },
        take: 200,
      }),
      prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
        take: 200,
      }),
      prisma.auditLog.findMany({
        distinct: ['tableName'],
        select: { tableName: true },
        orderBy: { tableName: 'asc' },
        take: 200,
      }),
      prisma.auditLog.findMany({
        distinct: ['ip'],
        select: { ip: true },
        orderBy: { ip: 'asc' },
        take: 200,
      }),
      prisma.auditLog.findMany({
        where: { newValue: { path: ['_actorType'], equals: 'CUSTOMER' } },
        select: { newValue: true },
        take: 200,
      }).catch(() => []),
    ]);

    const userMap = new Map();
    const roleSet = new Set();

    for (const r of userRows) {
      if (r.user) {
        userMap.set(r.user.id, {
          value: r.user.id,
          label: r.user.name || r.user.id,
          role: r.user.role || 'SYSTEM',
        });
        if (r.user.role) roleSet.add(r.user.role);
      }
    }

    for (const r of customerRows) {
      const cName = r?.newValue?._actorName;
      if (cName) {
        const key = `CUSTOMER:${cName}`;
        userMap.set(key, {
          value: key,
          label: `${cName} (Customer)`,
          role: 'CUSTOMER_PORTAL',
        });
        roleSet.add('CUSTOMER_PORTAL');
      }
    }

    const users = Array.from(userMap.values()).sort((a, b) => a.label.localeCompare(b.label));
    const roles = Array.from(roleSet).sort();
    const actions = actionRows.map((r) => r.action).filter(Boolean).sort();
    const tables = tableRows.map((r) => r.tableName).filter(Boolean).sort();
    const ips = [...new Set(ipRows.map((r) => r.ip).filter(Boolean))].sort();

    return { users, roles, actions, tables, ips };
  }
}

module.exports = new AuditLogRepository();
module.exports.scoreAuditRowFuzzy = scoreAuditRowFuzzy;
