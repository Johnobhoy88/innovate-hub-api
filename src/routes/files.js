const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { param, query } = require('express-validator');
const { db } = require('../models/database');
const { authenticate, requireProjectAccess } = require('../middleware/auth');
const config = require('../config');
const logger = require('../utils/logger');

const router = express.Router();

// Ensure upload directory exists
const uploadDir = path.resolve(config.upload.path);
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configure multer storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const projectDir = path.join(uploadDir, `project_${req.params.projectId}`);
    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true });
    }
    cb(null, projectDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const storedName = `${uuidv4()}${ext}`;
    cb(null, storedName);
  },
});

// File filter
const fileFilter = (req, file, cb) => {
  if (config.upload.allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`File type ${file.mimetype} not allowed`), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: config.upload.maxFileSize,
  },
});

// All routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/projects/:projectId/files
 * List files for a project
 */
router.get(
  '/:projectId/files',
  param('projectId').isInt().toInt(),
  [
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  ],
  requireProjectAccess,
  async (req, res, next) => {
    try {
      const { projectId } = req.params;
      const { page = 1, limit = 20 } = req.query;
      const offset = (page - 1) * limit;
      const from = offset;
      const to = offset + limit - 1;

      const {
        data: rows,
        error,
        count,
      } = await db
        .from('files')
        .select(
          `
          id,
          project_id,
          original_name,
          stored_name,
          mime_type,
          file_size,
          description,
          created_at,
          uploaded_by,
          users:users (
            first_name,
            last_name,
            email,
            avatar
          )
        `,
          { count: 'exact' }
        )
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        return next(error);
      }

      const total = count || 0;

      const files =
        rows?.map(row => ({
          id: row.id,
          project_id: row.project_id,
          original_name: row.original_name,
          stored_name: row.stored_name,
          mime_type: row.mime_type,
          file_size: row.file_size,
          description: row.description,
          created_at: row.created_at,
          uploaded_by: row.uploaded_by,
          first_name: row.users.first_name,
          last_name: row.users.last_name,
          email: row.users.email,
          avatar: row.users.avatar,
        })) || [];

      res.json({
        success: true,
        data: {
          files,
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
 * POST /api/v1/projects/:projectId/files
 * Upload a file to a project
 */
router.post(
  '/:projectId/files',
  param('projectId').isInt().toInt(),
  requireProjectAccess,
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          error: 'No file uploaded',
        });
      }

      const { projectId } = req.params;
      const { description } = req.body;
      const file = req.file;

      // Save file metadata to database and return full record with uploader info
      const {
        data: fileRecord,
        error,
      } = await db
        .from('files')
        .insert({
          project_id: projectId,
          uploaded_by: req.user.id,
          original_name: file.originalname,
          stored_name: file.filename,
          mime_type: file.mimetype,
          file_size: file.size,
          file_path: file.path,
          description: description || null,
        })
        .select(
          `
          id,
          project_id,
          original_name,
          stored_name,
          mime_type,
          file_size,
          description,
          created_at,
          uploaded_by,
          users:users (
            first_name,
            last_name,
            email,
            avatar
          )
        `
        )
        .single();

      if (error) {
        return next(error);
      }

      const shapedFile = {
        id: fileRecord.id,
        project_id: fileRecord.project_id,
        original_name: fileRecord.original_name,
        stored_name: fileRecord.stored_name,
        mime_type: fileRecord.mime_type,
        file_size: fileRecord.file_size,
        description: fileRecord.description,
        created_at: fileRecord.created_at,
        uploaded_by: fileRecord.uploaded_by,
        first_name: fileRecord.users.first_name,
        last_name: fileRecord.users.last_name,
        email: fileRecord.users.email,
        avatar: fileRecord.users.avatar,
      };

      // Update project's updated_at
      const { error: updateProjectError } = await db
        .from('projects')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', projectId);

      if (updateProjectError) {
        return next(updateProjectError);
      }

      // Broadcast file upload via WebSocket
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('file:uploaded', shapedFile);
      }

      logger.info('File uploaded', {
        fileId: shapedFile.id,
        projectId,
        userId: req.user.id,
        fileName: file.originalname,
      });

      res.status(201).json({
        success: true,
        data: { file: shapedFile },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/projects/:projectId/files/:fileId
 * Get file metadata
 */
router.get(
  '/:projectId/files/:fileId',
  param('projectId').isInt().toInt(),
  param('fileId').isInt().toInt(),
  requireProjectAccess,
  async (req, res, next) => {
    try {
      const { projectId, fileId } = req.params;

      const { data: file, error } = await db
        .from('files')
        .select(
          `
          id,
          project_id,
          original_name,
          stored_name,
          mime_type,
          file_size,
          description,
          created_at,
          uploaded_by,
          users:users (
            first_name,
            last_name,
            email,
            avatar
          )
        `
        )
        .eq('id', fileId)
        .eq('project_id', projectId)
        .maybeSingle();

      if (error) {
        return next(error);
      }

      if (!file) {
        return res.status(404).json({
          success: false,
          error: 'File not found',
        });
      }

      const shapedFile = {
        id: file.id,
        project_id: file.project_id,
        original_name: file.original_name,
        stored_name: file.stored_name,
        mime_type: file.mime_type,
        file_size: file.file_size,
        description: file.description,
        created_at: file.created_at,
        uploaded_by: file.uploaded_by,
        first_name: file.users.first_name,
        last_name: file.users.last_name,
        email: file.users.email,
        avatar: file.users.avatar,
      };

      res.json({
        success: true,
        data: { file: shapedFile },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/projects/:projectId/files/:fileId/download
 * Download a file
 */
router.get(
  '/:projectId/files/:fileId/download',
  param('projectId').isInt().toInt(),
  param('fileId').isInt().toInt(),
  requireProjectAccess,
  async (req, res, next) => {
    try {
      const { projectId, fileId } = req.params;

      const { data: file, error } = await db
        .from('files')
        .select('original_name, file_path, mime_type')
        .eq('id', fileId)
        .eq('project_id', projectId)
        .maybeSingle();

      if (error) {
        return next(error);
      }

      if (!file) {
        return res.status(404).json({
          success: false,
          error: 'File not found',
        });
      }

      // Check file exists on disk
      if (!fs.existsSync(file.file_path)) {
        logger.error('File not found on disk', { fileId, path: file.file_path });
        return res.status(404).json({
          success: false,
          error: 'File not found on server',
        });
      }

      res.download(file.file_path, file.original_name);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * DELETE /api/v1/projects/:projectId/files/:fileId
 * Delete a file (uploader or project owner)
 */
router.delete(
  '/:projectId/files/:fileId',
  param('projectId').isInt().toInt(),
  param('fileId').isInt().toInt(),
  requireProjectAccess,
  async (req, res, next) => {
    try {
      const { projectId, fileId } = req.params;

      const { data: file, error: fileError } = await db
        .from('files')
        .select('id, uploaded_by, file_path, original_name')
        .eq('id', fileId)
        .eq('project_id', projectId)
        .maybeSingle();

      if (fileError) {
        return next(fileError);
      }

      if (!file) {
        return res.status(404).json({
          success: false,
          error: 'File not found',
        });
      }

      // Check permission: uploader or project owner
      if (file.uploaded_by !== req.user.id && req.projectRole !== 'owner') {
        return res.status(403).json({
          success: false,
          error: 'Cannot delete this file',
        });
      }

      // Delete from database
      const { error: deleteError } = await db.from('files').delete().eq('id', fileId);

      if (deleteError) {
        return next(deleteError);
      }

      // Delete from disk
      if (fs.existsSync(file.file_path)) {
        fs.unlinkSync(file.file_path);
      }

      // Broadcast deletion
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('file:deleted', { id: fileId });
      }

      logger.info('File deleted', { fileId, projectId, userId: req.user.id });

      res.json({
        success: true,
        message: 'File deleted successfully',
      });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
