# SecureGuard – Security Guard & Workforce Management System

SecureGuard is a full-stack workforce management platform designed to simplify security guard operations, employee management, site allocation, attendance tracking, payroll processing and client billing.

## Technology Stack

### Frontend
- React.js
- Vite
- Tailwind CSS
- React Router
- Axios
- Recharts
- Lucide React

### Backend
- Node.js
- Express.js
- Prisma ORM
- MySQL
- JWT Authentication
- bcrypt

### Integrations
- Razorpay – Planned for client invoice payments
- Cloudinary – Planned for private document storage

## Project Structure

```text
SecureGuard/
├── frontend/
├── backend/
│   ├── prisma/
│   ├── src/
│   ├── test/
│   └── docs/
├── .gitignore
└── README.md
```

## User Roles

- Super Admin
- Admin
- Supervisor
- Guard
- Client

## Current Development Status

- [x] Project structure and environment setup
- [x] Express backend foundation
- [x] MySQL and Prisma integration
- [x] JWT authentication and RBAC foundation
- [x] Account provisioning
- [x] Password management
- [x] Initial automated authentication tests
- [x] Employee management
- [x] Client and site management
- [x] Shift scheduling and guard assignments
- [x] Attendance and leave management
- [x] Incident reporting and status history
- [x] Employee document records and verification
- [x] Live dashboard summaries and role-scoped attendance and incident reports
- [x] Monthly salary drafts, approvals, and manual recording of guard payments
- [x] Invoice drafts, issuance, and client access to issued invoices

## Remaining Work

- [ ] **Client payments** — Add Razorpay checkout and payment webhook handling.
- [ ] **Private document storage** — Configure Cloudinary for private storage and enable authorized uploads and downloads with file type and size validation.
- [ ] **Production deployment** — Set up hosting, production environment configuration, and database provisioning. Verify the deployed frontend and API.
- [ ] **Release verification** — Run the MySQL integration suites against a dedicated test database and verify the main workflows across user roles.

## Local Development

### Backend

```bash
cd backend
npm install
```

Configure your local `.env` using `.env.example`, then run:

```bash
npm run dev
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Security

- Environment secrets are excluded from Git.
- Passwords are hashed using bcrypt.
- JWT authentication and role-based access control are implemented.
- Protected API routes validate current account permissions.

## Project Status

Under active development.
