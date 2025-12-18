const request = require('supertest');
const { app, startServer, stopServer } = require('../../src/index');
const database = require('../../src/models/database');

describe('Projects API', () => {
  let db;
  let leadToken;
  let memberToken;
  let leadId;
  let memberId;

  beforeAll(async () => {
    await startServer();
    db = database.db;

    // Lead user
    let res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'proj-lead@test.com',
        password: 'password123',
        first_name: 'Project',
        last_name: 'Lead'
      });
    leadId = res.body.data.user.id;
    db.prepare("UPDATE users SET role = 'team_lead' WHERE email = ?")
      .run('proj-lead@test.com');
    res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'proj-lead@test.com', password: 'password123' });
    leadToken = res.body.data.token;

    // Member user
    res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'proj-member@test.com',
        password: 'password123',
        first_name: 'Project',
        last_name: 'Member'
      });
    memberToken = res.body.data.token;
    memberId = res.body.data.user.id;

    // Create another member for available-users test
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'proj-available@test.com',
        password: 'password123',
        first_name: 'Available',
        last_name: 'User'
      });
  });

  afterAll(async () => {
    if (db) {
      db.close();
    }
    await stopServer();
  });

  describe('GET /api/v1/projects', () => {
    const projectIds = [];

    beforeAll(async () => {
      // Create projects with different statuses
      let res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Active Project', description: 'An active project' });
      projectIds.push(res.body.data.project.id);

      res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Another Active' });
      projectIds.push(res.body.data.project.id);

      // Archive one project
      await request(app)
        .put(`/api/v1/projects/${projectIds[1]}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ project_status: 'archived' });
    });

    it('should list all projects without filter', async () => {
      const res = await request(app)
        .get('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.projects.length).toBeGreaterThanOrEqual(2);
    });

    it('should filter projects by status=active', async () => {
      const res = await request(app)
        .get('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .query({ status: 'active' });

      expect(res.status).toBe(200);
      res.body.data.projects.forEach(project => {
        expect(project.project_status).toBe('active');
      });
    });

    it('should filter projects by status=archived', async () => {
      const res = await request(app)
        .get('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .query({ status: 'archived' });

      expect(res.status).toBe(200);
      res.body.data.projects.forEach(project => {
        expect(project.project_status).toBe('archived');
      });
    });

    it('should paginate projects', async () => {
      const res = await request(app)
        .get('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .query({ page: 1, limit: 1 });

      expect(res.status).toBe(200);
      expect(res.body.data.projects.length).toBe(1);
      expect(res.body.data.pagination.limit).toBe(1);
      expect(res.body.data.pagination.page).toBe(1);
    });

    it('should require authentication', async () => {
      const res = await request(app)
        .get('/api/v1/projects');

      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/v1/projects', () => {
    it('should reject empty project name', async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: '' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation failed');
    });

    it('should reject missing project name', async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ description: 'No name provided' });

      expect(res.status).toBe(400);
    });

    it('should create project with description', async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Project with desc', description: 'A nice description' });

      expect(res.status).toBe(201);
      expect(res.body.data.project.description).toBe('A nice description');
    });
  });

  describe('PUT /api/v1/projects/:projectId', () => {
    let projectId;

    beforeAll(async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Update Test Project' });
      projectId = res.body.data.project.id;
    });

    it('should update project name', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Updated Name' });

      expect(res.status).toBe(200);
      expect(res.body.data.project.name).toBe('Updated Name');
    });

    it('should update project description', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ description: 'New description' });

      expect(res.status).toBe(200);
      expect(res.body.data.project.description).toBe('New description');
    });

    it('should update project status', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ project_status: 'completed' });

      expect(res.status).toBe(200);
      expect(res.body.data.project.project_status).toBe('completed');
    });

    it('should reject update with no fields', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('No fields to update');
    });

    it('should reject invalid status value', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ project_status: 'invalid' });

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/v1/projects/:projectId/members', () => {
    let projectId;

    beforeAll(async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Member Test Project' });
      projectId = res.body.data.project.id;
    });

    it('should add a member to project', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: memberId });

      expect(res.status).toBe(201);
      expect(res.body.data.member.id).toBe(memberId);
      expect(res.body.data.member.project_role).toBe('member');
    });

    it('should reject duplicate membership', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: memberId });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('User is already a member of this project');
    });

    it('should reject non-existent user', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: 99999 });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('User not found');
    });

    it('should reject invalid user_id', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: 'not-a-number' });

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/v1/projects/:projectId/members/:userId', () => {
    let projectId;
    let addedMemberId;

    beforeAll(async () => {
      // Create a member to add and remove
      let res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'remove-me@test.com',
          password: 'password123',
          first_name: 'Remove',
          last_name: 'Me'
        });
      addedMemberId = res.body.data.user.id;

      // Create project
      res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Remove Member Project' });
      projectId = res.body.data.project.id;

      // Add member
      await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: addedMemberId });
    });

    it('should prevent owner from removing themselves', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/members/${leadId}`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Cannot remove yourself from the project');
    });

    it('should return 404 for non-member user', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/members/99999`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Member not found in project');
    });

    it('should remove member successfully', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/members/${addedMemberId}`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Member removed successfully');
    });
  });

  describe('GET /api/v1/projects/:projectId/available-users', () => {
    let projectId;

    beforeAll(async () => {
      // Create project
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ name: 'Available Users Project' });
      projectId = res.body.data.project.id;
    });

    it('should list users not in project', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/available-users`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.users)).toBe(true);
      // Lead is already in project, so they shouldn't appear
      const leadInList = res.body.data.users.find(u => u.id === leadId);
      expect(leadInList).toBeUndefined();
    });

    it('should require project owner role', async () => {
      // Add member to project first
      await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: memberId });

      // Member tries to access available-users
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/available-users`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(403);
    });
  });
});
