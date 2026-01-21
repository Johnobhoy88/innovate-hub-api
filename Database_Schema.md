# Innovate Hub API - Database Schema

This document describes the database schema for the Innovate Hub API, including all tables, their relationships, and field definitions.

## Entity Relationship Diagram

The database consists of 6 main tables with the following relationships:

- **users** (1) → (*) **projects** (via `created_by`)
- **projects** (1) → (*) **project_members**
- **users** (1) → (*) **project_members**
- **projects** (1) → (*) **messages**
- **users** (1) → (*) **messages**
- **projects** (1) → (*) **files**
- **users** (1) → (*) **files** (via `uploaded_by`)
- **files** (1) → (*) **file_access**
- **users** (1) → (*) **file_access**

---

## Tables

### users

Stores user account information and authentication details.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | int | PK | Primary key |
| `email` | varchar | NOT NULL | User's email address |
| `password` | varchar | NOT NULL | Hashed password |
| `name` | varchar | NOT NULL | User's display name |
| `role` | varchar | NOT NULL | User role (e.g., 'member', 'team_lead') |
| `created_at` | timestamp | | Account creation timestamp |
| `updated_at` | timestamp | | Last update timestamp |
| `last_login` | timestamp | | Last login timestamp |

---

### projects

Stores project information.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | int | PK | Primary key |
| `name` | varchar | NOT NULL | Project name |
| `description` | text | | Project description |
| `created_by` | int | NOT NULL, FK → users.id | User who created the project |
| `created_at` | timestamp | | Creation timestamp |
| `updated_at` | timestamp | | Last update timestamp |

---

### project_members

Junction table linking users to projects they belong to.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | int | PK | Primary key |
| `project_id` | int | NOT NULL, FK → projects.id | Reference to project |
| `user_id` | int | NOT NULL, FK → users.id | Reference to user |
| `role` | varchar | NOT NULL | Member's role in the project |
| `joined_at` | timestamp | | When the user joined the project |
| `updated_at` | timestamp | | Last update timestamp |

---

### messages

Stores messages within projects.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | int | PK | Primary key |
| `project_id` | int | NOT NULL, FK → projects.id | Reference to project |
| `user_id` | int | NOT NULL, FK → users.id | Reference to message author |
| `content` | text | NOT NULL | Message content |
| `created_at` | timestamp | | Creation timestamp |
| `updated_at` | timestamp | | Last update timestamp |

---

### files

Stores file metadata for uploads within projects.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | int | PK | Primary key |
| `project_id` | int | NOT NULL, FK → projects.id | Reference to project |
| `uploaded_by` | int | NOT NULL, FK → users.id | Reference to uploader |
| `file_name` | varchar | NOT NULL | Original file name |
| `file_path` | varchar | NOT NULL | Storage path |
| `file_size` | int | | File size in bytes |
| `mime_type` | varchar | | MIME type of the file |
| `uploaded_at` | timestamp | | Upload timestamp |
| `updated_at` | timestamp | | Last update timestamp |

---

### file_access

Controls granular access permissions for files.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | int | PK | Primary key |
| `file_id` | int | NOT NULL, FK → files.id | Reference to file |
| `user_id` | int | NOT NULL, FK → users.id | Reference to user |
| `access_type` | varchar | NOT NULL | Type of access granted |
| `granted_at` | timestamp | | When access was granted |

---

## Relationships Summary

```
users ─────┬──────────────────────────────────────┐
           │                                      │
           │ 1:*                                  │ 1:*
           ▼                                      ▼
      projects ◄────────────────────────── project_members
           │                                      ▲
           │ 1:*                                  │ *:1
           ├──────────────────────────────────────┘
           │
           │ 1:*                    1:*
           ├─────────► messages ◄─────── users
           │
           │ 1:*                    1:*
           └─────────► files ◄───────── users
                         │
                         │ 1:*
                         ▼
                    file_access ◄─────── users
                                   *:1
```

---

*Schema diagram generated with [dbdiagram.io](https://dbdiagram.io)*
