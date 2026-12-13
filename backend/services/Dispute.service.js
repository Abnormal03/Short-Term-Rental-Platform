const prisma = require("../config/db");
const { refund } = require("./Chapa.service");

const raiseDisputeService = async (bookingId, clerkId, reason) => {
    try {
        return await prisma.$transaction(async (tx) => {

            // check if the status of booking is confirmed+paid...
            const booking = await tx.booking.findUnique({
                where: {
                    booking_id: bookingId,
                }, include: {
                    user: true,
                    property: {
                        select: {
                            host_id: true,
                            host: { select: { Clerk_id: true } }
                        }
                    }
                }
            })

            if (!booking) {
                throw new Error('Booking not found');
            }

            if (booking.booking_status !== "CONFIRMED") {
                throw new Error('Dispute can only be raised for confirmed bookings');
            }

            //check if the useris the guest or host of the booking...
            if (booking.user.Clerk_id !== clerkId && booking.property.host.Clerk_id !== clerkId) {
                throw new Error('Only guest or host of the booking can raise a dispute');
            }
            const raisingUser = booking.user.Clerk_id === clerkId
                ? booking.user
                : await tx.user.findUnique({ where: { Clerk_id: clerkId }, select: { user_id: true } });

            //check for an open existing dispute for the booking...
            const exists = await tx.dispute.findFirst({
                where: {
                    booking_id: bookingId,
                    status: 'OPEN'
                }
            })

            if (exists) {
                throw new Error('An open dispute already exists for this booking');
            }

            const dispute = await tx.dispute.create({
                data: { booking_id: bookingId, raised_by: raisingUser.user_id, reason }
            });

            await tx.booking.update({
                where: {
                    booking_id: bookingId
                },
                data: {
                    booking_status: "DISPUTED"
                }
            })

            return dispute;
        })
    } catch (error) {
        console.error('Error raising dispute:', error.message);
        throw new Error(error.message);
    }
}


const resolveDisputeService = async (disputeId, resolution, action) => {
    try {
        const prepared = await prisma.$transaction(async (tx) => {
            const dispute = await tx.dispute.findUnique({
                where: {
                    id: disputeId
                }
            })

            if (!dispute) {
                throw new Error('Dispute not found');
            }

            if (dispute.status !== 'OPEN') {
                throw new Error('Only open disputes can be resolved');
            }

            const disputeWithBooking = await tx.dispute.findUnique({
                where: { id: disputeId },
                include: { booking: { include: { payment: true } } },
            });
            const payment = disputeWithBooking.booking.payment;
            if (action === "REFUND") {
                if (!payment || payment.payment_status !== 'COMPLETED' || !payment.transaction_reference) {
                    throw new Error('This booking does not have a completed payment to refund.');
                }
                const existingRefund = await tx.refund.findUnique({ where: { payment_id: payment.payment_id } });
                if (existingRefund) {
                    throw new Error(`A refund is already ${existingRefund.refund_status.toLowerCase()} for this payment.`);
                }
                // Persist an intent before contacting Chapa, then make the
                // network call after the DB transaction has committed.
                await tx.refund.create({
                    data: {
                        payment_id: payment.payment_id,
                        amount: payment.amount,
                        reason: `Dispute resolution: ${dispute.reason}`,
                        refund_status: 'PENDING',
                    },
                });
                await tx.booking.update({
                    where: { booking_id: dispute.booking_id },
                    data: { booking_status: 'REFUNDING' },
                });
            }

            return { dispute, payment, action, resolution };
        });

        let refunded = null;
        if (action === 'REFUND') {
            try {
                refunded = await refund(prepared.payment.transaction_reference);
                if (!refunded?.success) throw new Error('Chapa did not confirm the refund.');
            } catch (error) {
                // Leave the durable intent pending for manual reconciliation;
                // provider timeouts can be ambiguous and must not be retried blindly.
                console.error('Dispute refund requires reconciliation:', error.message);
                throw new Error('Refund was initiated or may be processing. Check the payment provider before retrying.');
            }
        }

        if (action === 'REFUND') {
            // A successful refund API response only confirms acceptance, not
            // final settlement. Keep the dispute and booking in review until
            // provider status is reconciled by an operator.
            await prisma.refund.update({
                where: { payment_id: prepared.payment.payment_id },
                data: {
                    refund_status: 'PENDING',
                    transaction_reference: refunded.tx_ref || null,
                },
            });
            return { dispute: prepared.dispute, action, refundPending: true };
        }

        return await prisma.$transaction(async (tx) => {
            const updatedDispute = await tx.dispute.update({
                where: { id: disputeId },
                data: { status: resolution === 'APPROVE' ? 'RESOLVED' : 'REJECTED', resolution: action },
                include: { booking: true },
            });
            await tx.booking.update({
                where: { booking_id: updatedDispute.booking_id },
                data: { booking_status: 'CONFIRMED' },
            });

            return { dispute: updatedDispute, action };
        })
    } catch (error) {
        console.error('Error resolving dispute:', error.message);
        throw new Error(error.message);
    }
}

const getAllDisputesService = async (page, limit, status = 'OPEN') => {
    try {
        if (!page || page < 1) {
            throw new Error('Page must be a positive integer');
        }
        if (!limit || limit < 1 || limit > 100) {
            throw new Error('Limit must be between 1 and 100');
        }
        const normalizedStatus = String(status).toUpperCase()
        if (!['OPEN', 'RESOLVED'].includes(normalizedStatus)) throw new Error('Unsupported dispute status')
        const statusWhere = normalizedStatus === 'OPEN' ? { status: 'OPEN' } : { status: { in: ['RESOLVED', 'REJECTED'] } }
        const skip = (page - 1) * limit;
        const [disputes, count] = await prisma.$transaction([
        prisma.dispute.findMany({
            where: statusWhere,
            include: {
                user: { select: { name: true, email: true } },
                booking: {
                    include: {
                        payment: { select: { payment_method: true, payment_status: true } },
                        user: {
                            select: {
                                name: true,
                                email: true
                            }
                        },
                        property: {
                            select: {
                                title: true,
                                host_id: true,
                                host: { select: { name: true, email: true } },
                            }
                        }
                    }
                }
            },
            skip,
            take: limit
        }),
        prisma.dispute.count({ where: statusWhere })
        ])

        return { disputes: disputes || [], count };
    } catch (error) {
        console.error('Error fetching all disputes:', error.message);
        throw new Error(error.message);
    }
}


module.exports = {
    raiseDisputeService,
    resolveDisputeService,
    getAllDisputesService
}
