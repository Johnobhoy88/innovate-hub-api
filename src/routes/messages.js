const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { db } = require('../models/database');
const { authenticate, requireProjectAccess } = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/projects/:projectId/messages
 * Get messages for a project with pagination
 */
router.get(
  '/:projectId/messages',
  param('projectId').isInt().toInt(),
  [
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
    query('before').optional().isISO8601(), // For infinite scroll
    query('after').optional().isISO8601(), // For real-time sync
  ],
  requireProjectAccess,
  (req, res, next) => {
    try {
      const { projectId } = req.params;
      const { page = 1, limit = 50, before, after } = req.query;
      const offset = (page - 1) * limit;

      let whereClause = 'WHERE m.project_id = ?';
      const params = [projectId];

      // Support cursor-based pagination for real-time
      if (before) {
        whereClause += ' AND m.created_at < ?';
        params.push(before);
      }
      if (after) {
        whereClause += ' AND m.created_at > ?';
        params.push(after);
      }

      // Get total count
      const { total } = db
        .prepare(
          `
        SELECT COUNT(*) as total FROM messages m ${whereClause}
      `
        )
        .get(...params);

      // Get messages with user info
      const messages = db
        .prepare(
          `
        SELECT
          m.id,
          m.project_id,
          m.user_id,
          m.content,
          m.message_type,
          m.created_at,
          m.updated_at,
          u.first_name,
          u.last_name,
          u.avatar,
          u.email
        FROM messages m
        JOIN users u ON u.id = m.user_id
        ${whereClause}
        ORDER BY m.created_at DESC
        LIMIT ? OFFSET ?
      `
        )
        .all(...params, limit, offset);

      // Reverse to get chronological order for display
      messages.reverse();

      res.json({
        success: true,
        data: {
          messages,
          pagination: {
            page,
            limit,
            total,
            total_pages: Math.ceil(total / limit),
            has_more: offset + messages.length < total,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/projects/:projectId/messages
 * Create a new message (also broadcasts via WebSocket)
 */
router.post(
  '/:projectId/messages',
  param('projectId').isInt().toInt(),
  [
    body('content').trim().notEmpty().withMessage('Message content required'),
    body('message_type').optional().isIn(['text', 'system', 'file']).default('text'),
  ],
  requireProjectAccess,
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
      const { content, message_type = 'text' } = req.body;

      // Insert message
      const result = db
        .prepare(
          `
        INSERT INTO messages (project_id, user_id, content, message_type)
        VALUES (?, ?, ?, ?)
      `
        )
        .run(projectId, req.user.id, content, message_type);

      // Get full message with user info
      const message = db
        .prepare(
          `
        SELECT
          m.id,
          m.project_id,
          m.user_id,
          m.content,
          m.message_type,
          m.created_at,
          m.updated_at,
          u.first_name,
          u.last_name,
          u.avatar,
          u.email
        FROM messages m
        JOIN users u ON u.id = m.user_id
        WHERE m.id = ?
      `
        )
        .get(result.lastInsertRowid);

      // Update project's updated_at
      db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(projectId);

      // Broadcast via WebSocket (handled by index.js)
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('message:new', message);
      }

      logger.debug('Message created', { messageId: message.id, projectId, userId: req.user.id });

      res.status(201).json({
        success: true,
        data: { message },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * PUT /api/v1/projects/:projectId/messages/:messageId
 * Update a message (only own messages)
 */
router.put(
  '/:projectId/messages/:messageId',
  param('projectId').isInt().toInt(),
  param('messageId').isInt().toInt(),
  [body('content').trim().notEmpty().withMessage('Message content required')],
  requireProjectAccess,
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

      const { projectId, messageId } = req.params;
      const { content } = req.body;

      // Check ownership
      const existingMessage = db
        .prepare('SELECT user_id FROM messages WHERE id = ? AND project_id = ?')
        .get(messageId, projectId);

      if (!existingMessage) {
        return res.status(404).json({
          success: false,
          error: 'Message not found',
        });
      }

      if (existingMessage.user_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'Can only edit your own messages',
        });
      }

      // Update message
      db.prepare(
        `
        UPDATE messages SET content = ?, updated_at = datetime('now')
        WHERE id = ?
      `
      ).run(content, messageId);

      const message = db
        .prepare(
          `
        SELECT
          m.id,
          m.project_id,
          m.user_id,
          m.content,
          m.message_type,
          m.created_at,
          m.updated_at,
          u.first_name,
          u.last_name,
          u.avatar,
          u.email
        FROM messages m
        JOIN users u ON u.id = m.user_id
        WHERE m.id = ?
      `
        )
        .get(messageId);

      // Broadcast update
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('message:updated', message);
      }

      res.json({
        success: true,
        data: { message },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * DELETE /api/v1/projects/:projectId/messages/:messageId
 * Delete a message (only own messages or project owner)
 */
router.delete(
  '/:projectId/messages/:messageId',
  param('projectId').isInt().toInt(),
  param('messageId').isInt().toInt(),
  requireProjectAccess,
  (req, res, next) => {
    try {
      const { projectId, messageId } = req.params;

      // Check message exists
      const message = db
        .prepare('SELECT user_id FROM messages WHERE id = ? AND project_id = ?')
        .get(messageId, projectId);

      if (!message) {
        return res.status(404).json({
          success: false,
          error: 'Message not found',
        });
      }

      // Check permission: own message or project owner
      if (message.user_id !== req.user.id && req.projectRole !== 'owner') {
        return res.status(403).json({
          success: false,
          error: 'Cannot delete this message',
        });
      }

      db.prepare('DELETE FROM messages WHERE id = ?').run(messageId);

      // Broadcast deletion
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('message:deleted', { id: messageId });
      }

      res.json({
        success: true,
        message: 'Message deleted successfully',
      });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
