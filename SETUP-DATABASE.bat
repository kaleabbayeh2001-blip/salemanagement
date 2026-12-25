@echo off
echo ================================================
echo  STIKA DMS — Database Setup
echo  Four P Trading PLC
echo ================================================
echo.
echo STEP 1: Generating Prisma Client...
cd /d "%~dp0backend"
call npx prisma generate
echo.
echo STEP 2: Running Database Migrations...
call npx prisma migrate dev --name init
echo.
echo STEP 3: Seeding Demo Data...
call npx ts-node prisma/seed.ts
echo.
echo ================================================
echo  Database setup complete!
echo.
echo  Demo Login Accounts:
echo  GM:          gm@stika.com      / Password123!
echo  Sales Person: sp1@stika.com    / Password123!
echo  Order Booker: ob1@stika.com    / Password123!
echo  Accountant:  acc@stika.com     / Password123!
echo  Storekeeper: store@stika.com   / Password123!
echo  Admin:       admin@stika.com   / Password123!
echo ================================================
pause
