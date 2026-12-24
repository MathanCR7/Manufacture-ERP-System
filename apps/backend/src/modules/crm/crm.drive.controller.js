const fs = require('fs');
const path = require('path');
const { getUserId, getUserName, logCrmAudit } = require('./crm.helpers');
const zohoWorkDrive = require('./crm.zoho-workdrive');

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DEFAULT_ROOT_FOLDER_NAME = process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'ERP Sales CRM';

// Short-lived in-memory caches (invalidated on every Drive write mutation & ?refresh=1)
const ROOT_CACHE_TTL_MS = 10 * 60 * 1000;   // 10 min
const STORAGE_CACHE_TTL_MS = 60 * 1000;     // 60 sec
const FOLDERS_CACHE_TTL_MS = 60 * 1000;     // 60 sec
const ITEMS_CACHE_TTL_MS = 30 * 1000;       // 30 sec

let cachedDriveBundle = null; // { key, drive, cfg }
let cachedRootFolder = null;  // { id, name, expiresAt }
let cachedStorage = null;     // { data, expiresAt }
let cachedFolders = null;     // { data, expiresAt }
const itemsCache = new Map(); // cacheKey -> { data, expiresAt }
const inFlight = new Map();   // key -> Promise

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

function invalidateDriveDataCaches({ includeRoot = false, includeStorage = true } = {}) {
  if (includeRoot) cachedRootFolder = null;
  if (includeStorage) cachedStorage = null;
  cachedFolders = null;
  itemsCache.clear();
}

function resetDriveClientCache() {
  cachedDriveBundle = null;
  invalidateDriveDataCaches({ includeRoot: true, includeStorage: true });
}

function readDriveConfig() {
  const clientId = String(process.env.GOOGLE_DRIVE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_DRIVE_CLIENT_SECRET || process.env.CLIENT_SECRET || '').trim();
  const refreshToken = String(process.env.GOOGLE_DRIVE_REFRESH_TOKEN || process.env.REFRESH_TOKEN || '').trim();
  const explicitRootId = String(process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();
  const missingKeys = [];
  if (!clientId) missingKeys.push('CLIENT_ID');
  if (!clientSecret) missingKeys.push('CLIENT_SECRET');
  if (!refreshToken) missingKeys.push('REFRESH_TOKEN');
  return {
    configured: missingKeys.length === 0,
    clientId,
    clientSecret,
    refreshToken,
    explicitRootId,
    missingKeys,
  };
}

function getDriveClient() {
  const cfg = readDriveConfig();
  if (!cfg.configured) {
    const err = new Error(`Google Drive is not configured. Missing env key(s): ${cfg.missingKeys.join(', ')}`);
    err.statusCode = 503;
    err.code = 'DRIVE_NOT_CONFIGURED';
    err.missingKeys = cfg.missingKeys;
    throw err;
  }

  // Reuse singleton OAuth2 + Drive client so Google's cached access token is preserved across requests
  const cfgKey = `${cfg.clientId}|${cfg.refreshToken}|${cfg.explicitRootId}`;
  if (cachedDriveBundle && cachedDriveBundle.key === cfgKey) {
    return { drive: cachedDriveBundle.drive, cfg };
  }

  // Lazy-require googleapis so server startup & unrelated scripts stay fast
  const { google } = require('googleapis');
  const oauth2Client = new google.auth.OAuth2(
    cfg.clientId,
    cfg.clientSecret,
    'https://developers.google.com/oauthplayground'
  );
  oauth2Client.setCredentials({ refresh_token: cfg.refreshToken });
  const drive = google.drive({ version: 'v3', auth: oauth2Client });
  cachedDriveBundle = { key: cfgKey, drive, cfg };
  return { drive, cfg };
}

function escapeDriveQuery(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function classifyMimeType(mimeType = '', fileName = '') {
  const m = String(mimeType || '').toLowerCase();
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (m === FOLDER_MIME) return 'folder';
  if (m.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp'].includes(ext)) return 'image';
  if (m.startsWith('audio/') || ['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'].includes(ext)) return 'audio';
  if (m.startsWith('video/') || ['.mp4', '.mov', '.webm', '.mkv', '.avi'].includes(ext)) return 'video';
  if (m === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (
    m.includes('spreadsheet') || m.includes('excel') || m.includes('csv') ||
    ['.xls', '.xlsx', '.csv', '.ods'].includes(ext)
  ) return 'sheet';
  if (
    m.includes('wordprocessing') || m.includes('msword') || m.includes('text/') ||
    ['.doc', '.docx', '.txt', '.rtf', '.md'].includes(ext)
  ) return 'doc';
  if (m.includes('presentation') || ['.ppt', '.pptx'].includes(ext)) return 'slide';
  if (m.includes('zip') || m.includes('rar') || m.includes('tar') || ['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) return 'archive';
  return 'file';
}

function normalizeDriveItem(f) {
  const sizeBytes = Number(f.size || 0);
  const category = classifyMimeType(f.mimeType, f.name);
  const owner = Array.isArray(f.owners) && f.owners[0] ? f.owners[0] : null;
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    isFolder: f.mimeType === FOLDER_MIME,
    category,
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
    parents: f.parents || [],
    description: f.description || '',
    createdTime: f.createdTime || null,
    modifiedTime: f.modifiedTime || null,
    webViewLink: f.webViewLink || null,
    webContentLink: f.webContentLink || null,
    thumbnailLink: f.thumbnailLink || null,
    shared: Boolean(f.shared),
    ownerName: owner?.displayName || 'Drive Owner',
    ownerEmail: owner?.emailAddress || '',
    ownerPhoto: owner?.photoLink || null,
    lastModifiedBy: f.lastModifyingUser?.displayName || owner?.displayName || '',
  };
}

function computeStoragePayload(aboutData) {
  const q = aboutData?.storageQuota || {};
  const usage = Number(q.usage || 0);
  const limit = Number(q.limit || 0);
  const usageInDrive = Number(q.usageInDrive || 0);
  const usageInDriveTrash = Number(q.usageInDriveTrash || 0);
  const percentUsed = limit > 0 ? Math.min(100, Number(((usage / limit) * 100).toFixed(2))) : 0;
  let level = 'green';
  if (percentUsed >= 85) level = 'red';
  else if (percentUsed >= 65) level = 'amber';
  return {
    usage,
    limit,
    usageInDrive,
    usageInDriveTrash,
    freeBytes: limit > 0 ? Math.max(0, limit - usage) : null,
    percentUsed,
    level,
    userEmail: aboutData?.user?.emailAddress || '',
    userName: aboutData?.user?.displayName || 'Google Drive',
    userPhoto: aboutData?.user?.photoLink || null,
  };
}

async function resolveRootFolder(drive, cfg, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedRootFolder && cachedRootFolder.expiresAt > now) {
    return { id: cachedRootFolder.id, name: cachedRootFolder.name };
  }

  return dedupeInFlight('root-folder', async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedRootFolder && cachedRootFolder.expiresAt > innerNow) {
      return { id: cachedRootFolder.id, name: cachedRootFolder.name };
    }

    if (cfg.explicitRootId) {
      try {
        const meta = await drive.files.get({
          fileId: cfg.explicitRootId,
          fields: 'id, name, mimeType, trashed',
        });
        if (meta.data?.id && !meta.data.trashed) {
          cachedRootFolder = {
            id: meta.data.id,
            name: meta.data.name || DEFAULT_ROOT_FOLDER_NAME,
            expiresAt: Date.now() + ROOT_CACHE_TTL_MS,
          };
          return { id: cachedRootFolder.id, name: cachedRootFolder.name };
        }
      } catch {
        // Fallback to auto-find / auto-create root folder
      }
    }

    if (cachedRootFolder?.id) {
      try {
        const meta = await drive.files.get({
          fileId: cachedRootFolder.id,
          fields: 'id, name, trashed',
        });
        if (meta.data?.id && !meta.data.trashed) {
          cachedRootFolder = {
            id: meta.data.id,
            name: meta.data.name || DEFAULT_ROOT_FOLDER_NAME,
            expiresAt: Date.now() + ROOT_CACHE_TTL_MS,
          };
          return { id: cachedRootFolder.id, name: cachedRootFolder.name };
        }
      } catch {
        cachedRootFolder = null;
      }
    }

    const found = await drive.files.list({
      q: `name = '${escapeDriveQuery(DEFAULT_ROOT_FOLDER_NAME)}' and mimeType = '${FOLDER_MIME}' and 'root' in parents and trashed = false`,
      fields: 'files(id, name)',
      pageSize: 1,
      spaces: 'drive',
    });
    if (found.data?.files?.length) {
      const f = found.data.files[0];
      cachedRootFolder = {
        id: f.id,
        name: f.name,
        expiresAt: Date.now() + ROOT_CACHE_TTL_MS,
      };
      return { id: f.id, name: f.name };
    }

    const created = await drive.files.create({
      requestBody: {
        name: DEFAULT_ROOT_FOLDER_NAME,
        mimeType: FOLDER_MIME,
        description: 'System root folder for Manufacturing ERP — Sales CRM Documents (Google Drive Sync)',
      },
      fields: 'id, name',
    });
    cachedRootFolder = {
      id: created.data.id,
      name: created.data.name,
      expiresAt: Date.now() + ROOT_CACHE_TTL_MS,
    };
    return { id: created.data.id, name: created.data.name };
  });
}

async function fetchStorageCached(drive, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedStorage && cachedStorage.expiresAt > now) {
    return cachedStorage.data;
  }
  return dedupeInFlight('storage', async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedStorage && cachedStorage.expiresAt > innerNow) {
      return cachedStorage.data;
    }
    const aboutRes = await drive.about.get({ fields: 'storageQuota,user' });
    const payload = computeStoragePayload(aboutRes.data);
    cachedStorage = { data: payload, expiresAt: Date.now() + STORAGE_CACHE_TTL_MS };
    return payload;
  });
}

async function fetchFoldersCached(drive, cfg, root, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedFolders && cachedFolders.expiresAt > now && cachedFolders.data?.rootFolderId === root.id) {
    return cachedFolders.data;
  }
  return dedupeInFlight(`folders:${root.id}`, async () => {
    const innerNow = Date.now();
    if (!forceRefresh && cachedFolders && cachedFolders.expiresAt > innerNow && cachedFolders.data?.rootFolderId === root.id) {
      return cachedFolders.data;
    }
    const listRes = await drive.files.list({
      q: `mimeType = '${FOLDER_MIME}' and trashed = false`,
      fields: 'files(id, name, parents, description, createdTime, modifiedTime, webViewLink, shared, owners(displayName,emailAddress,photoLink))',
      pageSize: 200,
      orderBy: 'name',
      spaces: 'drive',
    });
    const all = (listRes.data.files || []).map(normalizeDriveItem);
    const childrenMap = new Map();
    all.forEach((f) => {
      const pid = f.parents[0] || '__root__';
      if (!childrenMap.has(pid)) childrenMap.set(pid, []);
      childrenMap.get(pid).push(f);
    });

    const buildTree = (parentId, depth = 0) => {
      if (depth > 8) return [];
      const kids = childrenMap.get(parentId) || [];
      return kids.map((k) => ({ ...k, children: buildTree(k.id, depth + 1) }));
    };

    const payload = {
      rootFolderId: root.id,
      rootFolderName: root.name,
      tree: buildTree(root.id, 0),
      flat: all,
    };
    cachedFolders = { data: payload, expiresAt: Date.now() + FOLDERS_CACHE_TTL_MS };
    return payload;
  });
}

async function buildBreadcrumbs(drive, currentFolderId, root) {
  if (!currentFolderId || currentFolderId === root.id) {
    return [{ id: root.id, name: root.name }];
  }
  const chain = [];
  let cursor = currentFolderId;
  let guard = 0;
  while (cursor && guard < 12) {
    guard += 1;
    try {
      const meta = await drive.files.get({
        fileId: cursor,
        fields: 'id, name, parents',
      });
      const node = meta.data;
      chain.unshift({ id: node.id, name: node.name });
      if (node.id === root.id) break;
      cursor = node.parents && node.parents[0] ? node.parents[0] : null;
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

async function fetchItemsPayload(drive, root, { folderId, search = '', typeFilter = 'all', sort = 'modified_desc', forceRefresh = false } = {}) {
  const targetFolderId = String(folderId || root.id).trim() || root.id;
  const cleanSearch = String(search || '').trim();
  const cleanType = String(typeFilter || 'all').toLowerCase();
  const cleanSort = String(sort || 'modified_desc');

  const canCache = !cleanSearch;
  const cacheKey = `${targetFolderId}|${cleanType}|${cleanSort}`;
  const now = Date.now();
  if (canCache && !forceRefresh) {
    const cached = itemsCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return cached.data;
  }

  const runFetch = async () => {
    const qParts = ['trashed = false'];
    if (cleanSearch) {
      qParts.push(`name contains '${escapeDriveQuery(cleanSearch)}'`);
    } else {
      qParts.push(`'${escapeDriveQuery(targetFolderId)}' in parents`);
    }

    const orderMap = {
      name_asc: 'folder,name',
      name_desc: 'folder,name desc',
      modified_desc: 'folder,modifiedTime desc',
      modified_asc: 'folder,modifiedTime',
      size_desc: 'folder,quotaBytesUsed desc',
    };

    const [folderMetaRes, listRes, breadcrumbs] = await Promise.all([
      drive.files.get({
        fileId: targetFolderId,
        fields: 'id, name, mimeType, description, parents, createdTime, modifiedTime, webViewLink, shared, owners(displayName,emailAddress,photoLink), lastModifyingUser(displayName)',
      }),
      drive.files.list({
        q: qParts.join(' and '),
        fields: 'files(id, name, mimeType, size, parents, description, createdTime, modifiedTime, webViewLink, webContentLink, thumbnailLink, shared, owners(displayName,emailAddress,photoLink), lastModifyingUser(displayName))',
        pageSize: 200,
        orderBy: orderMap[cleanSort] || 'folder,modifiedTime desc',
        spaces: 'drive',
      }),
      buildBreadcrumbs(drive, targetFolderId, root),
    ]);

    let items = (listRes.data.files || []).map(normalizeDriveItem);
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
      folder: normalizeDriveItem(folderMetaRes.data),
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

  return canCache ? dedupeInFlight(`items:${cacheKey}`, runFetch) : runFetch();
}

function handleDriveError(res, err, next) {
  if (err?.code === 'DRIVE_NOT_CONFIGURED') {
    return res.status(503).json({
      configured: false,
      code: err.code,
      missingKeys: err.missingKeys || [],
      message: err.message,
    });
  }
  const status = err?.statusCode || err?.code || err?.response?.status;
  const errMsg = err?.response?.data?.error_description || err?.response?.data?.error?.message || err?.message || 'Drive error';
  if (err?.code === 'ZOHO_INVALID_GRANT' || err?.code === 'ZOHO_OAUTH_ERROR') {
    zohoWorkDrive.resetZohoClientCache();
    return res.status(401).json({
      code: err.code,
      message: errMsg,
    });
  }
  if (status === 400 && String(errMsg).includes('invalid_grant')) {
    resetDriveClientCache();
    return res.status(401).json({
      code: 'DRIVE_INVALID_GRANT',
      message: 'Google Drive refresh token expired or invalid (invalid_grant). Regenerate REFRESH_TOKEN in OAuth Playground after publishing the app.',
    });
  }
  if (status === 401 || status === 403 || status === 404 || status === 400) {
    if (status === 404) {
      cachedRootFolder = null;
      zohoWorkDrive.invalidateZohoDataCaches({ includeRoot: true, includeStorage: false });
    }
    return res.status(Number(status)).json({ message: errMsg });
  }
  return next(err);
}

class CrmDriveController {
  // GET /api/crm/drive/init — single fast initial load (status + storage + folders + root items in parallel)
  async getInit(req, res) {
    const provider = zohoWorkDrive.resolveDriveProvider(process.env);
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';

    if (provider === 'zoho') {
      const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
      if (!zCfg.configured) {
        return res.json({
          provider: 'zoho',
          configured: false,
          missingKeys: zCfg.missingKeys,
          rootFolderName: zCfg.rootFolderName,
          storage: null,
          folderTree: null,
          itemsData: null,
        });
      }
      try {
        const root = await zohoWorkDrive.resolveRootFolder(zCfg, { forceRefresh });
        const requestedFolderId = String(req.query?.folderId || root.id).trim() || root.id;
        const [storage, folderTree, itemsData] = await Promise.all([
          zohoWorkDrive.fetchStorageCached(zCfg, root, { forceRefresh }),
          zohoWorkDrive.fetchFoldersCached(zCfg, root, { forceRefresh }),
          zohoWorkDrive.fetchItemsPayload(zCfg, root, {
            folderId: requestedFolderId,
            search: req.query?.search || '',
            typeFilter: req.query?.type || 'all',
            sort: req.query?.sort || 'modified_desc',
            forceRefresh,
          }),
        ]);
        return res.json({
          provider: 'zoho',
          configured: true,
          missingKeys: [],
          rootFolderId: root.id,
          rootFolderName: root.name,
          storage,
          folderTree,
          itemsData,
        });
      } catch (err) {
        if (err?.code === 'ZOHO_INVALID_GRANT' || err?.code === 'ZOHO_OAUTH_ERROR') {
          zohoWorkDrive.resetZohoClientCache();
        }
        return res.json({
          provider: 'zoho',
          configured: false,
          error: err?.message || 'Zoho WorkDrive error',
          missingKeys: [],
          rootFolderName: zCfg.rootFolderName,
          storage: null,
          folderTree: null,
          itemsData: null,
        });
      }
    }

    const cfg = readDriveConfig();
    if (!cfg.configured) {
      return res.json({
        provider: 'google',
        configured: false,
        missingKeys: cfg.missingKeys,
        rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
        storage: null,
        folderTree: null,
        itemsData: null,
      });
    }
    try {
      const { drive } = getDriveClient();
      const [root, storage] = await Promise.all([
        resolveRootFolder(drive, cfg, { forceRefresh }),
        fetchStorageCached(drive, { forceRefresh }),
      ]);
      const requestedFolderId = String(req.query?.folderId || root.id).trim() || root.id;
      const [folderTree, itemsData] = await Promise.all([
        fetchFoldersCached(drive, cfg, root, { forceRefresh }),
        fetchItemsPayload(drive, root, {
          folderId: requestedFolderId,
          search: req.query?.search || '',
          typeFilter: req.query?.type || 'all',
          sort: req.query?.sort || 'modified_desc',
          forceRefresh,
        }),
      ]);
      return res.json({
        provider: 'google',
        configured: true,
        missingKeys: [],
        rootFolderId: root.id,
        rootFolderName: root.name,
        storage,
        folderTree,
        itemsData,
      });
    } catch (err) {
      const googleMsg = err?.response?.data?.error_description || err?.response?.data?.error?.message || err?.message;
      if (String(googleMsg).includes('invalid_grant')) resetDriveClientCache();
      return res.json({
        provider: 'google',
        configured: false,
        error: googleMsg,
        missingKeys: [],
        rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
        storage: null,
        folderTree: null,
        itemsData: null,
      });
    }
  }

  // GET /api/crm/drive/status
  async getStatus(req, res) {
    const provider = zohoWorkDrive.resolveDriveProvider(process.env);
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';

    if (provider === 'zoho') {
      const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
      if (!zCfg.configured) {
        return res.json({
          provider: 'zoho',
          configured: false,
          missingKeys: zCfg.missingKeys,
          rootFolderName: zCfg.rootFolderName,
          storage: null,
        });
      }
      try {
        const root = await zohoWorkDrive.resolveRootFolder(zCfg, { forceRefresh });
        const storage = await zohoWorkDrive.fetchStorageCached(zCfg, root, { forceRefresh });
        return res.json({
          provider: 'zoho',
          configured: true,
          missingKeys: [],
          rootFolderId: root.id,
          rootFolderName: root.name,
          storage,
        });
      } catch (err) {
        if (err?.code === 'ZOHO_INVALID_GRANT' || err?.code === 'ZOHO_OAUTH_ERROR') {
          zohoWorkDrive.resetZohoClientCache();
        }
        return res.json({
          provider: 'zoho',
          configured: false,
          error: err?.message || 'Zoho WorkDrive error',
          missingKeys: [],
          rootFolderName: zCfg.rootFolderName,
          storage: null,
        });
      }
    }

    const cfg = readDriveConfig();
    if (!cfg.configured) {
      return res.json({
        provider: 'google',
        configured: false,
        missingKeys: cfg.missingKeys,
        rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
        storage: null,
      });
    }
    try {
      const { drive } = getDriveClient();
      const [storage, root] = await Promise.all([
        fetchStorageCached(drive, { forceRefresh }),
        resolveRootFolder(drive, cfg, { forceRefresh }),
      ]);
      return res.json({
        provider: 'google',
        configured: true,
        missingKeys: [],
        rootFolderId: root.id,
        rootFolderName: root.name,
        storage,
      });
    } catch (err) {
      const googleMsg = err?.response?.data?.error_description || err?.response?.data?.error?.message || err?.message;
      if (String(googleMsg).includes('invalid_grant')) resetDriveClientCache();
      return res.json({
        provider: 'google',
        configured: false,
        error: googleMsg,
        missingKeys: [],
        rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
        storage: null,
      });
    }
  }

  // GET /api/crm/drive/storage
  async getStorage(req, res, next) {
    try {
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const root = await zohoWorkDrive.resolveRootFolder(zCfg, { forceRefresh });
        return res.json(await zohoWorkDrive.fetchStorageCached(zCfg, root, { forceRefresh }));
      }
      const { drive } = getDriveClient();
      res.json(await fetchStorageCached(drive, { forceRefresh }));
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // GET /api/crm/drive/folders — flat list of folders inside root for sidebar tree
  async listFolders(req, res, next) {
    try {
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const root = await zohoWorkDrive.resolveRootFolder(zCfg, { forceRefresh });
        return res.json(await zohoWorkDrive.fetchFoldersCached(zCfg, root, { forceRefresh }));
      }
      const { drive, cfg } = getDriveClient();
      const root = await resolveRootFolder(drive, cfg, { forceRefresh });
      res.json(await fetchFoldersCached(drive, cfg, root, { forceRefresh }));
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // GET /api/crm/drive/items?folderId=&search=&type=&sort=
  async listItems(req, res, next) {
    try {
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const root = await zohoWorkDrive.resolveRootFolder(zCfg, { forceRefresh });
        const payload = await zohoWorkDrive.fetchItemsPayload(zCfg, root, {
          folderId: req.query.folderId || root.id,
          search: req.query.search || '',
          typeFilter: req.query.type || 'all',
          sort: req.query.sort || 'modified_desc',
          forceRefresh,
        });
        return res.json(payload);
      }
      const { drive, cfg } = getDriveClient();
      const root = await resolveRootFolder(drive, cfg, { forceRefresh });
      const payload = await fetchItemsPayload(drive, root, {
        folderId: req.query.folderId || root.id,
        search: req.query.search || '',
        typeFilter: req.query.type || 'all',
        sort: req.query.sort || 'modified_desc',
        forceRefresh,
      });
      res.json(payload);
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // POST /api/crm/drive/folders
  async createFolder(req, res, next) {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) return res.status(400).json({ message: 'Folder name is required.' });
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const root = await zohoWorkDrive.resolveRootFolder(zCfg);
        const parentId = String(req.body?.parentId || root.id).trim() || root.id;
        const created = await zohoWorkDrive.createFolder(zCfg, { name, parentId });
        zohoWorkDrive.invalidateZohoDataCaches({ includeStorage: false });
        await logCrmAudit(req, 'DriveFolder', created.id, 'CREATE', `Created Zoho WorkDrive folder "${name}"`).catch(() => {});
        return res.status(201).json(created);
      }
      const { drive, cfg } = getDriveClient();
      const root = await resolveRootFolder(drive, cfg);
      const parentId = String(req.body?.parentId || root.id).trim() || root.id;

      const created = await drive.files.create({
        requestBody: {
          name,
          mimeType: FOLDER_MIME,
          parents: [parentId],
          description: `Created from ERP Sales CRM by ${getUserName(req)}`,
        },
        fields: 'id, name, mimeType, parents, description, createdTime, modifiedTime, webViewLink, shared, owners(displayName,emailAddress,photoLink)',
      });
      invalidateDriveDataCaches({ includeStorage: false });
      await logCrmAudit(req, 'DriveFolder', created.data.id, 'CREATE', `Created Google Drive folder "${name}"`).catch(() => {});
      res.status(201).json(normalizeDriveItem(created.data));
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // POST /api/crm/drive/upload — accepts any file type (docs, images, mp3, video, zip, etc.)
  async uploadFiles(req, res, next) {
    const uploadedTempFiles = Array.isArray(req.files) ? req.files : (req.file ? [req.file] : []);
    if (!uploadedTempFiles.length) {
      return res.status(400).json({ message: 'Please choose at least one file to upload.' });
    }
    try {
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const root = await zohoWorkDrive.resolveRootFolder(zCfg);
        const parentId = String(req.body?.folderId || root.id).trim() || root.id;
        const results = await zohoWorkDrive.uploadFiles(zCfg, { files: uploadedTempFiles, parentId });
        zohoWorkDrive.invalidateZohoDataCaches({ includeStorage: true });
        await logCrmAudit(
          req,
          'DriveFile',
          results[0]?.id || null,
          'UPLOAD',
          `Uploaded ${results.length} file(s) to Zoho WorkDrive: ${results.map((r) => r.name).join(', ')}`
        ).catch(() => {});
        const storage = await zohoWorkDrive.fetchStorageCached(zCfg, root, { forceRefresh: true }).catch(() => null);
        return res.status(201).json({
          uploaded: results,
          storage,
        });
      }

      const { drive, cfg } = getDriveClient();
      const root = await resolveRootFolder(drive, cfg);
      const parentId = String(req.body?.folderId || root.id).trim() || root.id;

      const results = [];
      for (const file of uploadedTempFiles) {
        const created = await drive.files.create({
          requestBody: {
            name: file.originalname,
            parents: [parentId],
            description: `Uploaded via ERP Sales CRM by ${getUserName(req)} (${getUserId(req) || 'system'})`,
          },
          media: {
            mimeType: file.mimetype || 'application/octet-stream',
            body: fs.createReadStream(file.path),
          },
          fields: 'id, name, mimeType, size, parents, description, createdTime, modifiedTime, webViewLink, webContentLink, thumbnailLink, shared, owners(displayName,emailAddress,photoLink), lastModifyingUser(displayName)',
        });
        results.push(normalizeDriveItem(created.data));
      }

      invalidateDriveDataCaches({ includeStorage: true });
      await logCrmAudit(
        req,
        'DriveFile',
        results[0]?.id || null,
        'UPLOAD',
        `Uploaded ${results.length} file(s) to Google Drive: ${results.map((r) => r.name).join(', ')}`
      ).catch(() => {});

      const storage = await fetchStorageCached(drive, { forceRefresh: true }).catch(() => null);
      res.status(201).json({
        uploaded: results,
        storage,
      });
    } catch (err) {
      handleDriveError(res, err, next);
    } finally {
      for (const file of uploadedTempFiles) {
        if (file?.path && fs.existsSync(file.path)) {
          try { fs.unlinkSync(file.path); } catch { /* ignore cleanup warning */ }
        }
      }
    }
  }

  // PATCH /api/crm/drive/items/:id
  async updateItem(req, res, next) {
    try {
      const { id } = req.params;
      const body = {};
      if (req.body?.name !== undefined) {
        const n = String(req.body.name || '').trim();
        if (!n) return res.status(400).json({ message: 'Name cannot be empty.' });
        body.name = n;
      }
      if (req.body?.description !== undefined) {
        body.description = String(req.body.description || '');
      }
      if (!Object.keys(body).length) {
        return res.status(400).json({ message: 'Nothing to update.' });
      }
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const updated = await zohoWorkDrive.updateItem(zCfg, id, body);
        zohoWorkDrive.invalidateZohoDataCaches({ includeStorage: false });
        return res.json(updated);
      }
      const { drive } = getDriveClient();
      const updated = await drive.files.update({
        fileId: id,
        requestBody: body,
        fields: 'id, name, mimeType, size, parents, description, createdTime, modifiedTime, webViewLink, webContentLink, thumbnailLink, shared, owners(displayName,emailAddress,photoLink), lastModifyingUser(displayName)',
      });
      invalidateDriveDataCaches({ includeStorage: false });
      res.json(normalizeDriveItem(updated.data));
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // DELETE /api/crm/drive/items/:id — safe move to Trash
  async deleteItem(req, res, next) {
    try {
      const { id } = req.params;
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const root = await zohoWorkDrive.resolveRootFolder(zCfg);
        await zohoWorkDrive.deleteItem(zCfg, id);
        zohoWorkDrive.invalidateZohoDataCaches({ includeStorage: true });
        await logCrmAudit(req, 'DriveItem', id, 'DELETE', 'Moved Zoho WorkDrive item to trash').catch(() => {});
        const storage = await zohoWorkDrive.fetchStorageCached(zCfg, root, { forceRefresh: true }).catch(() => null);
        return res.json({
          success: true,
          id,
          storage,
        });
      }
      const { drive } = getDriveClient();
      await drive.files.update({
        fileId: id,
        requestBody: { trashed: true },
        fields: 'id, trashed',
      });
      invalidateDriveDataCaches({ includeStorage: true });
      await logCrmAudit(req, 'DriveItem', id, 'DELETE', 'Moved Google Drive item to trash').catch(() => {});
      const storage = await fetchStorageCached(drive, { forceRefresh: true }).catch(() => null);
      res.json({
        success: true,
        id,
        storage,
      });
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // GET /api/crm/drive/items/:id/download?inline=1
  async downloadItem(req, res, next) {
    try {
      const { id } = req.params;
      const inline = req.query.inline === '1' || req.query.inline === 'true';
      if (zohoWorkDrive.resolveDriveProvider(process.env) === 'zoho') {
        const zCfg = zohoWorkDrive.readZohoWorkDriveConfig(process.env);
        const dl = await zohoWorkDrive.downloadItemStream(zCfg, id);
        res.setHeader('Content-Type', dl.mimeType);
        res.setHeader(
          'Content-Disposition',
          `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(dl.fileName)}"`
        );
        if (dl.sizeBytes) res.setHeader('Content-Length', String(dl.sizeBytes));
        dl.stream.on('error', (err) => next(err));
        return dl.stream.pipe(res);
      }
      const { drive } = getDriveClient();
      const meta = await drive.files.get({ fileId: id, fields: 'id, name, mimeType, size' });
      const fileName = meta.data.name || 'download';
      const mimeType = meta.data.mimeType || 'application/octet-stream';
      if (mimeType === FOLDER_MIME) {
        return res.status(400).json({ message: 'Cannot stream a folder.' });
      }
      const streamRes = await drive.files.get(
        { fileId: id, alt: 'media' },
        { responseType: 'stream' }
      );
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(fileName)}"`
      );
      if (meta.data.size) res.setHeader('Content-Length', String(meta.data.size));
      streamRes.data.on('error', (err) => next(err));
      streamRes.data.pipe(res);
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }
}

module.exports = new CrmDriveController();
module.exports.readDriveConfig = readDriveConfig;
module.exports.resolveDriveProvider = zohoWorkDrive.resolveDriveProvider;
module.exports.readZohoWorkDriveConfig = zohoWorkDrive.readZohoWorkDriveConfig;
module.exports.classifyMimeType = classifyMimeType;
module.exports.computeStoragePayload = computeStoragePayload;
module.exports.invalidateDriveDataCaches = invalidateDriveDataCaches;
module.exports.resetDriveClientCache = resetDriveClientCache;
