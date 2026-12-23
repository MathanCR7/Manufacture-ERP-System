const fs = require('fs');
const path = require('path');
const { getUserId, getUserName, logCrmAudit } = require('./crm.helpers');

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DEFAULT_ROOT_FOLDER_NAME = process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'ERP Sales CRM';

let cachedRootFolderId = null;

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
  // Lazy-require googleapis so server startup & unrelated scripts stay fast
  const { google } = require('googleapis');
  const oauth2Client = new google.auth.OAuth2(
    cfg.clientId,
    cfg.clientSecret,
    'https://developers.google.com/oauthplayground'
  );
  oauth2Client.setCredentials({ refresh_token: cfg.refreshToken });
  return {
    drive: google.drive({ version: 'v3', auth: oauth2Client }),
    cfg,
  };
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

async function resolveRootFolder(drive, cfg) {
  if (cfg.explicitRootId) {
    try {
      const meta = await drive.files.get({
        fileId: cfg.explicitRootId,
        fields: 'id, name, mimeType, trashed',
      });
      if (meta.data?.id && !meta.data.trashed) {
        return { id: meta.data.id, name: meta.data.name || DEFAULT_ROOT_FOLDER_NAME };
      }
    } catch {
      // Fallback to auto-find / auto-create root folder
    }
  }

  if (cachedRootFolderId) {
    try {
      const meta = await drive.files.get({
        fileId: cachedRootFolderId,
        fields: 'id, name, trashed',
      });
      if (meta.data?.id && !meta.data.trashed) {
        return { id: meta.data.id, name: meta.data.name || DEFAULT_ROOT_FOLDER_NAME };
      }
    } catch {
      cachedRootFolderId = null;
    }
  }

  const found = await drive.files.list({
    q: `name = '${escapeDriveQuery(DEFAULT_ROOT_FOLDER_NAME)}' and mimeType = '${FOLDER_MIME}' and 'root' in parents and trashed = false`,
    fields: 'files(id, name)',
    pageSize: 1,
    spaces: 'drive',
  });
  if (found.data?.files?.length) {
    cachedRootFolderId = found.data.files[0].id;
    return { id: found.data.files[0].id, name: found.data.files[0].name };
  }

  const created = await drive.files.create({
    requestBody: {
      name: DEFAULT_ROOT_FOLDER_NAME,
      mimeType: FOLDER_MIME,
      description: 'System root folder for Manufacturing ERP — Sales CRM Documents (Google Drive Sync)',
    },
    fields: 'id, name',
  });
  cachedRootFolderId = created.data.id;
  return { id: created.data.id, name: created.data.name };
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

function handleDriveError(res, err, next) {
  if (err?.code === 'DRIVE_NOT_CONFIGURED') {
    return res.status(503).json({
      configured: false,
      code: err.code,
      missingKeys: err.missingKeys || [],
      message: err.message,
    });
  }
  const googleStatus = err?.code || err?.response?.status;
  const googleMsg = err?.response?.data?.error_description || err?.response?.data?.error?.message || err?.message || 'Google Drive error';
  if (googleStatus === 400 && String(googleMsg).includes('invalid_grant')) {
    return res.status(401).json({
      code: 'DRIVE_INVALID_GRANT',
      message: 'Google Drive refresh token expired or invalid (invalid_grant). Regenerate REFRESH_TOKEN in OAuth Playground after publishing the app.',
    });
  }
  if (googleStatus === 401 || googleStatus === 403 || googleStatus === 404) {
    return res.status(Number(googleStatus)).json({ message: googleMsg });
  }
  return next(err);
}

class CrmDriveController {
  // GET /api/crm/drive/status
  async getStatus(req, res) {
    const cfg = readDriveConfig();
    if (!cfg.configured) {
      return res.json({
        configured: false,
        missingKeys: cfg.missingKeys,
        rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
        storage: null,
      });
    }
    try {
      const { drive } = getDriveClient();
      const [aboutRes, root] = await Promise.all([
        drive.about.get({ fields: 'storageQuota,user' }),
        resolveRootFolder(drive, cfg),
      ]);
      return res.json({
        configured: true,
        missingKeys: [],
        rootFolderId: root.id,
        rootFolderName: root.name,
        storage: computeStoragePayload(aboutRes.data),
      });
    } catch (err) {
      const googleMsg = err?.response?.data?.error_description || err?.response?.data?.error?.message || err?.message;
      return res.json({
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
      const { drive } = getDriveClient();
      const aboutRes = await drive.about.get({ fields: 'storageQuota,user' });
      res.json(computeStoragePayload(aboutRes.data));
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // GET /api/crm/drive/folders — flat list of folders inside root for sidebar tree
  async listFolders(req, res, next) {
    try {
      const { drive, cfg } = getDriveClient();
      const root = await resolveRootFolder(drive, cfg);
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

      res.json({
        rootFolderId: root.id,
        rootFolderName: root.name,
        tree: buildTree(root.id, 0),
        flat: all,
      });
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // GET /api/crm/drive/items?folderId=&search=&type=&sort=
  async listItems(req, res, next) {
    try {
      const { drive, cfg } = getDriveClient();
      const root = await resolveRootFolder(drive, cfg);
      const targetFolderId = String(req.query.folderId || root.id).trim() || root.id;
      const search = String(req.query.search || '').trim();
      const typeFilter = String(req.query.type || 'all').toLowerCase();
      const sort = String(req.query.sort || 'modified_desc');

      const qParts = ['trashed = false'];
      if (search) {
        qParts.push(`name contains '${escapeDriveQuery(search)}'`);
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
          orderBy: orderMap[sort] || 'folder,modifiedTime desc',
          spaces: 'drive',
        }),
        buildBreadcrumbs(drive, targetFolderId, root),
      ]);

      let items = (listRes.data.files || []).map(normalizeDriveItem);
      if (typeFilter && typeFilter !== 'all') {
        if (typeFilter === 'documents') {
          items = items.filter((it) => ['pdf', 'doc', 'sheet', 'slide'].includes(it.category));
        } else {
          items = items.filter((it) => it.category === typeFilter);
        }
      }

      const folders = items.filter((it) => it.isFolder);
      const files = items.filter((it) => !it.isFolder);

      res.json({
        rootFolderId: root.id,
        rootFolderName: root.name,
        folder: normalizeDriveItem(folderMetaRes.data),
        breadcrumbs,
        folders,
        files,
        items,
      });
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // POST /api/crm/drive/folders
  async createFolder(req, res, next) {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) return res.status(400).json({ message: 'Folder name is required.' });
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

      await logCrmAudit(
        req,
        'DriveFile',
        results[0]?.id || null,
        'UPLOAD',
        `Uploaded ${results.length} file(s) to Google Drive: ${results.map((r) => r.name).join(', ')}`
      ).catch(() => {});

      const aboutRes = await drive.about.get({ fields: 'storageQuota,user' }).catch(() => null);
      res.status(201).json({
        uploaded: results,
        storage: aboutRes ? computeStoragePayload(aboutRes.data) : null,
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
        const n = String(req.body.name).trim();
        if (!n) return res.status(400).json({ message: 'Name cannot be empty.' });
        body.name = n;
      }
      if (req.body?.description !== undefined) {
        body.description = String(req.body.description || '');
      }
      if (!Object.keys(body).length) {
        return res.status(400).json({ message: 'Nothing to update.' });
      }
      const { drive } = getDriveClient();
      const updated = await drive.files.update({
        fileId: id,
        requestBody: body,
        fields: 'id, name, mimeType, size, parents, description, createdTime, modifiedTime, webViewLink, webContentLink, thumbnailLink, shared, owners(displayName,emailAddress,photoLink), lastModifyingUser(displayName)',
      });
      res.json(normalizeDriveItem(updated.data));
    } catch (err) {
      handleDriveError(res, err, next);
    }
  }

  // DELETE /api/crm/drive/items/:id — safe move to Google Drive Trash
  async deleteItem(req, res, next) {
    try {
      const { id } = req.params;
      const { drive } = getDriveClient();
      await drive.files.update({
        fileId: id,
        requestBody: { trashed: true },
        fields: 'id, trashed',
      });
      await logCrmAudit(req, 'DriveItem', id, 'DELETE', 'Moved Google Drive item to trash').catch(() => {});
      const aboutRes = await drive.about.get({ fields: 'storageQuota,user' }).catch(() => null);
      res.json({
        success: true,
        id,
        storage: aboutRes ? computeStoragePayload(aboutRes.data) : null,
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
module.exports.classifyMimeType = classifyMimeType;
module.exports.computeStoragePayload = computeStoragePayload;
