import mongoose from 'mongoose';

import DroneService from '../models/DroneService.js';
import DroneBooking from '../models/DroneBooking.js';
import User from '../models/User.js';

import {
  DRONE_SERVICES,
  RATE_UNITS,
  TIME_SLOTS,
  TIME_SLOT_LABELS,
  MATERIAL_PROVIDERS,
  AVAILABILITY_OPTIONS,
  PAYMENT_METHODS,
  CROP_SUGGESTIONS,
  MAX_BOOKING_ACRES,
  MAX_ADVANCE_DAYS,
  DEFAULT_DAILY_CAPACITY,
} from '../data/droneOptions.js';

import { todayInIndia } from '../utils/indiaDate.js';

/* Operator phone numbers are shared through a booking once it is confirmed. */
const PUBLIC_OWNER_FIELDS = 'fullName village district state';

const MAX_IMAGES = 10;

const getUserId = (req) => req.user?.userId || null;

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const exactInsensitive = (value) => new RegExp(`^${escapeRegex(value.trim())}$`, 'i');

const containsInsensitive = (value) => new RegExp(escapeRegex(value.trim()), 'i');

const trimString = (value) => (typeof value === 'string' ? value.trim() : '');

const parseNumber = (value) => {
  if (value === undefined || value === null || value === '') return null;
  return Number(value);
};

const roundMoney = (value) => Math.round(value * 100) / 100;

/*
 * Validates the list of rates. Returns { rates } or { error }.
 */
const buildRates = (input) => {
  if (!Array.isArray(input) || input.length === 0) {
    return { error: 'Add at least one service with its rate' };
  }

  if (input.length > 20) return { error: 'At most 20 rates are allowed' };

  const rates = [];
  const seen = new Set();

  for (const rate of input) {
    const service = trimString(rate?.service);
    const amount = parseNumber(rate?.amount);
    const unit = rate?.unit || 'acre';

    if (!service) return { error: 'Every rate needs a service name' };

    if (amount === null || !Number.isFinite(amount) || amount <= 0) {
      return { error: `"${service}" needs a valid rate` };
    }

    if (!RATE_UNITS.includes(unit)) {
      return { error: `Rate unit must be one of: ${RATE_UNITS.join(', ')}` };
    }

    if (seen.has(service.toLowerCase())) {
      return { error: `"${service}" is listed twice` };
    }

    seen.add(service.toLowerCase());
    rates.push({
      ...(rate._id && isValidId(rate._id) ? { _id: rate._id } : {}),
      service,
      amount: roundMoney(amount),
      unit,
    });
  }

  return { rates };
};

/*
 * Validates drone fields from the request body. On update only the
 * fields that were sent are validated and returned.
 *
 * Returns { fields } or { error }.
 */
const buildDroneFields = (body, { isCreate }) => {
  const fields = {};
  const has = (key) => body[key] !== undefined;

  for (const [key, label] of [
    ['ownerName', 'Operator name'],
    ['name', 'Listing name'],
  ]) {
    if (isCreate || has(key)) {
      const value = trimString(body[key]);

      if (!value) return { error: `${label} is required` };
      if (value.length > 100) return { error: `${label} must be at most 100 characters` };

      fields[key] = value;
    }
  }

  for (const key of [
    'droneBrand',
    'droneModel',
    'pilotName',
    'state',
    'district',
    'village',
    'ownerNotes',
  ]) {
    if (has(key)) fields[key] = trimString(body[key]);
  }

  if (has('description')) {
    const description = trimString(body.description);
    if (description.length > 500) return { error: 'Description must be at most 500 characters' };
    fields.description = description;
  }

  for (const [key, label, min] of [
    ['tankCapacityLiters', 'Tank capacity', 0],
    ['coveragePerHourAcres', 'Coverage per hour', 0],
    ['dailyCapacityAcres', 'Daily capacity', 1],
    ['pilotExperienceYears', 'Pilot experience', 0],
    ['minAcres', 'Minimum acres', 0],
    ['serviceRadiusKm', 'Service radius', 0],
  ]) {
    if (has(key)) {
      const value = parseNumber(body[key]);

      if (value === null) {
        if (key === 'dailyCapacityAcres') fields[key] = DEFAULT_DAILY_CAPACITY;
        else fields[key] = 0;
        continue;
      }

      if (!Number.isFinite(value) || value < min || value > 100000) {
        return { error: `${label} is not valid` };
      }

      fields[key] = value;
    }
  }

  for (const key of ['dgcaCertified', 'providesMaterial']) {
    if (has(key)) fields[key] = Boolean(body[key]);
  }

  if (has('availability')) {
    if (!AVAILABILITY_OPTIONS.includes(body.availability)) {
      return { error: `Availability must be one of: ${AVAILABILITY_OPTIONS.join(', ')}` };
    }
    fields.availability = body.availability;
  }

  if (has('images')) {
    if (!Array.isArray(body.images) || body.images.some((image) => typeof image !== 'string')) {
      return { error: 'Images must be a list of URLs' };
    }
    if (body.images.length > MAX_IMAGES) {
      return { error: `At most ${MAX_IMAGES} images are allowed` };
    }
    fields.images = body.images.map((image) => image.trim()).filter(Boolean);
  }

  if (isCreate || has('rates')) {
    const { rates, error } = buildRates(body.rates);
    if (error) return { error };

    fields.rates = rates;
    /* services always matches the rates, so search and filters stay in sync */
    fields.services = rates.map((rate) => rate.service);
  }

  return { fields };
};

/* Confirmed work that hasn't happened yet. */
const upcomingConfirmedFilter = (droneId) => ({
  drone: droneId,
  status: 'confirmed',
  bookingDate: { $gte: todayInIndia() },
});

/*
|--------------------------------------------------------------------------
| META
|--------------------------------------------------------------------------
*/

export const getDroneMeta = async (req, res) =>
  res.status(200).json({
    success: true,
    services: DRONE_SERVICES,
    rateUnits: RATE_UNITS,
    timeSlots: TIME_SLOTS.map((key) => ({ key, label: TIME_SLOT_LABELS[key] })),
    materialProviders: MATERIAL_PROVIDERS,
    availabilityOptions: AVAILABILITY_OPTIONS,
    paymentMethods: PAYMENT_METHODS,
    crops: CROP_SUGGESTIONS,
    maxBookingAcres: MAX_BOOKING_ACRES,
    maxAdvanceDays: MAX_ADVANCE_DAYS,
    defaultDailyCapacity: DEFAULT_DAILY_CAPACITY,
  });

/*
|--------------------------------------------------------------------------
| CREATE
|--------------------------------------------------------------------------
*/

export const createDrone = async (req, res) => {
  try {
    const ownerId = getUserId(req);

    const user = await User.findById(ownerId).select('fullName state district village');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const body = { ...req.body };

    if (!trimString(body.ownerName)) body.ownerName = user.fullName || '';

    for (const key of ['state', 'district', 'village']) {
      if (body[key] === undefined || body[key] === '') body[key] = user[key] || '';
    }

    const { fields, error } = buildDroneFields(body, { isCreate: true });

    if (error) return res.status(400).json({ success: false, message: error });

    const drone = await DroneService.create({ ...fields, owner: ownerId, isActive: true });

    await drone.populate('owner', PUBLIC_OWNER_FIELDS);

    return res.status(201).json({
      success: true,
      message: 'Drone service listed successfully',
      drone,
    });
  } catch (error) {
    console.error('CREATE DRONE ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create drone service',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| MY DRONES (OPERATOR)
|--------------------------------------------------------------------------
*/

export const getMyDrones = async (req, res) => {
  try {
    const ownerId = getUserId(req);

    const drones = await DroneService.find({ owner: ownerId })
      .populate('owner', PUBLIC_OWNER_FIELDS)
      .sort({ createdAt: -1 })
      .lean();

    const pendingCounts = await DroneBooking.aggregate([
      {
        $match: {
          drone: { $in: drones.map((item) => item._id) },
          status: 'pending',
          bookingDate: { $gte: todayInIndia() },
        },
      },
      { $group: { _id: '$drone', count: { $sum: 1 } } },
    ]);

    const pendingByDrone = new Map(pendingCounts.map((entry) => [String(entry._id), entry.count]));

    return res.status(200).json({
      success: true,
      count: drones.length,
      drones: drones.map((item) => ({
        ...item,
        pendingRequests: pendingByDrone.get(String(item._id)) || 0,
      })),
    });
  } catch (error) {
    console.error('GET MY DRONES ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch your drone services',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| BROWSE
|--------------------------------------------------------------------------
|
| GET /api/drones
|
| Query (all optional): search, service, state, district, village,
| availability (available default | unavailable | busy | all),
| certified (true -> DGCA certified only), maxRate, minRating,
| excludeMine, sort (newest | rating | rate_asc), page, limit
|
*/

export const getAllDrones = async (req, res) => {
  try {
    const userId = getUserId(req);

    const {
      search,
      service,
      state,
      district,
      village,
      availability,
      certified,
      maxRate,
      minRating,
      excludeMine,
      sort,
    } = req.query;

    const filter = { isActive: true };

    if (availability !== 'all') {
      filter.availability = AVAILABILITY_OPTIONS.includes(availability)
        ? availability
        : 'available';
    }

    if (search && String(search).trim()) {
      const pattern = containsInsensitive(String(search));

      filter.$or = [
        { name: pattern },
        { ownerName: pattern },
        { droneBrand: pattern },
        { droneModel: pattern },
        { services: pattern },
      ];
    }

    if (service && String(service).trim()) filter.services = exactInsensitive(String(service));
    if (state && String(state).trim()) filter.state = exactInsensitive(String(state));
    if (district && String(district).trim()) filter.district = exactInsensitive(String(district));
    if (village && String(village).trim()) filter.village = exactInsensitive(String(village));

    if (certified === 'true') filter.dgcaCertified = true;

    const rateMax = parseNumber(maxRate);
    const ratingMin = parseNumber(minRating);

    if (Number.isFinite(rateMax)) filter['rates.amount'] = { $lte: rateMax };
    if (Number.isFinite(ratingMin)) filter.rating = { $gte: ratingMin };

    if (excludeMine === 'true') filter.owner = { $ne: userId };

    const sortOptions = {
      newest: { createdAt: -1 },
      rating: { rating: -1, totalJobsCompleted: -1, createdAt: -1 },
      rate_asc: { 'rates.amount': 1, createdAt: -1 },
    };

    const currentPage = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const perPage = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);

    const [drones, total] = await Promise.all([
      DroneService.find(filter)
        .populate('owner', PUBLIC_OWNER_FIELDS)
        .sort(sortOptions[sort] || sortOptions.newest)
        .skip((currentPage - 1) * perPage)
        .limit(perPage)
        .lean(),
      DroneService.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / perPage);

    return res.status(200).json({
      success: true,
      count: drones.length,
      total,
      pagination: {
        currentPage,
        limit: perPage,
        totalPages,
        hasNextPage: currentPage < totalPages,
        hasPreviousPage: currentPage > 1,
      },
      drones,
    });
  } catch (error) {
    console.error('GET ALL DRONES ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch drone services',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| GET ONE
|--------------------------------------------------------------------------
|
| Adds recent reviews, `bookedAcres` (confirmed acres per upcoming date,
| so the app can show which days are full) and the current user's open
| booking. Inactive listings are only visible to their owner.
|
*/

export const getDroneById = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid drone service ID' });
    }

    const drone = await DroneService.findById(id).populate('owner', PUBLIC_OWNER_FIELDS).lean();

    const isOwner = drone && String(drone.owner?._id) === String(userId);

    if (!drone || (!drone.isActive && !isOwner)) {
      return res.status(404).json({ success: false, message: 'Drone service not found' });
    }

    const [reviews, bookedAcres, myActiveBooking] = await Promise.all([
      DroneBooking.find({ drone: id, status: 'completed', 'review.rating': { $ne: null } })
        .select('review service farmer')
        .populate('farmer', 'fullName village district')
        .sort({ 'review.createdAt': -1 })
        .limit(10)
        .lean(),

      DroneBooking.aggregate([
        { $match: upcomingConfirmedFilter(drone._id) },
        { $group: { _id: '$bookingDate', acres: { $sum: '$areaAcres' } } },
        { $project: { _id: 0, date: '$_id', acres: 1 } },
        { $sort: { date: 1 } },
        { $limit: MAX_ADVANCE_DAYS },
      ]),

      isOwner
        ? null
        : DroneBooking.findOne({
            drone: id,
            farmer: userId,
            status: { $in: ['pending', 'confirmed'] },
          })
            .select('_id status bookingDate service areaAcres totalAmount')
            .sort({ bookingDate: 1 })
            .lean(),
    ]);

    return res.status(200).json({
      success: true,
      drone: {
        ...drone,
        isOwner,
        bookedAcres,
        myActiveBooking: myActiveBooking || null,
        recentReviews: reviews.map((booking) => ({
          rating: booking.review.rating,
          comment: booking.review.comment,
          createdAt: booking.review.createdAt,
          service: booking.service,
          farmer: booking.farmer,
        })),
      },
    });
  } catch (error) {
    console.error('GET DRONE BY ID ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch drone service',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| UPDATE
|--------------------------------------------------------------------------
|
| Rate changes only apply to new bookings.
|
*/

export const updateMyDrone = async (req, res) => {
  try {
    const ownerId = getUserId(req);
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid drone service ID' });
    }

    const existing = await DroneService.exists({ _id: id, owner: ownerId });

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Drone service not found or you are not the owner',
      });
    }

    const { fields, error } = buildDroneFields(req.body, { isCreate: false });

    if (error) return res.status(400).json({ success: false, message: error });

    const drone = await DroneService.findOneAndUpdate(
      { _id: id, owner: ownerId },
      { $set: fields },
      { returnDocument: 'after', runValidators: true }
    ).populate('owner', PUBLIC_OWNER_FIELDS);

    return res.status(200).json({
      success: true,
      message: 'Drone service updated successfully',
      drone,
    });
  } catch (error) {
    console.error('UPDATE DRONE ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update drone service',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| DEACTIVATE / ACTIVATE
|--------------------------------------------------------------------------
|
| Not allowed while confirmed work is upcoming. Pending requests are
| cancelled.
|
*/

export const deactivateDrone = async (req, res) => {
  try {
    const ownerId = getUserId(req);
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid drone service ID' });
    }

    const existing = await DroneService.exists({ _id: id, owner: ownerId });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Drone service not found' });
    }

    if ((await DroneBooking.countDocuments(upcomingConfirmedFilter(id))) > 0) {
      return res.status(409).json({
        success: false,
        message: 'Complete or cancel the upcoming confirmed bookings before deactivating',
      });
    }

    const drone = await DroneService.findOneAndUpdate(
      { _id: id, owner: ownerId },
      { $set: { isActive: false, availability: 'unavailable' } },
      { returnDocument: 'after' }
    );

    await DroneBooking.updateMany(
      { drone: id, status: 'pending' },
      {
        $set: {
          status: 'cancelled',
          cancelledBy: 'system',
          cancelledAt: new Date(),
          cancellationReason: 'This drone service is no longer available',
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: 'Drone service deactivated successfully',
      drone,
    });
  } catch (error) {
    console.error('DEACTIVATE DRONE ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to deactivate drone service',
      error: error.message,
    });
  }
};

export const activateDrone = async (req, res) => {
  try {
    const ownerId = getUserId(req);
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid drone service ID' });
    }

    const drone = await DroneService.findOneAndUpdate(
      { _id: id, owner: ownerId },
      { $set: { isActive: true, availability: 'available' } },
      { returnDocument: 'after' }
    );

    if (!drone) {
      return res.status(404).json({ success: false, message: 'Drone service not found' });
    }

    return res.status(200).json({
      success: true,
      message: 'Drone service activated successfully',
      drone,
    });
  } catch (error) {
    console.error('ACTIVATE DRONE ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to activate drone service',
      error: error.message,
    });
  }
};
