# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x.x   | :white_check_mark: |

## Reporting a Vulnerability

We take security seriously. If you discover a security vulnerability, please follow these steps:

### Do NOT

- Open a public GitHub issue for security vulnerabilities
- Disclose the vulnerability publicly before it's been addressed

### Do

1. **Email the maintainers directly** with details of the vulnerability
2. Include:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
   - Any suggested fixes (optional)

### What to Expect

- **Acknowledgment**: Within 48 hours of your report
- **Initial Assessment**: Within 5 business days
- **Resolution Timeline**: Depends on severity
  - Critical: 24-48 hours
  - High: 1 week
  - Medium: 2 weeks
  - Low: Next release cycle

### After Resolution

- We will notify you when the fix is released
- You will be credited in the release notes (unless you prefer anonymity)
- We may request your review of the fix before public disclosure

## Security Best Practices

When deploying this application:

### Environment Variables

- **Never** commit `.env` files
- Use strong, randomly generated `JWT_SECRET` (64+ characters)
- Rotate secrets periodically
- Use environment-specific configurations

### Database

- Use file-based SQLite only for development/small deployments
- For production scale, consider PostgreSQL
- Regular backups
- Encrypt sensitive data at rest

### Network

- Always use HTTPS in production
- Configure CORS to allow only trusted origins
- Use a reverse proxy (nginx, Cloudflare) for additional protection
- Implement rate limiting

### Authentication

- JWT tokens expire after 7 days by default
- Consider shorter expiration for sensitive applications
- Implement token refresh mechanism for long sessions
- Log and monitor authentication failures

### File Uploads

- Validate file types server-side
- Scan uploaded files for malware (in production)
- Store uploads outside web root
- Use signed URLs for file access

## Security Headers

This application uses Helmet.js to set security headers:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 1; mode=block`
- `Strict-Transport-Security` (when using HTTPS)
- `Content-Security-Policy` (configurable)

## Dependencies

- Dependencies are automatically scanned via Dependabot
- Security advisories are monitored via GitHub Security Alerts
- Run `npm audit` regularly to check for vulnerabilities

## Incident Response

In case of a security incident:

1. Immediately revoke compromised credentials
2. Rotate JWT secrets
3. Review access logs
4. Notify affected users if data was compromised
5. Document the incident and response

## Contact

For security concerns, contact the maintainers directly through GitHub.
