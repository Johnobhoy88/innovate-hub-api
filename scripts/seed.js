#!/usr/bin/env node
/**
 * Database Seed Script
 *
 * Creates demo users and projects for development/testing.
 *
 * Usage:
 *   npm run seed
 *   node scripts/seed.js
 */

require('dotenv').config();

const { initDatabase, initSchema, seedDemoData } = require('../src/models/database');

async function main() {
  console.log('Starting database seed...\n');

  try {
    // Initialize database
    console.log('Initializing database...');
    await initDatabase();

    // Create schema (no-op for Supabase, kept for backward compatibility)
    console.log('Creating schema (Supabase-managed)...');
    await initSchema();

    // Seed demo data
    console.log('Seeding demo data...');
    await seedDemoData();

    console.log('\n✅ Database seeded successfully!');
    console.log('\nDemo credentials:');
    console.log('  Team Lead: lead@innovate.co / password123');
    console.log('  Member:    member@innovate.co / password123');
    console.log('  Member:    alex@innovate.co / password123');

    process.exit(0);
  } catch (error) {
    console.error('\n❌ Seed failed:', error.message);
    process.exit(1);
  }
}

main();
