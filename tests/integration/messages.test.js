const request = require('supertest');
const { app, startServer, stopServer } = require('../../src/index');
const database = require('../../src/models/database');

describe('Messages API', () => {
  let db;
  let leadToken;
  let memberToken;
  let otherMemberToken;
  let _leadId;
  let memberId;
  let otherMemberId;
  let projectId;

  beforeAll(async () => {
    await startServer();
    db = database.db;

    // Lead user
    let res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'msg-lead@test.com',
        password: 'password123',
        first_name: 'Message',
        last_name: 'Lead'
      });
    _leadId = res.body.data.user.id;
    db.prepare("UPDATE users SET role = 'team_lead' WHERE email = ?")
      .run('msg-lead@test.com');
    res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'msg-lead@test.com', password: 'password123' });
    leadToken = res.body.data.token;

    // Member user
    res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'msg-member@test.com',
        password: 'password123',
        first_name: 'Message',
        last_name: 'Member'
      });
    memberToken = res.body.data.token;
    memberId = res.body.data.user.id;

    // Another member
    res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'msg-member2@test.com',
        password: 'password123',
        first_name: 'Message',
        last_name: 'MemberTwo'
      });
    otherMemberToken = res.body.data.token;
    otherMemberId = res.body.data.user.id;

    // Create project
    res = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ name: 'Message Test Project' });
    projectId = res.body.data.project.id;

    // Add members
    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ user_id: memberId });

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ user_id: otherMemberId });
  });

  afterAll(async () => {
    if (db) {
      db.close();
    }
    await stopServer();
  });

  describe('GET /api/v1/projects/:projectId/messages', () => {
    beforeAll(async () => {
      // Create several messages for pagination testing
      for (let i = 1; i <= 5; i++) {
        await request(app)
          .post(`/api/v1/projects/${projectId}/messages`)
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ content: `Test message ${i}` });
        // Small delay to ensure different timestamps
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    });

    it('should list messages with pagination', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .query({ page: 1, limit: 2 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.messages.length).toBeLessThanOrEqual(2);
      expect(res.body.data.pagination).toBeDefined();
      expect(res.body.data.pagination.limit).toBe(2);
    });

    it('should filter messages with before parameter', async () => {
      // Get all messages first
      const allRes = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`);

      const messages = allRes.body.data.messages;
      const middleMessage = messages[Math.floor(messages.length / 2)];

      // Get messages before the middle one
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .query({ before: middleMessage.created_at });

      expect(res.status).toBe(200);
      // Should return messages older than the middle message
      res.body.data.messages.forEach(msg => {
        expect(new Date(msg.created_at).getTime())
          .toBeLessThan(new Date(middleMessage.created_at).getTime());
      });
    });

    it('should filter messages with after parameter', async () => {
      // Get all messages first
      const allRes = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`);

      const messages = allRes.body.data.messages;
      const middleMessage = messages[Math.floor(messages.length / 2)];

      // Get messages after the middle one
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .query({ after: middleMessage.created_at });

      expect(res.status).toBe(200);
      // Should return messages newer than the middle message
      res.body.data.messages.forEach(msg => {
        expect(new Date(msg.created_at).getTime())
          .toBeGreaterThan(new Date(middleMessage.created_at).getTime());
      });
    });

    it('should require authentication', async () => {
      const res = await request(app)
        .get(`/api/v1/projects/${projectId}/messages`);

      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/v1/projects/:projectId/messages', () => {
    it('should create a message', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'Hello world!' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message.content).toBe('Hello world!');
      expect(res.body.data.message.message_type).toBe('text');
    });

    it('should create a message with custom message_type', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'System notification', message_type: 'system' });

      expect(res.status).toBe(201);
      expect(res.body.data.message.message_type).toBe('system');
    });

    it('should reject empty content', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: '' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation failed');
    });

    it('should reject missing content', async () => {
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({});

      expect(res.status).toBe(400);
    });
  });

  describe('PUT /api/v1/projects/:projectId/messages/:messageId', () => {
    let messageId;

    beforeAll(async () => {
      // Create a message to edit
      const res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'Original content' });
      messageId = res.body.data.message.id;
    });

    it('should allow editing own message', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}/messages/${messageId}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'Updated content' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message.content).toBe('Updated content');
    });

    it('should reject editing another users message', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}/messages/${messageId}`)
        .set('Authorization', `Bearer ${otherMemberToken}`)
        .send({ content: 'Hacked content' });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Can only edit your own messages');
    });

    it('should return 404 for non-existent message', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}/messages/99999`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'Updated content' });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Message not found');
    });

    it('should reject empty content when editing', async () => {
      const res = await request(app)
        .put(`/api/v1/projects/${projectId}/messages/${messageId}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: '' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation failed');
    });
  });

  describe('DELETE /api/v1/projects/:projectId/messages/:messageId', () => {
    let ownMessageId;
    let otherMessageId;

    beforeEach(async () => {
      // Create messages for delete tests
      let res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'My message to delete' });
      ownMessageId = res.body.data.message.id;

      res = await request(app)
        .post(`/api/v1/projects/${projectId}/messages`)
        .set('Authorization', `Bearer ${otherMemberToken}`)
        .send({ content: 'Other members message' });
      otherMessageId = res.body.data.message.id;
    });

    it('should allow deleting own message', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/messages/${ownMessageId}`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Message deleted successfully');
    });

    it('should allow project owner to delete any message', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/messages/${otherMessageId}`)
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should reject deleting another users message as non-owner', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/messages/${otherMessageId}`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Cannot delete this message');
    });

    it('should return 404 for non-existent message', async () => {
      const res = await request(app)
        .delete(`/api/v1/projects/${projectId}/messages/99999`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Message not found');
    });
  });
});
