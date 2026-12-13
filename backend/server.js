require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');

const { clerkMiddleware, requireAuth } = require('@clerk/express');
const { syncUser } = require('./controllers/Auth.controller');

const propertyRoutes = require('./routes/Properties.route');
const bookingRoutes = require('./routes/Booking.route');
const userRoutes = require('./routes/User.route');
const disputeRoutes = require('./routes/Dispute.route');
const AuthRoute = require('./routes/Auth.route');


const { handleUpdate } = require('./controllers/Chapa.controller');
const prisma = require('./config/db');
const { expireStalePendingBookings } = require('./services/Booking.service');

const app = express();

app.use((req, res, next) => {
    req.requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
});

app.use(clerkMiddleware());

// BUG FIX: cors() must be registered before express.json() so pre-flight OPTIONS
// requests are handled before any body-parsing middleware runs.
app.use(cors({
    origin: [...new Set([
        ...(process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174')
            .split(',').map((origin) => origin.trim()).filter(Boolean),
    ])],
    credentials: true,
}));

// Webhook routes use raw body — must be registered before express.json()
app.post('/webhooks/clerk', express.raw({ type: "application/json" }), syncUser);
app.get('/webhooks/chapa', handleUpdate);
app.post('/webhooks/chapa', express.raw({ type: "application/json" }), handleUpdate);

app.use(express.json({ limit: '1mb' }));

// Properties route (public)
app.use('/api/v1/properties', propertyRoutes);

// Protected routes
app.use('/api/v1/auth', AuthRoute)
app.use('/api/v1/bookings', bookingRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/disputes', disputeRoutes);

// Health check
app.get('/', (req, res) => {
    return res.status(200).json({ success: true, message: 'Server is running.' });
});

app.use((req, res, next) => {
    const error = new Error(`Route not found - ${req.originalUrl}`);
    error.status = 404;
    next(error);
});

app.use((err, req, res, next) => {
    console.error(JSON.stringify({
        level: 'error',
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        status: err.status || 500,
        message: err.message,
    }));
    const statusCode = err.status || 500;
    res.status(statusCode).json({
        success: false,
        message: statusCode < 500 ? err.message : 'An unexpected error occurred.',
        requestId: req.requestId,
    });
});

app.listen(process.env.PORT || 3000, () => {
    console.log('Listening on port:', process.env.PORT || 3000);
});

const expirePending = async () => {
    try {
        const count = await expireStalePendingBookings(Number(process.env.PENDING_BOOKING_TTL_MINUTES) || 30);
        if (count) console.log(JSON.stringify({ level: 'info', event: 'stale_bookings_expired', count }));
    } catch (error) {
        console.error(JSON.stringify({ level: 'error', event: 'stale_booking_expiry_failed', message: error.message }));
    }
};
expirePending();
const expiryTimer = setInterval(expirePending, 5 * 60 * 1000);
expiryTimer.unref();

process.on('SIGTERM', async () => {
    clearInterval(expiryTimer);
    await prisma.$disconnect();
    process.exit(0);
});
