# API Security Documentation

## Authentication Flow

1. User registers or logs in via `/api/v1/auth/register` or `/api/v1/auth/login`
2. Server returns JWT token (valid for 7 days by default)
3. Client includes token in `Authorization: Bearer <token>` header
4. Server validates token on each protected request

## Role-Based Access Control (RBAC)

### Roles

| Role | Description |
|------|-------------|
| `team_lead` | Can create projects, manage members, full CRUD on all resources |
| `member` | Can view/participate in assigned projects, upload files, send messages |

### Endpoint Permissions

| Endpoint | team_lead | member | Notes |
|----------|-----------|--------|-------|
| `POST /projects` | Yes | No | Only team leads create projects |
| `GET /projects` | Yes | Yes | Members see only their projects |
| `POST /projects/:id/members` | Yes | No | Only team leads add members |
| `DELETE /projects/:id` | Yes | No | Only team leads delete projects |
| `POST /projects/:id/messages` | Yes | Yes | Must be project member |
| `POST /projects/:id/files` | Yes | Yes | Must be project member |
| `DELETE /projects/:id/files/:fileId` | Yes | Owner | Team lead or file uploader |

### RBAC Diagram

```
                    +-------------+
                    |   Request   |
                    +------+------+
                           |
                           v
                    +------+------+
                    | Auth Check  |
                    | (JWT Valid?)|
                    +------+------+
                           |
              +------------+------------+
              |                         |
              v                         v
        +-----------+            +-----------+
        |  No Token |            | Valid JWT |
        |  401      |            +-----------+
        +-----------+                  |
                                       v
                              +--------+--------+
                              | Role Check      |
                              | (team_lead/member)|
                              +--------+--------+
                                       |
                    +------------------+------------------+
                    |                                     |
                    v                                     v
            +---------------+                    +---------------+
            | team_lead     |                    | member        |
            | Full Access   |                    | Limited Access|
            +---------------+                    +---------------+
```

## File Access Restrictions

- Files belong to projects
- Only project members can view/download files
- Only file uploader or team_lead can delete files
- File uploads are validated for:
  - MIME type (whitelist)
  - File size (default 10MB max)
  - Stored with UUID filename to prevent path traversal

## Security Headers

Helmet.js provides:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 1; mode=block`
- `Strict-Transport-Security` (in production)

## Environment Security

| Variable | Security Notes |
|----------|----------------|
| `JWT_SECRET` | Must be cryptographically random, 64+ bytes |
| `CORS_ORIGINS` | Whitelist only trusted domains |
| `DATABASE_PATH` | Keep outside web root |
| `UPLOAD_PATH` | Keep outside web root, validate paths |
