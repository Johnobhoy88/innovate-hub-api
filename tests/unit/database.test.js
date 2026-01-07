const { createClient } = require('@supabase/supabase-js');

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    from: jest.fn(),
  })),
}));

describe('Supabase Database Initialization', () => {
  let databaseModule;

  beforeEach(() => {
    jest.resetModules();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('throws if Supabase configuration is missing', async () => {
    databaseModule = require('../../src/models/database');

    await expect(databaseModule.initDatabase()).rejects.toThrow(
      /Supabase configuration missing/i
    );
  });

  it('creates Supabase client when configuration is present', async () => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_KEY = 'service-role-key';

    databaseModule = require('../../src/models/database');

    const db1 = await databaseModule.initDatabase();
    const db2 = await databaseModule.initDatabase();

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(db1).toBe(db2);
  });

  it('get db getter throws if initDatabase has not been called', () => {
    databaseModule = require('../../src/models/database');

    expect(() => databaseModule.db).toThrow(/Database not initialized/i);
  });
});
