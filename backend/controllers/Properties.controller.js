const { requireObject, requirePageLimit } = require('../utils/validation');
const { publicErrorMessage } = require('../utils/httpErrors');
const { getAuth } = require('@clerk/express')

const {
    getAllProperties,
    getUserProperty,
    addNewProperty,
    getunverifiedProperty,
    getAdminProperties: getAdminPropertiesFromDB,
    getAdminPropertyDetail: getAdminPropertyDetailFromDB,
    deleteUserProperty,
    deletedProperties,
    propertyUpdate,
    approveProp,
    propertyDetail,
    propertyByCity,
    availabilityUpdate,
    getPropertyCalendar: fetchPropertyCalendar,
    updatePropertyCalendar: savePropertyCalendar,
    getFeaturedProperties
} = require("../services/Properties.service");


const getProperties = async (req, res) => {
    try {
        const { page, limit } = requirePageLimit(req.query.page, req.query.limit);
        const { properties, count } = await getAllProperties(page, limit);

        return res.status(200).json({ success: true, properties, count });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const getPropertyDetails = async (req, res) => {
    try {
        const { id } = req.params;

        const { userId } = getAuth(req);
        const property = await propertyDetail(id, Boolean(userId));

        if (!property) {
            return res.status(404).json({ success: false, message: "Property not found." });
        }

        return res.status(200).json({ success: true, property });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}


const getUserProperties = async (req, res) => {
    const { userId } = getAuth(req);
    const { page, limit } = requirePageLimit(req.query.page, req.query.limit);
    try {
        const { properties, count } = await getUserProperty(userId, page, limit);

        return res.status(200).json({ success: true, properties, count });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}


const createProperty = async (req, res) => {
    try {
        const { userId: clerkId } = getAuth(req);
        const { title, description, city, country, price_per_night, min_stay_duration, max_stay_duration, property_images, amenities, availability } = requireObject(req.body);
        const availableFrom = new Date(availability?.available_from);
        const availableTo = new Date(availability?.available_to);

        if (!title?.trim() || !description?.trim() || !city?.trim() || !country?.trim() ||
            !Number.isFinite(Number(price_per_night)) || Number(price_per_night) <= 0 ||
            !Number.isInteger(Number(min_stay_duration)) || !Number.isInteger(Number(max_stay_duration)) ||
            Number(min_stay_duration) < 1 || Number(max_stay_duration) < Number(min_stay_duration) ||
            !Number.isFinite(availableFrom.getTime()) || !Number.isFinite(availableTo.getTime()) || availableFrom >= availableTo ||
            (property_images !== undefined && !Array.isArray(property_images)) ||
            (amenities !== undefined && !Array.isArray(amenities))) {
            return res.status(400).json({ success: false, message: "Full information not provided." });
        }

        const data = {
            title, description, city, country, price_per_night: Number(price_per_night),
            min_stay_duration: Number(min_stay_duration), max_stay_duration: Number(max_stay_duration),
            property_images, amenities, availability
        }

        const property = await addNewProperty(data, clerkId);

        return res.status(201).json({ success: true, property });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const getUnverifiedProperties = async (req, res) => {
    try {
        const { page, limit } = requirePageLimit(req.query.page, req.query.limit);
        const { properties, count } = await getunverifiedProperty(page, limit);

        return res.status(200).json({ success: true, properties, count });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const getAdminProperties = async (req, res) => {
    try {
        const { page, limit } = requirePageLimit(req.query.page, req.query.limit);
        const { status, city, search, sort } = req.query
        const result = await getAdminPropertiesFromDB({
            page,
            limit,
            status,
            city,
            search,
            sort,
        })
        return res.status(200).json({ success: true, ...result })
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) })
    }
}

const getAdminPropertyDetail = async (req, res) => {
    try {
        const property = await getAdminPropertyDetailFromDB(req.params.propertyId)
        if (!property) return res.status(404).json({ success: false, message: 'Property not found.' })
        return res.status(200).json({ success: true, property })
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, 'Failed to load property review.', req) })
    }
}

const deleteProperty = async (req, res) => {
    try {
        const { id } = req.params;
        const { userId } = getAuth(req);
        const deletedProperty = await deleteUserProperty(userId, id);

        // BUG FIX: was `if (deleteProperty)` — always truthy (function ref), so success branch never ran
        if (deletedProperty) {
            return res.status(200).json({ success: true, deletedProperty });
        }
        return res.status(404).json({ success: false, message: "Property not found or you are not the owner." });
    } catch (error) {
        console.log(error);
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const getDeletedProperties = async (req, res) => {
    try {
        const { page, limit } = requirePageLimit(req.query.page, req.query.limit);
        // BUG FIX: was re-declaring `count` with properties.length, shadowing the real DB count
        const { properties, count } = await deletedProperties(page, limit);

        if (properties && count > 0) {
            return res.status(200).json({ success: true, deletedProperties: properties, count });
        }
        return res.status(400).json({ success: false, message: "No deleted properties found." });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const updateProperty = async (req, res) => {
    try {
        const { userId } = getAuth(req);
        const { propertyId } = req.params;
        const { title, description, city, country, price_per_night, min_stay_duration, max_stay_duration, property_images, amenities, availability } = requireObject(req.body);
        const availableFrom = new Date(availability?.available_from);
        const availableTo = new Date(availability?.available_to);

        if (!title?.trim() || !description?.trim() || !city?.trim() || !country?.trim() ||
            !Number.isFinite(Number(price_per_night)) || Number(price_per_night) <= 0 ||
            !Number.isInteger(Number(min_stay_duration)) || !Number.isInteger(Number(max_stay_duration)) ||
            Number(min_stay_duration) < 1 || Number(max_stay_duration) < Number(min_stay_duration) ||
            !Number.isFinite(availableFrom.getTime()) || !Number.isFinite(availableTo.getTime()) || availableFrom >= availableTo ||
            (property_images !== undefined && !Array.isArray(property_images)) ||
            (amenities !== undefined && !Array.isArray(amenities))) {
            return res.status(400).json({ success: false, message: 'Property details are invalid.' });
        }

        const property = {
            title, description, city, country, price_per_night: Number(price_per_night),
            min_stay_duration: Number(min_stay_duration), max_stay_duration: Number(max_stay_duration),
            property_images, amenities, availability
        };

        const updatedProperty = await propertyUpdate(propertyId, userId, property);

        if (!updatedProperty) {
            return res.status(404).json({ success: false, message: 'Property not found or you are not the owner.' });
        }

        return res.status(200).json({ success: true, updatedProperty });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const approveProperty = async (req, res) => {
    try {
        const { propertyId } = req.params;
        const { approved, note, message } = req.body;

        if (typeof approved !== 'boolean' || (note !== undefined && (typeof note !== 'string' || note.length > 1000)) || (message !== undefined && (typeof message !== 'string' || message.length > 1000))) {
            return res.status(400).json({ success: false, message: 'Provide an approval decision and a review note shorter than 1000 characters.' });
        }
        if (!approved && !message?.trim()) return res.status(400).json({ success: false, message: 'A message to the host is required when requesting changes or rejecting a listing.' })

        const approvedProperty = await approveProp(propertyId, approved, note, message);

        if (!approvedProperty) {
            return res.status(400).json({ success: false, message: 'Failed to update property.' });
        }

        return res.status(200).json({ success: true, approvedProperty });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}


const getPropertiesByCity = async (req, res) => {
    try {
        const { city } = req.params;
        const { page, limit } = requirePageLimit(req.query.page, req.query.limit);

        const { properties, count } = await propertyByCity(city, page, limit);

        if (!properties) {
            return res.status(400).json({ success: false, message: 'Failed to fetch properties.' });
        }
        return res.status(200).json({ success: true, properties, count });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}


const updateAvailability = async (req, res) => {
    try {
        const { propertyId } = req.params;
        const { availability } = req.body;
        const { userId } = getAuth(req);

        const updatedProperty = await availabilityUpdate(propertyId, userId, availability);

        if (!updatedProperty) {
            return res.status(400).json({ success: false, message: 'Failed to update property availability.' });
        }

        return res.status(200).json({ success: true, updatedProperty });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

const getCalendar = async (req, res) => {
    try {
        const { userId } = getAuth(req)
        const property = await fetchPropertyCalendar(req.params.propertyId, userId, req.query.from, req.query.to)
        return res.status(200).json({ success: true, property })
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, 'Could not load property calendar.', req) })
    }
}

const updateCalendar = async (req, res) => {
    try {
        const { userId } = getAuth(req)
        const overrides = await savePropertyCalendar(req.params.propertyId, userId, req.body?.overrides)
        return res.status(200).json({ success: true, overrides })
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, 'Could not save calendar changes.', req) })
    }
}


const featuredProperties = async (req, res) => {
    try {
        const { limit } = req.query;
        const featuredPropertiesList = await getFeaturedProperties(Number(limit) || 5);

        if (!featuredPropertiesList) {
            return res.status(400).json({ success: false, message: 'Failed to load featured properties.' });
        }
        return res.status(200).json({ success: true, featuredProperties: featuredPropertiesList });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: publicErrorMessage(error, undefined, req) });
    }
}

module.exports = {
    getProperties,
    getUserProperties,
    createProperty,
    getUnverifiedProperties,
    getAdminProperties,
    getAdminPropertyDetail,
    deleteProperty,
    getDeletedProperties,
    updateProperty,
    approveProperty,
    getPropertyDetails,
    getPropertiesByCity,
    updateAvailability,
    getCalendar,
    updateCalendar,
    featuredProperties
}
