class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
    }
}

function publicErrorMessage(error, fallback = 'An unexpected error occurred.', req) {
    console.error(JSON.stringify({
        level: 'error',
        requestId: req?.requestId,
        method: req?.method,
        path: req?.path,
        message: error?.message || 'Unknown error',
        code: error?.code,
    }));
    // Only explicitly classified client errors are safe to show. Prisma,
    // provider, and unexpected exceptions stay in server logs.
    return Number(error?.status) >= 400 && Number(error?.status) < 500
        ? error.message
        : fallback;
}

function publicErrorStatus(error) {
    return Number(error?.status) >= 400 && Number(error?.status) < 500 ? Number(error.status) : 500;
}

module.exports = { HttpError, publicErrorMessage, publicErrorStatus };
