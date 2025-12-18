const path = require('path');

// Set test environment
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-secret-key';
process.env.JWT_EXPIRES_IN = '1h';
process.env.UPLOAD_PATH = path.join(__dirname, '../test-uploads');

// Increase timeout for integration tests
jest.setTimeout(10000);
