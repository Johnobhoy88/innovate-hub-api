const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { app, startServer, stopServer } = require('../../src/index');
const database = require('../../src/models/database');

describe('Files API', () => {
  let db;
  let leadToken;
  let memberToken;
  let otherMemberToken;
  let projectId;

  beforeAll(async () => {
    await startServer();
    db = database.db;

    // Lead user
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'files-lead@test.com',
        password: 'password123',
        first_name: 'Files',
        last_name: 'Lead'
      });
    db.prepare("UPDATE users SET role = 'team_lead' WHERE email = ?")
      .run('files-lead@test.com');
    let res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'files-lead@test.com', password: 'password123' });
    leadToken = res.body.data.token;

    // Member user
    res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'files-member@test.com',
        password: 'password123',
        first_name: 'Files',
        last_name: 'Member'
      });
    memberToken = res.body.data.token;
    const memberId = res.body.data.user.id;

    // Another member
    res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'files-member2@test.com',
        password: 'password123',
        first_name: 'Files',
        last_name: 'MemberTwo'
      });
    otherMemberToken = res.body.data.token;
    const otherMemberId = res.body.data.user.id;

    // Project
    res = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ name: 'Files Project' });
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
    const uploadRoot = path.resolve(path.join(__dirname, '../test-uploads'));
    if (fs.existsSync(uploadRoot)) {
      fs.rmSync(uploadRoot, { recursive: true, force: true });
    }
  });

  it('allows member upload, lists files, and enforces delete permissions', async () => {
    // Upload by member
    const uploadRes = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .attach('file', Buffer.from('file-body'), 'note.txt')
      .field('description', 'Notes');

    expect(uploadRes.status).toBe(201);
    const fileId = uploadRes.body.data.file.id;

    // List files
    const listRes = await request(app)
      .get(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.files.length).toBe(1);
    expect(listRes.body.data.files[0].original_name).toBe('note.txt');

    // Other member cannot delete
    const deleteForbidden = await request(app)
      .delete(`/api/v1/projects/${projectId}/files/${fileId}`)
      .set('Authorization', `Bearer ${otherMemberToken}`);

    expect(deleteForbidden.status).toBe(403);

    // Project owner can delete
    const deleteByOwner = await request(app)
      .delete(`/api/v1/projects/${projectId}/files/${fileId}`)
      .set('Authorization', `Bearer ${leadToken}`);

    expect(deleteByOwner.status).toBe(200);

    // No files remain
    const listAfter = await request(app)
      .get(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(listAfter.body.data.files.length).toBe(0);
  });

  it('serves file download and returns 404 for missing file', async () => {
    // Upload a file
    const uploadRes = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .attach('file', Buffer.from('download-body'), 'download.txt');

    const fileId = uploadRes.body.data.file.id;

    // Download should succeed
    const downloadRes = await request(app)
      .get(`/api/v1/projects/${projectId}/files/${fileId}/download`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers['content-disposition']).toContain('download.txt');

    // Delete file then expect 404 on download
    await request(app)
      .delete(`/api/v1/projects/${projectId}/files/${fileId}`)
      .set('Authorization', `Bearer ${leadToken}`);

    const missingRes = await request(app)
      .get(`/api/v1/projects/${projectId}/files/${fileId}/download`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(missingRes.status).toBe(404);
  });

  it('should get file metadata by ID', async () => {
    // Upload a file
    const uploadRes = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .attach('file', Buffer.from('metadata-test'), 'metadata.txt')
      .field('description', 'File for metadata test');

    const fileId = uploadRes.body.data.file.id;

    // Get file metadata
    const res = await request(app)
      .get(`/api/v1/projects/${projectId}/files/${fileId}`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.file.id).toBe(fileId);
    expect(res.body.data.file.original_name).toBe('metadata.txt');
    expect(res.body.data.file.description).toBe('File for metadata test');
  });

  it('should return 404 for non-existent file metadata', async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${projectId}/files/99999`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('File not found');
  });

  it('should allow member to delete their own file', async () => {
    // Member uploads a file
    const uploadRes = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .attach('file', Buffer.from('my-file-content'), 'myfile.txt');

    const fileId = uploadRes.body.data.file.id;

    // Member deletes their own file
    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectId}/files/${fileId}`)
      .set('Authorization', `Bearer ${memberToken}`);

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.message).toBe('File deleted successfully');
  });

  it('should return 404 when deleting non-existent file', async () => {
    const res = await request(app)
      .delete(`/api/v1/projects/${projectId}/files/99999`)
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('File not found');
  });

  it('should reject upload without file', async () => {
    const res = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .field('description', 'No file attached');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No file uploaded');
  });

  it('should paginate file list', async () => {
    // Upload multiple files
    for (let i = 1; i <= 3; i++) {
      await request(app)
        .post(`/api/v1/projects/${projectId}/files`)
        .set('Authorization', `Bearer ${memberToken}`)
        .attach('file', Buffer.from(`content-${i}`), `page-file-${i}.txt`);
    }

    // Get first page with limit
    const res = await request(app)
      .get(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .query({ page: 1, limit: 2 });

    expect(res.status).toBe(200);
    expect(res.body.data.files.length).toBeLessThanOrEqual(2);
    expect(res.body.data.pagination).toBeDefined();
    expect(res.body.data.pagination.limit).toBe(2);
  });

  it('should require authentication for file operations', async () => {
    // List files
    let res = await request(app)
      .get(`/api/v1/projects/${projectId}/files`);
    expect(res.status).toBe(401);

    // Upload file
    res = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .attach('file', Buffer.from('test'), 'test.txt');
    expect(res.status).toBe(401);
  });
});
