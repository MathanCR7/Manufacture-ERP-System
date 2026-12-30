const fs = require('fs');
const path = require('path');
const { requestContext } = require('../lib/context');

const LOG_ROOT = path.resolve(process.env.LOG_DIR || path.join(__dirname, '../../logs'));
const LOG_TO_FILE = String(process.env.LOG_TO_FILE || 'true').toLowerCase() !== 'false';
const MAX_FILE_BYTES = Math.max(1, Number(process.env.LOG_MAX_FILE_MB || 10)) * 1024 * 1024;
const RETENTION_DAYS = Math.max(1, Number(process.env.LOG_RETENTION_DAYS || 30));
const MIN_LEVEL_NAME = String(process.env.LOG_LEVEL || 'DEBUG').toUpperCase();
const SLOW_REQUEST_MS = Math.max(500, Number(process.env.LOG_SLOW_REQUEST_MS || 2000));

const LEVEL_PRIORITY = {
  DEBUG: 10,
  INFO: 20,
  HTTP: 25,
  WARN: 30,
  ERROR: 40,
  FATAL: 50,
};

const MIN_LEVEL = LEVEL_PRIORITY[MIN_LEVEL_NAME] || LEVEL_PRIORITY.DEBUG;

// Complete ERP module-wise folder categories covering all 34 backend modules + core system folders
const KNOWN_FOLDERS = [
  // Core & cross-cutting priority folders
  'errors',
  'warnings',
  'security',
  'http',
  'system',
  'auth',
  'database',
  'notifications',
  // ERP operational & master modules
  'production',
  'purchase',
  'grn',
  'parties',
  'rawmaterial',
  'inventory',
  'lab',
  'sales',
  'customer-portal',
  'payments',
  'crm',
  'hrm',
  'finance',
  'assets',
  'reports',
  'company-req',
  'backups',
  'users',
  'audit',
  'general',
];

const FOLDER_REGEX = /^[a-z0-9_-]{1,40}$/;
const FILE_REGEX = /^[a-zA-Z0-9._-]{1,100}\.log$/;

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'newpassword',
  'oldpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'authorization',
  'cookie',
  'set-cookie',
  'secret',
  'clientsecret',
  'client_secret',
  'apikey',
  'api_key',
  'database_url',
  'jwt_secret',
  'otp',
  'pin',
  'refresh_token',
]);

// Keep raw console references so internal emits & console bridge never recurse
const rawConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: (console.debug || console.log).bind(console),
};

let consoleBridgeInstalled = false;
let insideBridge = false;

function getIstDateStr(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function getIstTimestamp(date = new Date()) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

function sanitizeFolder(name) {
  const clean = String(name || 'general').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return FOLDER_REGEX.test(clean) ? clean : 'general';
}

function sanitizeFile(name) {
  const base = path.basename(String(name || ''));
  return FILE_REGEX.test(base) ? base : null;
}

function ensureDir(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  } catch (_) {}
}

/**
 * Maps every backend API route (routes/index.js + dashboard_api.routes.js) to its module folder.
 */
function resolveModuleFromPath(urlPath = '') {
  const clean = String(urlPath || '').split('?')[0].toLowerCase().replace(/^\/api\/v1(?=\/|$)/, '/api');
  if (/^\/api\/auth(\/|$)/.test(clean)) return 'auth';
  if (/^\/api\/(users|roles)(\/|$)/.test(clean)) return 'users';
  if (/^\/api\/(audit-logs|logs)(\/|$)/.test(clean)) return 'audit';
  if (/^\/api\/notifications(\/|$)/.test(clean)) return 'notifications';
  if (/^\/api\/backups(\/|$)/.test(clean)) return 'backups';
  if (/^\/api\/(hrm|attendance)(\/|$)/.test(clean)) return 'hrm';
  if (/^\/api\/crm(\/|$)/.test(clean)) return 'crm';
  if (/^\/api\/customer-portal(\/|$)/.test(clean)) return 'customer-portal';
  if (/^\/api\/(sales|orders|public\/orders)(\/|$)/.test(clean)) return 'sales';
  if (/^\/api\/(production|productions|production-loss|forecasting|forecast|qr-lifecycle)(\/|$)/.test(clean)) return 'production';
  if (/^\/api\/grn(\/|$)/.test(clean)) return 'grn';
  if (/^\/api\/parties(\/|$)/.test(clean)) return 'parties';
  if (/^\/api\/(po|purchase-orders|purchase|purchase-return|rm-quotations)(\/|$)/.test(clean)) return 'purchase';
  if (/^\/api\/(lab-inventory|lab-tests|rm-lab-category)(\/|$)/.test(clean)) return 'lab';
  if (/^\/api\/(rawmaterial|rm-stock-adjustment|rm-|waste)(\/|$)/.test(clean)) return 'rawmaterial';
  if (/^\/api\/(inventory|products|product-stock-adjustment|item-setup|product-subcategories|product-spec-templates)(\/|$)/.test(clean)) return 'inventory';
  if (/^\/api\/(finance|reports\/gst-ledger|setup\/tax)(\/|$)/.test(clean)) return 'finance';
  if (/^\/api\/asset-management(\/|$)/.test(clean)) return 'assets';
  if (/^\/api\/company-req(\/|$)/.test(clean)) return 'company-req';
  if (/^\/api\/(reports|dashboard|search)(\/|$)/.test(clean)) return 'reports';
  if (/^\/api\/health(\/|$)/.test(clean)) return 'system';
  return 'general';
}

function resolveModuleFromMessage(message = '') {
  const m = String(message || '').toLowerCase();
  if (/prisma|postgres|database|sql|migration|ensure.*schema|auditlog|p\d{4}/.test(m)) return 'database';
  if (/\b(auth|jwt|token|password|login|logout|unauthorized|forbidden|ip lock)\b/.test(m)) return 'security';
  if (/\b(hrm|attendance|leave|holiday|shift|onboarding|payroll)\b/.test(m)) return 'hrm';
  if (/\b(crm|lead|account|contact|opportunity|drive|meeting)\b/.test(m)) return 'crm';
  if (/\b(production|batch|mould|yield|evap|barcode|qr)\b/.test(m)) return 'production';
  if (/\b(grn|goods receipt)\b/.test(m)) return 'grn';
  if (/\b(po|purchase|quotation|rfq|supplier|vendor)\b/.test(m)) return 'purchase';
  if (/\b(customer portal)\b/.test(m)) return 'customer-portal';
  if (/\b(sales|invoice|order|return|dispatch|billing)\b/.test(m)) return 'sales';
  if (/\b(finance|bank|gst|gstr|payment|expense|challan|ledger|tds|tax)\b/.test(m)) return 'finance';
  if (/\b(lab|qc|quality)\b/.test(m)) return 'lab';
  if (/\b(raw ?material|waste|rm stock)\b/.test(m)) return 'rawmaterial';
  if (/\b(stock|inventory|product|uom|hsn|item setup)\b/.test(m)) return 'inventory';
  if (/\b(asset|depreciation|register)\b/.test(m)) return 'assets';
  if (/\b(backup|restore|pg_dump)\b/.test(m)) return 'backups';
  if (/\b(notification|socket|alert)\b/.test(m)) return 'notifications';
  if (/\b(company req|requirement)\b/.test(m)) return 'company-req';
  if (/\b(report|dashboard|search)\b/.test(m)) return 'reports';
  if (/\b(server|uncaught|unhandled|sigterm|sigint|startup|port)\b/.test(m)) return 'system';
  return 'general';
}

function redact(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      code: value.code || undefined,
      status: value.status || value.statusCode || undefined,
      stack: value.stack ? String(value.stack).slice(0, 6000) : undefined,
    };
  }
  if (typeof value !== 'object') {
    if (typeof value === 'string' && value.length > 2000) {
      return `${value.slice(0, 2000)}…[truncated]`;
    }
    return value;
  }
  if (seen.has(value) || depth > 5) return '[Truncated]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redact(item, depth + 1, seen));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else {
      const cleanVal = redact(v, depth + 1, seen);
      if (cleanVal !== undefined) out[k] = cleanVal;
    }
  }
  return out;
}

function getWritableFilePath(folder, dateStr) {
  const safeFolder = sanitizeFolder(folder);
  const dir = path.join(LOG_ROOT, safeFolder);
  ensureDir(dir);

  const baseFile = path.join(dir, `${dateStr}.log`);
  try {
    if (fs.existsSync(baseFile) && fs.statSync(baseFile).size >= MAX_FILE_BYTES) {
      let part = 1;
      while (part <= 200) {
        const candidate = path.join(dir, `${dateStr}.${part}.log`);
        if (!fs.existsSync(candidate) || fs.statSync(candidate).size < MAX_FILE_BYTES) {
          return candidate;
        }
        part += 1;
      }
    }
  } catch (_) {}
  return baseFile;
}

function writeLineToFolder(folder, line, sync = false) {
  if (!LOG_TO_FILE) return;
  try {
    const filePath = getWritableFilePath(folder, getIstDateStr());
    if (sync) {
      fs.appendFileSync(filePath, line, 'utf8');
    } else {
      fs.appendFile(filePath, line, 'utf8', () => {});
    }
  } catch (_) {}
}

function extractRequestContext() {
  try {
    const store = requestContext.getStore();
    const req = store?.req;
    if (!req) return {};
    return {
      requestId: req.requestId || undefined,
      userId: req.user?.id || undefined,
      userName: req.user?.name || req.customer?.name || req.customerPortal?.username || undefined,
      userRole: req.user?.role || (req.customer || req.customerPortal ? 'CUSTOMER_PORTAL' : undefined),
      method: req.method || undefined,
      path: req.originalUrl || req.url || undefined,
      ip: String(req.ip || req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || undefined,
    };
  } catch (_) {
    return {};
  }
}

function normalizeMessageAndMeta(msg, metaOrErr) {
  let message = '';
  let meta = null;

  if (msg instanceof Error) {
    message = msg.message || String(msg);
    meta = { error: redact(msg), ...(metaOrErr && typeof metaOrErr === 'object' ? redact(metaOrErr) : {}) };
  } else {
    message = typeof msg === 'string' ? msg : JSON.stringify(redact(msg));
    if (metaOrErr instanceof Error) {
      meta = { error: redact(metaOrErr) };
    } else if (metaOrErr !== undefined && metaOrErr !== null) {
      meta = typeof metaOrErr === 'object' ? redact(metaOrErr) : { value: String(metaOrErr) };
    }
  }

  return { message, meta };
}

function emitConsole(level, category, message, meta) {
  const prefix = `[${level}] [${category}] ${message}`;
  insideBridge = true;
  try {
    if (level === 'ERROR' || level === 'FATAL') {
      if (meta) rawConsole.error(prefix, meta);
      else rawConsole.error(prefix);
    } else if (level === 'WARN') {
      if (meta) rawConsole.warn(prefix, meta);
      else rawConsole.warn(prefix);
    } else if (level === 'HTTP') {
      return;
    } else if (level === 'DEBUG') {
      if (process.env.NODE_ENV !== 'production') {
        if (meta) rawConsole.debug(prefix, meta);
        else rawConsole.debug(prefix);
      }
    } else if (meta) {
      rawConsole.log(prefix, meta);
    } else {
      rawConsole.log(prefix);
    }
  } finally {
    insideBridge = false;
  }
}

function log(levelInput, msg, metaOrErr, categoryInput, opts = {}) {
  const level = LEVEL_PRIORITY[String(levelInput || 'INFO').toUpperCase()]
    ? String(levelInput).toUpperCase()
    : 'INFO';
  if (LEVEL_PRIORITY[level] < MIN_LEVEL) return null;

  const ctx = extractRequestContext();
  const { message, meta } = normalizeMessageAndMeta(msg, metaOrErr);
  const category = sanitizeFolder(
    categoryInput
    || meta?.module
    || (ctx.path ? resolveModuleFromPath(ctx.path) : resolveModuleFromMessage(message))
  );

  const now = new Date();
  const entry = {
    ts: now.toISOString(),
    ist: getIstTimestamp(now),
    date: getIstDateStr(now),
    level,
    folder: category,
    message,
    ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
    ...(ctx.userId ? { userId: ctx.userId } : {}),
    ...(ctx.userName ? { userName: ctx.userName } : {}),
    ...(ctx.userRole ? { userRole: ctx.userRole } : {}),
    ...(meta?.method || ctx.method ? { method: meta?.method || ctx.method } : {}),
    ...(meta?.path || ctx.path ? { path: meta?.path || ctx.path } : {}),
    ...(meta?.statusCode ? { statusCode: Number(meta.statusCode) } : {}),
    ...(meta?.durationMs !== undefined ? { durationMs: Number(meta.durationMs) } : {}),
    ...(meta?.ip || ctx.ip ? { ip: meta?.ip || ctx.ip } : {}),
    ...(meta ? { meta } : {}),
  };

  const line = `${JSON.stringify(entry)}\n`;
  const syncWrite = opts.sync || level === 'ERROR' || level === 'FATAL';

  writeLineToFolder(category, line, syncWrite);

  // Mirror errors & warnings into centralized folders for instant triage
  if ((level === 'ERROR' || level === 'FATAL') && category !== 'errors') {
    writeLineToFolder('errors', line, true);
  } else if (level === 'WARN' && category !== 'warnings') {
    writeLineToFolder('warnings', line, false);
  }

  if (opts.console !== false) {
    emitConsole(level, category, message, meta);
  }

  return entry;
}

/**
 * Safely captures every existing console.error() and console.warn() across all 34 ERP modules
 * into the right module folder (+ errors/ or warnings/) without changing controller code.
 */
function installConsoleBridge() {
  if (consoleBridgeInstalled) return;
  consoleBridgeInstalled = true;

  const wrap = (fnName, level) => {
    console[fnName] = (...args) => {
      rawConsole[fnName](...args);
      if (insideBridge) return;
      insideBridge = true;
      try {
        const first = args[0];
        const msg = first instanceof Error
          ? first.message
          : args.map((a) => (typeof a === 'string' ? a : (a instanceof Error ? a.message : '[object]'))).join(' ').slice(0, 600);
        // Avoid double-logging lines emitted by error.middleware / server.js wrapper notices
        if (msg.includes('[RAW ERROR CAUGHT BY MIDDLEWARE]') || /^\[(ERROR|FATAL|WARN|INFO|DEBUG)\]\s+\[/.test(msg)) {
          return;
        }
        const errArg = args.find((a) => a instanceof Error);
        const extra = args.length > 1 ? redact(args.slice(1)) : undefined;
        const meta = {
          source: `console.${fnName}`,
          ...(errArg ? { error: redact(errArg) } : {}),
          ...(extra ? { details: extra } : {}),
        };
        const ctx = extractRequestContext();
        const folder = ctx.path ? resolveModuleFromPath(ctx.path) : resolveModuleFromMessage(msg);
        log(level, msg || `console.${fnName}`, meta, folder, { console: false });
      } catch (_) {} finally {
        insideBridge = false;
      }
    };
  };

  wrap('error', 'ERROR');
  wrap('warn', 'WARN');
}

function createScopedLogger(defaultFolder) {
  const folder = sanitizeFolder(defaultFolder);
  return {
    debug: (msg, meta) => log('DEBUG', msg, meta, folder),
    info: (msg, meta) => log('INFO', msg, meta, folder),
    warn: (msg, meta) => log('WARN', msg, meta, folder),
    error: (msg, metaOrErr) => log('ERROR', msg, metaOrErr, folder),
    fatal: (msg, metaOrErr) => log('FATAL', msg, metaOrErr, folder, { sync: true }),
    http: (msg, meta) => log('HTTP', msg, meta, folder, { console: false }),
  };
}

// ── FOLDER / FILE REPORT & MAINTENANCE HELPERS ──────────────────────────────

function ensureBaseFolders() {
  ensureDir(LOG_ROOT);
  for (const f of KNOWN_FOLDERS) ensureDir(path.join(LOG_ROOT, f));
}

function inspectFileStats(folder, fileName) {
  const fullPath = path.join(LOG_ROOT, folder, fileName);
  const stat = fs.statSync(fullPath);
  let entryCount = 0;
  let errorCount = 0;
  let warnCount = 0;
  try {
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      entryCount += 1;
      if (line.includes('"level":"ERROR"') || line.includes('"level":"FATAL"')) errorCount += 1;
      else if (line.includes('"level":"WARN"')) warnCount += 1;
    }
  } catch (_) {}
  return {
    name: fileName,
    folder,
    sizeBytes: stat.size,
    updatedAt: stat.mtime.toISOString(),
    entryCount,
    errorCount,
    warnCount,
  };
}

function listFolders() {
  ensureBaseFolders();
  const dirEntries = fs.readdirSync(LOG_ROOT, { withFileTypes: true });
  const folderNames = [...new Set([
    ...KNOWN_FOLDERS,
    ...dirEntries.filter((d) => d.isDirectory() && FOLDER_REGEX.test(d.name)).map((d) => d.name),
  ])];

  return folderNames.map((folder) => {
    const dir = path.join(LOG_ROOT, folder);
    ensureDir(dir);
    const files = fs.readdirSync(dir)
      .filter((f) => FILE_REGEX.test(f))
      .map((f) => inspectFileStats(folder, f))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const totalSizeBytes = files.reduce((s, f) => s + f.sizeBytes, 0);
    const totalEntries = files.reduce((s, f) => s + f.entryCount, 0);
    const errorCount = files.reduce((s, f) => s + f.errorCount, 0);
    const warnCount = files.reduce((s, f) => s + f.warnCount, 0);

    return {
      folder,
      fileCount: files.length,
      totalSizeBytes,
      totalEntries,
      errorCount,
      warnCount,
      lastUpdatedAt: files[0]?.updatedAt || null,
      files,
    };
  }).sort((a, b) => {
    const pri = ['errors', 'warnings', 'security', 'http', 'system', 'auth', 'database', 'notifications'];
    const ia = pri.indexOf(a.folder);
    const ib = pri.indexOf(b.folder);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }
    return a.folder.localeCompare(b.folder);
  });
}

function getSummary() {
  const folders = listFolders();
  const today = getIstDateStr();
  let todayEntries = 0;
  let todayErrors = 0;
  let todayWarnings = 0;
  let totalEntries = 0;
  let totalSizeBytes = 0;
  let totalFiles = 0;
  const levelBreakdown = { FATAL: 0, ERROR: 0, WARN: 0, HTTP: 0, INFO: 0, DEBUG: 0 };

  for (const f of folders) {
    totalFiles += f.fileCount;
    totalSizeBytes += f.totalSizeBytes;
    const isMirror = f.folder === 'errors' || f.folder === 'warnings';
    if (!isMirror) totalEntries += f.totalEntries;

    for (const file of f.files) {
      if (file.name.startsWith(today) && !isMirror) {
        todayEntries += file.entryCount;
        todayErrors += file.errorCount;
        todayWarnings += file.warnCount;
        try {
          const lines = fs.readFileSync(path.join(LOG_ROOT, f.folder, file.name), 'utf8').split(/\r?\n/);
          for (const line of lines) {
            if (!line.trim()) continue;
            const m = line.match(/"level":"(FATAL|ERROR|WARN|HTTP|INFO|DEBUG)"/);
            if (m && levelBreakdown[m[1]] !== undefined) levelBreakdown[m[1]] += 1;
          }
        } catch (_) {}
      }
    }
  }

  let slowRequestsToday = 0;
  let http5xxToday = 0;
  const httpFolder = folders.find((f) => f.folder === 'http');
  if (httpFolder) {
    for (const file of httpFolder.files.filter((x) => x.name.startsWith(today))) {
      try {
        const lines = fs.readFileSync(path.join(LOG_ROOT, 'http', file.name), 'utf8').split(/\r?\n/);
        for (const line of lines) {
          if (!line.trim()) continue;
          const obj = JSON.parse(line);
          if (Number(obj.durationMs || 0) >= SLOW_REQUEST_MS) slowRequestsToday += 1;
          if (Number(obj.statusCode || 0) >= 500) http5xxToday += 1;
        }
      } catch (_) {}
    }
  }

  return {
    logRoot: LOG_ROOT,
    retentionDays: RETENTION_DAYS,
    maxFileMb: MAX_FILE_BYTES / (1024 * 1024),
    slowRequestMs: SLOW_REQUEST_MS,
    today,
    totalFolders: folders.length,
    totalFiles,
    totalSizeBytes,
    totalEntries,
    todayEntries,
    todayErrors,
    todayWarnings,
    slowRequestsToday,
    http5xxToday,
    levelBreakdown,
    folders: folders.map(({ files, ...rest }) => rest),
  };
}

function readLogs(filters = {}) {
  ensureBaseFolders();
  const folderParam = filters.folder ? sanitizeFolder(filters.folder) : 'all';
  const fileParam = filters.file ? sanitizeFile(filters.file) : null;
  const levelParam = filters.level ? String(filters.level).toUpperCase() : 'ALL';
  const methodParam = filters.method ? String(filters.method).toUpperCase() : 'ALL';
  const statusParam = filters.status ? String(filters.status).trim() : '';
  const searchParam = filters.search ? String(filters.search).trim().toLowerCase() : '';
  const dateFrom = filters.dateFrom ? String(filters.dateFrom).slice(0, 10) : '';
  const dateTo = filters.dateTo ? String(filters.dateTo).slice(0, 10) : '';
  const slowOnly = String(filters.slowOnly || '').toLowerCase() === 'true';
  const page = Math.max(1, Number(filters.page || 1));
  const limit = Math.min(500, Math.max(1, Number(filters.limit || 10)));

  const targetFolders = folderParam === 'all'
    ? listFolders().map((f) => f.folder).filter((f) => f !== 'errors' && f !== 'warnings')
    : [folderParam];

  const matched = [];
  for (const folder of targetFolders) {
    const dir = path.join(LOG_ROOT, folder);
    if (!fs.existsSync(dir)) continue;

    let files = fs.readdirSync(dir).filter((f) => FILE_REGEX.test(f));
    if (fileParam) files = files.filter((f) => f === fileParam);
    files.sort((a, b) => b.localeCompare(a));

    for (const fileName of files) {
      const fileDate = fileName.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(fileDate)) {
        if (dateFrom && fileDate < dateFrom) continue;
        if (dateTo && fileDate > dateTo) continue;
      }

      const fullPath = path.join(dir, fileName);
      let raw = '';
      try { raw = fs.readFileSync(fullPath, 'utf8'); } catch (_) { continue; }

      const lines = raw.split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const line = lines[i];
        if (!line.trim()) continue;
        let entry;
        try {
          entry = JSON.parse(line);
        } catch (_) {
          entry = { ts: null, level: 'INFO', folder, message: line };
        }

        if (levelParam !== 'ALL' && String(entry.level || '').toUpperCase() !== levelParam) continue;
        if (methodParam !== 'ALL' && String(entry.method || '').toUpperCase() !== methodParam) continue;
        if (slowOnly && Number(entry.durationMs || 0) < SLOW_REQUEST_MS) continue;
        if (statusParam) {
          const st = String(entry.statusCode || '');
          if (statusParam.endsWith('xx')) {
            if (!st.startsWith(statusParam[0])) continue;
          } else if (st !== statusParam) {
            continue;
          }
        }
        if (searchParam) {
          const haystack = `${entry.message || ''} ${entry.path || ''} ${entry.userName || ''} ${entry.userRole || ''} ${entry.requestId || ''} ${entry.folder || ''} ${entry.meta ? JSON.stringify(entry.meta) : ''}`.toLowerCase();
          if (!haystack.includes(searchParam)) continue;
        }
        matched.push({ ...entry, _file: fileName, _folder: folder });
      }
    }
  }

  matched.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
  const total = matched.length;
  const start = (page - 1) * limit;
  const items = matched.slice(start, start + limit);

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

function clearLogs({ mode = 'folder', folder, file, olderThanDays } = {}, actor = null) {
  ensureBaseFolders();
  let deletedFiles = 0;
  let freedBytes = 0;

  const unlinkSafe = (fullPath) => {
    try {
      const resolved = path.resolve(fullPath);
      if (!resolved.startsWith(LOG_ROOT + path.sep)) return;
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        freedBytes += fs.statSync(resolved).size;
        fs.unlinkSync(resolved);
        deletedFiles += 1;
      }
    } catch (_) {}
  };

  if (mode === 'file' && folder && file) {
    const sf = sanitizeFolder(folder);
    const sfile = sanitizeFile(file);
    if (!sfile) throw new Error('Invalid log file name.');
    unlinkSafe(path.join(LOG_ROOT, sf, sfile));
  } else if (mode === 'folder' && folder) {
    const sf = sanitizeFolder(folder);
    const dir = path.join(LOG_ROOT, sf);
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (FILE_REGEX.test(f)) unlinkSafe(path.join(dir, f));
      }
    }
  } else if (mode === 'older') {
    const days = Math.max(0, Number(olderThanDays || RETENTION_DAYS));
    const cutoff = Date.now() - days * 86400000;
    for (const f of listFolders()) {
      for (const fileInfo of f.files) {
        if (new Date(fileInfo.updatedAt).getTime() < cutoff) {
          unlinkSafe(path.join(LOG_ROOT, f.folder, fileInfo.name));
        }
      }
    }
  } else if (mode === 'all') {
    for (const f of listFolders()) {
      for (const fileInfo of f.files) {
        unlinkSafe(path.join(LOG_ROOT, f.folder, fileInfo.name));
      }
    }
  } else {
    throw new Error('Invalid clear mode or missing folder/file parameter.');
  }

  log('WARN', `Logs cleared (mode=${mode}, folder=${folder || 'ALL'}, file=${file || 'ALL'}, deletedFiles=${deletedFiles})`, {
    action: 'LOG_CLEARED',
    mode,
    folder: folder || null,
    file: file || null,
    olderThanDays: olderThanDays ?? null,
    deletedFiles,
    freedBytes,
    clearedBy: actor?.name || actor?.id || 'system',
    clearedByRole: actor?.role || null,
  }, 'system');

  return { success: true, mode, deletedFiles, freedBytes };
}

function pruneOldLogs(days = RETENTION_DAYS) {
  if (!LOG_TO_FILE) return 0;
  try {
    ensureBaseFolders();
    const cutoff = Date.now() - Math.max(1, Number(days)) * 86400000;
    let removed = 0;
    for (const d of fs.readdirSync(LOG_ROOT, { withFileTypes: true })) {
      if (!d.isDirectory() || !FOLDER_REGEX.test(d.name)) continue;
      const dir = path.join(LOG_ROOT, d.name);
      for (const f of fs.readdirSync(dir)) {
        if (!FILE_REGEX.test(f)) continue;
        const fp = path.join(dir, f);
        try {
          if (fs.statSync(fp).mtimeMs < cutoff) {
            fs.unlinkSync(fp);
            removed += 1;
          }
        } catch (_) {}
      }
    }
    return removed;
  } catch (_) {
    return 0;
  }
}

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : (typeof val === 'object' ? JSON.stringify(val) : String(val));
  return `"${s.replace(/"/g, '""')}"`;
}

function exportLogs(filters = {}, format = 'csv') {
  const data = readLogs({ ...filters, page: 1, limit: 10000 });
  const fmt = String(format || 'csv').toLowerCase();
  if (fmt === 'json') {
    return {
      contentType: 'application/json',
      ext: 'json',
      body: JSON.stringify(data.items, null, 2),
      count: data.items.length,
    };
  }
  if (fmt === 'log' || fmt === 'txt') {
    return {
      contentType: 'text/plain; charset=utf-8',
      ext: 'log',
      body: data.items.map((e) => JSON.stringify(e)).join('\n') + (data.items.length ? '\n' : ''),
      count: data.items.length,
    };
  }
  const headers = ['Timestamp (UTC)', 'Timestamp (IST)', 'Level', 'Folder', 'Message', 'Method', 'Path', 'Status', 'Duration (ms)', 'User', 'Role', 'IP', 'Request ID', 'Meta'];
  const rows = data.items.map((e) => [
    e.ts, e.ist, e.level, e.folder, e.message, e.method, e.path,
    e.statusCode, e.durationMs, e.userName, e.userRole, e.ip, e.requestId, e.meta,
  ].map(csvEscape).join(','));
  return {
    contentType: 'text/csv; charset=utf-8',
    ext: 'csv',
    body: [headers.map(csvEscape).join(','), ...rows].join('\r\n'),
    count: data.items.length,
  };
}

if (LOG_TO_FILE) {
  ensureBaseFolders();
  const pruned = pruneOldLogs(RETENTION_DAYS);
  if (pruned > 0) {
    log('INFO', `Pruned ${pruned} expired log file(s) older than ${RETENTION_DAYS} days`, { pruned }, 'system');
  }
  const dailyTimer = setInterval(() => pruneOldLogs(RETENTION_DAYS), 24 * 60 * 60 * 1000);
  if (typeof dailyTimer.unref === 'function') dailyTimer.unref();
}

const logger = {
  info: (msg, meta, category) => log('INFO', msg, meta, category),
  warn: (msg, meta, category) => log('WARN', msg, meta, category),
  error: (msg, metaOrErr, category) => log('ERROR', msg, metaOrErr, category),
  debug: (msg, meta, category) => log('DEBUG', msg, meta, category),
  fatal: (msg, metaOrErr, category) => log('FATAL', msg, metaOrErr, category, { sync: true }),
  http: (msg, meta, category = 'http') => log('HTTP', msg, meta, category, { console: false }),
  log,
  forModule: createScopedLogger,
  installConsoleBridge,
  LOG_ROOT,
  KNOWN_FOLDERS,
  SLOW_REQUEST_MS,
  resolveModuleFromPath,
  resolveModuleFromMessage,
  redact,
  listFolders,
  getSummary,
  readLogs,
  clearLogs,
  exportLogs,
  pruneOldLogs,
};

module.exports = logger;
