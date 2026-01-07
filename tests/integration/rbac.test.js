const request = require('supertest');
const bcrypt = require('bcryptjs');
const { app, startServer, stopServer } = require('../../src/index');
const database = require('../../src/models/database');
let db;

describe('RBAC - Role-Based Access Control', () => {
  let teamLeadToken;
  let memberToken;
  let teamLeadId;
  let memberId;

  beforeAll(async () => {
    await startServer();
    db = database.db;

    // Create team lead user directly in DB
    const passwordHash = bcrypt.hashSync('password123', 10);

    const { data: teamLeadInsert, error: teamLeadError } = await db
      .from('users')
      .insert({
        email: 'teamlead@test.com',
        password_hash: passwordHash,
        first_name: 'Team',
        last_name: 'Lead',
        role: 'team_lead',
        active: true,
      })
      .select('id')
      .single();

    if (teamLeadError) {
      throw teamLeadError;
    }

    teamLeadId = teamLeadInsert.id;

    // Create member user directly in DB
    const { data: memberInsert, error: memberError } = await db
      .from('users')
      .insert({
        email: 'member@test.com',
        password_hash: passwordHash,
        first_name: 'Regular',
        last_name: 'Member',
        role: 'member',
        active: true,
      })
      .select('id')
      .single();

    if (memberError) {
      throw memberError;
    }

    memberId = memberInsert.id;

    // Login both users
    const leadLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'teamlead@test.com', password: 'password123' });
    teamLeadToken = leadLogin.body.data.token;

    const memberLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'member@test.com', password: 'password123' });
    memberToken = memberLogin.body.data.token;
  });

  afterAll(async () => {
    await stopServer();
  });

  describe('Project Creation', () => {
    it('should allow team lead to create project', async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({
          name: 'Test Project',
          description: 'Created by team lead',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.project.name).toBe('Test Project');
    });

    it('should deny member from creating project', async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({
          name: 'Member Project',
          description: 'Attempted by member',
        });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Access denied. Insufficient permissions.');
    });
  });

  describe('Project Access', () => {
    let projectId;

    beforeAll(async () => {
      // Create a project and add member to it
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ name: 'Shared Project' });

      projectId = res.body.data.project.id;

      // Add member to project
      await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ user_id: memberId });
    });

    it('should allow member to view project they belong to', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.project.name).toBe('Shared Project');
    });

    it('should deny member access to project they do not belong to', async () => {
      // Create another project without member
      const newProject = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ name: 'Private Project' });

      const res = await request(app)
        .get(`/api/v1/projects/${newProject.body.data.project.id}`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(403);
    });

    it('should allow member to send messages in their project', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'Hello from member!' });

      expect(res.status).toBe(201);
      expect(res.body.data.message.content).toBe('Hello from member!');
    });

    it('should deny member from deleting project', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(403);
    });

    it('should deny member from adding other members', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ user_id: 999 });

      expect(res.status).toBe(403);
    });
  });

  describe('User Role Management', () => {
    it('should allow team lead to change user roles', async () => {
      // Create a new user to change directly in DB
      const passwordHash = bcrypt.hashSync('password123', 10);
      const { data: newUser, error: newUserError } = await db
        .from('users')
        .insert({
          email: 'newuser@test.com',
          password_hash: passwordHash,
          first_name: 'New',
          last_name: 'User',
          role: 'member',
          active: true,
        })
        .select('id')
        .single();

      if (newUserError) {
        throw newUserError;
      }

      const res = await request(app)
        .put(`/api/v1/users/${newUser.id}/role`)
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ role: 'team_lead' });

      expect(res.status).toBe(200);
      expect(res.body.data.user.role).toBe('team_lead');
    });

    it('should deny member from changing user roles', async () => {
      const res = await request(app)
        .put(`/api/v1/users/${teamLeadId}/role`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ role: 'member' });

      expect(res.status).toBe(403);
    });
  });
});
