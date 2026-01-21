# Innovate Hub API - Deployment Plan

## Overview
Deploy the innovate-hub-api backend to Render and connect it to WeWeb frontend.

---

## Phase 1: Deploy to Render

### Step 1: Create Render Web Service
1. In Render Dashboard, click **New > Web Service**
2. Connect your GitHub repository: `Johnobhoy88/innovate-hub-api`
3. Configure service settings:
   - **Name**: `innovate-hub-api`
   - **Region**: Oregon (or closest to your users)
   - **Branch**: `main`
   - **Runtime**: Node
   - **Build Command**: `npm ci`
   - **Start Command**: `npm start`

### Step 2: Configure Environment Variables
Set the following in Render Dashboard:

**Required:**
- `NODE_ENV` = `production`
- `JWT_SECRET` = `[GENERATE_YOUR_OWN - see command below]`
- `CORS_ORIGINS` = (will be set after getting WeWeb URL)

**Optional (defaults are fine):**
- `JWT_EXPIRES_IN` = `7d`
- `MAX_FILE_SIZE` = `10485760`
- `WS_PING_INTERVAL` = `25000`
- `WS_PING_TIMEOUT` = `5000`

### Step 3: Add Persistent Disk (for database & uploads)
- **Name**: `innovate-hub-data`
- **Mount Path**: `/data`
- **Size**: 1 GB (free tier)

**Environment variables for disk:**
- `DATABASE_PATH` = `/data/innovate-hub.db`
- `UPLOAD_PATH` = `/data/uploads`

### Step 4: Deploy
Click **Create Web Service** and wait for deployment to complete.

Your API will be live at: `https://innovate-hub-api.onrender.com`

### Database Schema

See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for complete table definitions and relationships.

**Tables:**
- `users` - User accounts with roles (team_lead, member)
- `projects` - Project entities
- `project_members` - User-project associations
- `messages` - Real-time chat messages
- `files` - Uploaded file metadata

---

## Phase 2: Connect WeWeb to API

### Step 1: Get Your API URL
After deployment, your API endpoint will be:
`https://innovate-hub-api.onrender.com`

### Step 2: Update CORS on Render
1. Go to Render Dashboard > innovate-hub-api > Environment
2. Add your WeWeb app URL to `CORS_ORIGINS`:
   - Example: `https://your-app.weweb.io`
   - Can use multiple: `https://app1.weweb.io,https://app2.weweb.io`

### Step 3: Configure WeWeb REST API Data Source

**In WeWeb Dashboard:**

1. Go to **Plugins** > **REST API** (or add it if not installed)

2. Create a new **REST API Collection** for authentication:
   - Name: `Auth API`
   - Base URL: `https://innovate-hub-api.onrender.com/api/v1`

3. Configure authentication endpoint:
   ```json
   {
     "endpoint": "/auth/login",
     "method": "POST",
     "headers": {
       "Content-Type": "application/json"
     },
     "body": {
       "email": "{{variable.email}}",
       "password": "{{variable.password}}"
     }
   }
   ```

4. Store the JWT token from response:
   - Response path: `token`
   - Store in: Global variable `authToken`

5. Create authenticated API calls:
   ```json
   {
     "headers": {
       "Content-Type": "application/json",
       "Authorization": "Bearer {{variable.authToken}}"
     }
   }
   ```

### Step 4: Create Collections for Data

**Projects Collection:**
```json
{
  "collectionName": "Projects",
  "dataSource": "REST API",
  "apiConfig": {
    "url": "https://innovate-hub-api.onrender.com/api/v1/projects",
    "method": "GET",
    "headers": {
      "Authorization": "Bearer {{variable.authToken}}"
    }
  }
}
```

**Messages Collection:**
```json
{
  "collectionName": "Messages",
  "dataSource": "REST API",
  "apiConfig": {
    "url": "https://innovate-hub-api.onrender.com/api/v1/projects/{{variable.projectId}}/messages",
    "method": "GET",
    "headers": {
      "Authorization": "Bearer {{variable.authToken}}"
    }
  }
}
```

### Step 5: Handle CORS Issues (if any)
If you encounter CORS errors in WeWeb:
- Enable "Proxy the request to bypass CORS issues" in your REST API configuration
- Note: This proxies through WeWeb servers but data is still visible client-side

---

## Phase 3: Test the Connection

### API Health Check
Test: `https://innovate-hub-api.onrender.com/health`
Expected: `{"status":"ok","timestamp":"..."}`

### Test Authentication
```bash
curl -X POST https://innovate-hub-api.onrender.com/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"lead@innovate.co","password":"password123"}'
```

Expected: `{"token":"...", "user":{...}}`

### Test Protected Endpoint
```bash
curl https://innovate-hub-api.onrender.com/api/v1/projects \
  -H "Authorization: Bearer YOUR_TOKEN_HERE"
```

---

## API Endpoints Reference

### Authentication
- `POST /api/v1/auth/register` - Register new user
- `POST /api/v1/auth/login` - Login and get JWT token
- `GET /api/v1/auth/me` - Get current user (requires auth)

### Projects
- `GET /api/v1/projects` - List user's projects (requires auth)
- `POST /api/v1/projects` - Create project (team_lead only)
- `GET /api/v1/projects/:id` - Get project details
- `PUT /api/v1/projects/:id` - Update project
- `DELETE /api/v1/projects/:id` - Delete project

### Messages
- `GET /api/v1/projects/:id/messages` - Get project messages
- `POST /api/v1/projects/:id/messages` - Send message

### Files
- `GET /api/v1/projects/:id/files` - List project files
- `POST /api/v1/projects/:id/files` - Upload file
- `DELETE /api/v1/projects/:id/files/:fileId` - Delete file

---

## Security Notes

1. **JWT Secret**: Generated cryptographically secure secret (64 bytes hex)
2. **CORS**: Configured to only allow your WeWeb domain
3. **HTTPS**: Render provides free SSL certificates
4. **Authentication**: All sensitive endpoints require JWT token
5. **Never expose**: Don't put private API keys in client-side WeWeb code

---

## Next Steps After Deployment

1. Test all API endpoints
2. Update demo credentials for production
3. Set up monitoring (Render provides free monitoring)
4. Configure custom domain (optional)
5. Set up backup strategy for database
6. Consider upgrading from free tier for production use

---

## Troubleshooting

**Issue**: CORS errors
**Solution**: Verify CORS_ORIGINS includes your WeWeb URL, enable proxy in WeWeb

**Issue**: Authentication fails
**Solution**: Check JWT_SECRET is set correctly, verify token format in Authorization header

**Issue**: Database/files lost after restart
**Solution**: Ensure persistent disk is mounted at /data with correct paths

**Issue**: Slow response times
**Solution**: Free tier has cold starts; consider upgrading to paid plan

---

Generated: 2026-01-05
