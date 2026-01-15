# Trial Task

## 🧠 Execution Principles

The aim of this exercise is to demonstrate how you think and build - not how well you can prompt an AI.

Please complete the task independently and avoid using tools such as ChatGPT, Claude, or similar AI assistants for ideas, advice, or execution.

You are encouraged to use:
* Official documentation for your chosen technologies
* Community forums and tutorials
* Stack Overflow and developer resources
* Other credible learning materials

Remember: The ultimate goal is to strengthen your own grasp of the fundamentals - so you can discern good solutions from bad, recognise when AI is wrong, and know when to take a different approach.

## 📖 Project Background

Innovate Co. is a growing consultancy with multiple project teams working simultaneously. Their teams are currently struggling with fragmented communication and file sharing. Project discussions happen across email threads, Slack channels, and shared drives, making it difficult to keep track of conversations, control access, and maintain real-time awareness of project updates.

As the company scales, this lack of centralised structure is creating inefficiency, security concerns, and collaboration bottlenecks. Team members waste time searching for messages, cannot easily share files within project context, and have no systematic way to manage who can create or access project spaces.

They have approached you to design a centralised project collaboration hub that brings real-time communication, secure file sharing, and role-based access control to their project management process.

## 🎯 Your Mission

Design and build a functional project collaboration platform in WeWeb that allows Innovate Co. to manage project teams with real-time communication and secure file sharing.

You may connect WeWeb to any backend of your choosing (e.g. Xano, Supabase, Firebase, custom Node.js API).

The solution should feel coherent, secure, and credible enough to be presented as a working proof of concept for the client.

You are expected to justify your chosen backend based on your design rationale, security requirements, and real-time functionality needs.

### ⚠️ Proposal Issues Identified

1. **Fragmented project communication**
   Team discussions are scattered across email, Slack, and other tools with no single source of truth for project conversations.

2. **No role-based project creation**
   Anyone can create new project spaces, leading to organisational chaos and lack of governance.

3. **Files disconnected from project context**
   Project files live in generic shared drives with no clear association to specific projects or metadata.

4. **No real-time updates**
   Team members must manually refresh to see new messages or files, reducing collaboration efficiency.

5. **Weak access control**
   No systematic way to ensure users only see projects they're assigned to, creating potential security and privacy issues.

6. **No file upload tracking**
   When files are shared, there's no metadata about who uploaded them, when, or which project they belong to.

## 📚 Learning Expectations

By completing this project, you should demonstrate:

✅ A clear relational data model supporting user-project associations and role hierarchies
✅ Implementation of role-based access control (Team Leads vs Members)
✅ Functional authentication and authorisation system
✅ Real-time messaging functionality using WebSockets or equivalent technology
✅ Secure file upload and retrieval with proper metadata tracking
✅ Conditional UI rendering based on authenticated user roles
✅ Real-time UI updates triggered by backend events
✅ API endpoint security with proper access restrictions
✅ Written justification for your backend and real-time architecture choices
✅ At least one enhancement that improves security, usability, or scalability

## 📝 For Assessor - Expected Outputs

*   🧱 **Data Model Overview** - Defined structure for users ↔ projects ↔ messages ↔ files, with documented relationships and security model
*   🌐 **Backend Integration** - Working connection to chosen backend with functional CRUD operations and real-time capabilities
*   🔐 **Role-Based Access Control** - Demonstrable difference between Team Lead and Member permissions
*   💬 **Real-Time Messaging** - Live message broadcasting within project channels without page refresh
*   📂 **File Management** - Upload, storage, and retrieval of files with metadata (uploader, timestamp, project association)
*   🚦 **UX States** - Implemented loading, empty, and error indicators throughout the application
*   🧭 **Navigation Logic** - Dynamic routing between projects and project detail views
*   💡 **Backend Justification** - Short written rationale for backend choice, particularly addressing real-time and file storage decisions
*   📄 **Technical Documentation** - PDF or Markdown including:
    *   Database schema with relationship diagram
    *   API endpoint reference (URL, method, parameters, security model)
    *   Real-time architecture explanation (WebSocket channels, event format)
    *   File upload workflow documentation
    *   RBAC implementation details
    *   Environment setup notes
    *   Brief reflection on your approach and challenges faced
*   ⚙️ **Enhancement Beyond Basics** - One additional feature or refinement demonstrating depth of understanding

## ✅ Submission Requirements

Provide the following:

**Backend Access:** Invite link or credentials to access your backend workspace

**WeWeb Application:** Published app URL with test credentials for both roles:
*   Team Lead account (can create projects)
*   Member account (cannot create projects)

**Documentation:** Single PDF or Markdown file containing all items listed in "Expected Outputs" above

**Optional:** Screenshots or screen recording walkthrough showing:
*   Role-based UI differences
*   Real-time messaging in action
*   File upload and retrieval
