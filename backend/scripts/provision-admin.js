require('dotenv').config();
const prisma = require('../config/db');

async function main() {
    const clerkId = process.env.ADMIN_CLERK_ID;
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    if (process.env.CONFIRM_ADMIN_PROVISIONING !== 'YES' || !clerkId || !email) {
        throw new Error('Set ADMIN_CLERK_ID, ADMIN_EMAIL, and CONFIRM_ADMIN_PROVISIONING=YES explicitly.');
    }
    const user = await prisma.user.findFirst({ where: { Clerk_id: clerkId, email } });
    if (!user) throw new Error('No matching Clerk-synced user was found; create and sync the account first.');
    const updated = await prisma.user.update({
        where: { user_id: user.user_id },
        data: { Role: 'ADMIN', account_status: 'ACTIVE' },
        select: { user_id: true, Clerk_id: true, email: true, Role: true },
    });
    console.log(JSON.stringify({ message: 'Admin role assigned', user: updated }));
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
