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
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.query.token;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, config.jwt.secret);

      // Verify user exists and is active
      const user = getDb()
        .prepare(
          `
        SELECT id, email, first_name, last_name, role, active
        FROM users WHERE id = ?
      `
        )
        .get(decoded.userId);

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
        // Verify user has access to project
        const membership = getDb()
          .prepare(
            `
          SELECT project_role FROM project_members
          WHERE project_id = ? AND user_id = ?
        `
          )
          .get(projectId, socket.user.id);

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
    socket.on('message:send', ({ projectId, content }) => {
      try {
        const roomName = `project:${projectId}`;

        // Verify user is in the room
        if (!socket.projectRooms.has(roomName)) {
          socket.emit('error', { message: 'Not in this project room' });
          return;
        }

        // Verify access again (in case of stale connection)
        const membership = getDb()
          .prepare(
            `
          SELECT project_role FROM project_members
          WHERE project_id = ? AND user_id = ?
        `
          )
          .get(projectId, socket.user.id);

        if (!membership) {
          socket.emit('error', { message: 'Access denied' });
          return;
        }

        // Save message to database
        const result = getDb()
          .prepare(
            `
          INSERT INTO messages (project_id, user_id, content, message_type)
          VALUES (?, ?, ?, 'text')
        `
          )
          .run(projectId, socket.user.id, content);

        // Get full message with user info
        const message = getDb()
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
        getDb()
          .prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?")
          .run(projectId);

        // Broadcast to all in room (including sender)
        io.to(roomName).emit('message:new', message);

        logger.debug('Message sent via WebSocket', {
          messageId: message.id,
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
