const { errorHandler, notFoundHandler } = require('../../src/middleware/errorHandler');
const logger = require('../../src/utils/logger');
const config = require('../../src/config');

// Mock the logger to prevent actual logging during tests
jest.mock('../../src/utils/logger', () => ({
  error: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  warn: jest.fn(),
}));

describe('Error Handling Middleware', () => {
  let mockReq, mockRes, mockNext;

  beforeEach(() => {
    mockReq = {
      path: '/test-path',
      method: 'GET',
      user: { id: 1 },
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();
    logger.error.mockClear(); // Clear mock calls before each test
    config.nodeEnv = 'development'; // Default to development for consistent testing
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('errorHandler', () => {
    test('should handle validation errors', () => {
      const error = {
        array: jest.fn().mockReturnValue([{ msg: 'Invalid value' }]),
      };
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Validation failed',
        details: [{ msg: 'Invalid value' }],
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle Multer LIMIT_FILE_SIZE error', () => {
      const error = new Error('File too large');
      error.code = 'LIMIT_FILE_SIZE';
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'File too large. Maximum size is 10MB.',
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle Multer LIMIT_UNEXPECTED_FILE error', () => {
      const error = new Error('Unexpected file');
      error.code = 'LIMIT_UNEXPECTED_FILE';
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Unexpected file field.',
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle SQLite UNIQUE constraint error', () => {
      const error = new Error('UNIQUE constraint failed');
      error.code = 'SQLITE_CONSTRAINT_UNIQUE';
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(409);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Resource already exists.',
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle SQLite FOREIGNKEY constraint error', () => {
      const error = new Error('FOREIGN KEY constraint failed');
      error.code = 'SQLITE_CONSTRAINT_FOREIGNKEY';
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Referenced resource not found.',
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle general errors with custom status code in development', () => {
      const error = new Error('Something went wrong');
      error.statusCode = 403;
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Something went wrong',
        stack: error.stack,
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle general errors with default 500 status code in development', () => {
      const error = new Error('Server crash');
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Server crash',
        stack: error.stack,
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle general errors with 500 status code in production', () => {
      config.nodeEnv = 'production';
      const error = new Error('Server crash in production');
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Internal server error',
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    test('should handle general errors with non-500 status code in production', () => {
      config.nodeEnv = 'production';
      const error = new Error('Forbidden resource');
      error.statusCode = 403;
      errorHandler(error, mockReq, mockRes, mockNext);

      expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Object));
      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Forbidden resource',
      });
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('notFoundHandler', () => {
    test('should return 404 for unfound routes', () => {
      mockReq.path = '/non-existent';
      mockReq.method = 'POST';
      notFoundHandler(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(404);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Route POST /non-existent not found',
      });
    });
  });
});
