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
  async (req, res, next) => {
    try {
      const { status, page = 1, limit = 20 } = req.query;
      const offset = (page - 1) * limit;
      const from = offset;
      const to = offset + limit - 1;

      // First get all project memberships for the current user
      const {
        data: memberships,
        error: membershipError,
      } = await db
        .from('project_members')
        .select('project_id, project_role')
        .eq('user_id', req.user.id);

      if (membershipError) {
        return next(membershipError);
      }

      if (!memberships || memberships.length === 0) {
        return res.json({
          success: true,
          data: {
            projects: [],
            pagination: {
              page,
              limit,
              total: 0,
              total_pages: 0,
            },
          },
        });
      }

      const projectRoleById = {};
      memberships.forEach(m => {
        projectRoleById[m.project_id] = m.project_role;
      });

      const allProjectIds = memberships.map(m => m.project_id);

      // Fetch projects the user is a member of, with optional status filter and pagination
      let projectsQuery = db
        .from('projects')
        .select('id, name, description, project_status, created_at, updated_at, created_by', {
          count: 'exact',
        })
        .in('id', allProjectIds)
        .order('updated_at', { ascending: false });

      if (status) {
        projectsQuery = projectsQuery.eq('project_status', status);
      }

      const {
        data: projectsPage,
        error: projectsError,
        count,
      } = await projectsQuery.range(from, to);

      if (projectsError) {
        return next(projectsError);
      }

      const total = count || 0;
      const pageProjectIds = (projectsPage || []).map(p => p.id);

      if (pageProjectIds.length === 0) {
        return res.json({
          success: true,
          data: {
            projects: [],
            pagination: {
              page,
              limit,
              total,
              total_pages: Math.ceil(total / limit),
            },
          },
        });
      }

      // Fetch counts and creator names for the current page of projects
      const [memberRowsResult, messageRowsResult, fileRowsResult, creatorsResult] =
        await Promise.all([
          db.from('project_members').select('project_id').in('project_id', pageProjectIds),
          db.from('messages').select('project_id').in('project_id', pageProjectIds),
          db.from('files').select('project_id').in('project_id', pageProjectIds),
          db
            .from('users')
            .select('id, first_name, last_name')
            .in(
              'id',
              Array.from(
                new Set(projectsPage.map(p => p.created_by).filter(id => typeof id === 'number'))
              )
            ),
        ]);

      const { data: memberRows, error: memberError } = memberRowsResult;
      const { data: messageRows, error: messageError } = messageRowsResult;
      const { data: fileRows, error: fileError } = fileRowsResult;
      const { data: creators, error: creatorError } = creatorsResult;

      if (memberError || messageError || fileError || creatorError) {
        return next(memberError || messageError || fileError || creatorError);
      }

      const memberCountMap = {};
      (memberRows || []).forEach(row => {
        memberCountMap[row.project_id] = (memberCountMap[row.project_id] || 0) + 1;
      });

      const messageCountMap = {};
      (messageRows || []).forEach(row => {
        messageCountMap[row.project_id] = (messageCountMap[row.project_id] || 0) + 1;
      });

      const fileCountMap = {};
      (fileRows || []).forEach(row => {
        fileCountMap[row.project_id] = (fileCountMap[row.project_id] || 0) + 1;
      });

      const creatorMap = {};
      (creators || []).forEach(u => {
        creatorMap[u.id] = u;
      });

      const projects = (projectsPage || []).map(p => {
        const creator = creatorMap[p.created_by];
        return {
          id: p.id,
          name: p.name,
          description: p.description,
          project_status: p.project_status,
          created_at: p.created_at,
          updated_at: p.updated_at,
          user_project_role: projectRoleById[p.id],
          created_by_name: creator ? `${creator.first_name} ${creator.last_name}` : null,
          member_count: memberCountMap[p.id] || 0,
          message_count: messageCountMap[p.id] || 0,
          file_count: fileCountMap[p.id] || 0,
        };
      });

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

      const { name, description } = req.body;

      // Create project
      const { data: project, error: insertError } = await db
        .from('projects')
        .insert({
          name,
          description: description || null,
          created_by: req.user.id,
        })
        .select('id, name, description, project_status, created_at, updated_at, created_by')
        .single();

      if (insertError) {
        return next(insertError);
      }

      // Add creator as project owner
      const { error: memberInsertError } = await db.from('project_members').insert({
        project_id: project.id,
        user_id: req.user.id,
        project_role: 'owner',
      });

      if (memberInsertError) {
        return next(memberInsertError);
      }

      // Get creator name
      const { data: creator, error: creatorError } = await db
        .from('users')
        .select('first_name, last_name')
        .eq('id', project.created_by)
        .single();

      if (creatorError) {
        return next(creatorError);
      }

      const enrichedProject = {
        ...project,
        created_by_name: `${creator.first_name} ${creator.last_name}`,
      };

      logger.info('Project created', { projectId: project.id, userId: req.user.id });

      res.status(201).json({
        success: true,
        data: { project: enrichedProject },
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
  async (req, res, next) => {
    try {
      const { projectId } = req.params;

      const { data: project, error: projectError } = await db
        .from('projects')
        .select('id, name, description, project_status, created_at, updated_at, created_by')
        .eq('id', projectId)
        .single();

      if (projectError) {
        return next(projectError);
      }

      const { data: creator, error: creatorError } = await db
        .from('users')
        .select('first_name, last_name')
        .eq('id', project.created_by)
        .single();

      if (creatorError) {
        return next(creatorError);
      }

      const { data: memberRows, error: membersError } = await db
        .from('project_members')
        .select(
          `
          project_role,
          joined_at,
          users:users (
            id,
            email,
            first_name,
            last_name,
            avatar,
            role
          )
        `
        )
        .eq('project_id', projectId)
        .order('project_role', { ascending: false })
        .order('joined_at', { ascending: true });

      if (membersError) {
        return next(membersError);
      }

      const members =
        memberRows?.map(row => ({
          id: row.users.id,
          email: row.users.email,
          first_name: row.users.first_name,
          last_name: row.users.last_name,
          avatar: row.users.avatar,
          global_role: row.users.role,
          project_role: row.project_role,
          joined_at: row.joined_at,
        })) || [];

      res.json({
        success: true,
        data: {
          project: {
            ...project,
            created_by_name: `${creator.first_name} ${creator.last_name}`,
          },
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
      const { name, description, project_status } = req.body;

      const updates = {};

      if (name) {
        updates.name = name;
      }
      if (description !== undefined) {
        updates.description = description;
      }
      if (project_status) {
        updates.project_status = project_status;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No fields to update',
        });
      }

      updates.updated_at = new Date().toISOString();

      const { data: project, error } = await db
        .from('projects')
        .update(updates)
        .eq('id', projectId)
        .select('id, name, description, project_status, created_at, updated_at, created_by')
        .single();

      if (error) {
        return next(error);
      }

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
  async (req, res, next) => {
    try {
      const { projectId } = req.params;

      const { error } = await db.from('projects').delete().eq('id', projectId);

      if (error) {
        return next(error);
      }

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
      const { user_id, project_role = 'member' } = req.body;

      // Check if user exists
      const { data: user, error: userError } = await db
        .from('users')
        .select('id, email, first_name, last_name')
        .eq('id', user_id)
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

      // Check if already a member
      const { data: existingMember, error: existingMemberError } = await db
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('user_id', user_id)
        .maybeSingle();

      if (existingMemberError) {
        return next(existingMemberError);
      }

      if (existingMember) {
        return res.status(409).json({
          success: false,
          error: 'User is already a member of this project',
        });
      }

      // Add member
      const { error: insertError } = await db.from('project_members').insert({
        project_id: projectId,
        user_id,
        project_role,
      });

      if (insertError) {
        return next(insertError);
      }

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
  async (req, res, next) => {
    try {
      const { projectId, userId } = req.params;

      // Can't remove yourself as owner
      if (userId === req.user.id) {
        return res.status(400).json({
          success: false,
          error: 'Cannot remove yourself from the project',
        });
      }

      const { data: deletedRows, error } = await db
        .from('project_members')
        .delete()
        .match({ project_id: projectId, user_id: userId })
        .select('id');

      if (error) {
        return next(error);
      }

      if (!deletedRows || deletedRows.length === 0) {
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
  async (req, res, next) => {
    try {
      const { projectId } = req.params;

      const { data: members, error: membersError } = await db
        .from('project_members')
        .select('user_id')
        .eq('project_id', projectId);

      if (membersError) {
        return next(membersError);
      }

      const memberIds = (members || []).map(m => m.user_id);

      let usersQuery = db
        .from('users')
        .select('id, email, first_name, last_name, role, avatar')
        .eq('active', true)
        .order('first_name', { ascending: true })
        .order('last_name', { ascending: true });

      if (memberIds.length > 0) {
        // Supabase uses a CSV string for the IN filter when using `.not(..., 'in', ...)`
        const notInList = `(${memberIds.join(',')})`;
        usersQuery = usersQuery.not('id', 'in', notInList);
      }

      const { data: users, error: usersError } = await usersQuery;

      if (usersError) {
        return next(usersError);
      }

      res.json({
        success: true,
        data: { users: users || [] },
      });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
