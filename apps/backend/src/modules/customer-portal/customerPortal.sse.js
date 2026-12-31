const portalClients = new Map();

/**
 * Registers an authenticated Customer Portal SSE response stream under its portalAccountId.
 * Strictly isolated per customer portal account — never shared across customers or ERP users.
 */
function addPortalClient(portalAccountId, res) {
  if (!portalAccountId || !res) return;
  const key = String(portalAccountId);
  if (!portalClients.has(key)) {
    portalClients.set(key, new Set());
  }
  const set = portalClients.get(key);
  set.add(res);

  const cleanup = () => {
    const active = portalClients.get(key);
    if (!active) return;
    active.delete(res);
    if (active.size === 0) {
      portalClients.delete(key);
    }
  };

  res.on('close', cleanup);
  res.on('error', cleanup);
}

/**
 * Pushes a named SSE event instantaneously to every open tab/device for a single portalAccountId.
 */
function emitToPortalAccount(portalAccountId, eventType, data) {
  if (!portalAccountId) return 0;
  const active = portalClients.get(String(portalAccountId));
  if (!active || active.size === 0) return 0;

  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  let delivered = 0;

  for (const res of [...active]) {
    if (res.writableEnded || res.destroyed) {
      active.delete(res);
      continue;
    }
    try {
      res.write(payload);
      if (typeof res.flush === 'function') {
        res.flush();
      }
      delivered += 1;
    } catch {
      active.delete(res);
    }
  }

  if (active.size === 0) {
    portalClients.delete(String(portalAccountId));
  }
  return delivered;
}

function getConnectedCount(portalAccountId) {
  if (portalAccountId !== undefined) {
    return portalClients.get(String(portalAccountId))?.size || 0;
  }
  let total = 0;
  for (const set of portalClients.values()) total += set.size;
  return total;
}

// Keep proxies/browsers from closing idle SSE streams
const heartbeat = setInterval(() => {
  for (const [key, active] of portalClients.entries()) {
    for (const res of [...active]) {
      if (res.writableEnded || res.destroyed) {
        active.delete(res);
        continue;
      }
      try {
        res.write(': keep-alive\n\n');
        if (typeof res.flush === 'function') {
          res.flush();
        }
      } catch {
        active.delete(res);
      }
    }
    if (active.size === 0) {
      portalClients.delete(key);
    }
  }
}, 25000);

if (typeof heartbeat.unref === 'function') {
  heartbeat.unref();
}

module.exports = {
  addPortalClient,
  emitToPortalAccount,
  getConnectedCount
};
