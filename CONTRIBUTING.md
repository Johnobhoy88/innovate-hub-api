# Contributing to Innovate Hub API

Thank you for your interest in contributing! This document provides guidelines and workflows for contributing to the project.

## Code of Conduct

- Be respectful and inclusive
- Focus on constructive feedback
- Help others learn and grow

## Development Setup

### Prerequisites

- Node.js 18+
- npm 9+
- Git

### Getting Started

```bash
# Clone the repository
git clone https://github.com/Johnobhoy88/innovate-hub-api.git
cd innovate-hub-api

# Install dependencies
npm install

# Set up environment
cp .env.example .env

# Run in development mode
npm run dev

# Run tests to verify setup
npm test
```

## Development Workflow

### Branch Naming

Use descriptive branch names with prefixes:

- `feat/` - New features
- `fix/` - Bug fixes
- `docs/` - Documentation changes
- `refactor/` - Code refactoring
- `test/` - Test additions/changes
- `chore/` - Maintenance tasks

Examples:

- `feat/add-user-avatars`
- `fix/message-pagination`
- `docs/api-examples`

### Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

**Types:**

- `feat` - New feature
- `fix` - Bug fix
- `docs` - Documentation
- `style` - Formatting (no code change)
- `refactor` - Code restructuring
- `perf` - Performance improvement
- `test` - Adding/updating tests
- `chore` - Maintenance
- `ci` - CI/CD changes

**Examples:**

```
feat(auth): add password reset functionality

fix(messages): resolve pagination offset bug

docs(readme): add deployment instructions

test(projects): add integration tests for CRUD operations
```

### Pre-commit Hooks

The project uses Husky for git hooks:

- **pre-commit**: Runs ESLint and Prettier on staged files
- **commit-msg**: Validates commit message format
- **pre-push**: Runs full test suite

If a hook fails, fix the issues before committing.

## Code Style

### General Guidelines

- Use ES6+ features
- Prefer `const` over `let`, avoid `var`
- Use async/await over callbacks
- Add JSDoc comments for public functions
- Keep functions small and focused

### ESLint & Prettier

Code style is enforced automatically:

```bash
# Check for issues
npm run lint

# Auto-fix issues
npm run lint:fix

# Format code
npm run format
```

### File Organization

```
src/
├── config/         # Configuration files
├── middleware/     # Express middleware
├── models/         # Database models
├── routes/         # Route handlers
├── websocket/      # Socket.io handlers
└── index.js        # Entry point
```

## Testing

### Running Tests

```bash
# All tests with coverage
npm test

# Watch mode
npm run test:watch

# Specific suites
npm run test:unit
npm run test:integration
```

### Writing Tests

- Place tests in `tests/` directory
- Mirror the `src/` structure
- Name files `*.test.js`
- Use descriptive test names

**Example:**

```javascript
describe('Auth Routes', () => {
  describe('POST /api/v1/auth/login', () => {
    it('should return token for valid credentials', async () => {
      // Test implementation
    });

    it('should return 401 for invalid password', async () => {
      // Test implementation
    });
  });
});
```

### Coverage Requirements

- Aim for 80%+ code coverage
- All new features must include tests
- Bug fixes should include regression tests

## Pull Request Process

### Before Submitting

1. Create a feature branch from `main`
2. Make your changes
3. Run `npm run validate` (lint + test)
4. Commit with conventional commit messages
5. Push to your fork

### PR Guidelines

1. **Title**: Use conventional commit format
2. **Description**: Explain what and why
3. **Link Issues**: Reference related issues
4. **Screenshots**: Include for UI changes
5. **Breaking Changes**: Clearly document

### PR Template

```markdown
## Description

Brief description of changes

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation update

## Testing

- [ ] Tests pass locally
- [ ] New tests added
- [ ] Coverage maintained

## Checklist

- [ ] Code follows style guidelines
- [ ] Self-review completed
- [ ] Documentation updated
```

### Review Process

1. Automated checks must pass
2. At least one maintainer approval required
3. All conversations resolved
4. Branch is up-to-date with main

## Reporting Issues

### Bug Reports

Include:

- Clear description
- Steps to reproduce
- Expected vs actual behavior
- Environment details
- Error messages/logs

### Feature Requests

Include:

- Use case description
- Proposed solution
- Alternatives considered
- Willingness to implement

## Questions?

- Check existing issues and discussions
- Review documentation
- Ask in discussions for general questions

Thank you for contributing!
