# Innovate Hub API

[![CI](https://github.com/Johnobhoy88/innovate-hub-api/actions/workflows/ci.yml/badge.svg)](https://github.com/Johnobhoy88/innovate-hub-api/actions/workflows/ci.yml)
[![Security](https://github.com/Johnobhoy88/innovate-hub-api/actions/workflows/security.yml/badge.svg)](https://github.com/Johnobhoy88/innovate-hub-api/actions/workflows/security.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Project collaboration API with real-time messaging, file sharing, and role-based access control.

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Backend** | Express.js + Node.js |
| **Database** | SQLite (sql.js) |
| **Real-time** | Socket.io |
| **Deployment** | [Render](https://render.com) |
| **Frontend** | [WeWeb](https://www.weweb.io) (separate repo) |

## Features

- **Authentication** - JWT-based auth with secure password hashing
- **Role-Based Access Control** - Team leads and members with granular permissions
- **Real-Time Messaging** - Socket.io powered chat with typing indicators
- **File Management** - Secure file upload/download with type validation
- **Project Collaboration** - Create, manage, and collaborate on projects

## Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/YOUR_USERNAME/innovate-hub-api.git
cd innovate-hub-api

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# Edit .env with your settings (especially JWT_SECRET!)

# 4. Start the server
npm run dev
```

The API will be available at `http://localhost:3000`.

## Environment Variables

| Variable         | Required | Default                  | Description                                              |
| ---------------- | -------- | ------------------------ | -------------------------------------------------------- |
| `PORT`           | No       | `3000`                   | Server port                                              |
| `NODE_ENV`       | No       | `development`            | Environment mode                                         |
| `JWT_SECRET`     | **Yes**  | -                        | Secret for JWT signing (use crypto random in production) |
| `JWT_EXPIRES_IN` | No       | `7d`                     | Token expiration time                                    |
| `DATABASE_PATH`  | No       | `./data/innovate-hub.db` | SQLite database path                                     |
| `CORS_ORIGINS`   | No       | `localhost`              | Comma-separated allowed origins                          |
| `MAX_FILE_SIZE`  | No       | `10485760`               | Max upload size in bytes (10MB)                          |
| `UPLOAD_PATH`    | No       | `./uploads`              | File upload directory                                    |

### Generating a Secure JWT Secret

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

## API Endpoints

### Authentication

| Method | Endpoint                | Description         |
| ------ | ----------------------- | ------------------- |
| `POST` | `/api/v1/auth/register` | Register new user   |
| `POST` | `/api/v1/auth/login`    | Login and get token |
| `GET`  | `/api/v1/auth/me`       | Get current user    |

### Projects

| Method   | Endpoint               | Description                     |
| -------- | ---------------------- | ------------------------------- |
| `GET`    | `/api/v1/projects`     | List user's projects            |
| `POST`   | `/api/v1/projects`     | Create project (team_lead only) |
| `GET`    | `/api/v1/projects/:id` | Get project details             |
| `PUT`    | `/api/v1/projects/:id` | Update project                  |
| `DELETE` | `/api/v1/projects/:id` | Delete project                  |

### Messages

| Method | Endpoint                        | Description          |
| ------ | ------------------------------- | -------------------- |
| `GET`  | `/api/v1/projects/:id/messages` | Get project messages |
| `POST` | `/api/v1/projects/:id/messages` | Send message         |

### Files

| Method   | Endpoint                             | Description        |
| -------- | ------------------------------------ | ------------------ |
| `GET`    | `/api/v1/projects/:id/files`         | List project files |
| `POST`   | `/api/v1/projects/:id/files`         | Upload file        |
| `DELETE` | `/api/v1/projects/:id/files/:fileId` | Delete file        |

### Health

| Method | Endpoint  | Description           |
| ------ | --------- | --------------------- |
| `GET`  | `/health` | Health check endpoint |

## WebSocket Events

Connect to the WebSocket server with authentication:

```javascript
const socket = io('https://your-api.com', {
  auth: { token: 'your-jwt-token' },
});
```

### Events

- `project:join` / `project:leave` - Join/leave project rooms
- `message:new` / `message:updated` / `message:deleted` - Message events
- `file:uploaded` / `file:deleted` - File events
- `typing:start` / `typing:stop` - Typing indicators
- `project:online-users` - Online users list

### Example API Calls

**Login:**
```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"lead@innovate.co","password":"password123"}'
```

**Get Projects (authenticated):**
```bash
curl http://localhost:3000/api/v1/projects \
  -H "Authorization: Bearer YOUR_TOKEN_HERE"
```

**Send Message:**
```bash
curl -X POST http://localhost:3000/api/v1/projects/1/messages \
  -H "Authorization: Bearer YOUR_TOKEN_HERE" \
  -H "Content-Type: application/json" \
  -d '{"content":"Hello team!"}'
```

### WebSocket Connection Example

```javascript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', {
  auth: { token: 'your-jwt-token' }
});

socket.on('connect', () => {
  console.log('Connected');
  socket.emit('project:join', { projectId: 1 });
});

socket.on('message:new', (message) => {
  console.log('New message:', message);
});

socket.emit('message:send', {
  projectId: 1,
  content: 'Hello via WebSocket!'
});
```

## Development

```bash
# Run in development mode (with hot reload)
npm run dev

# Run linting
npm run lint

# Fix linting issues
npm run lint:fix

# Format code
npm run format

# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run specific test suites
npm run test:unit
npm run test:integration
```

## Testing

The project includes comprehensive test coverage:

- **Unit Tests** - Individual function and module tests
- **Integration Tests** - API endpoint and database tests
- **WebSocket Tests** - Real-time functionality tests

```bash
# Run tests with coverage report
npm test

# Coverage report will be in ./coverage/
```

## Deployment

### Render (Recommended)

1. Fork/push this repo to GitHub
2. Connect to [Render](https://render.com)
3. Create a new Web Service from the repo
4. Set environment variables in Render dashboard:
   - `JWT_SECRET` (required - generate secure secret)
   - `CORS_ORIGINS` (your frontend domain)
5. Deploy!

The included `render.yaml` provides infrastructure-as-code configuration.

### Manual Deployment

```bash
# Install production dependencies only
npm ci --production

# Set NODE_ENV
export NODE_ENV=production

# Start the server
npm start
```

## Project Structure

```
innovate-hub-api/
├── src/
│   ├── config/         # Configuration management
│   ├── middleware/     # Express middleware (auth, validation)
│   ├── models/         # Database models and schema
│   ├── routes/         # API route handlers
│   ├── websocket/      # Socket.io handlers
│   └── index.js        # Application entry point
├── tests/
│   ├── unit/           # Unit tests
│   ├── integration/    # Integration tests
│   └── websocket/      # WebSocket tests
├── .github/
│   └── workflows/      # CI/CD pipelines
└── .husky/             # Git hooks
```

## Security

- All passwords are hashed using bcrypt
- JWT tokens for stateless authentication
- Helmet.js for security headers
- Input validation on all endpoints
- CORS configuration for allowed origins
- Rate limiting recommended for production

See [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflow and guidelines.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Demo Credentials

For development/testing only:

| Role      | Email                | Password      |
| --------- | -------------------- | ------------- |
| Team Lead | `lead@innovate.co`   | `password123` |
| Member    | `member@innovate.co` | `password123` |

**Note:** Demo data is seeded automatically on first run. Never use these credentials in production.
