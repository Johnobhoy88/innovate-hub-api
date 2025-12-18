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
  (req, res, next) => {
    try {
      const { projectId } = req.params;
      const { page = 1, limit = 20 } = req.query;
      const offset = (page - 1) * limit;

      // Get total count
      const { total } = db
        .prepare(
          `
        SELECT COUNT(*) as total FROM files WHERE project_id = ?
      `
        )
        .get(projectId);

      // Get files with uploader info
      const files = db
        .prepare(
          `
        SELECT
          f.id,
          f.project_id,
          f.original_name,
          f.stored_name,
          f.mime_type,
          f.file_size,
          f.description,
          f.created_at,
          f.uploaded_by,
          u.first_name,
          u.last_name,
          u.email,
          u.avatar
        FROM files f
        JOIN users u ON u.id = f.uploaded_by
        WHERE f.project_id = ?
        ORDER BY f.created_at DESC
        LIMIT ? OFFSET ?
      `
        )
        .all(projectId, limit, offset);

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
  (req, res, next) => {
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

      // Save file metadata to database
      const result = db
        .prepare(
          `
        INSERT INTO files (
          project_id,
          uploaded_by,
          original_name,
          stored_name,
          mime_type,
          file_size,
          file_path,
          description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
        )
        .run(
          projectId,
          req.user.id,
          file.originalname,
          file.filename,
          file.mimetype,
          file.size,
          file.path,
          description || null
        );

      // Get full file record
      const fileRecord = db
        .prepare(
          `
        SELECT
          f.id,
          f.project_id,
          f.original_name,
          f.stored_name,
          f.mime_type,
          f.file_size,
          f.description,
          f.created_at,
          f.uploaded_by,
          u.first_name,
          u.last_name,
          u.email
        FROM files f
        JOIN users u ON u.id = f.uploaded_by
        WHERE f.id = ?
      `
        )
        .get(result.lastInsertRowid);

      // Update project's updated_at
      db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(projectId);

      // Broadcast file upload via WebSocket
      if (req.app.get('io')) {
        req.app.get('io').to(`project:${projectId}`).emit('file:uploaded', fileRecord);
      }

      logger.info('File uploaded', {
        fileId: fileRecord.id,
        projectId,
        userId: req.user.id,
        fileName: file.originalname,
      });

      res.status(201).json({
        success: true,
        data: { file: fileRecord },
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
  (req, res, next) => {
    try {
      const { projectId, fileId } = req.params;

      const file = db
        .prepare(
          `
        SELECT
          f.id,
          f.project_id,
          f.original_name,
          f.stored_name,
          f.mime_type,
          f.file_size,
          f.description,
          f.created_at,
          f.uploaded_by,
          u.first_name,
          u.last_name,
          u.email,
          u.avatar
        FROM files f
        JOIN users u ON u.id = f.uploaded_by
        WHERE f.id = ? AND f.project_id = ?
      `
        )
        .get(fileId, projectId);

      if (!file) {
        return res.status(404).json({
          success: false,
          error: 'File not found',
        });
      }

      res.json({
        success: true,
        data: { file },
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
  (req, res, next) => {
    try {
      const { projectId, fileId } = req.params;

      const file = db
        .prepare(
          `
        SELECT original_name, file_path, mime_type
        FROM files
        WHERE id = ? AND project_id = ?
      `
        )
        .get(fileId, projectId);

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
  (req, res, next) => {
    try {
      const { projectId, fileId } = req.params;

      const file = db
        .prepare(
          `
        SELECT id, uploaded_by, file_path, original_name
        FROM files
        WHERE id = ? AND project_id = ?
      `
        )
        .get(fileId, projectId);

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
      db.prepare('DELETE FROM files WHERE id = ?').run(fileId);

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
