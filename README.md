<<<<<<< HEAD
# STIKA Distribution Management System
### Four P Trading PLC — Apex Confectionery PLC

A production-ready, full-stack distribution management platform built for multi-brand, multi-SKU field sales operations.

---

## Quick Start

### Prerequisites
- Node.js 18+
- PostgreSQL 14+

### 1. Backend Setup

```bash
cd backend

# Copy environment file
copy .env.example .env

# Edit .env and set your PostgreSQL connection string
# DATABASE_URL="postgresql://username:password@localhost:5432/stika_dms"

# Install dependencies
npm install

# Generate Prisma client
npm run db:generate

# Run database migrations
npm run db:migrate

# Seed demo data
npm run db:seed

# Start backend
npm run dev
```

Backend runs at: http://localhost:3001

### 2. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start frontend
npm run dev
```

Frontend runs at: http://localhost:5173

---

## Demo Login Accounts

| Role | Email | Password |
|------|-------|----------|
| General Manager | gm@stika.com | Password123! |
| Sales Person | sp1@stika.com | Password123! |
| Order Booker | ob1@stika.com | Password123! |
| Accountant | acc@stika.com | Password123! |
| Storekeeper | store@stika.com | Password123! |
| System Admin | admin@stika.com | Password123! |

---

## System Architecture

```
stika-dms/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma     ← Full database schema
│   │   └── seed.ts           ← Demo data seeder
│   └── src/
│       ├── server.ts         ← Express entry point
│       ├── config/           ← Database client
│       ├── middleware/        ← Auth, error handling
│       ├── modules/
│       │   ├── auth/         ← JWT login, refresh, logout
│       │   ├── users/        ← User management
│       │   ├── brands/       ← Brand master
│       │   ├── products/     ← Product & SKU management
│       │   ├── outlets/      ← Outlet master + visits
│       │   ├── routes/       ← Territory & route management
│       │   ├── orders/       ← Order booking + status workflow
│       │   ├── deliveries/   ← Delivery confirm/fail/follow-up
│       │   ├── inventory/    ← GRN, GIN, FEFO, adjustments
│       │   ├── cash/         ← Cash records & reconciliation
│       │   ├── reports/      ← All KPIs and reports
│       │   └── audit/        ← Audit trail
│       └── utils/
└── frontend/
    └── src/
        ├── pages/
        │   ├── auth/         ← Login
        │   ├── gm/           ← GM Dashboard
        │   ├── orderbooker/  ← OB Dashboard, Create Order, Follow-up
        │   ├── salesperson/  ← SP Dashboard, Deliveries, Cash
        │   ├── accountant/   ← Finance Dashboard
        │   ├── storekeeper/  ← Warehouse, GRN, GIN
        │   ├── admin/        ← Users, Products, Outlets, Routes
        │   └── reports/      ← All Reports
        ├── api/              ← Axios client with auth interceptors
        ├── store/            ← Zustand auth state (persisted)
        └── types/            ← Full TypeScript types
```

---

## Key Business Flows

### Order Booking (Day N — Order Booker)
1. OB visits outlet → Records visit
2. OB creates order → Status: SUBMITTED
3. Manager confirms → Status: APPROVED
4. System creates delivery assignment

### Delivery (Day N+1 — Sales Person)  
1. SP receives approved GIN from Storekeeper
2. SP loads stock and follows route
3. SP confirms delivery → Status: DELIVERED
4. SP records failed delivery → requires failure reason → Status: FAILED

### Order Booker Follow-up (Day N+1)
1. OB views previous day's orders
2. OB sees delivery status for each
3. For FAILED deliveries → OB contacts outlet and records follow-up

### Cash Reconciliation (Daily — Accountant)
1. SP records cash collected + deposited
2. Accountant reviews variances
3. Accountant reconciles each record

### Goods Movement (Storekeeper)
1. Receive goods → GRN created → Stock increased (FEFO batch)
2. Issue goods → GIN created → Awaiting approval
3. GM/Accountant approves → Stock deducted

---

## Role Permissions Summary

| Feature | GM | SP | OB | ACC | Store | Admin |
|---------|----|----|-----|-----|-------|-------|
| Create Orders | — | — | ✓ | — | — | ✓ |
| Confirm Delivery | — | ✓ | — | — | — | ✓ |
| Follow Up Failures | View | — | ✓ | — | — | ✓ |
| Approve GIN | ✓ | — | — | ✓ | — | ✓ |
| Issue GIN | — | — | — | — | ✓ | ✓ |
| Cash Records | View | ✓ | — | ✓ | — | ✓ |
| All Reports | ✓ | Own | Own | Finance | Stock | ✓ |
| User Management | — | — | — | — | — | ✓ |

---

## Configurable — Not Hard-coded

The system is fully configurable:

- **Products:** Any brand, any SKU, any variant
- **Pieces/Box:** Set per product (default 100)
- **Boxes/Carton:** Set per product (default 12)
- **Selling & Purchase Price:** Per SKU, changeable any time
- **Outlet Classification:** A/B/C configurable
- **Routes & Territories:** Fully manageable
- **KPI Targets:** Configurable per role

Current STIKA products are seeded as demo data, not hard-coded in logic.
=======
# stica-dms
>>>>>>> d22b005bb891d687d563249433f02f275f1e812b
