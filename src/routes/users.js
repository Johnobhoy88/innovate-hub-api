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
  async (req, res, next) => {
    try {
      const { search, role, page = 1, limit = 20 } = req.query;
      const offset = (page - 1) * limit;
      const from = offset;
      const to = offset + limit - 1;

      let queryBuilder = db
        .from('users')
        .select('id, email, first_name, last_name, role, avatar, created_at', {
          count: 'exact',
        })
        .eq('active', true)
        .order('first_name', { ascending: true })
        .order('last_name', { ascending: true });

      if (search) {
        const searchTerm = `%${search}%`;
        queryBuilder = queryBuilder.or(
          `first_name.ilike.${searchTerm},last_name.ilike.${searchTerm},email.ilike.${searchTerm}`
        );
      }

      if (role) {
        queryBuilder = queryBuilder.eq('role', role);
      }

      const { data: users, error, count } = await queryBuilder.range(from, to);

      if (error) {
        return next(error);
      }

      const total = count || 0;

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
router.get('/:userId', param('userId').isInt().toInt(), async (req, res, next) => {
  try {
    const { userId } = req.params;

    const { data: user, error: userError } = await db
      .from('users')
      .select('id, email, first_name, last_name, role, avatar, created_at')
      .eq('id', userId)
      .eq('active', true)
      .maybeSingle();

    if (userError) {
      return next(userError);
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found',
      });
    }

    // Get user's projects that current user also has access to
    const [{ data: userMemberships, error: userMembershipError }, { data: currentUserMemberships, error: currentMembershipError }] =
      await Promise.all([
        db.from('project_members').select('project_id').eq('user_id', userId),
        db.from('project_members').select('project_id').eq('user_id', req.user.id),
      ]);

    if (userMembershipError || currentMembershipError) {
      return next(userMembershipError || currentMembershipError);
    }

    const userProjectIds = new Set((userMemberships || []).map(m => m.project_id));
    const currentUserProjectIds = new Set((currentUserMemberships || []).map(m => m.project_id));

    const sharedProjectIds = [...userProjectIds].filter(id => currentUserProjectIds.has(id));

    let sharedProjects = [];
    if (sharedProjectIds.length > 0) {
      const { data: projects, error: projectError } = await db
        .from('projects')
        .select('id, name, project_status')
        .in('id', sharedProjectIds)
        .order('name', { ascending: true });

      if (projectError) {
        return next(projectError);
      }

      sharedProjects = projects || [];
    }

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
  async (req, res, next) => {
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

      const { data: existingUser, error: existingUserError } = await db
        .from('users')
        .select('id')
        .eq('id', userId)
        .maybeSingle();

      if (existingUserError) {
        return next(existingUserError);
      }

      if (!existingUser) {
        return res.status(404).json({
          success: false,
          error: 'User not found',
        });
      }

      const { data: updatedUser, error: updateError } = await db
        .from('users')
        .update({ role, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select('id, email, first_name, last_name, role, avatar, created_at, updated_at')
        .single();

      if (updateError) {
        return next(updateError);
      }

      logger.info('User role updated', { userId, newRole: role, updatedBy: req.user.id });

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
