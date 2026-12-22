const fs = require('fs');
const path = require('path');

const BASE_UPLOADS_DIR = path.join(__dirname, '../../uploads');
const ASSET_INVOICES_UPLOADS_DIR = path.join(BASE_UPLOADS_DIR, 'asset-invoices');

try {
  if (!fs.existsSync(ASSET_INVOICES_UPLOADS_DIR)) {
    fs.mkdirSync(ASSET_INVOICES_UPLOADS_DIR, { recursive: true });
  }
} catch (err) {
  console.error('Failed to create asset invoice uploads directory:', err);
}

function getAssetInvoiceDir(invoiceId) {
  const safeId = String(invoiceId || `temp_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const dir = path.join(ASSET_INVOICES_UPLOADS_DIR, safeId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return { dir, safeId };
}

function deleteAssetInvoiceAttachmentFile(fileUrlOrPath) {
  if (!fileUrlOrPath) return false;
  try {
    const cleanUrl = String(fileUrlOrPath).split('?')[0].trim();
    if (!cleanUrl) return false;

    let targetPath = null;
    if (cleanUrl.includes('/uploads/asset-invoices/') || cleanUrl.includes('\\uploads\\asset-invoices\\')) {
      const rel = cleanUrl.includes('/uploads/asset-invoices/')
        ? cleanUrl.split('/uploads/asset-invoices/').pop()
        : cleanUrl.split('\\uploads\\asset-invoices\\').pop();
      const resolved = path.resolve(ASSET_INVOICES_UPLOADS_DIR, rel);
      const baseResolved = path.resolve(ASSET_INVOICES_UPLOADS_DIR) + path.sep;
      if (resolved.startsWith(baseResolved)) targetPath = resolved;
    } else if (cleanUrl.startsWith('/uploads/') || cleanUrl.startsWith('\\uploads\\')) {
      const resolved = path.resolve(BASE_UPLOADS_DIR, cleanUrl.replace(/^[/\\]uploads[/\\]/, ''));
      const baseResolved = path.resolve(BASE_UPLOADS_DIR) + path.sep;
      if (resolved.startsWith(baseResolved)) targetPath = resolved;
    }

    if (targetPath && fs.existsSync(targetPath)) {
      const stat = fs.statSync(targetPath);
      if (stat.isFile()) {
        fs.unlinkSync(targetPath);
        const parentDir = path.dirname(targetPath);
        if (parentDir !== ASSET_INVOICES_UPLOADS_DIR && parentDir.startsWith(ASSET_INVOICES_UPLOADS_DIR)) {
          if (fs.readdirSync(parentDir).length === 0) {
            fs.rmdirSync(parentDir);
          }
        }
        return true;
      }
    }
  } catch (err) {
    console.warn(`[AssetInvoiceStorage] Failed to delete file ${fileUrlOrPath}:`, err.message);
  }
  return false;
}

function deleteAssetInvoiceFolder(invoiceId) {
  if (!invoiceId) return false;
  try {
    const safeId = String(invoiceId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetDir = path.join(ASSET_INVOICES_UPLOADS_DIR, safeId);
    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      return true;
    }
  } catch (err) {
    console.warn(`[AssetInvoiceStorage] Failed to delete folder ${invoiceId}:`, err.message);
  }
  return false;
}

function normalizeAttachmentsList(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.filter(Boolean);
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function pruneOrphanedAssetInvoiceAttachments(oldAttachments, newAttachments) {
  const oldList = normalizeAttachmentsList(oldAttachments);
  const newList = normalizeAttachmentsList(newAttachments);
  const getUrl = (item) => (typeof item === 'string' ? item : item?.url || '');
  const newUrls = new Set(newList.map(getUrl).filter(Boolean));
  for (const item of oldList) {
    const url = getUrl(item);
    if (url && !newUrls.has(url)) {
      deleteAssetInvoiceAttachmentFile(url);
    }
  }
}

function organizeAttachmentsForAssetInvoice(invoiceId, attachments) {
  const list = normalizeAttachmentsList(attachments);
  if (list.length === 0) return [];
  const { dir: targetDir, safeId } = getAssetInvoiceDir(invoiceId);

  return list.map((att) => {
    if (!att || !att.url) return att;
    try {
      const url = String(att.url);
      if (url.includes('/uploads/asset-invoices/')) {
        const parts = url.split('/uploads/asset-invoices/')[1].split('/');
        const currentFolder = parts[0];
        const fileName = parts.slice(1).join('/');
        if (currentFolder && currentFolder !== safeId && fileName) {
          const safeFileName = path.basename(fileName);
          const safeCurrentFolder = path.basename(currentFolder);
          const currentPath = path.resolve(ASSET_INVOICES_UPLOADS_DIR, safeCurrentFolder, safeFileName);
          const newPath = path.resolve(targetDir, safeFileName);
          const baseResolved = path.resolve(ASSET_INVOICES_UPLOADS_DIR) + path.sep;
          if (currentPath.startsWith(baseResolved) && newPath.startsWith(baseResolved) && fs.existsSync(currentPath)) {
            fs.renameSync(currentPath, newPath);
            try {
              const oldDir = path.resolve(ASSET_INVOICES_UPLOADS_DIR, safeCurrentFolder);
              if (oldDir.startsWith(baseResolved) && fs.readdirSync(oldDir).length === 0) fs.rmdirSync(oldDir);
            } catch {}
            return { ...att, url: `/uploads/asset-invoices/${safeId}/${safeFileName}` };
          }
        }
      }
    } catch (err) {
      console.warn(`[AssetInvoiceStorage] Relocate warning for ${invoiceId}:`, err.message);
    }
    return att;
  });
}

module.exports = {
  ASSET_INVOICES_UPLOADS_DIR,
  getAssetInvoiceDir,
  deleteAssetInvoiceAttachmentFile,
  deleteAssetInvoiceFolder,
  normalizeAttachmentsList,
  pruneOrphanedAssetInvoiceAttachments,
  organizeAttachmentsForAssetInvoice,
};
