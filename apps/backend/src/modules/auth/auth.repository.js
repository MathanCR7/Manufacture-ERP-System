const prisma = require('../../database/prisma');

const AUTH_CORE_SELECT = {
  id: true,
  name: true,
  email: true,
  passwordHash: true,
  role: true,
  empId: true,
  profilePhoto: true,
  isActive: true,
  ipAddress: true,
  createdAt: true,
  updatedAt: true
};

const AUTH_USER_SELECT = {
  ...AUTH_CORE_SELECT,
  username: true,
  hasAppAccess: true,
  tokenVersion: true,
  passwordChangedAt: true
};

async function attachSecurityMetaIfMissing(user) {
  if (!user) return user;
  if (user.tokenVersion !== undefined && user.hasAppAccess !== undefined) return user;
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT token_version AS "tokenVersion", password_changed_at AS "passwordChangedAt", has_app_access AS "hasAppAccess" FROM "User" WHERE id = $1 LIMIT 1`,
      user.id
    );
    const meta = Array.isArray(rows) ? rows[0] : null;
    return {
      ...user,
      hasAppAccess: user.hasAppAccess !== undefined ? user.hasAppAccess : (meta?.hasAppAccess !== false),
      tokenVersion: user.tokenVersion !== undefined ? user.tokenVersion : Number(meta?.tokenVersion ?? 0),
      passwordChangedAt: user.passwordChangedAt !== undefined ? user.passwordChangedAt : (meta?.passwordChangedAt || null)
    };
  } catch {
    return {
      ...user,
      hasAppAccess: user.hasAppAccess !== undefined ? user.hasAppAccess : true,
      tokenVersion: user.tokenVersion !== undefined ? user.tokenVersion : 0,
      passwordChangedAt: user.passwordChangedAt !== undefined ? user.passwordChangedAt : null
    };
  }
}

function isMissingColumnError(err) {
  const msg = String(err?.message || '');
  return err?.code === 'P2022' || /does not exist/i.test(msg) || /Unknown column/i.test(msg);
}

class AuthRepository {
  async findUserByEmail(email) {
    if (!email) return null;
    try {
      const user = await prisma.user.findUnique({
        where: { email },
        select: AUTH_USER_SELECT
      });
      return attachSecurityMetaIfMissing(user);
    } catch (err) {
      if (!isMissingColumnError(err)) throw err;
      const user = await prisma.user.findUnique({
        where: { email },
        select: AUTH_CORE_SELECT
      });
      return attachSecurityMetaIfMissing(user ? { username: null, ...user } : null);
    }
  }

  async findUserByLogin(identifier) {
    const clean = typeof identifier === 'string' ? identifier.trim() : '';
    if (!clean) return null;
    try {
      const user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: clean, mode: 'insensitive' } },
            { username: { equals: clean, mode: 'insensitive' } }
          ]
        },
        select: AUTH_USER_SELECT
      });
      return attachSecurityMetaIfMissing(user);
    } catch (err) {
      if (!isMissingColumnError(err)) throw err;
      const user = await prisma.user.findFirst({
        where: { email: { equals: clean, mode: 'insensitive' } },
        select: AUTH_CORE_SELECT
      });
      return attachSecurityMetaIfMissing(user ? { username: null, ...user } : null);
    }
  }
}

module.exports = new AuthRepository();
