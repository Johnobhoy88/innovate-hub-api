const jwt = require('jsonwebtoken');
const config = require('../config');
const database = require('../models/database');
const logger = require('../utils/logger');

// Lazy getter for db - only accessed after initialization
const getDb = () => database.db;

/**
 * Initialize WebSocket handling with Socket.io
 */
const initializeWebSocket = io => {
  // Authentication middleware for socket connections
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.query.token;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, config.jwt.secret);

      // Verify user exists and is active
      const db = getDb();
      const { data: user, error } = await db
        .from('users')
        .select('id, email, first_name, last_name, role, active')
        .eq('id', decoded.userId)
        .maybeSingle();

      if (error) {
        logger.warn('Socket authentication query failed', { error: error.message });
        return next(new Error('Invalid token'));
      }

      if (!user || !user.active) {
        return next(new Error('User not found or inactive'));
      }

      socket.user = {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
      };

      next();
    } catch (error) {
      logger.warn('Socket authentication failed', { error: error.message });
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', socket => {
    logger.info('Client connected', {
      socketId: socket.id,
      userId: socket.user.id,
      email: socket.user.email,
    });

    // Track which projects this socket is in
    socket.projectRooms = new Set();

    /**
     * Join a project room
     * Client sends: socket.emit('project:join', { projectId: 123 })
     */
    socket.on('project:join', async ({ projectId }) => {
      try {
        const db = getDb();

        // Verify user has access to project
        const { data: membership, error } = await db
          .from('project_members')
          .select('project_role')
          .eq('project_id', projectId)
          .eq('user_id', socket.user.id)
          .maybeSingle();

        if (error) {
          logger.error('Error checking project membership', { error: error.message, projectId });
          socket.emit('error', { message: 'Failed to join project' });
          return;
        }

        if (!membership) {
          socket.emit('error', { message: 'Access denied to this project' });
          return;
        }

        const roomName = `project:${projectId}`;
        socket.join(roomName);
        socket.projectRooms.add(roomName);

        // Notify others in the room
        socket.to(roomName).emit('user:joined', {
          user: socket.user,
          projectId,
        });

        // Confirm join to the client
        socket.emit('project:joined', {
          projectId,
          role: membership.project_role,
        });

        logger.debug('User joined project room', {
          userId: socket.user.id,
          projectId,
          roomName,
        });
      } catch (error) {
        logger.error('Error joining project room', { error: error.message });
        socket.emit('error', { message: 'Failed to join project' });
      }
    });

    /**
     * Leave a project room
     * Client sends: socket.emit('project:leave', { projectId: 123 })
     */
    socket.on('project:leave', ({ projectId }) => {
      const roomName = `project:${projectId}`;
      socket.leave(roomName);
      socket.projectRooms.delete(roomName);

      // Notify others
      socket.to(roomName).emit('user:left', {
        user: socket.user,
        projectId,
      });

      socket.emit('project:left', { projectId });

      logger.debug('User left project room', {
        userId: socket.user.id,
        projectId,
      });
    });

    /**
     * Send a message to a project (real-time)
     * Client sends: socket.emit('message:send', { projectId: 123, content: 'Hello!' })
     * Note: Messages are also saved via REST API, this is for real-time broadcast
     */
    socket.on('message:send', async ({ projectId, content }) => {
      try {
        const roomName = `project:${projectId}`;

        // Verify user is in the room
        if (!socket.projectRooms.has(roomName)) {
          socket.emit('error', { message: 'Not in this project room' });
          return;
        }

        const db = getDb();

        // Verify access again (in case of stale connection)
        const { data: membership, error: membershipError } = await db
          .from('project_members')
          .select('project_role')
          .eq('project_id', projectId)
          .eq('user_id', socket.user.id)
          .maybeSingle();

        if (membershipError) {
          logger.error('Error checking project membership', {
            error: membershipError.message,
            projectId,
          });
          socket.emit('error', { message: 'Access denied' });
          return;
        }

        if (!membership) {
          socket.emit('error', { message: 'Access denied' });
          return;
        }

        // Save message to database and fetch with user info
        const {
          data: message,
          error: insertError,
        } = await db
          .from('messages')
          .insert({
            project_id: projectId,
            user_id: socket.user.id,
            content,
            message_type: 'text',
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

        if (insertError) {
          logger.error('Error saving message via WebSocket', { error: insertError.message });
          socket.emit('error', { message: 'Failed to send message' });
          return;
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
          logger.error('Error updating project timestamp', {
            error: updateProjectError.message,
            projectId,
          });
        }

        // Broadcast to all in room (including sender)
        io.to(roomName).emit('message:new', shapedMessage);

        logger.debug('Message sent via WebSocket', {
          messageId: shapedMessage.id,
          projectId,
          userId: socket.user.id,
        });
      } catch (error) {
        logger.error('Error sending message', { error: error.message });
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    /**
     * Typing indicator
     * Client sends: socket.emit('typing:start', { projectId: 123 })
     */
    socket.on('typing:start', ({ projectId }) => {
      const roomName = `project:${projectId}`;
      if (socket.projectRooms.has(roomName)) {
        socket.to(roomName).emit('typing:started', {
          user: socket.user,
          projectId,
        });
      }
    });

    socket.on('typing:stop', ({ projectId }) => {
      const roomName = `project:${projectId}`;
      if (socket.projectRooms.has(roomName)) {
        socket.to(roomName).emit('typing:stopped', {
          user: socket.user,
          projectId,
        });
      }
    });

    /**
     * Get online users in a project
     */
    socket.on('project:online-users', async ({ projectId }) => {
      const roomName = `project:${projectId}`;
      const sockets = await io.in(roomName).fetchSockets();

      const onlineUsers = sockets.map(s => s.user);

      socket.emit('project:online-users', {
        projectId,
        users: onlineUsers,
      });
    });

    /**
     * Handle disconnect
     */
    socket.on('disconnect', () => {
      // Notify all rooms this user was in
      socket.projectRooms.forEach(roomName => {
        socket.to(roomName).emit('user:left', {
          user: socket.user,
          projectId: roomName.replace('project:', ''),
        });
      });

      logger.info('Client disconnected', {
        socketId: socket.id,
        userId: socket.user.id,
      });
    });

    /**
     * Handle errors
     */
    socket.on('error', error => {
      logger.error('Socket error', {
        socketId: socket.id,
        userId: socket.user?.id,
        error: error.message,
      });
    });
  });

  return io;
};

module.exports = { initializeWebSocket };
