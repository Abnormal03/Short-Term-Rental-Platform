require('dotenv').config();
const prisma = require('../config/db');

const PLACEHOLDERS = [
    ['32fd3e26-eeb5-4e82-8dcb-305a6400fbcd', 'first property'],
    ['10269e85-2494-4ea4-94a8-8cca3fe80707', 'second property'],
    ['8547b119-a1d3-4659-940c-9990a6cf71d6', 'thirs property'],
    ['2cafce0d-7cea-4d66-8287-e8c742ba7624', 'fourth property'],
];

const demoNames = [
    ['fcbf4402-fb7c-4b66-a9a9-c646aee36708', 'Hana Bekele'],
    ['df596a5c-cd24-4168-8441-88d250870e31', 'Daniel Morgan'],
    ['c6922935-abb1-44c8-bf76-e7bc0890c301', 'Amanuel Bekele'],
    ['4a885b88-ca9e-499b-b129-3e7aa85cab32', 'Maya Thompson'],
    ['fb35e4f1-69af-45f0-b945-057f2b89e7bd', 'Sofia Martin'],
];

const listings = [
    {
        title: 'Sunrise Courtyard House in Old Town', city: 'Harar', country: 'Ethiopia',
        description: 'A quiet, family-run guesthouse near Harar Jugol’s historic lanes. Enjoy a shaded courtyard, traditional coffee service, and an easy walk to the old town markets and museums.',
        price_per_night: 4200, amenities: ['Wi-Fi', 'Courtyard', 'Breakfast', 'Hot water', 'Airport transfer'],
        image: 'https://images.unsplash.com/photo-1602343168117-bb8ffe3e2e9f?auto=format&fit=crop&w=1400&q=85',
        host_id: 'fcbf4402-fb7c-4b66-a9a9-c646aee36708',
    },
    {
        title: 'Bahir Dar Lakeside Garden Retreat', city: 'Bahir Dar', country: 'Ethiopia',
        description: 'A relaxed garden stay a short drive from Lake Tana’s waterfront and boat departures. Rooms open onto leafy outdoor spaces, with breakfast and local trip planning available.',
        price_per_night: 6800, amenities: ['Wi-Fi', 'Garden', 'Breakfast', 'Lake access', 'Parking'],
        image: 'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1400&q=85',
        host_id: 'df596a5c-cd24-4168-8441-88d250870e31',
    },
    {
        title: 'Gondar Castle View Guesthouse', city: 'Gondar', country: 'Ethiopia',
        description: 'A welcoming guesthouse in Gondar with mountain air and views toward the historic Fasil Ghebbi area. A comfortable base for exploring the castles, churches, and local cafés.',
        price_per_night: 5100, amenities: ['Wi-Fi', 'Breakfast', 'Mountain view', 'Balcony', 'Laundry'],
        image: 'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1400&q=85',
        host_id: 'fcbf4402-fb7c-4b66-a9a9-c646aee36708',
    },
    {
        title: 'Addis Ababa Bole Garden Apartment', city: 'Addis Ababa', country: 'Ethiopia',
        description: 'A bright, furnished apartment in Bole with a private balcony and a practical layout for short city visits. Restaurants, shops, and airport connections are nearby.',
        price_per_night: 7400, amenities: ['Wi-Fi', 'Kitchen', 'Balcony', 'Workspace', 'Airport access'],
        image: 'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1400&q=85',
        host_id: 'df596a5c-cd24-4168-8441-88d250870e31',
    },
];

async function main() {
    if (process.env.CONFIRM_DEMO_DATA_REFRESH !== 'YES') {
        throw new Error('Refusing database writes. Set CONFIRM_DEMO_DATA_REFRESH=YES to continue.');
    }

    const result = await prisma.$transaction(async (tx) => {
        for (const [propertyId, expectedTitle] of PLACEHOLDERS) {
            const property = await tx.property.findUnique({ where: { property_id: propertyId }, select: { title: true, deleted_at: true } });
            if (!property || property.title !== expectedTitle) throw new Error(`Placeholder guard failed for ${propertyId}.`);
            if (!property.deleted_at) {
                await tx.property.update({ where: { property_id: propertyId }, data: { deleted_at: new Date() } });
            }
        }

        for (const [userId, name] of demoNames) {
            const user = await tx.user.findUnique({ where: { user_id: userId }, select: { Role: true } });
            if (!user || user.Role === 'ADMIN') throw new Error(`Demo account guard failed for ${userId}.`);
            await tx.user.update({ where: { user_id: userId }, data: { name } });
        }

        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        const from = new Date(today);
        from.setUTCDate(from.getUTCDate() + 1);
        const to = new Date(from);
        to.setUTCFullYear(to.getUTCFullYear() + 1);

        const created = [];
        for (const listing of listings) {
            const existing = await tx.property.findFirst({ where: { title: listing.title, deleted_at: null }, select: { property_id: true } });
            if (existing) {
                created.push({ property_id: existing.property_id, title: listing.title, already_present: true });
                continue;
            }
            const host = await tx.user.findUnique({ where: { user_id: listing.host_id }, select: { Role: true } });
            if (host?.Role !== 'HOST') throw new Error(`Listing host guard failed for ${listing.host_id}.`);
            const property = await tx.property.create({
                data: {
                    title: listing.title,
                    description: listing.description,
                    city: listing.city,
                    country: listing.country,
                    price_per_night: listing.price_per_night,
                    min_stay_duration: 1,
                    max_stay_duration: 30,
                    amenities: listing.amenities,
                    verification_status: 'APPROVED',
                    host_id: listing.host_id,
                    propertyImages: { create: { image_url: listing.image } },
                    availabilities: { create: { available_from: from, available_to: to } },
                },
                select: { property_id: true, title: true },
            });
            created.push(property);
        }

        return { softDeletedPlaceholderIds: PLACEHOLDERS.map(([id]) => id), created, renamedNonAdminDemoAccounts: demoNames.length };
    }, { timeout: 30000 });

    console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
