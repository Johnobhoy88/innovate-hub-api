const { createClient } = require('@supabase/supabase-js');
const config = require('../config');

let supabaseClient = null;

/**
 * Initialize Supabase client (PostgreSQL)
 * Uses SUPABASE_URL and SUPABASE_SERVICE_KEY (or SUPABASE_SERVICE_ROLE_KEY) from env.
 */
const initDatabase = async () => {
  if (supabaseClient) {
    return supabaseClient;
  }

  const supabaseUrl = process.env.SUPABASE_URL || (config.supabase && config.supabase.url);
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    (config.supabase && config.supabase.serviceRoleKey);

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Supabase configuration missing. Please set SUPABASE_URL and SUPABASE_SERVICE_KEY (or SUPABASE_SERVICE_ROLE_KEY).'
    );
  }

  supabaseClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    db: {
      schema: 'public',
    },
  });

  return supabaseClient;
};

// Synchronous getter (after initialization)
const getDb = () => {
  if (!supabaseClient) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return supabaseClient;
};

/**
 * Schema initialization
 * For Supabase, tables and constraints are managed via the Supabase SQL editor
 * or migrations, so this becomes a no-op with a helpful log.
 */
const initSchema = async () => {
  // Intentionally no-op for Supabase
  // Keep function for backward compatibility with scripts and server bootstrap.
  // See README / migration notes for the required SQL to create tables.
  // eslint-disable-next-line no-console
  console.log(
    'initSchema(): Supabase schema is managed externally (SQL editor / migrations). Skipping.'
  );
};

/**
 * Seed demo data into Supabase.
 * This mirrors the previous SQLite seed data but uses Supabase queries.
 */
const seedDemoData = async () => {
  const bcrypt = require('bcryptjs');
  const db = getDb();

  // Check if users already exist
  const { count, error: countError } = await db
    .from('users')
    .select('id', { count: 'exact', head: true });

  if (countError) {
    throw countError;
  }

  if ((count || 0) > 0) {
    // eslint-disable-next-line no-console
    console.log('Demo data already exists, skipping seed');
    return;
  }

  const passwordHash = bcrypt.hashSync('password123', 10);

  // Create demo users
  const { data: insertedUsers, error: insertUsersError } = await db
    .from('users')
    .insert([
      {
        email: 'lead@innovate.co',
        password_hash: passwordHash,
        first_name: 'Sarah',
        last_name: 'Johnson',
        role: 'team_lead',
        active: true,
      },
      {
        email: 'member@innovate.co',
        password_hash: passwordHash,
        first_name: 'John',
        last_name: 'Smith',
        role: 'member',
        active: true,
      },
      {
        email: 'alex@innovate.co',
        password_hash: passwordHash,
        first_name: 'Alex',
        last_name: 'Chen',
        role: 'member',
        active: true,
      },
    ])
    .select('id');

  if (insertUsersError) {
    throw insertUsersError;
  }

  const [teamLead, member1, member2] = insertedUsers;

  // Create demo projects
  const { data: insertedProjects, error: insertProjectsError } = await db
    .from('projects')
    .insert([
      {
        name: 'Website Redesign',
        description:
          'Complete overhaul of the company website with modern design and improved UX',
        project_status: 'active',
        created_by: teamLead.id,
      },
      {
        name: 'Mobile App Development',
        description: 'Native mobile application for iOS and Android platforms',
        project_status: 'active',
        created_by: teamLead.id,
      },
    ])
    .select('id');

  if (insertProjectsError) {
    throw insertProjectsError;
  }

  const [project1, project2] = insertedProjects;

  // Add members to projects
  const { error: insertMembersError } = await db.from('project_members').insert([
    { project_id: project1.id, user_id: teamLead.id, project_role: 'owner' },
    { project_id: project1.id, user_id: member1.id, project_role: 'member' },
    { project_id: project1.id, user_id: member2.id, project_role: 'member' },
    { project_id: project2.id, user_id: teamLead.id, project_role: 'owner' },
    { project_id: project2.id, user_id: member1.id, project_role: 'member' },
  ]);

  if (insertMembersError) {
    throw insertMembersError;
  }

  // Add demo messages
  const { error: insertMessagesError } = await db.from('messages').insert([
    {
      project_id: project1.id,
      user_id: teamLead.id,
      content: "Welcome to the Website Redesign project! Let's get started.",
      message_type: 'text',
    },
    {
      project_id: project1.id,
      user_id: member1.id,
      content: "Excited to be part of this! I'll start on the wireframes.",
      message_type: 'text',
    },
    {
      project_id: project1.id,
      user_id: member2.id,
      content: 'I can help with the frontend development once designs are ready.',
      message_type: 'text',
    },
  ]);

  if (insertMessagesError) {
    throw insertMessagesError;
  }

  // eslint-disable-next-line no-console
  console.log('Demo data seeded successfully');
  // eslint-disable-next-line no-console
  console.log('Test credentials:');
  // eslint-disable-next-line no-console
  console.log('  Team Lead: lead@innovate.co / password123');
  // eslint-disable-next-line no-console
  console.log('  Member: member@innovate.co / password123');
};

// Export a proxy that lazily gets the Supabase client
module.exports = {
  get db() {
    return getDb();
  },
  initDatabase,
  initSchema,
  seedDemoData,
};
