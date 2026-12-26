# EduFlow CRM — Next.js + TypeScript Frontend (`web`)

Complete, responsive, module-wise frontend built with **Next.js 15 (App Router)**, **TypeScript**, and **Tailwind CSS**, wired directly to your Express 5 + Prisma backend API.

## Quick Start

1. Copy `.env.local.example` to `.env.local` and set your backend API URL (default `http://localhost:4000`):
   ```bash
   cp .env.local.example .env.local
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`. All `/api/*` requests are proxied through `next.config.ts` to your backend so cookies (`crm_access`, `crm_refresh`, `crm_csrf`, `crm_platform_access`) and CSRF headers work seamlessly on the same origin.

## Architecture & Connected Modules

- **Auth & Security** (`/login`, `/accept-invite`, `/reset-password`, `/settings/security`) — Login, MFA verify/setup/disable, Active Sessions, Change Password, Forgot/Reset Password
- **Dashboard Overview** (`/`) — Live KPI summary across Leads, Follow-ups, Admissions, and Payments
- **CRM & Leads** (`/leads`, `/follow-ups`, `/leads/import`) — KPIs, Add/Edit Lead modal (India phone validation), Bulk Assign & Bulk Status, Lead Detail Drawer (Activities, Quick Follow-ups, Register Student, Set Student Password), 4-step CSV Import Wizard
- **Admissions** (`/admissions`, `/admissions/applications`) — Funnel overview, Assigned colleges, Applications table, full slide-over detail drawer (Documents review, Exam/Interview, Visa & Invitation, Admission Letter PDF upload, Flight Ticket, Assignment & History, Withdraw & Replace)
- **Agents & Agent Students** (`/agents`, `/agents/students`) — Agents Directory CRUD + status toggle, Agent Students table, Add Student modal (DOB < today), CSV Import, Import Batches, Side-by-side Duplicate Review modal
- **Students & Student Portal** (`/students`, `/student-portal`) — Staff records with Cancel/Restore, Document review, Admission letter upload, Add Country modal; Student Portal with 5-step progress stepper, Documents, Letters, Payment Proofs & Flight Ticket
- **Payments Verification** (`/payments`) — Pending/Verified/Rejected queue + Split Proof Verification modal
- **Organization Hub** (`/organization`) — Tabbed Branches, Colleges, Employees + Invite, Roles & Permission Grants, Lookups
- **Webhooks & Integrations** (`/integrations`) — Meta, WhatsApp, Google Ads & Website endpoints
- **Platform Admin** (`/platform`) — Separate platform cookie login, tenant provisioning, SAAS/INTERNAL toggle, status toggle

## Design System
- Canvas: `#F7F8FA` · Cards: `#FFFFFF` · Borders: `#E8ECF2` · Accent: `#4F46E5`
- Reusable UI components in `src/components/ui/`: `Button`, `Card`, `KpiCard`, `Badge`, `StatusBadge`, `Input`, `Select`, `Textarea`, `Modal`, `Drawer`, `DataTable`, `Tabs`, `ToastProvider`
- Every source file is kept strictly under 1,000 lines.
