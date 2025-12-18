const express = require('express');
const { query, param } = require('express-validator');
const { db } = require('../models/database');
const { authenticate, requireRole } = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/users
 * List all users (for adding to projects)
 */
router.get(
  '/',
  [
    query('search').optional().trim(),
    query('role').optional().isIn(['team_lead', 'member']),
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  ],
  (req, res, next) => {
    try {
      const { search, role, page = 1, limit = 20 } = req.query;
      const offset = (page - 1) * limit;

      let whereClause = 'WHERE active = 1';
      const params = [];

      if (search) {
        whereClause += ` AND (
          first_name LIKE ? OR
          last_name LIKE ? OR
          email LIKE ?
        )`;
        const searchTerm = `%${search}%`;
        params.push(searchTerm, searchTerm, searchTerm);
      }

      if (role) {
        whereClause += ' AND role = ?';
        params.push(role);
      }

      // Get total count
      const { total } = db
        .prepare(
          `
        SELECT COUNT(*) as total FROM users ${whereClause}
      `
        )
        .get(...params);

      // Get users (exclude password hash)
      const users = db
        .prepare(
          `
        SELECT
          id,
          email,
          first_name,
          last_name,
          role,
          avatar,
          created_at
        FROM users
        ${whereClause}
        ORDER BY first_name, last_name
        LIMIT ? OFFSET ?
      `
        )
        .all(...params, limit, offset);

      res.json({
        success: true,
        data: {
          users,
          pagination: {
            page,
            limit,
            total,
            total_pages: Math.ceil(total / limit),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/users/:userId
 * Get single user details
 */
router.get('/:userId', param('userId').isInt().toInt(), (req, res, next) => {
  try {
    const { userId } = req.params;

    const user = db
      .prepare(
        `
        SELECT
          id,
          email,
          first_name,
          last_name,
          role,
          avatar,
          created_at
        FROM users
        WHERE id = ? AND active = 1
      `
      )
      .get(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found',
      });
    }

    // Get user's projects (that current user also has access to)
    const sharedProjects = db
      .prepare(
        `
        SELECT DISTINCT
          p.id,
          p.name,
          p.project_status
        FROM projects p
        JOIN project_members pm1 ON pm1.project_id = p.id AND pm1.user_id = ?
        JOIN project_members pm2 ON pm2.project_id = p.id AND pm2.user_id = ?
        ORDER BY p.name
      `
      )
      .all(userId, req.user.id);

    res.json({
      success: true,
      data: {
        user,
        shared_projects: sharedProjects,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/v1/users/:userId/role
 * Update user role (Team Lead only, admin function)
 */
router.put(
  '/:userId/role',
  param('userId').isInt().toInt(),
  requireRole('team_lead'),
  (req, res, next) => {
    try {
      const { userId } = req.params;
      const { role } = req.body;

      if (!['team_lead', 'member'].includes(role)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid role. Must be team_lead or member',
        });
      }

      // Can't change own role
      if (userId === req.user.id) {
        return res.status(400).json({
          success: false,
          error: 'Cannot change your own role',
        });
      }

      const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found',
        });
      }

      db.prepare(
        `
        UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?
      `
      ).run(role, userId);

      logger.info('User role updated', { userId, newRole: role, updatedBy: req.user.id });

      const updatedUser = db
        .prepare(
          `
        SELECT id, email, first_name, last_name, role, avatar, created_at, updated_at
        FROM users WHERE id = ?
      `
        )
        .get(userId);

      res.json({
        success: true,
        data: { user: updatedUser },
      });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
