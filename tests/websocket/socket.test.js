const request = require('supertest');
const { io: Client } = require('socket.io-client');
const fs = require('fs');
const path = require('path');
const { app, startServer, stopServer } = require('../../src/index');
const database = require('../../src/models/database');

describe('WebSocket Messaging & File Events', () => {
  let serverRef;
  let ioRef;
  let db;
  let port;
  let leadToken;
  let memberToken;
  let projectId;
  let leadSocket;
  let memberSocket;

  beforeAll(async () => {
    const started = await startServer({ listenInTest: true });
    serverRef = started.server;
    ioRef = started.io;
    port = started.port;
    db = database.db;

    // Create lead and upgrade role
    await request(app).post('/api/v1/auth/register').send({
      email: 'ws-lead@test.com',
      password: 'password123',
      first_name: 'Lead',
      last_name: 'Socket',
    });
    db.prepare("UPDATE users SET role = 'team_lead' WHERE email = ?").run('ws-lead@test.com');
    let res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ws-lead@test.com', password: 'password123' });
    leadToken = res.body.data.token;

    // Create member
    res = await request(app).post('/api/v1/auth/register').send({
      email: 'ws-member@test.com',
      password: 'password123',
      first_name: 'Member',
      last_name: 'Socket',
    });
    memberToken = res.body.data.token;
    const memberId = res.body.data.user.id;

    // Create project
    res = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ name: 'WS Project', description: 'WebSocket coverage' });
    projectId = res.body.data.project.id;

    // Add member to project
    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ user_id: memberId });

    // Connect sockets
    leadSocket = new Client(`http://localhost:${port}`, {
      auth: { token: leadToken },
      transports: ['websocket'],
    });
    memberSocket = new Client(`http://localhost:${port}`, {
      auth: { token: memberToken },
      transports: ['websocket'],
    });

    await Promise.all([
      new Promise((resolve, reject) => {
        leadSocket.on('connect', resolve);
        leadSocket.on('connect_error', reject);
      }),
      new Promise((resolve, reject) => {
        memberSocket.on('connect', resolve);
        memberSocket.on('connect_error', reject);
      }),
    ]);

    // Join project room
    await Promise.all([
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Lead join timeout')), 3000);
        leadSocket.once('project:joined', () => {
          clearTimeout(timer);
          resolve();
        });
        leadSocket.emit('project:join', { projectId });
      }),
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Member join timeout')), 3000);
        memberSocket.once('project:joined', () => {
          clearTimeout(timer);
          resolve();
        });
        memberSocket.emit('project:join', { projectId });
      }),
    ]);
  });

  afterAll(async () => {
    if (leadSocket?.connected) {
      leadSocket.disconnect();
    }
    if (memberSocket?.connected) {
      memberSocket.disconnect();
    }
    if (ioRef) {
      ioRef.close();
    }
    if (serverRef?.listening) {
      await new Promise(resolve => serverRef.close(resolve));
    }
    await stopServer();
    if (db) {
      db.close();
    }
    // Clean uploads created during tests
    const uploadRoot = path.resolve(path.join(__dirname, '../test-uploads'));
    if (fs.existsSync(uploadRoot)) {
      fs.rmSync(uploadRoot, { recursive: true, force: true });
    }
  });

  it('broadcasts messages to project room members', async () => {
    const receivedByLead = new Promise(resolve => {
      leadSocket.once('message:new', resolve);
    });

    memberSocket.emit('message:send', { projectId, content: 'Hello via WS' });

    const payload = await receivedByLead;
    expect(payload.content).toBe('Hello via WS');
    expect(payload.project_id).toBe(projectId);
    expect(payload.email).toBeDefined();
  });

  it('rejects project join for non-members', async () => {
    // outsider user
    await request(app).post('/api/v1/auth/register').send({
      email: 'ws-outsider@test.com',
      password: 'password123',
      first_name: 'Out',
      last_name: 'Sider',
    });
    const outsiderLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ws-outsider@test.com', password: 'password123' });
    const outsiderToken = outsiderLogin.body.data.token;

    const outsiderSocket = new Client(`http://localhost:${port}`, {
      auth: { token: outsiderToken },
      transports: ['websocket'],
    });

    await new Promise((resolve, reject) => {
      outsiderSocket.on('connect', resolve);
      outsiderSocket.on('connect_error', reject);
    });

    const errorPayload = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No error emitted for unauthorized join')), 3000);
      outsiderSocket.once('error', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      outsiderSocket.emit('project:join', { projectId });
    });

    expect(errorPayload).toHaveProperty('message', 'Access denied to this project');
    outsiderSocket.disconnect();
  });

  it('emits file:uploaded to room on file upload', async () => {
    const fileUploaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('file:uploaded not received')), 5000);
      leadSocket.once('file:uploaded', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${memberToken}`)
      .attach('file', Buffer.from('hello world'), 'hello.txt')
      .field('description', 'WS file');

    const payload = await fileUploaded;
    expect(payload.project_id).toBe(projectId);
    expect(payload.original_name).toBe('hello.txt');
    expect(payload.description).toBe('WS file');
  });

  it('emits typing start/stop and returns online users', async () => {
    const typingStarted = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('typing:started not received')), 3000);
      leadSocket.once('typing:started', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    memberSocket.emit('typing:start', { projectId });
    const startedPayload = await typingStarted;
    expect(startedPayload.projectId).toBe(projectId);
    expect(startedPayload.user.email).toBe('ws-member@test.com');

    const onlineUsers = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('online users not received')), 3000);
      memberSocket.once('project:online-users', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      memberSocket.emit('project:online-users', { projectId });
    });

    expect(Array.isArray(onlineUsers.users)).toBe(true);
    expect(onlineUsers.users.length).toBeGreaterThanOrEqual(2);
  });

  it('emits typing:stopped event', async () => {
    const typingStopped = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('typing:stopped not received')), 3000);
      leadSocket.once('typing:stopped', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    memberSocket.emit('typing:stop', { projectId });
    const stoppedPayload = await typingStopped;
    expect(stoppedPayload.projectId).toBe(projectId);
    expect(stoppedPayload.user.email).toBe('ws-member@test.com');
  });

  it('handles project:leave event', async () => {
    // Create another user to test leave
    await request(app).post('/api/v1/auth/register').send({
      email: 'ws-leaver@test.com',
      password: 'password123',
      first_name: 'Leaver',
      last_name: 'Socket',
    });
    const leaverLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ws-leaver@test.com', password: 'password123' });
    const leaverToken = leaverLogin.body.data.token;
    const leaverId = leaverLogin.body.data.user.id;

    // Add to project
    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ user_id: leaverId });

    // Connect socket
    const leaverSocket = new Client(`http://localhost:${port}`, {
      auth: { token: leaverToken },
      transports: ['websocket'],
    });

    await new Promise((resolve, reject) => {
      leaverSocket.on('connect', resolve);
      leaverSocket.on('connect_error', reject);
    });

    // Join room
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Join timeout')), 3000);
      leaverSocket.once('project:joined', () => {
        clearTimeout(timer);
        resolve();
      });
      leaverSocket.emit('project:join', { projectId });
    });

    // Listen for user:left on lead socket
    const userLeft = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('user:left not received')), 3000);
      leadSocket.once('user:left', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    // Listen for project:left confirmation
    const leftConfirm = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('project:left not received')), 3000);
      leaverSocket.once('project:left', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    leaverSocket.emit('project:leave', { projectId });

    const [leftPayload, leftConfirmPayload] = await Promise.all([userLeft, leftConfirm]);

    expect(leftPayload.user.email).toBe('ws-leaver@test.com');
    expect(leftPayload.projectId).toBe(projectId);
    expect(leftConfirmPayload.projectId).toBe(projectId);

    leaverSocket.disconnect();
  });

  it('rejects message send when not in room', async () => {
    // Create socket that won't join the room
    await request(app).post('/api/v1/auth/register').send({
      email: 'ws-noroom@test.com',
      password: 'password123',
      first_name: 'NoRoom',
      last_name: 'Socket',
    });
    const noRoomLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ws-noroom@test.com', password: 'password123' });
    const noRoomToken = noRoomLogin.body.data.token;
    const noRoomId = noRoomLogin.body.data.user.id;

    // Add to project but don't join socket room
    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ user_id: noRoomId });

    const noRoomSocket = new Client(`http://localhost:${port}`, {
      auth: { token: noRoomToken },
      transports: ['websocket'],
    });

    await new Promise((resolve, reject) => {
      noRoomSocket.on('connect', resolve);
      noRoomSocket.on('connect_error', reject);
    });

    // Try to send message without joining room
    const errorPayload = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No error emitted')), 3000);
      noRoomSocket.once('error', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      noRoomSocket.emit('message:send', { projectId, content: 'Should fail' });
    });

    expect(errorPayload).toHaveProperty('message', 'Not in this project room');
    noRoomSocket.disconnect();
  });

  it('rejects connection with invalid token', async () => {
    const invalidSocket = new Client(`http://localhost:${port}`, {
      auth: { token: 'invalid-token-here' },
      transports: ['websocket'],
    });

    const error = await new Promise(resolve => {
      invalidSocket.on('connect_error', resolve);
      invalidSocket.on('connect', () => resolve(null));
    });

    expect(error).not.toBeNull();
    expect(error.message).toContain('Invalid token');
    invalidSocket.disconnect();
  });

  it('rejects connection without token', async () => {
    const noTokenSocket = new Client(`http://localhost:${port}`, {
      auth: {},
      transports: ['websocket'],
    });

    const error = await new Promise(resolve => {
      noTokenSocket.on('connect_error', resolve);
      noTokenSocket.on('connect', () => resolve(null));
    });

    expect(error).not.toBeNull();
    expect(error.message).toContain('Authentication required');
    noTokenSocket.disconnect();
  });

  it('notifies room when user joins', async () => {
    // Create joiner user
    await request(app).post('/api/v1/auth/register').send({
      email: 'ws-joiner@test.com',
      password: 'password123',
      first_name: 'Joiner',
      last_name: 'Socket',
    });
    const joinerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ws-joiner@test.com', password: 'password123' });
    const joinerToken = joinerLogin.body.data.token;
    const joinerId = joinerLogin.body.data.user.id;

    // Add to project
    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${leadToken}`)
      .send({ user_id: joinerId });

    // Listen for user:joined event
    const userJoined = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('user:joined not received')), 3000);
      leadSocket.once('user:joined', (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    // Connect and join
    const joinerSocket = new Client(`http://localhost:${port}`, {
      auth: { token: joinerToken },
      transports: ['websocket'],
    });

    await new Promise((resolve, reject) => {
      joinerSocket.on('connect', resolve);
      joinerSocket.on('connect_error', reject);
    });

    joinerSocket.emit('project:join', { projectId });

    const joinedPayload = await userJoined;
    expect(joinedPayload.user.email).toBe('ws-joiner@test.com');
    expect(joinedPayload.projectId).toBe(projectId);

    joinerSocket.disconnect();
  });
});
