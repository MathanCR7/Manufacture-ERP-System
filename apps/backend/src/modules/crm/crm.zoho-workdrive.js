const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PassThrough } = require('stream');
const axios = require('axios');

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DEFAULT_ROOT_FOLDER_NAME = process.env.ZOHO_DRIVE_ROOT_FOLDER_NAME || process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'ERP Sales CRM';

const ROOT_CACHE_TTL_MS = 10 * 60 * 1000;
const STORAGE_CACHE_TTL_MS = 60 * 1000;
const FOLDERS_CACHE_TTL_MS = 60 * 1000;
const ITEMS_CACHE_TTL_MS = 30 * 1000;

const ZOHO_WORKDRIVE_DC_MAP = {
  in: {
    accounts: 'https://accounts.zoho.in',
    api: 'https://www.zohoapis.in/workdrive/api/v1',
    download: 'https://download.zoho.in',
    web: 'https://workdrive.zoho.in',
  },
  com: {
    accounts: 'https://accounts.zoho.com',
    api: 'https://www.zohoapis.com/workdrive/api/v1',
    download: 'https://download.zoho.com',
    web: 'https://workdrive.zoho.com',
  },
  eu: {
    accounts: 'https://accounts.zoho.eu',
    api: 'https://www.zohoapis.eu/workdrive/api/v1',
    download: 'https://download.zoho.eu',
    web: 'https://workdrive.zoho.eu',
  },
  'com.au': {
    accounts: 'https://accounts.zoho.com.au',
    api: 'https://www.zohoapis.com.au/workdrive/api/v1',
    download: 'https://download.zoho.com.au',
    web: 'https://workdrive.zoho.com.au',
  },
  jp: {
    accounts: 'https://accounts.zoho.jp',
    api: 'https://www.zohoapis.jp/workdrive/api/v1',
    download: 'https://download.zoho.jp',
    web: 'https://workdrive.zoho.jp',
  },
  sa: {
    accounts: 'https://accounts.zoho.sa',
    api: 'https://www.zohoapis.sa/workdrive/api/v1',
    download: 'https://download.zoho.sa',
    web: 'https://workdrive.zoho.sa',
  },
  ca: {
    accounts: 'https://accounts.zohocloud.ca',
    api: 'https://www.zohoapis.ca/workdrive/api/v1',
    download: 'https://download.zoho.ca',
    web: 'https://workdrive.zohocloud.ca',
  },
};

const EXT_MIME_MAP = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.rtf': 'application/rtf',
  '.md': 'text/markdown',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.7z': 'application/x-7z-compressed',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
};

let cachedToken = null;      // { key, accessToken, expiresAt }
let cachedRootFolder = null; // { key, id, name, webViewLink, expiresAt }
let cachedStorage = null;    // { key, data, expiresAt }
let cachedFolders = null;    // { key, data, expiresAt }
const itemsCache = new Map();
const inFlight = new Map();

function dedupeInFlight(key, factory) {
  if (inFlight.has(key)) return inFlight.get(key);
  const p = Promise.resolve()
    .then(factory)
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, p);
  return p;
}

function invalidateZohoDataCaches({ includeRoot = false, includeStorage = true } = {}) {
  if (includeRoot) cachedRootFolder = null;
  if (includeStorage) cachedStorage = null;
  cachedFolders = null;
  itemsCache.clear();
}

function resetZohoClientCache() {
  cachedToken = null;
  invalidateZohoDataCaches({ includeRoot: true, includeStorage: true });
}

function getZohoDcHosts(regionRaw = 'in') {
  const key = String(regionRaw || 'in').trim().toLowerCase().replace(/^\./, '');
  return {
    region: ZOHO_WORKDRIVE_DC_MAP[key] ? key : 'in',
    ...(ZOHO_WORKDRIVE_DC_MAP[key] || ZOHO_WORKDRIVE_DC_MAP.in),
  };
}

function readZohoWorkDriveConfig(env = process.env) {
  const clientId = String(env.ZOHO_DRIVE_CLIENT_ID || '').trim();
  const clientSecret = String(env.ZOHO_DRIVE_CLIENT_SECRET || '').trim();
  const refreshToken = String(env.ZOHO_DRIVE_REFRESH_TOKEN || '').trim();
  const rootFolderId = String(env.ZOHO_DRIVE_ROOT_FOLDER_ID || '').trim();
  const teamId = String(env.ZOHO_DRIVE_TEAM_ID || '').trim();
  const rootFolderName = String(env.ZOHO_DRIVE_ROOT_FOLDER_NAME || env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'ERP Sales CRM').trim() || 'ERP Sales CRM';
  const hosts = getZohoDcHosts(env.ZOHO_DRIVE_REGION || 'in');

  const missingKeys = [];
  if (!clientId) missingKeys.push('ZOHO_DRIVE_CLIENT_ID');
  if (!clientSecret) missingKeys.push('ZOHO_DRIVE_CLIENT_SECRET');
  if (!refreshToken) missingKeys.push('ZOHO_DRIVE_REFRESH_TOKEN');
  if (!rootFolderId) missingKeys.push('ZOHO_DRIVE_ROOT_FOLDER_ID');

  return {
    provider: 'zoho',
    configured: missingKeys.length === 0,
    clientId,
    clientSecret,
    refreshToken,
    rootFolderId,
    teamId,
    rootFolderName,
    region: hosts.region,
    hosts,
    missingKeys,
  };
}

function hasAnyGoogleCreds(env = process.env) {
  return Boolean(
    String(env.GOOGLE_DRIVE_CLIENT_ID || env.CLIENT_ID || '').trim() ||
    String(env.GOOGLE_DRIVE_CLIENT_SECRET || env.CLIENT_SECRET || '').trim() ||
    String(env.GOOGLE_DRIVE_REFRESH_TOKEN || env.REFRESH_TOKEN || '').trim()
  );
}

function hasFullGoogleCreds(env = process.env) {
  return Boolean(
    String(env.GOOGLE_DRIVE_CLIENT_ID || env.CLIENT_ID || '').trim() &&
    String(env.GOOGLE_DRIVE_CLIENT_SECRET || env.CLIENT_SECRET || '').trim() &&
    String(env.GOOGLE_DRIVE_REFRESH_TOKEN || env.REFRESH_TOKEN || '').trim()
  );
}

function hasAnyZohoCreds(env = process.env) {
  return Boolean(
    String(env.ZOHO_DRIVE_CLIENT_ID || '').trim() ||
    String(env.ZOHO_DRIVE_CLIENT_SECRET || '').trim() ||
    String(env.ZOHO_DRIVE_REFRESH_TOKEN || '').trim() ||
    String(env.ZOHO_DRIVE_ROOT_FOLDER_ID || '').trim()
  );
}

/**
 * Resolves the active CRM Documents cloud storage provider from .env:
 * 1. Explicit CRM_DRIVE_PROVIDER ("zoho" | "google")
 * 2. Safe auto-detect: keep "google" when Google credentials exist, otherwise use "zoho" if Zoho credentials exist
 * 3. Default fallback: "google"
 */
function resolveDriveProvider(env = process.env) {
  const explicit = String(env.CRM_DRIVE_PROVIDER || '').trim().toLowerCase();
  if (explicit === 'zoho' || explicit === 'workdrive' || explicit === 'zoho_workdrive') return 'zoho';
  if (explicit === 'google' || explicit === 'gdrive' || explicit === 'google_drive') return 'google';
  if (hasFullGoogleCreds(env) || hasAnyGoogleCreds(env)) return 'google';
  if (hasAnyZohoCreds(env)) return 'zoho';
  return 'google';
}

function cfgCacheKey(cfg) {
  return `${cfg.region}|${cfg.clientId}|${cfg.rootFolderId}|${cfg.teamId}`;
}

function inferMimeTypeFromAttributes(attrs = {}) {
  const isFolder = attrs.is_folder === true || String(attrs.type || '').toLowerCase() === 'folder' || Number(attrs.resource_type) === 1;
  if (isFolder) return FOLDER_MIME;
  if (attrs.mime_type && String(attrs.mime_type).includes('/')) {
    return String(attrs.mime_type).trim();
  }
  const nameExt = path.extname(String(attrs.name || '')).toLowerCase();
  const attrExt = attrs.extension ? `.${String(attrs.extension).replace(/^\./, '').toLowerCase()}` : '';
  const ext = nameExt || attrExt;
  if (ext && EXT_MIME_MAP[ext]) return EXT_MIME_MAP[ext];

  const t = String(attrs.type || '').toLowerCase();
  if (t === 'pdf') return 'application/pdf';
  if (t === 'image') return 'image/jpeg';
  if (t === 'video') return 'video/mp4';
  if (t === 'audio') return 'audio/mpeg';
  if (t === 'spreadsheet' || t === 'sheet') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (t === 'document' || t === 'writer' || t === 'text') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (t === 'presentation' || t === 'show') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (t === 'zip' || t === 'archive') return 'application/zip';
  return 'application/octet-stream';
}

function classifyMimeTypeLocal(mimeType = '', fileName = '') {
  const m = String(mimeType || '').toLowerCase();
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (m === FOLDER_MIME) return 'folder';
  if (m.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp'].includes(ext)) return 'image';
  if (m.startsWith('audio/') || ['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'].includes(ext)) return 'audio';
  if (m.startsWith('video/') || ['.mp4', '.mov', '.webm', '.mkv', '.avi'].includes(ext)) return 'video';
  if (m === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (m.includes('spreadsheet') || m.includes('excel') || m.includes('csv') || ['.xls', '.xlsx', '.csv', '.ods'].includes(ext)) return 'sheet';
  if (m.includes('wordprocessing') || m.includes('msword') || m.includes('text/') || ['.doc', '.docx', '.txt', '.rtf', '.md'].includes(ext)) return 'doc';
  if (m.includes('presentation') || ['.ppt', '.pptx'].includes(ext)) return 'slide';
  if (m.includes('zip') || m.includes('rar') || m.includes('tar') || ['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) return 'archive';
  return 'file';
}

function toIsoTimestamp(val) {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val > 1e12 ? val : val * 1000;
    return new Date(ms).toISOString();
  }
  const num = Number(val);
  if (Number.isFinite(num) && String(val).trim() !== '' && /^\d+$/.test(String(val).trim())) {
    const ms = num > 1e12 ? num : num * 1000;
    return new Date(ms).toISOString();
  }
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeWorkDriveItem(resource, { classifyMimeType = classifyMimeTypeLocal } = {}) {
  const attrs = resource?.attributes || {};
  const id = String(resource?.id || attrs.id || '').trim();
  const name = String(attrs.name || attrs.display_attr_name || 'Untitled').trim();
  const mimeType = inferMimeTypeFromAttributes(attrs);
  const isFolder = mimeType === FOLDER_MIME;
  const sizeBytesRaw = Number(
    attrs.storage_info?.size_in_bytes ??
    attrs.storage_info?.storage_used_in_bytes ??
    attrs.size_in_bytes ??
    attrs.size ??
    0
  );
  const sizeBytes = Number.isFinite(sizeBytesRaw) ? sizeBytesRaw : 0;
  const parentId = attrs.parent_id ? String(attrs.parent_id).trim() : '';

  return {
    id,
    name,
    mimeType,
    isFolder,
    category: classifyMimeType(mimeType, name),
    sizeBytes,
    parents: parentId ? [parentId] : [],
    description: String(attrs.description || ''),
    createdTime: toIsoTimestamp(attrs.created_time_in_millisecond || attrs.created_time),
    modifiedTime: toIsoTimestamp(attrs.modified_time_in_millisecond || attrs.modified_time),
    webViewLink: attrs.permalink || null,
    webContentLink: attrs.download_url || null,
    thumbnailLink: null,
    shared: Boolean(attrs.is_shared || attrs.shared || attrs.has_share_link),
    ownerName: attrs.created_by || attrs.owner_name || 'WorkDrive Owner',
    ownerEmail: attrs.owner_email || '',
    ownerPhoto: null,
    lastModifiedBy: attrs.modified_by || attrs.created_by || '',
  };
}

function buildConfigError(cfg) {
  const err = new Error(`Zoho WorkDrive is not configured. Missing env key(s): ${cfg.missingKeys.join(', ')}`);
  err.statusCode = 503;
  err.code = 'DRIVE_NOT_CONFIGURED';
  err.missingKeys = cfg.missingKeys;
  err.provider = 'zoho';
  return err;
}

async function getZohoAccessToken(cfg, { forceRefresh = false } = {}) {
  if (!cfg.configured) throw buildConfigError(cfg);
  const key = cfgCacheKey(cfg);
  const now = Date.now();
  if (!forceRefresh && cachedToken && cachedToken.key === key && cachedToken.expiresAt > now) {
    return cachedToken.accessToken;
  }

  return dedupeInFlight(`zoho-token:${key}`, async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedToken && cachedToken.key === key && cachedToken.expiresAt > innerNow) {
      return cachedToken.accessToken;
    }
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: cfg.refreshToken,
    });
    const res = await axios.post(`${cfg.hosts.accounts}/oauth/v2/token`, params.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 15000,
    });
    const data = res.data || {};
    if (data.error || !data.access_token) {
      const err = new Error(data.error_description || data.error || 'Failed to obtain Zoho WorkDrive access token.');
      err.statusCode = 401;
      err.code = data.error === 'invalid_code' ? 'ZOHO_INVALID_GRANT' : 'ZOHO_OAUTH_ERROR';
      throw err;
    }
    const expiresInSec = Number(data.expires_in_sec || data.expires_in || 3600);
    cachedToken = {
      key,
      accessToken: data.access_token,
      expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
    };
    return cachedToken.accessToken;
  });
}

async function zohoRequest(cfg, reqConfig, { retried = false } = {}) {
  const token = await getZohoAccessToken(cfg, { forceRefresh: retried });
  const headers = {
    Authorization: `Zoho-oauthtoken ${token}`,
    Accept: 'application/vnd.api+json',
    ...(reqConfig.headers || {}),
  };
  try {
    return await axios({
      timeout: 30000,
      ...reqConfig,
      headers,
    });
  } catch (err) {
    const status = err?.response?.status;
    if (status === 401 && !retried) {
      cachedToken = null;
      return zohoRequest(cfg, reqConfig, { retried: true });
    }
    const zohoMsg =
      err?.response?.data?.errors?.[0]?.title ||
      err?.response?.data?.errors?.[0]?.detail ||
      err?.response?.data?.error_description ||
      err?.response?.data?.message ||
      err?.message ||
      'Zoho WorkDrive API error';
    const wrapped = new Error(zohoMsg);
    wrapped.statusCode = status || 502;
    wrapped.response = err?.response;
    throw wrapped;
  }
}

function escapeHeaderQuoted(val = '') {
  return String(val || '').replace(/[\r\n"]/g, '_');
}

function buildMultipartFileStream({ filePath, fileName, mimeType, parentId, overrideName = 'true' }) {
  const stat = fs.statSync(filePath);
  const boundary = `----ZohoWorkDriveBoundary${crypto.randomBytes(12).toString('hex')}`;
  const safeName = escapeHeaderQuoted(fileName || path.basename(filePath));
  const safeMime = String(mimeType || 'application/octet-stream').replace(/[\r\n]/g, '') || 'application/octet-stream';

  const preamble = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="parent_id"\r\n\r\n` +
    `${parentId}\r\n` +
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="override-name-exist"\r\n\r\n` +
    `${overrideName}\r\n` +
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="content"; filename="${safeName}"\r\n` +
    `Content-Type: ${safeMime}\r\n\r\n`,
    'utf8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const contentLength = preamble.length + stat.size + epilogue.length;

  const stream = new PassThrough();
  const fileStream = fs.createReadStream(filePath);

  stream.write(preamble);
  fileStream.on('error', (err) => stream.destroy(err));
  fileStream.on('end', () => {
    stream.end(epilogue);
  });
  fileStream.pipe(stream, { end: false });

  return {
    stream,
    contentType: `multipart/form-data; boundary=${boundary}`,
    contentLength,
  };
}

async function fetchResourceMeta(cfg, id) {
  const res = await zohoRequest(cfg, {
    method: 'GET',
    url: `${cfg.hosts.api}/files/${encodeURIComponent(id)}`,
  });
  return res.data?.data;
}

async function fetchFolderChildren(cfg, folderId, { limit = 50, maxItems = 250 } = {}) {
  const collected = [];
  let offset = 0;
  while (collected.length < maxItems) {
    const res = await zohoRequest(cfg, {
      method: 'GET',
      url: `${cfg.hosts.api}/files/${encodeURIComponent(folderId)}/files`,
      params: {
        'page[limit]': Math.min(limit, maxItems - collected.length),
        'page[offset]': offset,
      },
    });
    const batch = Array.isArray(res.data?.data) ? res.data.data : [];
    collected.push(...batch);
    if (batch.length < limit) break;
    offset += batch.length;
  }
  return collected;
}

async function resolveRootFolder(cfg, { forceRefresh = false } = {}) {
  if (!cfg.configured) throw buildConfigError(cfg);
  const key = cfgCacheKey(cfg);
  const now = Date.now();
  if (!forceRefresh && cachedRootFolder && cachedRootFolder.key === key && cachedRootFolder.expiresAt > now) {
    return {
      id: cachedRootFolder.id,
      name: cachedRootFolder.name,
      webViewLink: cachedRootFolder.webViewLink,
    };
  }
  return dedupeInFlight(`zoho-root:${key}`, async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedRootFolder && cachedRootFolder.key === key && cachedRootFolder.expiresAt > innerNow) {
      return {
        id: cachedRootFolder.id,
        name: cachedRootFolder.name,
        webViewLink: cachedRootFolder.webViewLink,
      };
    }
    const meta = await fetchResourceMeta(cfg, cfg.rootFolderId);
    const norm = normalizeWorkDriveItem(meta);
    cachedRootFolder = {
      key,
      id: norm.id || cfg.rootFolderId,
      name: norm.name || cfg.rootFolderName || DEFAULT_ROOT_FOLDER_NAME,
      webViewLink: norm.webViewLink || cfg.hosts.web,
      expiresAt: Date.now() + ROOT_CACHE_TTL_MS,
    };
    return {
      id: cachedRootFolder.id,
      name: cachedRootFolder.name,
      webViewLink: cachedRootFolder.webViewLink,
    };
  });
}

function buildStoragePayload({ usage = 0, limit = 0, userEmail = '', userName = 'Zoho WorkDrive' }) {
  const safeUsage = Number.isFinite(Number(usage)) ? Math.max(0, Number(usage)) : 0;
  const safeLimit = Number.isFinite(Number(limit)) ? Math.max(0, Number(limit)) : 0;
  const percentUsed = safeLimit > 0 ? Math.min(100, Number(((safeUsage / safeLimit) * 100).toFixed(2))) : 0;
  let level = 'green';
  if (percentUsed >= 85) level = 'red';
  else if (percentUsed >= 65) level = 'amber';
  return {
    usage: safeUsage,
    limit: safeLimit,
    usageInDrive: safeUsage,
    usageInDriveTrash: 0,
    freeBytes: safeLimit > 0 ? Math.max(0, safeLimit - safeUsage) : null,
    percentUsed,
    level,
    userEmail,
    userName,
    userPhoto: null,
  };
}

async function fetchStorageCached(cfg, root, { forceRefresh = false } = {}) {
  const key = cfgCacheKey(cfg);
  const now = Date.now();
  if (!forceRefresh && cachedStorage && cachedStorage.key === key && cachedStorage.expiresAt > now) {
    return cachedStorage.data;
  }
  return dedupeInFlight(`zoho-storage:${key}`, async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedStorage && cachedStorage.key === key && cachedStorage.expiresAt > innerNow) {
      return cachedStorage.data;
    }

    let usage = 0;
    let limit = 0;
    let userName = 'Zoho WorkDrive';
    let userEmail = '';
    let userPhoto = null;

    // 1. Try Team storage info when ZOHO_DRIVE_TEAM_ID is configured
    if (cfg.teamId) {
      try {
        const teamRes = await zohoRequest(cfg, {
          method: 'GET',
          url: `${cfg.hosts.api}/teams/${encodeURIComponent(cfg.teamId)}`,
        });
        const attrs = teamRes.data?.data?.attributes || {};
        const si = attrs.storage_info || {};
        usage = Number(si.storage_used_in_bytes ?? si.size_in_bytes ?? 0);
        limit = Number(si.total_storage_in_bytes ?? si.storage_limit_in_bytes ?? 0);
        if (attrs.team_name) userName = attrs.team_name;
      } catch {
        // Fallback to user profile / root folder storage_info below
      }
    }

    // 2. Try /users/me (works for Personal/Individual WorkDrive and populates owner name/email/avatar)
    try {
      const meRes = await zohoRequest(cfg, {
        method: 'GET',
        url: `${cfg.hosts.api}/users/me`,
      });
      const meAttrs = meRes.data?.data?.attributes || {};
      const si = meAttrs.storage_info || {};
      if (!usage) usage = Number(si.storage_used_in_bytes ?? si.size_in_bytes ?? 0);
      if (!limit && Number(meAttrs.allowed_myspace_storage) > 0) {
        limit = Number(meAttrs.allowed_myspace_storage);
      }
      if (!userEmail && meAttrs.email_id) userEmail = meAttrs.email_id;
      if (userName === 'Zoho WorkDrive' && meAttrs.display_name) userName = meAttrs.display_name;
      if (meAttrs.avatar_url) userPhoto = meAttrs.avatar_url;
    } catch {
      // Fallback to root folder storage_info below
    }

    // 3. Fallback to root folder metadata storage_info
    if (!usage) {
      try {
        const meta = await fetchResourceMeta(cfg, root?.id || cfg.rootFolderId);
        const si = meta?.attributes?.storage_info || {};
        usage = Number(si.storage_used_in_bytes ?? si.size_in_bytes ?? 0);
      } catch {
        usage = 0;
      }
    }

    const payload = {
      ...buildStoragePayload({ usage, limit, userEmail, userName }),
      userPhoto,
    };
    cachedStorage = { key, data: payload, expiresAt: Date.now() + STORAGE_CACHE_TTL_MS };
    return payload;
  });
}

async function fetchFoldersCached(cfg, root, { forceRefresh = false } = {}) {
  const key = `${cfgCacheKey(cfg)}|${root.id}`;
  const now = Date.now();
  if (!forceRefresh && cachedFolders && cachedFolders.key === key && cachedFolders.expiresAt > now) {
    return cachedFolders.data;
  }
  return dedupeInFlight(`zoho-folders:${key}`, async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedFolders && cachedFolders.key === key && cachedFolders.expiresAt > innerNow) {
      return cachedFolders.data;
    }

    const all = [];
    const buildTree = async (parentId, depth = 0) => {
      if (depth > 8) return [];
      const rawKids = await fetchFolderChildren(cfg, parentId, { limit: 50, maxItems: 200 });
      const folderKids = rawKids
        .map((r) => normalizeWorkDriveItem(r))
        .filter((it) => it.isFolder)
        .sort((a, b) => a.name.localeCompare(b.name));

      const nodes = [];
      for (let i = 0; i < folderKids.length; i += 4) {
        const batch = folderKids.slice(i, i + 4);
        const resolved = await Promise.all(
          batch.map(async (k) => {
            all.push(k);
            const children = await buildTree(k.id, depth + 1);
            return { ...k, children };
          })
        );
        nodes.push(...resolved);
      }
      return nodes;
    };

    const tree = await buildTree(root.id, 0);
    const payload = {
      rootFolderId: root.id,
      rootFolderName: root.name,
      tree,
      flat: all,
    };
    cachedFolders = { key, data: payload, expiresAt: Date.now() + FOLDERS_CACHE_TTL_MS };
    return payload;
  });
}

async function buildBreadcrumbs(cfg, currentFolderId, root) {
  if (!currentFolderId || currentFolderId === root.id) {
    return [{ id: root.id, name: root.name }];
  }
  const chain = [];
  let cursor = currentFolderId;
  let guard = 0;
  while (cursor && guard < 12) {
    guard += 1;
    try {
      const meta = await fetchResourceMeta(cfg, cursor);
      const norm = normalizeWorkDriveItem(meta);
      chain.unshift({ id: norm.id, name: norm.name });
      if (norm.id === root.id) break;
      cursor = norm.parents[0] || null;
      if (!cursor) {
        chain.unshift({ id: root.id, name: root.name });
        break;
      }
    } catch {
      break;
    }
  }
  return chain.length ? chain : [{ id: root.id, name: root.name }];
}

function sortItems(items = [], sortKey = 'modified_desc') {
  const arr = [...items];
  arr.sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    if (sortKey === 'name_asc') return a.name.localeCompare(b.name);
    if (sortKey === 'name_desc') return b.name.localeCompare(a.name);
    if (sortKey === 'size_desc') return (b.sizeBytes || 0) - (a.sizeBytes || 0);
    const aTime = a.modifiedTime ? new Date(a.modifiedTime).getTime() : 0;
    const bTime = b.modifiedTime ? new Date(b.modifiedTime).getTime() : 0;
    return sortKey === 'modified_asc' ? aTime - bTime : bTime - aTime;
  });
  return arr;
}

async function searchAcrossFolderTree(cfg, rootFolderId, needle, maxDepth = 4) {
  const lower = needle.toLowerCase();
  const matches = [];
  const walk = async (folderId, depth) => {
    const raw = await fetchFolderChildren(cfg, folderId, { limit: 50, maxItems: 200 });
    const norm = raw.map((r) => normalizeWorkDriveItem(r));
    const subfolders = [];
    for (const it of norm) {
      if (it.name.toLowerCase().includes(lower)) matches.push(it);
      if (it.isFolder && depth < maxDepth) subfolders.push(it);
    }
    for (let i = 0; i < subfolders.length; i += 4) {
      await Promise.all(subfolders.slice(i, i + 4).map((sf) => walk(sf.id, depth + 1)));
    }
  };
  await walk(rootFolderId, 0);
  return matches;
}

async function fetchItemsPayload(cfg, root, { folderId, search = '', typeFilter = 'all', sort = 'modified_desc', forceRefresh = false } = {}) {
  const targetFolderId = String(folderId || root.id).trim() || root.id;
  const cleanSearch = String(search || '').trim();
  const cleanType = String(typeFilter || 'all').toLowerCase();
  const cleanSort = String(sort || 'modified_desc');

  const canCache = !cleanSearch;
  const cacheKey = `${cfgCacheKey(cfg)}|${targetFolderId}|${cleanType}|${cleanSort}`;
  const now = Date.now();
  if (canCache && !forceRefresh) {
    const cached = itemsCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return cached.data;
  }

  const runFetch = async () => {
    const [folderMetaRaw, breadcrumbs, rawItems] = await Promise.all([
      fetchResourceMeta(cfg, targetFolderId),
      buildBreadcrumbs(cfg, targetFolderId, root),
      (async () => {
        if (!cleanSearch) {
          return (await fetchFolderChildren(cfg, targetFolderId, { limit: 50, maxItems: 250 }))
            .map((r) => normalizeWorkDriveItem(r));
        }
        if (cfg.teamId) {
          try {
            const searchRes = await zohoRequest(cfg, {
              method: 'GET',
              url: `${cfg.hosts.api}/teams/${encodeURIComponent(cfg.teamId)}/records`,
              params: { 'search[name]': cleanSearch, 'page[limit]': 50 },
            });
            if (Array.isArray(searchRes.data?.data)) {
              return searchRes.data.data.map((r) => normalizeWorkDriveItem(r));
            }
          } catch {
            // Fall back to bounded folder tree search when search scope isn't enabled
          }
        }
        return searchAcrossFolderTree(cfg, targetFolderId, cleanSearch, 3);
      })(),
    ]);

    let items = sortItems(rawItems, cleanSort);
    if (cleanType && cleanType !== 'all') {
      if (cleanType === 'documents') {
        items = items.filter((it) => ['pdf', 'doc', 'sheet', 'slide'].includes(it.category));
      } else {
        items = items.filter((it) => it.category === cleanType);
      }
    }

    const payload = {
      rootFolderId: root.id,
      rootFolderName: root.name,
      folder: normalizeWorkDriveItem(folderMetaRaw),
      breadcrumbs,
      folders: items.filter((it) => it.isFolder),
      files: items.filter((it) => !it.isFolder),
      items,
    };

    if (canCache) {
      if (itemsCache.size > 100) itemsCache.clear();
      itemsCache.set(cacheKey, { data: payload, expiresAt: Date.now() + ITEMS_CACHE_TTL_MS });
    }
    return payload;
  };

  return canCache ? dedupeInFlight(`zoho-items:${cacheKey}`, runFetch) : runFetch();
}

async function createFolder(cfg, { name, parentId }) {
  const res = await zohoRequest(cfg, {
    method: 'POST',
    url: `${cfg.hosts.api}/files`,
    headers: { 'Content-Type': 'application/vnd.api+json' },
    data: {
      data: {
        type: 'files',
        attributes: {
          name,
          parent_id: parentId,
        },
      },
    },
  });
  return normalizeWorkDriveItem(res.data?.data);
}

async function uploadFiles(cfg, { files, parentId }) {
  const results = [];
  for (const file of files) {
    const { stream, contentType, contentLength } = buildMultipartFileStream({
      filePath: file.path,
      fileName: file.originalname,
      mimeType: file.mimetype || 'application/octet-stream',
      parentId,
    });
    const res = await zohoRequest(cfg, {
      method: 'POST',
      url: `${cfg.hosts.api}/upload`,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(contentLength),
      },
      data: stream,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      timeout: 120000,
    });
    const first = Array.isArray(res.data?.data) ? res.data.data[0] : res.data?.data;
    const rawId = first?.attributes?.resource_id || first?.id || '';
    if (rawId) {
      // Zoho upload response contains summary fields; fetch normalized metadata when possible
      try {
        const meta = await fetchResourceMeta(cfg, rawId);
        results.push(normalizeWorkDriveItem(meta));
        continue;
      } catch {
        // Fallback to upload payload below
      }
    }
    results.push(normalizeWorkDriveItem({
      id: rawId,
      attributes: {
        name: first?.attributes?.FileName || first?.attributes?.name || file.originalname,
        parent_id: parentId,
        is_folder: false,
        mime_type: file.mimetype || 'application/octet-stream',
        size_in_bytes: file.size || 0,
        permalink: first?.attributes?.Permalink || first?.attributes?.permalink || null,
        created_time_in_millisecond: Date.now(),
        modified_time_in_millisecond: Date.now(),
      },
    }));
  }
  return results;
}

async function updateItem(cfg, id, { name, description }) {
  const attributes = {};
  if (name !== undefined) attributes.name = name;
  if (description !== undefined) attributes.description = description;
  const res = await zohoRequest(cfg, {
    method: 'PATCH',
    url: `${cfg.hosts.api}/files/${encodeURIComponent(id)}`,
    headers: { 'Content-Type': 'application/vnd.api+json' },
    data: {
      data: {
        type: 'files',
        attributes,
      },
    },
  });
  return normalizeWorkDriveItem(res.data?.data);
}

async function deleteItem(cfg, id) {
  await zohoRequest(cfg, {
    method: 'PATCH',
    url: `${cfg.hosts.api}/files/${encodeURIComponent(id)}`,
    headers: { 'Content-Type': 'application/vnd.api+json' },
    data: {
      data: {
        type: 'files',
        attributes: {
          status: '51',
        },
      },
    },
  });
}

async function downloadItemStream(cfg, id) {
  const metaRaw = await fetchResourceMeta(cfg, id);
  const norm = normalizeWorkDriveItem(metaRaw);
  if (norm.isFolder) {
    const err = new Error('Cannot stream a folder.');
    err.statusCode = 400;
    throw err;
  }
  // Always use the regional API download endpoint first (works with WorkDrive.files.ALL;
  // download-accl.zoho.* / download.zoho.* reject that scope with 401 INVALID_OAUTHSCOPE).
  const candidateUrls = [
    `${cfg.hosts.api}/download/${encodeURIComponent(id)}`,
    `${cfg.hosts.download}/v1/workdrive/download/${encodeURIComponent(id)}`,
    metaRaw?.attributes?.download_url || null,
  ].filter(Boolean);

  let streamRes = null;
  let lastErr = null;
  for (const downloadUrl of candidateUrls) {
    try {
      streamRes = await zohoRequest(cfg, {
        method: 'GET',
        url: downloadUrl,
        headers: { Accept: '*/*' },
        responseType: 'stream',
        timeout: 120000,
        maxRedirects: 5,
      });
      break;
    } catch (err) {
      lastErr = err;
      if (err?.statusCode !== 401 && err?.statusCode !== 403 && err?.statusCode !== 404) {
        throw err;
      }
    }
  }
  if (!streamRes) throw lastErr || new Error('Failed to download file from Zoho WorkDrive.');
  return {
    fileName: norm.name || 'download',
    mimeType: streamRes.headers?.['content-type'] || norm.mimeType || 'application/octet-stream',
    sizeBytes: norm.sizeBytes || Number(streamRes.headers?.['content-length'] || 0) || null,
    stream: streamRes.data,
  };
}

module.exports = {
  FOLDER_MIME,
  ZOHO_WORKDRIVE_DC_MAP,
  getZohoDcHosts,
  readZohoWorkDriveConfig,
  resolveDriveProvider,
  inferMimeTypeFromAttributes,
  normalizeWorkDriveItem,
  buildStoragePayload,
  buildMultipartFileStream,
  getZohoAccessToken,
  resolveRootFolder,
  fetchStorageCached,
  fetchFoldersCached,
  fetchItemsPayload,
  createFolder,
  uploadFiles,
  updateItem,
  deleteItem,
  downloadItemStream,
  invalidateZohoDataCaches,
  resetZohoClientCache,
};
