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
  async (req, res, next) => {
    try {
      const { projectId } = req.params;
      const { page = 1, limit = 50, before, after } = req.query;
      const offset = (page - 1) * limit;
      const from = offset;
      const to = offset + limit - 1;

      let queryBuilder = db
        .from('messages')
        .select(
          `
          id,
          project_id,
          user_id,
          content,
          message_type,
          created_at,
          updated_at,
          users:users (
            first_name,
            last_name,
            avatar,
            email
          )
        `,
          { count: 'exact' }
        )
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });

      if (before) {
        queryBuilder = queryBuilder.lt('created_at', before);
      }
      if (after) {
        queryBuilder = queryBuilder.gt('created_at', after);
      }

      const {
        data: rows,
        error,
        count,
      } = await queryBuilder.range(from, to);

      if (error) {
        return next(error);
      }

      const total = count || 0;

      const messages =
        rows?.map(row => ({
          id: row.id,
          project_id: row.project_id,
          user_id: row.user_id,
          content: row.content,
          message_type: row.message_type,
          created_at: row.created_at,
          updated_at: row.updated_at,
          first_name: row.users.first_name,
          last_name: row.users.last_name,
          avatar: row.users.avatar,
          email: row.users.email,
        })) || [];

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

      const { projectId } = req.params;
      const { content, message_type = 'text' } = req.body;

      // Insert message and fetch with user info in a single round-trip
      const {
        data: message,
        error,
      } = await db
        .from('messages')
        .insert({
          project_id: projectId,
          user_id: req.user.id,
          content,
          message_type,
        })
        .select(
          `
          id,
          project_id,
          user_id,
          content,
          message_type,
          created_at,
          updated_at,
          users:users (
            first_name,
            last_name,
            avatar,
            email
          )
        `
        )
        .single();

      if (error) {
        return next(error);
      }

      const shapedMessage = {
        id: message.id,
        project_id: message.project_id,
        user_id: message.user_id,
        content: message.content,
        message_type: message.message_type,
        created_at: message.created_at,
        updated_at: message.updated_at,
        first_name: message.users.first_name,
        last_name: message.users.last_name,
        avatar: message.users.avatar,
        email: message.users.email,
      };

      // Update project's updated_at
      const { error: updateProjectError } = await db
        .from('projects')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', projectId);

      if (updateProjectError) {
        return next(updateProjectError);
      }

      // Broadcast via WebSocket (handled by index.js)
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('message:new', shapedMessage);
      }

      logger.debug('Message created', {
        messageId: shapedMessage.id,
        projectId,
        userId: req.user.id,
      });

      res.status(201).json({
        success: true,
        data: { message: shapedMessage },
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

      const { projectId, messageId } = req.params;
      const { content } = req.body;

      // Check ownership
      const { data: existingMessage, error: existingError } = await db
        .from('messages')
        .select('user_id')
        .eq('id', messageId)
        .eq('project_id', projectId)
        .maybeSingle();

      if (existingError) {
        return next(existingError);
      }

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
      const {
        data: message,
        error: updateError,
      } = await db
        .from('messages')
        .update({
          content,
          updated_at: new Date().toISOString(),
        })
        .eq('id', messageId)
        .select(
          `
          id,
          project_id,
          user_id,
          content,
          message_type,
          created_at,
          updated_at,
          users:users (
            first_name,
            last_name,
            avatar,
            email
          )
        `
        )
        .single();

      if (updateError) {
        return next(updateError);
      }

      const shapedMessage = {
        id: message.id,
        project_id: message.project_id,
        user_id: message.user_id,
        content: message.content,
        message_type: message.message_type,
        created_at: message.created_at,
        updated_at: message.updated_at,
        first_name: message.users.first_name,
        last_name: message.users.last_name,
        avatar: message.users.avatar,
        email: message.users.email,
      };

      // Broadcast update
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('message:updated', shapedMessage);
      }

      res.json({
        success: true,
        data: { message: shapedMessage },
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
  async (req, res, next) => {
    try {
      const { projectId, messageId } = req.params;

      // Check message exists
      const { data: message, error: messageError } = await db
        .from('messages')
        .select('user_id')
        .eq('id', messageId)
        .eq('project_id', projectId)
        .maybeSingle();

      if (messageError) {
        return next(messageError);
      }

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

      const { error: deleteError } = await db.from('messages').delete().eq('id', messageId);

      if (deleteError) {
        return next(deleteError);
      }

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
