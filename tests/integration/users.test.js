const request = require('supertest');
const { app, setupApp } = require('../../src/index');
const database = require('../../src/models/database');

describe('Users API', () => {
  let teamLeadToken;
  let memberToken;
  let user1Id, user2Id, user3Id;
  let projectId;

  beforeAll(async () => {
    // Initialize app (includes DB and routes)
    await setupApp();

    // 1. Create users
    // User 1: Team Lead
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'lead-users@test.com',
        password: 'password123',
        first_name: 'Lead',
        last_name: 'User'
      });
    
    // Login to get token and ID
    const loginLead = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'lead-users@test.com',
        password: 'password123'
      });
    teamLeadToken = loginLead.body.data.token;
    user1Id = loginLead.body.data.user.id;

    // Promote to team_lead
    database.db.prepare("UPDATE users SET role = 'team_lead' WHERE id = ?").run(user1Id);

    // User 2: Member
    const _registerMember = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'member-users@test.com',
        password: 'password123',
        first_name: 'Member',
        last_name: 'One'
      });
    
    // Login to get token and ID
    const loginMember = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'member-users@test.com',
        password: 'password123'
      });
    memberToken = loginMember.body.data.token;
    user2Id = loginMember.body.data.user.id;

    // User 3: Another Member (for search/list tests)
    const _registerMember2 = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'search-target@test.com',
        password: 'password123',
        first_name: 'Search',
        last_name: 'Target'
      });
    // We don't need a token for user 3, just their ID
    const loginMember2 = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'search-target@test.com',
        password: 'password123'
      });
    user3Id = loginMember2.body.data.user.id;

    // 2. Create a shared project between User 1 and User 2
    const projectRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${teamLeadToken}`)
      .send({
        name: 'Shared Project',
        description: 'A project shared between lead and member'
      });
    projectId = projectRes.body.data.project.id;

    // Add User 2 to the project
    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${teamLeadToken}`)
      .send({
        user_id: user2Id,
        project_role: 'member'
      });
  });

  describe('GET /api/v1/users', () => {
    it('should list all users with pagination', async () => {
      const res = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.users)).toBe(true);
      expect(res.body.data.users.length).toBeGreaterThanOrEqual(3); // We created at least 3 users
      expect(res.body.data.pagination).toBeDefined();
      expect(res.body.data.pagination.page).toBe(1);
    });

    it('should filter users by search term', async () => {
      const res = await request(app)
        .get('/api/v1/users?search=Target')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.users.length).toBe(1);
      expect(res.body.data.users[0].last_name).toBe('Target');
      expect(res.body.data.users[0].email).toBe('search-target@test.com');
    });

    it('should filter users by role', async () => {
      const res = await request(app)
        .get('/api/v1/users?role=team_lead')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      // Only our manually promoted team lead should definitely be there
      // (Assuming clean DB or at least our setup works)
      const leads = res.body.data.users.filter(u => u.email === 'lead-users@test.com');
      expect(leads.length).toBe(1);
      expect(leads[0].role).toBe('team_lead');
    });

    it('should require authentication', async () => {
      await request(app)
        .get('/api/v1/users')
        .expect(401);
    });
  });

  describe('GET /api/v1/users/:userId', () => {
    it('should get user details', async () => {
      const res = await request(app)
        .get(`/api/v1/users/${user2Id}`)
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.user.id).toBe(user2Id);
      expect(res.body.data.user.email).toBe('member-users@test.com');
      expect(res.body.data.user).not.toHaveProperty('password_hash'); // Security check
    });

    it('should include shared projects in details', async () => {
      // User 1 requests User 2's details. They share 'Shared Project'.
      const res = await request(app)
        .get(`/api/v1/users/${user2Id}`)
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.shared_projects)).toBe(true);
      expect(res.body.data.shared_projects.length).toBeGreaterThanOrEqual(1);
      const shared = res.body.data.shared_projects.find(p => p.id === projectId);
      expect(shared).toBeDefined();
      expect(shared.name).toBe('Shared Project');
    });

    it('should return 404 for non-existent user', async () => {
      await request(app)
        .get('/api/v1/users/99999')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(404);
    });
  });

  describe('PUT /api/v1/users/:userId/role', () => {
    it('should allow team_lead to update user role', async () => {
      const res = await request(app)
        .put(`/api/v1/users/${user3Id}/role`)
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ role: 'team_lead' })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('team_lead');

      // Verify in DB
      const user = database.db.prepare('SELECT role FROM users WHERE id = ?').get(user3Id);
      expect(user.role).toBe('team_lead');
    });

    it('should deny member from updating user role', async () => {
      await request(app)
        .put(`/api/v1/users/${user3Id}/role`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ role: 'member' })
        .expect(403);
    });

    it('should prevent changing own role', async () => {
      await request(app)
        .put(`/api/v1/users/${user1Id}/role`) // user1 is the logged in team_lead
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ role: 'member' })
        .expect(400);
    });

    it('should return 400 for invalid role', async () => {
      await request(app)
        .put(`/api/v1/users/${user3Id}/role`)
        .set('Authorization', `Bearer ${teamLeadToken}`)
        .send({ role: 'invalid_role' })
        .expect(400);
    });
  });
});
