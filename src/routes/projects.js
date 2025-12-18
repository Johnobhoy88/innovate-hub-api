const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { db } = require('../models/database');
const {
  authenticate,
  requireRole,
  requireProjectAccess,
  requireProjectOwner,
} = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/projects
 * List all projects the user has access to
 */
router.get(
  '/',
  [
    query('status').optional().isIn(['active', 'archived', 'completed']),
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  ],
  (req, res, next) => {
    try {
      const { status, page = 1, limit = 20 } = req.query;
      const offset = (page - 1) * limit;

      let whereClause = 'WHERE pm.user_id = ?';
      const params = [req.user.id];

      if (status) {
        whereClause += ' AND p.project_status = ?';
        params.push(status);
      }

      // Get total count
      const countQuery = db.prepare(`
        SELECT COUNT(*) as total
        FROM projects p
        JOIN project_members pm ON pm.project_id = p.id
        ${whereClause}
      `);
      const { total } = countQuery.get(...params);

      // Get projects with member count and creator info
      const projects = db
        .prepare(
          `
        SELECT
          p.id,
          p.name,
          p.description,
          p.project_status,
          p.created_at,
          p.updated_at,
          pm.project_role as user_project_role,
          u.first_name || ' ' || u.last_name as created_by_name,
          (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) as member_count,
          (SELECT COUNT(*) FROM messages WHERE project_id = p.id) as message_count,
          (SELECT COUNT(*) FROM files WHERE project_id = p.id) as file_count
        FROM projects p
        JOIN project_members pm ON pm.project_id = p.id
        JOIN users u ON u.id = p.created_by
        ${whereClause}
        ORDER BY p.updated_at DESC
        LIMIT ? OFFSET ?
      `
        )
        .all(...params, limit, offset);

      res.json({
        success: true,
        data: {
          projects,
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
 * POST /api/v1/projects
 * Create a new project (Team Lead only)
 */
router.post(
  '/',
  requireRole('team_lead'),
  [
    body('name').trim().notEmpty().withMessage('Project name required'),
    body('description').optional().trim(),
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

      const { name, description } = req.body;

      // Create project
      const result = db
        .prepare(
          `
        INSERT INTO projects (name, description, created_by)
        VALUES (?, ?, ?)
      `
        )
        .run(name, description || null, req.user.id);

      // Add creator as project owner
      db.prepare(
        `
        INSERT INTO project_members (project_id, user_id, project_role)
        VALUES (?, ?, 'owner')
      `
      ).run(result.lastInsertRowid, req.user.id);

      const project = db
        .prepare(
          `
        SELECT
          p.*,
          u.first_name || ' ' || u.last_name as created_by_name
        FROM projects p
        JOIN users u ON u.id = p.created_by
        WHERE p.id = ?
      `
        )
        .get(result.lastInsertRowid);

      logger.info('Project created', { projectId: project.id, userId: req.user.id });

      res.status(201).json({
        success: true,
        data: { project },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/projects/:projectId
 * Get single project details
 */
router.get(
  '/:projectId',
  param('projectId').isInt().toInt(),
  requireProjectAccess,
  (req, res, next) => {
    try {
      const { projectId } = req.params;

      const project = db
        .prepare(
          `
        SELECT
          p.*,
          u.first_name || ' ' || u.last_name as created_by_name
        FROM projects p
        JOIN users u ON u.id = p.created_by
        WHERE p.id = ?
      `
        )
        .get(projectId);

      // Get project members
      const members = db
        .prepare(
          `
        SELECT
          u.id,
          u.email,
          u.first_name,
          u.last_name,
          u.avatar,
          u.role as global_role,
          pm.project_role,
          pm.joined_at
        FROM project_members pm
        JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = ?
        ORDER BY pm.project_role DESC, pm.joined_at ASC
      `
        )
        .all(projectId);

      res.json({
        success: true,
        data: {
          project,
          members,
          user_project_role: req.projectRole,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * PUT /api/v1/projects/:projectId
 * Update project (owner only)
 */
router.put(
  '/:projectId',
  param('projectId').isInt().toInt(),
  requireProjectAccess,
  requireProjectOwner,
  [
    body('name').optional().trim().notEmpty(),
    body('description').optional().trim(),
    body('project_status').optional().isIn(['active', 'archived', 'completed']),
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

      const { projectId } = req.params;
      const { name, description, project_status } = req.body;

      const updates = [];
      const values = [];

      if (name) {
        updates.push('name = ?');
        values.push(name);
      }
      if (description !== undefined) {
        updates.push('description = ?');
        values.push(description);
      }
      if (project_status) {
        updates.push('project_status = ?');
        values.push(project_status);
      }

      if (updates.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No fields to update',
        });
      }

      updates.push("updated_at = datetime('now')");
      values.push(projectId);

      db.prepare(
        `
        UPDATE projects SET ${updates.join(', ')} WHERE id = ?
      `
      ).run(...values);

      const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);

      logger.info('Project updated', { projectId, userId: req.user.id });

      res.json({
        success: true,
        data: { project },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * DELETE /api/v1/projects/:projectId
 * Delete project (owner only)
 */
router.delete(
  '/:projectId',
  param('projectId').isInt().toInt(),
  requireProjectAccess,
  requireProjectOwner,
  (req, res, next) => {
    try {
      const { projectId } = req.params;

      db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);

      logger.info('Project deleted', { projectId, userId: req.user.id });

      res.json({
        success: true,
        message: 'Project deleted successfully',
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/projects/:projectId/members
 * Add member to project (owner only)
 */
router.post(
  '/:projectId/members',
  param('projectId').isInt().toInt(),
  requireProjectAccess,
  requireProjectOwner,
  [
    body('user_id').isInt().withMessage('User ID required'),
    body('project_role').optional().isIn(['owner', 'member']).default('member'),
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

      const { projectId } = req.params;
      const { user_id, project_role = 'member' } = req.body;

      // Check if user exists
      const user = db
        .prepare('SELECT id, email, first_name, last_name FROM users WHERE id = ?')
        .get(user_id);
      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found',
        });
      }

      // Check if already a member
      const existingMember = db
        .prepare('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?')
        .get(projectId, user_id);

      if (existingMember) {
        return res.status(409).json({
          success: false,
          error: 'User is already a member of this project',
        });
      }

      // Add member
      db.prepare(
        `
        INSERT INTO project_members (project_id, user_id, project_role)
        VALUES (?, ?, ?)
      `
      ).run(projectId, user_id, project_role);

      logger.info('Member added to project', { projectId, userId: user_id, addedBy: req.user.id });

      res.status(201).json({
        success: true,
        data: {
          member: {
            ...user,
            project_role,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * DELETE /api/v1/projects/:projectId/members/:userId
 * Remove member from project (owner only)
 */
router.delete(
  '/:projectId/members/:userId',
  param('projectId').isInt().toInt(),
  param('userId').isInt().toInt(),
  requireProjectAccess,
  requireProjectOwner,
  (req, res, next) => {
    try {
      const { projectId, userId } = req.params;

      // Can't remove yourself as owner
      if (userId === req.user.id) {
        return res.status(400).json({
          success: false,
          error: 'Cannot remove yourself from the project',
        });
      }

      const result = db
        .prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?')
        .run(projectId, userId);

      if (result.changes === 0) {
        return res.status(404).json({
          success: false,
          error: 'Member not found in project',
        });
      }

      logger.info('Member removed from project', { projectId, userId, removedBy: req.user.id });

      res.json({
        success: true,
        message: 'Member removed successfully',
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/projects/:projectId/available-users
 * Get users who can be added to the project
 */
router.get(
  '/:projectId/available-users',
  param('projectId').isInt().toInt(),
  requireProjectAccess,
  requireProjectOwner,
  (req, res, next) => {
    try {
      const { projectId } = req.params;

      const users = db
        .prepare(
          `
        SELECT id, email, first_name, last_name, role, avatar
        FROM users
        WHERE id NOT IN (
          SELECT user_id FROM project_members WHERE project_id = ?
        )
        AND active = 1
        ORDER BY first_name, last_name
      `
        )
        .all(projectId);

      res.json({
        success: true,
        data: { users },
      });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
