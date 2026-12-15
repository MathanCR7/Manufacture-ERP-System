const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const authRepository = require('./auth.repository');

class AuthService {
  async login(identifier, password, ip) {
    if (!identifier || !password) {
      throw { status: 400, name: 'BadRequest', code: 'REQUIRED_FIELDS_MISSING', message: 'Username/email and password are required.' };
    }

    const user = await authRepository.findUserByLogin(identifier);
    if (!user || !user.isActive) {
      throw { status: 401, name: 'Unauthorized', code: 'INVALID_CREDENTIALS', message: 'Invalid username/email or password.' };
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      throw { status: 401, name: 'Unauthorized', code: 'INVALID_CREDENTIALS', message: 'Invalid username/email or password.' };
    }

    const token = jwt.sign(
      {
        id: user.id,
        role: user.role,
        name: user.name,
        username: user.username || null,
        tokenVersion: Number(user.tokenVersion ?? 0)
      },
      env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    try {
      const prisma = require('../../database/prisma');
      await prisma.userSessionLog.create({
        data: {
          userId: user.id,
          loginAt: new Date(),
          ip: ip || '127.0.0.1'
        }
      });
    } catch (logErr) {
      console.warn('Notice: Failed to record user session log:', logErr.message);
    }

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username || null,
        email: user.email,
        role: user.role,
        profilePhoto: user.profilePhoto || null,
        empId: user.empId || null
      }
    };
  }
}

module.exports = new AuthService();
