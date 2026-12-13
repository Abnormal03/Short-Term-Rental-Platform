const { HttpError } = require('./httpErrors');

function requireObject(value, name = 'Request body') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new HttpError(400, `${name} must be an object.`);
    }
    return value;
}

function requireText(value, name, { min = 1, max = 1000 } = {}) {
    if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
        throw new HttpError(400, `${name} must be between ${min} and ${max} characters.`);
    }
    return value.trim();
}

function requirePageLimit(page, limit, maxLimit = 100) {
    const normalizedPage = Number(page ?? 1);
    const normalizedLimit = Number(limit ?? 20);
    if (!Number.isInteger(normalizedPage) || normalizedPage < 1 || !Number.isInteger(normalizedLimit) || normalizedLimit < 1 || normalizedLimit > maxLimit) {
        throw new HttpError(400, `Page must be positive and limit must be between 1 and ${maxLimit}.`);
    }
    return { page: normalizedPage, limit: normalizedLimit };
}

module.exports = { requireObject, requireText, requirePageLimit };
