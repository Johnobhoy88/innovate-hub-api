require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');

const config = require('./config');
const logger = require('./utils/logger');
const { initDatabase, initSchema, seedDemoData } = require('./models/database');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { initializeWebSocket } = require('./websocket/socketHandler');

// Initialize Express app
const app = express();
const server = http.createServer(app);

// Initialize Socket.io with CORS
const io = new Server(server, {
  cors: {
    origin: config.cors.origins,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingInterval: config.websocket.pingInterval,
  pingTimeout: config.websocket.pingTimeout,
});

// Make io accessible to routes for broadcasting
app.set('io', io);

// Security middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// CORS configuration
app.use(
  cors({
    origin: config.cors.origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  logger.debug(`${req.method} ${req.path}`, {
    query: req.query,
    body: req.method !== 'GET' ? '[body]' : undefined,
  });
  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});

// API info endpoint
app.get('/api/v1', (req, res) => {
  res.json({
    success: true,
    message: 'Innovate Hub API v1',
    version: '1.0.0',
    endpoints: {
      auth: '/api/v1/auth',
      projects: '/api/v1/projects',
      messages: '/api/v1/projects/:projectId/messages',
      files: '/api/v1/projects/:projectId/files',
      users: '/api/v1/users',
    },
    websocket: {
      url: `ws://localhost:${config.port}`,
      events: {
        incoming: ['project:join', 'project:leave', 'message:send', 'typing:start', 'typing:stop'],
        outgoing: [
          'message:new',
          'message:updated',
          'message:deleted',
          'file:uploaded',
          'file:deleted',
          'user:joined',
          'user:left',
        ],
      },
    },
  });
});

let isAppInitialized = false;
let isServerListening = false;

// Initialize database, schema, routes, and middleware
const setupApp = async () => {
  if (isAppInitialized) {
    return;
  }

  await initDatabase();
  initSchema();

  if (config.nodeEnv === 'development') {
    seedDemoData();
  }

  const authRoutes = require('./routes/auth');
  const projectRoutes = require('./routes/projects');
  const messageRoutes = require('./routes/messages');
  const fileRoutes = require('./routes/files');
  const userRoutes = require('./routes/users');

  // API Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/projects', projectRoutes);
  app.use('/api/v1/projects', messageRoutes);
  app.use('/api/v1/projects', fileRoutes);
  app.use('/api/v1/users', userRoutes);

  // Serve uploaded files (with auth check in production)
  app.use('/uploads', express.static(path.resolve(config.upload.path)));

  // Initialize WebSocket handlers
  initializeWebSocket(io);

  // Error handlers (must be last)
  app.use(notFoundHandler);
  app.use(errorHandler);

  isAppInitialized = true;
};

// Initialize database and start server
const startServer = async (options = {}) => {
  const { listenInTest = false } = options;

  await setupApp();

  // For unit/integration tests, avoid binding to a port unless explicitly requested
  if (config.nodeEnv === 'test' && !listenInTest) {
    return { app, server, io };
  }

  if (isServerListening) {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : config.port;
    return { app, server, io, port };
  }

  return new Promise((resolve, reject) => {
    try {
      const listenPort = config.nodeEnv === 'test' && listenInTest ? 0 : config.port;

      server.listen(listenPort, () => {
        isServerListening = true;
        const address = server.address();
        const resolvedPort = typeof address === 'object' && address ? address.port : config.port;

        if (config.nodeEnv !== 'test') {
          logger.info(
            [
              'Innovate Hub Backend Server',
              `HTTP:      http://localhost:${resolvedPort}`,
              `WebSocket: ws://localhost:${resolvedPort}`,
              `Env:       ${config.nodeEnv}`,
              `Docs:      http://localhost:${resolvedPort}/api/v1`,
              `Health:    http://localhost:${resolvedPort}/health`,
              'Test credentials:',
              '  Team Lead: lead@innovate.co / password123',
              '  Member:    member@innovate.co / password123',
            ].join('\n')
          );
        }

        resolve({ app, server, io, port: resolvedPort });
      });
    } catch (error) {
      logger.error('Failed to start server', { error: error.message, stack: error.stack });
      reject(error);
    }
  });
};

// Stop server and cleanup (used in tests)
const stopServer = async () => {
  if (io) {
    io.close();
  }

  if (server && server.listening) {
    await new Promise(resolve => server.close(resolve));
  }

  isServerListening = false;
  isAppInitialized = false;
};

// Graceful shutdown
const shutdown = () => {
  logger.info('Shutting down server...');

  server.close(() => {
    logger.info('HTTP server closed');
    try {
      const { db } = require('./models/database');
      db.close();
      logger.info('Database connection closed');
    } catch (e) {
      // Database might not be initialized
    }
    process.exit(0);
  });

  // Force close after 10 seconds
  setTimeout(() => {
    logger.warn('Forcing shutdown');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Start the server unless running tests
if (config.nodeEnv !== 'test') {
  startServer().catch(error => {
    logger.error('Failed to start server', { error: error.message, stack: error.stack });
    process.exit(1);
  });
}

module.exports = { app, server, io, startServer, setupApp, stopServer };
