const { HttpError, publicErrorMessage } = require('../utils/httpErrors');
const { createBooking, cancelBook, propertyBookings, paymentSuccessfulFail, attachTransactionRef, confirmedBookings, guestBookings, bookingDetail, confirmGuestBookingPayment, retryGuestBookingPayment } = require("../services/Booking.service");
const { getAuth } = require('@clerk/express');
const { initializePayment } = require("../services/Chapa.service");
const { requireObject } = require('../utils/validation');

const addBooking = async (req, res) => {
    try {
        const { propertyId } = req.params;
        const { userId } = getAuth(req);
        const { booking, paymentDetail } = requireObject(req.body);
        const parseDate = (value) => {
            if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(NaN);
            const [year, month, day] = value.split('-').map(Number);
            const date = new Date(Date.UTC(year, month - 1, day));
            return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : new Date(NaN);
        };
        const checkIn = parseDate(booking?.checkInDate);
        const checkOut = parseDate(booking?.checkOutDate);
        const validPaymentMethods = ['telebirr', 'cbe', 'awash'];

        if (!booking || !booking.checkInDate || !booking.checkOutDate || !booking.paymentMethod ||
            !paymentDetail?.email || !paymentDetail?.first_name || !paymentDetail?.phone_number ||
            !Number.isFinite(checkIn.getTime()) || !Number.isFinite(checkOut.getTime()) || checkIn >= checkOut ||
            !Number.isInteger(Number(booking.guests)) || Number(booking.guests) < 1 ||
            !validPaymentMethods.includes(String(booking.paymentMethod).toLowerCase())) {
            throw new HttpError(400, 'Booking details are invalid. Check dates, guests, contact details, and payment method.');
        }

        const newBooking = await createBooking(booking, userId, propertyId);

        if (!newBooking) throw new HttpError(400, 'Unable to book property.');

        const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
        const returnUrl = `${frontendUrl}/bookings/${newBooking.booking_id}/confirmation`;
        const initialize = await initializePayment({ ...paymentDetail, price: newBooking.total_price }, returnUrl);

        if (!initialize.success) {
            await paymentSuccessfulFail(newBooking.booking_id, false);
            throw new HttpError(502, 'Payment provider could not initialize checkout. The booking was cancelled.');
        }

        let paymentUpdated;
        try {
            paymentUpdated = await attachTransactionRef(newBooking.booking_id, newBooking.payment.payment_id, initialize.tx_ref);
        } catch (error) {
            console.error('Unable to persist initialized checkout reference:', error.message);
            throw new HttpError(503, 'Checkout is temporarily unavailable. The pending booking will expire automatically.');
        }

        return res.status(200).json({ success: true, booking: paymentUpdated, checkout_url: initialize.checkout_url.checkout_url });
    } catch (error) {
        const status = error instanceof HttpError ? error.status : 500;
        return res.status(status).json({ success: false, message: publicErrorMessage(error, undefined, req), requestId: req.requestId });
    }
}


const cancelBooking = async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { userId } = getAuth(req);
        // BUG FIX: `body` could be null, then `body.reason` throws a TypeError — use optional chaining
        const reason = req.body?.reason ?? null;

        const canceledBooking = await cancelBook(bookingId, userId, reason);

        if (canceledBooking) {
            return res.status(200).json({ success: true, canceledBooking });
        }
        return res.status(400).json({ success: false, message: 'Unable to cancel booking.' });
    } catch (error) {
        const status = error.status || 500;
        return res.status(status).json({ success: false, message: publicErrorMessage(error, undefined, req), requestId: req.requestId });
    }
}


const getPropertyBookings = async (req, res) => {
    try {
        const { propertyId } = req.params;
        const { userId } = getAuth(req);
        const { page, limit } = req.query;

        const { bookings, count } = await propertyBookings(propertyId, userId, Number(page) || 1, Number(limit) || 20);

        if (bookings) {
            return res.status(200).json({ success: true, bookings, count });
        }
        return res.status(400).json({ success: false, message: 'Something went wrong while fetching bookings.' });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const getConfirmedBookings = async (req, res) => {
    try {
        const { propertyId } = req.params;
        const { userId } = getAuth(req);
        const { page, limit } = req.query;

        const { bookings, count } = await confirmedBookings(propertyId, userId, Number(page) || 1, Number(limit) || 20);

        if (bookings) {
            return res.status(200).json({ success: true, bookings, count });
        }
        return res.status(400).json({ success: false, message: 'Something went wrong while fetching bookings.' });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}


const paymentSuccessFail = async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { paymentStatus } = req.body;
        const success = paymentStatus === 'SUCCESS';

        const updatedBooking = await paymentSuccessfulFail(bookingId, success);

        if (updatedBooking) {
            return res.status(200).json({ success: true, updatedBooking });
        }

        return res.status(400).json({ success: false, message: 'Unable to update payment status.' });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const myBookings = async (req, res) => {
    try {
        const { userId } = getAuth(req);

        const bookings = await guestBookings(userId);

        if (bookings) {
            return res.status(200).json({ success: true, bookings });
        }
        return res.status(400).json({ success: false, message: 'Unable to fetch bookings.' });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const guestDetailBooking = async (req, res) => {
    try {
        const { userId } = getAuth(req);
        const { bookingId } = req.params;

        const booking = await bookingDetail(bookingId, userId);

        if (booking) {
            return res.status(200).json({ success: true, booking });
        }
        return res.status(400).json({ success: false, message: 'Unable to fetch booking.' });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const retryGuestPayment = async (req, res) => {
    try {
        const { userId } = getAuth(req);
        const body = req.body ? requireObject(req.body) : {};
        const result = await retryGuestBookingPayment(req.params.bookingId, userId, body.paymentDetails ? requireObject(body.paymentDetails, 'Payment details') : {});
        if (!result) return res.status(404).json({ success: false, message: 'Booking not found.' });
        return res.status(200).json({ success: true, ...result });
    } catch (error) {
        return res.status(400).json({ success: false, message: publicErrorMessage(error, 'Unable to retry payment.', req) });
    }
}
const confirmGuestBooking = async (req, res) => {
    try {
        const { userId } = getAuth(req);
        const { bookingId } = req.params;
        const result = await confirmGuestBookingPayment(bookingId, userId, req.query.return_status);
        if (!result) return res.status(404).json({ success: false, message: 'Booking not found.' });
        return res.status(200).json({ success: true, ...result });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, 'Unable to confirm booking payment.', req) });
    }
}

module.exports = { addBooking, cancelBooking, getPropertyBookings, paymentSuccessFail, getConfirmedBookings, myBookings, guestDetailBooking, confirmGuestBooking, retryGuestPayment }
