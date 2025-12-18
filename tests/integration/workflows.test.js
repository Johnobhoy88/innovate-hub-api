const request = require('supertest');
const { app, startServer, stopServer } = require('../../src/index');
const database = require('../../src/models/database');
let db;

describe('User Workflow Tests', () => {
  beforeAll(async () => {
    await startServer();
    db = database.db;
  });

  afterAll(async () => {
    db.close();
    await stopServer();
  });

  describe('Complete User Flow: Signup → Login → Create → Update → Delete', () => {
    let userToken;
    let _userId;
    let _projectId;

    it('1. User signs up', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'workflow@test.com',
          password: 'password123',
          first_name: 'Workflow',
          last_name: 'Tester'
        });

      expect(res.status).toBe(201);
      userToken = res.body.data.token;
      _userId = res.body.data.user.id;
    });

    it('2. User logs in', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'workflow@test.com',
          password: 'password123'
        });

      expect(res.status).toBe(200);
      expect(res.body.data.token).toBeDefined();
    });

    it('3. User updates profile', async () => {
      const res = await request(app)
        .put('/api/v1/auth/me')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          first_name: 'Updated',
          last_name: 'Name'
        });

      expect(res.status).toBe(200);
      expect(res.body.data.user.first_name).toBe('Updated');
    });

    it('4. User changes password', async () => {
      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          current_password: 'password123',
          new_password: 'newpassword456'
        });

      expect(res.status).toBe(200);
    });

    it('5. User logs in with new password', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'workflow@test.com',
          password: 'newpassword456'
        });

      expect(res.status).toBe(200);
      userToken = res.body.data.token;
    });
  });

  describe('Project Collaboration Flow', () => {
    let leadToken;
    let member1Token;
    let member2Token;
    let member1Id;
    let member2Id;
    let projectId;

    beforeAll(async () => {
      // Create team lead
      const leadRes = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'collablead@test.com',
          password: 'password123',
          first_name: 'Collab',
          last_name: 'Lead'
        });
      leadToken = leadRes.body.data.token;

      // Upgrade to team_lead role
      db.prepare("UPDATE users SET role = 'team_lead' WHERE email = ?")
        .run('collablead@test.com');

      // Re-login to get updated token
      const reLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'collablead@test.com', password: 'password123' });
      leadToken = reLogin.body.data.token;

      // Create members
      const member1Res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'member1@test.com',
          password: 'password123',
          first_name: 'Member',
          last_name: 'One'
        });
      member1Token = member1Res.body.data.token;
      member1Id = member1Res.body.data.user.id;

      const member2Res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'member2@test.com',
          password: 'password123',
          first_name: 'Member',
          last_name: 'Two'
        });
      member2Token = member2Res.body.data.token;
      member2Id = member2Res.body.data.user.id;
    });

    it('1. Team lead creates project', async () => {
      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          name: 'Collaboration Project',
          description: 'Testing collaboration flow'
        });

      expect(res.status).toBe(201);
      projectId = res.body.data.project.id;
    });

    it('2. Team lead adds members', async () => {
      // Add member 1
      let res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: member1Id });

      expect(res.status).toBe(201);

      // Add member 2
      res = await request(app)
        .post(`/api/v1/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ user_id: member2Id });

      expect(res.status).toBe(201);
    });

    it('3. Members can see the project', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${member1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.members.length).toBe(3);
    });

    it('4. Members send messages', async () => {
      // Member 1 sends message
      let res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${member1Token}`)
        .send({ content: 'Hello from Member 1!' });

      expect(res.status).toBe(201);

      // Member 2 sends message
      res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${member2Token}`)
        .send({ content: 'Hello from Member 2!' });

      expect(res.status).toBe(201);
    });

    it('5. All members can see messages', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.messages.length).toBe(2);
    });

    it('6. Team lead removes member', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/members/${member2Id}`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
    });

    it('7. Removed member cannot access project', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${member2Token}`);

      expect(res.status).toBe(403);
    });

    it('8. Team lead updates project', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          name: 'Updated Project Name',
          project_status: 'completed'
        });

      expect(res.status).toBe(200);
      expect(res.body.data.project.name).toBe('Updated Project Name');
      expect(res.body.data.project.project_status).toBe('completed');
    });

    it('9. Team lead deletes project', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
    });

    it('10. Project no longer accessible', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(403);
    });
  });
});
