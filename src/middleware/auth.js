const jwt = require('jsonwebtoken');
const config = require('../config');
const { db } = require('../models/database');
const logger = require('../utils/logger');

/**
 * Authenticate JWT token from Authorization header
 * Sets req.user with decoded token data
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Access denied. No token provided.',
      });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, config.jwt.secret);

    // Verify user still exists and is active
    const { data: user, error } = await db
      .from('users')
      .select('id, email, first_name, last_name, role, active')
      .eq('id', decoded.userId)
      .maybeSingle();

    if (error) {
      logger.warn('Authentication query failed', { error: error.message });
      return res.status(401).json({
        success: false,
        error: 'Invalid token.',
      });
    }

    if (!user || !user.active) {
      return res.status(401).json({
        success: false,
        error: 'User not found or inactive.',
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      role: user.role,
    };

    next();
  } catch (error) {
    logger.warn('Authentication failed', { error: error.message });

    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'Token expired. Please log in again.',
      });
    }

    return res.status(401).json({
      success: false,
      error: 'Invalid token.',
    });
  }
};

/**
 * Require specific role(s) for access
 * Must be used after authenticate middleware
 */
const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      logger.warn('Role access denied', {
        userId: req.user.id,
        userRole: req.user.role,
        requiredRoles: allowedRoles,
      });

      return res.status(403).json({
        success: false,
        error: 'Access denied. Insufficient permissions.',
      });
    }

    next();
  };
};

/**
 * Check if user is a member of the specified project
 * Expects projectId in req.params.projectId or req.body.project_id
 */
const requireProjectAccess = async (req, res, next) => {
  const projectId = req.params.projectId || req.body.project_id;

  if (!projectId) {
    return res.status(400).json({
      success: false,
      error: 'Project ID required.',
    });
  }

  const { data: membership, error } = await db
    .from('project_members')
    .select('project_role, project_id')
    .eq('project_id', projectId)
    .eq('user_id', req.user.id)
    .maybeSingle();

  if (error) {
    logger.error('Error checking project access', { error: error.message, projectId });
    return res.status(500).json({
      success: false,
      error: 'Failed to verify project access.',
    });
  }

  if (!membership) {
    logger.warn('Project access denied', {
      userId: req.user.id,
      projectId,
    });

    return res.status(403).json({
      success: false,
      error: 'Access denied. You are not a member of this project.',
    });
  }

  req.projectRole = membership.project_role;
  next();
};

/**
 * Require project owner role for actions like delete, settings
 */
const requireProjectOwner = async (req, res, next) => {
  const projectId = req.params.projectId || req.body.project_id;

  const { data: membership, error } = await db
    .from('project_members')
    .select('project_role')
    .eq('project_id', projectId)
    .eq('user_id', req.user.id)
    .maybeSingle();

  if (error) {
    logger.error('Error checking project owner access', { error: error.message, projectId });
    return res.status(500).json({
      success: false,
      error: 'Failed to verify project permissions.',
    });
  }

  if (!membership || membership.project_role !== 'owner') {
    return res.status(403).json({
      success: false,
      error: 'Access denied. Project owner permission required.',
    });
  }

  next();
};

module.exports = {
  authenticate,
  requireRole,
  requireProjectAccess,
  requireProjectOwner,
};
