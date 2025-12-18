const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { db } = require('../models/database');
const config = require('../config');
const { authenticate } = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();

/**
 * POST /api/v1/auth/register
 * Register a new user account
 */
router.post(
  '/register',
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
    body('first_name').trim().notEmpty().withMessage('First name required'),
    body('last_name').trim().notEmpty().withMessage('Last name required'),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const { email, password, first_name, last_name } = req.body;

      // Check if email already exists
      const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existingUser) {
        return res.status(409).json({
          success: false,
          error: 'Email already registered',
        });
      }

      // Hash password
      const passwordHash = await bcrypt.hash(password, 10);

      // Create user (default role is 'member')
      const result = db
        .prepare(
          `
        INSERT INTO users (email, password_hash, first_name, last_name, role)
        VALUES (?, ?, ?, ?, 'member')
      `
        )
        .run(email, passwordHash, first_name, last_name);

      const user = db
        .prepare(
          `
        SELECT id, email, first_name, last_name, role, created_at
        FROM users WHERE id = ?
      `
        )
        .get(result.lastInsertRowid);

      // Generate JWT
      const token = jwt.sign(
        { userId: user.id, email: user.email, role: user.role },
        config.jwt.secret,
        { expiresIn: config.jwt.expiresIn }
      );

      logger.info('User registered', { userId: user.id, email: user.email });

      res.status(201).json({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            first_name: user.first_name,
            last_name: user.last_name,
            role: user.role,
            created_at: user.created_at,
          },
          token,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/auth/login
 * Authenticate user and return JWT
 */
router.post(
  '/login',
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('password').notEmpty().withMessage('Password required'),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const { email, password } = req.body;

      // Find user
      const user = db
        .prepare(
          `
        SELECT id, email, password_hash, first_name, last_name, role, active
        FROM users WHERE email = ?
      `
        )
        .get(email);

      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Invalid email or password',
        });
      }

      if (!user.active) {
        return res.status(401).json({
          success: false,
          error: 'Account is deactivated',
        });
      }

      // Verify password
      const validPassword = await bcrypt.compare(password, user.password_hash);
      if (!validPassword) {
        return res.status(401).json({
          success: false,
          error: 'Invalid email or password',
        });
      }

      // Generate JWT
      const token = jwt.sign(
        { userId: user.id, email: user.email, role: user.role },
        config.jwt.secret,
        { expiresIn: config.jwt.expiresIn }
      );

      logger.info('User logged in', { userId: user.id, email: user.email });

      res.json({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            first_name: user.first_name,
            last_name: user.last_name,
            role: user.role,
          },
          token,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/auth/me
 * Get current authenticated user
 */
router.get('/me', authenticate, (req, res) => {
  const user = db
    .prepare(
      `
    SELECT id, email, first_name, last_name, role, avatar, created_at, updated_at
    FROM users WHERE id = ?
  `
    )
    .get(req.user.id);

  res.json({
    success: true,
    data: { user },
  });
});

/**
 * PUT /api/v1/auth/me
 * Update current user profile
 */
router.put(
  '/me',
  authenticate,
  [
    body('first_name').optional().trim().notEmpty().withMessage('First name cannot be empty'),
    body('last_name').optional().trim().notEmpty().withMessage('Last name cannot be empty'),
    body('avatar').optional().isURL().withMessage('Avatar must be a valid URL'),
  ],
  (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const { first_name, last_name, avatar } = req.body;
      const updates = [];
      const values = [];

      if (first_name) {
        updates.push('first_name = ?');
        values.push(first_name);
      }
      if (last_name) {
        updates.push('last_name = ?');
        values.push(last_name);
      }
      if (avatar !== undefined) {
        updates.push('avatar = ?');
        values.push(avatar);
      }

      if (updates.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No fields to update',
        });
      }

      updates.push("updated_at = datetime('now')");
      values.push(req.user.id);

      db.prepare(
        `
        UPDATE users SET ${updates.join(', ')} WHERE id = ?
      `
      ).run(...values);

      const user = db
        .prepare(
          `
        SELECT id, email, first_name, last_name, role, avatar, created_at, updated_at
        FROM users WHERE id = ?
      `
        )
        .get(req.user.id);

      res.json({
        success: true,
        data: { user },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/auth/change-password
 * Change current user's password
 */
router.post(
  '/change-password',
  authenticate,
  [
    body('current_password').notEmpty().withMessage('Current password required'),
    body('new_password')
      .isLength({ min: 6 })
      .withMessage('New password must be at least 6 characters'),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const { current_password, new_password } = req.body;

      // Get current password hash
      const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);

      // Verify current password
      const validPassword = await bcrypt.compare(current_password, user.password_hash);
      if (!validPassword) {
        return res.status(401).json({
          success: false,
          error: 'Current password is incorrect',
        });
      }

      // Hash new password
      const newPasswordHash = await bcrypt.hash(new_password, 10);

      // Update password
      db.prepare(
        `
        UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?
      `
      ).run(newPasswordHash, req.user.id);

      logger.info('User changed password', { userId: req.user.id });

      res.json({
        success: true,
        message: 'Password changed successfully',
      });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
