const prisma = require('../../database/prisma');
const { ensureUserLayoutsSchema } = require('../../database/migrations/ensure_user_layouts_schema');
const {
  MAX_SAVED_LAYOUTS,
  MAX_LAYOUT_NAME_LENGTH,
  validateLayoutPayload,
  normalizeLayoutName
} = require('./layouts.validation');

// Non-blocking startup ensure
ensureUserLayoutsSchema().catch((err) => {
  console.warn('[UserLayouts] Lazy schema init warning:', err.message);
});

function formatLayoutRow(row) {
  return {
    id: row.id,
    name: row.name,
    layout: row.layout,
    isActive: Boolean(row.isActive),
    isDefault: Boolean(row.isDefault),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function getAuthenticatedUserId(req) {
  const uid = req.user?.id || req.user?.userId || null;
  return uid ? String(uid) : null;
}

function isUniqueConstraintError(err) {
  const code = err?.code || err?.meta?.code || '';
  const msg = String(err?.message || '').toLowerCase();
  return code === 'P2002' || code === '23505' || msg.includes('unique constraint') || msg.includes('duplicate key');
}

/**
 * Serializes layout mutations per user inside a PostgreSQL transaction using an advisory lock
 * so simultaneous POST /api/layouts requests can NEVER exceed the 3-layout limit.
 */
async function withUserLayoutLock(userId, fn) {
  return prisma.$transaction(async (tx) => {
    if (typeof tx.$executeRawUnsafe === 'function') {
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(hashtext('user_layouts:' || $1))`,
        userId
      ).catch(() => {});
    }
    return fn(tx);
  });
}

async function listLayouts(req, res, next) {
  try {
    await ensureUserLayoutsSchema();
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const rows = await prisma.userLayout.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    });

    const formatted = rows.map(formatLayoutRow);
    const active = formatted.find((l) => l.isActive) || null;
    const defaultRow = formatted.find((l) => l.isDefault) || null;

    return res.json({
      layouts: formatted,
      activeLayoutId: active ? active.id : null,
      defaultLayoutId: defaultRow ? defaultRow.id : null,
      count: formatted.length,
      maxLayouts: MAX_SAVED_LAYOUTS,
      maxNameLength: MAX_LAYOUT_NAME_LENGTH
    });
  } catch (err) {
    return next(err);
  }
}

async function createLayout(req, res, next) {
  try {
    await ensureUserLayoutsSchema();
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const { name: rawName, layout: rawLayout, setActive = true, setDefault = false } = req.body || {};
    const shouldSetActive = setActive !== false;
    const shouldSetDefault = setDefault === true;

    const layoutCheck = validateLayoutPayload(rawLayout);
    if (!layoutCheck.ok) {
      return res.status(400).json({ error: layoutCheck.error, code: 'INVALID_LAYOUT' });
    }

    const result = await withUserLayoutLock(userId, async (tx) => {
      const existing = await tx.userLayout.findMany({
        where: { userId },
        select: { id: true, name: true }
      });

      if (existing.length >= MAX_SAVED_LAYOUTS) {
        return {
          status: 409,
          body: {
            error: `Maximum of ${MAX_SAVED_LAYOUTS} saved layouts reached. Delete one before saving a new layout.`,
            code: 'LIMIT_REACHED'
          }
        };
      }

      const nameCheck = normalizeLayoutName(
        rawName,
        existing.map((r) => r.name),
        { allowAuto: true }
      );
      if (!nameCheck.ok) {
        return {
          status: 400,
          body: { error: nameCheck.error, code: 'INVALID_NAME' }
        };
      }

      const duplicate = existing.find(
        (r) => String(r.name || '').trim().toLowerCase() === nameCheck.value.toLowerCase()
      );
      if (duplicate) {
        return {
          status: 409,
          body: {
            error: `A layout named "${nameCheck.value}" already exists.`,
            code: 'DUPLICATE_NAME'
          }
        };
      }

      if (shouldSetActive) {
        await tx.userLayout.updateMany({
          where: { userId, isActive: true },
          data: { isActive: false }
        });
      }

      if (shouldSetDefault) {
        await tx.userLayout.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false }
        });
      }

      const created = await tx.userLayout.create({
        data: {
          userId,
          name: nameCheck.value,
          layout: layoutCheck.value,
          isActive: shouldSetActive,
          isDefault: shouldSetDefault
        }
      });

      return {
        status: 201,
        body: {
          layout: formatLayoutRow(created),
          count: existing.length + 1,
          maxLayouts: MAX_SAVED_LAYOUTS
        }
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return res.status(409).json({
        error: 'A layout with that name already exists.',
        code: 'DUPLICATE_NAME'
      });
    }
    return next(err);
  }
}

async function updateLayout(req, res, next) {
  try {
    await ensureUserLayoutsSchema();
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const { id } = req.params;
    const { name: rawName, layout: rawLayout, setActive, setDefault } = req.body || {};

    let validatedLayout;
    if (rawLayout !== undefined) {
      const layoutCheck = validateLayoutPayload(rawLayout);
      if (!layoutCheck.ok) {
        return res.status(400).json({ error: layoutCheck.error, code: 'INVALID_LAYOUT' });
      }
      validatedLayout = layoutCheck.value;
    }

    const result = await withUserLayoutLock(userId, async (tx) => {
      const allMine = await tx.userLayout.findMany({
        where: { userId },
        select: { id: true, name: true, isActive: true, isDefault: true }
      });
      const target = allMine.find((r) => r.id === id);
      if (!target) {
        return {
          status: 404,
          body: { error: 'Layout not found.', code: 'NOT_FOUND' }
        };
      }

      const updateData = {};
      if (rawName !== undefined) {
        const otherNames = allMine.filter((r) => r.id !== id).map((r) => r.name);
        const nameCheck = normalizeLayoutName(rawName, otherNames, { allowAuto: false });
        if (!nameCheck.ok) {
          return {
            status: 400,
            body: { error: nameCheck.error, code: 'INVALID_NAME' }
          };
        }
        const duplicate = allMine.find(
          (r) => r.id !== id && String(r.name || '').trim().toLowerCase() === nameCheck.value.toLowerCase()
        );
        if (duplicate) {
          return {
            status: 409,
            body: {
              error: `A layout named "${nameCheck.value}" already exists.`,
              code: 'DUPLICATE_NAME'
            }
          };
        }
        updateData.name = nameCheck.value;
      }

      if (validatedLayout !== undefined) {
        updateData.layout = validatedLayout;
      }

      if (setActive === true) {
        await tx.userLayout.updateMany({
          where: { userId, isActive: true, id: { not: id } },
          data: { isActive: false }
        });
        updateData.isActive = true;
      } else if (setActive === false) {
        updateData.isActive = false;
      }

      if (setDefault === true) {
        await tx.userLayout.updateMany({
          where: { userId, isDefault: true, id: { not: id } },
          data: { isDefault: false }
        });
        updateData.isDefault = true;
      } else if (setDefault === false) {
        updateData.isDefault = false;
      }

      const updated = await tx.userLayout.update({
        where: { id },
        data: updateData
      });

      return {
        status: 200,
        body: { layout: formatLayoutRow(updated) }
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return res.status(409).json({
        error: 'A layout with that name already exists.',
        code: 'DUPLICATE_NAME'
      });
    }
    return next(err);
  }
}

async function deleteLayout(req, res, next) {
  try {
    await ensureUserLayoutsSchema();
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const { id } = req.params;

    const result = await withUserLayoutLock(userId, async (tx) => {
      const target = await tx.userLayout.findFirst({
        where: { id, userId },
        select: { id: true, name: true, isActive: true, isDefault: true }
      });
      if (!target) {
        return {
          status: 404,
          body: { error: 'Layout not found.', code: 'NOT_FOUND' }
        };
      }

      await tx.userLayout.delete({ where: { id } });

      const remaining = await tx.userLayout.count({ where: { userId } });
      return {
        status: 200,
        body: {
          deletedId: id,
          deletedName: target.name,
          wasActive: Boolean(target.isActive),
          wasDefault: Boolean(target.isDefault),
          activeLayoutId: target.isActive ? null : undefined,
          defaultLayoutId: target.isDefault ? null : undefined,
          count: remaining,
          maxLayouts: MAX_SAVED_LAYOUTS
        }
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
}

async function setActiveLayout(req, res, next) {
  try {
    await ensureUserLayoutsSchema();
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const { layoutId = null } = req.body || {};

    const result = await withUserLayoutLock(userId, async (tx) => {
      if (layoutId === null || layoutId === '') {
        await tx.userLayout.updateMany({
          where: { userId, isActive: true },
          data: { isActive: false }
        });
        return {
          status: 200,
          body: { activeLayoutId: null }
        };
      }

      if (typeof layoutId !== 'string') {
        return {
          status: 400,
          body: { error: 'layoutId must be a string or null.', code: 'INVALID_LAYOUT_ID' }
        };
      }

      const target = await tx.userLayout.findFirst({
        where: { id: layoutId, userId },
        select: { id: true, name: true }
      });
      if (!target) {
        return {
          status: 404,
          body: { error: 'Layout not found.', code: 'NOT_FOUND' }
        };
      }

      await tx.userLayout.updateMany({
        where: { userId, isActive: true, id: { not: layoutId } },
        data: { isActive: false }
      });

      const updated = await tx.userLayout.update({
        where: { id: layoutId },
        data: { isActive: true }
      });

      return {
        status: 200,
        body: {
          activeLayoutId: updated.id,
          layout: formatLayoutRow(updated)
        }
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
}

async function setDefaultLayout(req, res, next) {
  try {
    await ensureUserLayoutsSchema();
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const { layoutId = null } = req.body || {};

    const result = await withUserLayoutLock(userId, async (tx) => {
      if (layoutId === null || layoutId === '') {
        await tx.userLayout.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false }
        });
        return {
          status: 200,
          body: { defaultLayoutId: null }
        };
      }

      if (typeof layoutId !== 'string') {
        return {
          status: 400,
          body: { error: 'layoutId must be a string or null.', code: 'INVALID_LAYOUT_ID' }
        };
      }

      const target = await tx.userLayout.findFirst({
        where: { id: layoutId, userId },
        select: { id: true, name: true }
      });
      if (!target) {
        return {
          status: 404,
          body: { error: 'Layout not found.', code: 'NOT_FOUND' }
        };
      }

      await tx.userLayout.updateMany({
        where: { userId, isDefault: true, id: { not: layoutId } },
        data: { isDefault: false }
      });

      const updated = await tx.userLayout.update({
        where: { id: layoutId },
        data: { isDefault: true }
      });

      return {
        status: 200,
        body: {
          defaultLayoutId: updated.id,
          layout: formatLayoutRow(updated)
        }
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listLayouts,
  createLayout,
  updateLayout,
  deleteLayout,
  setActiveLayout,
  setDefaultLayout
};
