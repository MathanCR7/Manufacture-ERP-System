const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const axios = require('axios');

const wd = require('./crm.zoho-workdrive');

function readStreamToBuffer(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

(async () => {
  // 1. Provider selection rules
  assert.equal(wd.resolveDriveProvider({}), 'google');
  assert.equal(wd.resolveDriveProvider({ CLIENT_ID: 'g', CLIENT_SECRET: 's', REFRESH_TOKEN: 'r' }), 'google');
  assert.equal(wd.resolveDriveProvider({
    CLIENT_ID: 'g', CLIENT_SECRET: 's', REFRESH_TOKEN: 'r',
    ZOHO_DRIVE_CLIENT_ID: 'z', ZOHO_DRIVE_CLIENT_SECRET: 'zs', ZOHO_DRIVE_REFRESH_TOKEN: 'zr', ZOHO_DRIVE_ROOT_FOLDER_ID: 'f1',
  }), 'google');
  assert.equal(wd.resolveDriveProvider({
    CRM_DRIVE_PROVIDER: 'zoho',
    CLIENT_ID: 'g', CLIENT_SECRET: 's', REFRESH_TOKEN: 'r',
  }), 'zoho');
  assert.equal(wd.resolveDriveProvider({
    CRM_DRIVE_PROVIDER: 'google',
    ZOHO_DRIVE_CLIENT_ID: 'z', ZOHO_DRIVE_CLIENT_SECRET: 'zs', ZOHO_DRIVE_REFRESH_TOKEN: 'zr', ZOHO_DRIVE_ROOT_FOLDER_ID: 'f1',
  }), 'google');
  assert.equal(wd.resolveDriveProvider({
    ZOHO_DRIVE_CLIENT_ID: 'z', ZOHO_DRIVE_CLIENT_SECRET: 'zs',
  }), 'zoho');

  // 2. DC host mapping
  assert.equal(wd.getZohoDcHosts('in').api, 'https://www.zohoapis.in/workdrive/api/v1');
  assert.equal(wd.getZohoDcHosts('in').accounts, 'https://accounts.zoho.in');
  assert.equal(wd.getZohoDcHosts('com').download, 'https://download.zoho.com');
  assert.equal(wd.getZohoDcHosts('eu').web, 'https://workdrive.zoho.eu');
  assert.equal(wd.getZohoDcHosts('ca').accounts, 'https://accounts.zohocloud.ca');
  assert.equal(wd.getZohoDcHosts('unknown').region, 'in');

  // 3. Config missingKeys validation
  const emptyCfg = wd.readZohoWorkDriveConfig({});
  assert.equal(emptyCfg.configured, false);
  assert.deepEqual(emptyCfg.missingKeys, [
    'ZOHO_DRIVE_CLIENT_ID',
    'ZOHO_DRIVE_CLIENT_SECRET',
    'ZOHO_DRIVE_REFRESH_TOKEN',
    'ZOHO_DRIVE_ROOT_FOLDER_ID',
  ]);

  const zCfg = wd.readZohoWorkDriveConfig({
    ZOHO_DRIVE_REGION: 'in',
    ZOHO_DRIVE_CLIENT_ID: 'z-cid',
    ZOHO_DRIVE_CLIENT_SECRET: 'z-sec',
    ZOHO_DRIVE_REFRESH_TOKEN: 'z-rt',
    ZOHO_DRIVE_ROOT_FOLDER_ID: 'root-123',
    ZOHO_DRIVE_TEAM_ID: 'team-999',
  });
  assert.equal(zCfg.configured, true);
  assert.equal(zCfg.region, 'in');

  // 4. Normalization & MIME inference
  const normFolder = wd.normalizeWorkDriveItem({
    id: 'fld-1',
    attributes: {
      name: 'Contracts',
      is_folder: true,
      parent_id: 'root-123',
      permalink: 'https://workdrive.zoho.in/folder/fld-1',
      created_time_in_millisecond: 1700000000000,
      modified_time_in_millisecond: 1700000500000,
    },
  });
  assert.equal(normFolder.isFolder, true);
  assert.equal(normFolder.category, 'folder');
  assert.equal(normFolder.mimeType, wd.FOLDER_MIME);
  assert.deepEqual(normFolder.parents, ['root-123']);

  const normPdf = wd.normalizeWorkDriveItem({
    id: 'file-1',
    attributes: {
      name: 'PriceList.pdf',
      is_folder: false,
      extension: 'pdf',
      parent_id: 'root-123',
      storage_info: { size_in_bytes: 4096 },
      permalink: 'https://workdrive.zoho.in/file/file-1',
      download_url: 'https://download.zoho.in/v1/workdrive/download/file-1',
    },
  });
  assert.equal(normPdf.isFolder, false);
  assert.equal(normPdf.category, 'pdf');
  assert.equal(normPdf.mimeType, 'application/pdf');
  assert.equal(normPdf.sizeBytes, 4096);
  assert.equal(normPdf.thumbnailLink, null);

  // 5. Streaming multipart upload payload fidelity
  const tmpFile = path.join(os.tmpdir(), `wd-test-${Date.now()}.bin`);
  const rawBytes = Buffer.from('Vitta Industries PDF Test Payload 123!');
  fs.writeFileSync(tmpFile, rawBytes);
  try {
    const mp = wd.buildMultipartFileStream({
      filePath: tmpFile,
      fileName: 'sample.pdf',
      mimeType: 'application/pdf',
      parentId: 'root-123',
    });
    const fullBuf = await readStreamToBuffer(mp.stream);
    assert.equal(fullBuf.length, mp.contentLength);
    assert.ok(mp.contentType.startsWith('multipart/form-data; boundary='));
    assert.ok(fullBuf.toString('utf8').includes('name="parent_id"\r\n\r\nroot-123'));
    assert.ok(fullBuf.toString('utf8').includes('filename="sample.pdf"'));
    assert.ok(fullBuf.includes(rawBytes));
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }

  // 6. Mocked full API round-trip (OAuth token cache + root + folders + items + create + update + trash + download + storage)
  wd.resetZohoClientCache();
  const origPost = axios.post;
  const origAdapter = axios.defaults.adapter;
  const calls = [];
  let tokenFetches = 0;

  axios.post = async (url, body) => {
    assert.equal(url, 'https://accounts.zoho.in/oauth/v2/token');
    assert.ok(String(body).includes('grant_type=refresh_token'));
    tokenFetches += 1;
    return { data: { access_token: 'tok-abc', expires_in: 3600 } };
  };
  axios.defaults.adapter = async (config) => {
    const parsedData = typeof config.data === 'string'
      ? (() => { try { return JSON.parse(config.data); } catch { return config.data; } })()
      : config.data;
    calls.push({ method: (config.method || 'GET').toUpperCase(), url: config.url, params: config.params, data: parsedData });
    const u = config.url;
    if (u.endsWith('/teams/team-999')) {
      return {
        status: 200,
        headers: {},
        data: { data: { id: 'team-999', attributes: { team_name: 'Vitta', storage_info: { storage_used_in_bytes: 500, total_storage_in_bytes: 1000 } } } },
      };
    }
    if (u.endsWith('/files/root-123/files')) {
      return {
        status: 200,
        headers: {},
        data: {
          data: [
            { id: 'fld-sub', attributes: { name: 'Brochures', is_folder: true, parent_id: 'root-123', modified_time_in_millisecond: 1700000001000 } },
            { id: 'file-a', attributes: { name: 'Deck.pdf', is_folder: false, extension: 'pdf', parent_id: 'root-123', storage_info: { size_in_bytes: 200 }, modified_time_in_millisecond: 1700000002000 } },
            { id: 'file-b', attributes: { name: 'Promo.mp4', is_folder: false, extension: 'mp4', parent_id: 'root-123', storage_info: { size_in_bytes: 800 }, modified_time_in_millisecond: 1700000003000 } },
          ],
        },
      };
    }
    if (u.endsWith('/files/fld-sub/files')) {
      return { status: 200, headers: {}, data: { data: [] } };
    }
    if (u.endsWith('/files/root-123') && config.method === 'get') {
      return { status: 200, headers: {}, data: { data: { id: 'root-123', attributes: { name: 'ERP Sales CRM', is_folder: true, permalink: 'https://workdrive.zoho.in/folder/root-123' } } } };
    }
    if (u.endsWith('/files') && config.method === 'post') {
      return { status: 201, headers: {}, data: { data: { id: 'fld-new', attributes: { name: parsedData.data.attributes.name, is_folder: true, parent_id: 'root-123' } } } };
    }
    if (u.endsWith('/upload') && config.method === 'post') {
      const uploadedBuf = await readStreamToBuffer(config.data);
      assert.ok(uploadedBuf.toString('utf8').includes('Uploaded Zoho File Body'));
      return { status: 201, headers: {}, data: { data: [{ attributes: { resource_id: 'file-a', FileName: 'upload.txt' } }] } };
    }
    if (u.endsWith('/files/file-a') && config.method === 'patch') {
      return { status: 200, headers: {}, data: { data: { id: 'file-a', attributes: { name: parsedData.data.attributes.name || 'Deck.pdf', is_folder: false, parent_id: 'root-123' } } } };
    }
    if (u.endsWith('/users/me')) {
      return {
        status: 200,
        headers: {},
        data: { data: { id: 'u-1', attributes: { display_name: 'Vitta User', email_id: 'contact@vittaindustries.com', storage_info: { storage_used_in_bytes: 500 } } } },
      };
    }
    if (u.endsWith('/files/file-a') && config.method === 'get') {
      return { status: 200, headers: {}, data: { data: { id: 'file-a', attributes: { name: 'Deck.pdf', is_folder: false, extension: 'pdf', download_url: 'https://download.zoho.in/v1/workdrive/download/file-a', storage_info: { size_in_bytes: 5 } } } } };
    }
    if (u === 'https://www.zohoapis.in/workdrive/api/v1/download/file-a') {
      return { status: 200, headers: { 'content-type': 'application/pdf', 'content-length': '5' }, data: Readable.from([Buffer.from('HELLO')]) };
    }
    throw new Error(`Unexpected mocked URL: ${config.method} ${u}`);
  };

  try {
    const root = await wd.resolveRootFolder(zCfg);
    assert.equal(root.id, 'root-123');
    assert.equal(root.name, 'ERP Sales CRM');

    const storage = await wd.fetchStorageCached(zCfg, root);
    assert.equal(storage.usage, 500);
    assert.equal(storage.limit, 1000);
    assert.equal(storage.percentUsed, 50);
    assert.equal(storage.level, 'green');
    assert.equal(storage.userName, 'Vitta');

    const folders = await wd.fetchFoldersCached(zCfg, root);
    assert.equal(folders.tree.length, 1);
    assert.equal(folders.tree[0].name, 'Brochures');

    const pdfItems = await wd.fetchItemsPayload(zCfg, root, { folderId: root.id, typeFilter: 'pdf', sort: 'modified_desc' });
    assert.equal(pdfItems.items.length, 1);
    assert.equal(pdfItems.items[0].name, 'Deck.pdf');

    const createdFolder = await wd.createFolder(zCfg, { name: 'Invoices', parentId: root.id });
    assert.equal(createdFolder.id, 'fld-new');
    assert.equal(createdFolder.name, 'Invoices');

    const tmpUpload = path.join(os.tmpdir(), `wd-up-${Date.now()}.txt`);
    fs.writeFileSync(tmpUpload, 'Uploaded Zoho File Body');
    try {
      const uploaded = await wd.uploadFiles(zCfg, {
        parentId: root.id,
        files: [{ path: tmpUpload, originalname: 'upload.txt', mimetype: 'text/plain', size: 23 }],
      });
      assert.equal(uploaded.length, 1);
      assert.equal(uploaded[0].id, 'file-a');
    } finally {
      if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload);
    }

    const renamed = await wd.updateItem(zCfg, 'file-a', { name: 'Deck_v2.pdf' });
    assert.equal(renamed.name, 'Deck_v2.pdf');

    await wd.deleteItem(zCfg, 'file-a');
    const trashCall = calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/files/file-a') && c.data?.data?.attributes?.status === '51');
    assert.ok(trashCall, 'Expected status=51 trash PATCH call');

    const dl = await wd.downloadItemStream(zCfg, 'file-a');
    assert.equal(dl.fileName, 'Deck.pdf');
    assert.equal(dl.mimeType, 'application/pdf');
    const dlBuf = await readStreamToBuffer(dl.stream);
    assert.equal(dlBuf.toString('utf8'), 'HELLO');

    assert.equal(tokenFetches, 1, 'Expected OAuth token to be cached across requests');
  } finally {
    axios.post = origPost;
    axios.defaults.adapter = origAdapter;
    wd.resetZohoClientCache();
  }

  console.log('ZOHO_WORKDRIVE_TESTS_PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
