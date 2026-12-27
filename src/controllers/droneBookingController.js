import mongoose from 'mongoose';

import DroneBooking from '../models/DroneBooking.js';
import DroneService from '../models/DroneService.js';
import User from '../models/User.js';

import {
  TIME_SLOTS,
  MATERIAL_PROVIDERS,
  PAYMENT_METHODS,
  MAX_BOOKING_ACRES,
  MAX_ADVANCE_DAYS,
} from '../data/droneOptions.js';
import { toIndianDay, todayInIndia, addDays } from '../utils/indiaDate.js';

const FARMER_FIELDS = 'fullName phoneNumber village taluka district state';

const OWNER_FIELDS = 'fullName phoneNumber village district state';

const DRONE_FIELDS =
  'name ownerName owner images droneBrand droneModel rates minAcres services dgcaCertified pilotName pilotExperienceYears dailyCapacityAcres state district village rating totalReviews totalJobsCompleted';

const ACTIVE_STATUSES = ['pending', 'confirmed'];

const getUserId = (req) => req.user?.userId || null;

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const parseNumber = (value) => {
  if (value === undefined || value === null || value === '') return null;
  return Number(value);
};

const trimText = (value, max = 500) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

const roundMoney = (value) => Math.round(value * 100) / 100;

const sameText = (a, b) =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/* Pending requests whose work date has passed can no longer happen. */
const expireStaleRequests = () =>
  DroneBooking.updateMany(
    { status: 'pending', bookingDate: { $lt: todayInIndia() } },
    {
      $set: {
        status: 'cancelled',
        cancelledBy: 'system',
        cancelledAt: new Date(),
        cancellationReason: 'Request expired: the operator did not respond before the work date',
      },
    }
  );

const getRole = (booking, userId) => {
  const farmerId = String(booking.farmer?._id || booking.farmer);
  const owner = booking.drone?.owner;
  const ownerId = owner ? String(owner._id || owner) : '';

  if (farmerId === String(userId)) return 'farmer';
  if (ownerId && ownerId === String(userId)) return 'owner';
  return null;
};

/* Phone numbers are only shared once the operator has confirmed. */
const formatBooking = (booking, userId) => {
  const plain = typeof booking.toObject === 'function' ? booking.toObject() : booking;
  const shareContact = ['confirmed', 'completed'].includes(plain.status);

  const withoutPhone = (party) => {
    if (!party || typeof party !== 'object' || shareContact) return party;

    const { phoneNumber, ...rest } = party;
    return rest;
  };

  const myRole = getRole(plain, userId);

  return {
    ...plain,
    farmer: withoutPhone(plain.farmer),
    drone: plain.drone ? { ...plain.drone, owner: withoutPhone(plain.drone.owner) } : plain.drone,
    myRole,
    canReview: myRole === 'farmer' && plain.status === 'completed' && !plain.review?.rating,
  };
};

const populateBooking = (query) =>
  query.populate('farmer', FARMER_FIELDS).populate({
    path: 'drone',
    select: DRONE_FIELDS,
    populate: { path: 'owner', select: OWNER_FIELDS },
  });

const respondWithBooking = async (res, bookingId, userId, status, message) => {
  const booking = await populateBooking(DroneBooking.findById(bookingId)).lean();

  return res.status(status).json({
    success: true,
    message,
    booking: formatBooking(booking, userId),
  });
};

/*
 * Loads a booking the current user is part of. Sends the error response
 * itself and returns null when the booking can't be used.
 */
const loadBookingForUser = async (req, res) => {
  const userId = getUserId(req);
  const { id } = req.params;

  if (!isValidId(id)) {
    res.status(400).json({ success: false, message: 'Invalid booking ID' });
    return null;
  }

  const booking = await DroneBooking.findById(id).populate('drone', 'owner');

  if (!booking) {
    res.status(404).json({ success: false, message: 'Booking not found' });
    return null;
  }

  const role = getRole(booking, userId);

  if (!role) {
    res.status(403).json({ success: false, message: 'You are not part of this booking' });
    return null;
  }

  return { booking, role, userId };
};

const staleBookingResponse = (res) =>
  res.status(409).json({
    success: false,
    message: 'This booking was just updated. Please refresh and try again.',
  });

const refreshDroneRating = async (droneId) => {
  const [stats] = await DroneBooking.aggregate([
    {
      $match: {
        drone: new mongoose.Types.ObjectId(String(droneId)),
        status: 'completed',
        'review.rating': { $ne: null },
      },
    },
    { $group: { _id: null, average: { $avg: '$review.rating' }, count: { $sum: 1 } } },
  ]);

  await DroneService.updateOne(
    { _id: droneId },
    {
      $set: {
        rating: stats ? Math.round(stats.average * 10) / 10 : 0,
        totalReviews: stats ? stats.count : 0,
      },
    }
  );
};

const paginate = (query) => {
  const currentPage = Math.max(Number(query.page) || 1, 1);
  const perPage = Math.min(Math.max(Number(query.limit) || 20, 1), 100);

  return { currentPage, perPage, skip: (currentPage - 1) * perPage };
};

const paginationInfo = (currentPage, perPage, total) => {
  const totalPages = Math.ceil(total / perPage);

  return {
    currentPage,
    limit: perPage,
    totalPages,
    hasNextPage: currentPage < totalPages,
    hasPreviousPage: currentPage > 1,
  };
};

/* status query param -> filter. `active` = pending + confirmed, `all` = none. */
const statusFilter = (status, fallback) => {
  if (!status) return fallback;
  if (status === 'all') return undefined;
  if (status === 'active') return { $in: ACTIVE_STATUSES };
  return status;
};

/*
 * Acres already confirmed for a drone on a day (not counting one booking).
 */
const confirmedAcresOn = async (droneId, date, excludeId = null) => {
  const [row] = await DroneBooking.aggregate([
    {
      $match: {
        drone: new mongoose.Types.ObjectId(String(droneId)),
        status: 'confirmed',
        bookingDate: date,
        ...(excludeId ? { _id: { $ne: new mongoose.Types.ObjectId(String(excludeId)) } } : {}),
      },
    },
    { $group: { _id: null, acres: { $sum: '$areaAcres' } } },
  ]);

  return row?.acres || 0;
};

/*
 * Works out the price from the operator's rate for the chosen service.
 *
 *   per acre -> rate x max(area, operator's minimum acres)
 *   per hour -> rate x flight hours (area / coverage per hour, in half hours)
 *   per job  -> rate, flat
 *
 * Returns { plan } or { error }.
 */
export const planDroneBooking = (drone, body) => {
  const service = trimText(body.service, 100);

  if (!service) return { error: 'Choose the service you need' };

  const rate = (drone.rates || []).find((item) => sameText(item.service, service));

  if (!rate) return { error: 'This operator does not offer that service' };

  const areaAcres = parseNumber(body.areaAcres);

  if (areaAcres === null || !Number.isFinite(areaAcres) || areaAcres <= 0) {
    return { error: 'Enter the area to cover in acres' };
  }

  if (areaAcres > MAX_BOOKING_ACRES) {
    return { error: `You can book at most ${MAX_BOOKING_ACRES} acres at a time` };
  }

  let billableQuantity;

  if (rate.unit === 'acre') {
    billableQuantity = Math.max(areaAcres, drone.minAcres || 0);
  } else if (rate.unit === 'hour') {
    if (!(drone.coveragePerHourAcres > 0)) {
      return { error: 'This operator bills by the hour but has not set its coverage per hour' };
    }

    billableQuantity = Math.max(Math.ceil((areaAcres / drone.coveragePerHourAcres) * 2) / 2, 0.5);
  } else {
    billableQuantity = 1;
  }

  return {
    plan: {
      service: rate.service,
      areaAcres: roundMoney(areaAcres),
      rate: rate.amount,
      rateUnit: rate.unit,
      billableQuantity,
      basePrice: roundMoney(rate.amount * billableQuantity),
    },
  };
};

/* Date checks shared by quote and create. Returns { date } or { error }. */
const validateDate = (value) => {
  const date = toIndianDay(value);

  if (!date || Number.isNaN(date.getTime())) return { error: 'A valid booking date is required' };
  if (date < todayInIndia()) return { error: 'Booking date cannot be in the past' };
  if (date > addDays(todayInIndia(), MAX_ADVANCE_DAYS)) {
    return { error: `You can book up to ${MAX_ADVANCE_DAYS} days ahead` };
  }

  return { date };
};

/*
|--------------------------------------------------------------------------
| QUOTE
|--------------------------------------------------------------------------
|
| POST /api/drone-bookings/quote   { drone, service, areaAcres, bookingDate? }
|
| The price (and, with a date, the free capacity) for the booking screen.
|
*/

export const quoteDroneBooking = async (req, res) => {
  try {
    const body = req.body || {};

    if (!isValidId(body.drone)) {
      return res.status(400).json({ success: false, message: 'A valid drone service ID is required' });
    }

    const drone = await DroneService.findOne({ _id: body.drone, isActive: true }).lean();

    if (!drone) {
      return res.status(404).json({ success: false, message: 'Drone service not found' });
    }

    const { plan, error } = planDroneBooking(drone, body);

    if (error) return res.status(400).json({ success: false, message: error });

    let remainingAcres = null;

    if (body.bookingDate) {
      const { date, error: dateError } = validateDate(body.bookingDate);

      if (dateError) return res.status(400).json({ success: false, message: dateError });

      remainingAcres = Math.max(drone.dailyCapacityAcres - (await confirmedAcresOn(drone._id, date)), 0);
    }

    return res.status(200).json({
      success: true,
      quote: { ...plan, platformFee: 0, taxes: 0, totalAmount: plan.basePrice, remainingAcres },
    });
  } catch (error) {
    console.error('QUOTE DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to calculate the price',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| CREATE
|--------------------------------------------------------------------------
|
| POST /api/drone-bookings
|
| {
|   "drone": "<drone service id>",
|   "bookingDate": "2026-10-25",
|   "timeSlot": "morning",
|   "service": "Pesticide Spraying",
|   "areaAcres": 5,
|   "crop": "Cotton",
|   "materialProvidedBy": "farmer" | "operator",
|   "materialName": "Imidacloprid",
|   "state", "district", "village", "address", "farmName", "farmLocation",
|   "paymentMethod": "cod",
|   "farmerNotes": "..."
| }
|
*/

export const createDroneBooking = async (req, res) => {
  try {
    const farmerId = getUserId(req);
    const body = req.body || {};

    if (!isValidId(body.drone)) {
      return res.status(400).json({ success: false, message: 'A valid drone service ID is required' });
    }

    const { date, error: dateError } = validateDate(body.bookingDate);

    if (dateError) return res.status(400).json({ success: false, message: dateError });

    const timeSlot = body.timeSlot || 'morning';

    if (!TIME_SLOTS.includes(timeSlot)) {
      return res.status(400).json({
        success: false,
        message: `Time slot must be one of: ${TIME_SLOTS.join(', ')}`,
      });
    }

    const paymentMethod = body.paymentMethod || 'cod';

    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Payment method must be one of: ${PAYMENT_METHODS.join(', ')}`,
      });
    }

    const materialProvidedBy = body.materialProvidedBy || 'farmer';

    if (!MATERIAL_PROVIDERS.includes(materialProvidedBy)) {
      return res.status(400).json({ success: false, message: 'Invalid material option' });
    }

    const drone = await DroneService.findOne({ _id: body.drone, isActive: true });

    if (!drone) {
      return res.status(404).json({ success: false, message: 'Drone service not found or unavailable' });
    }

    if (drone.owner && String(drone.owner) === String(farmerId)) {
      return res.status(400).json({ success: false, message: 'You cannot book your own drone service' });
    }

    if (drone.availability !== 'available') {
      return res.status(409).json({
        success: false,
        message: 'This drone service is currently unavailable',
      });
    }

    if (materialProvidedBy === 'operator' && !drone.providesMaterial) {
      return res.status(400).json({
        success: false,
        message: 'This operator does not supply spray material',
      });
    }

    const { plan, error } = planDroneBooking(drone, body);

    if (error) return res.status(400).json({ success: false, message: error });

    if (plan.areaAcres > drone.dailyCapacityAcres) {
      return res.status(400).json({
        success: false,
        message: `This operator covers at most ${drone.dailyCapacityAcres} acres a day`,
      });
    }

    const [existing, bookedAcres] = await Promise.all([
      DroneBooking.findOne({
        drone: drone._id,
        farmer: farmerId,
        bookingDate: date,
        status: { $in: ACTIVE_STATUSES },
      })
        .select('_id status')
        .lean(),
      confirmedAcresOn(drone._id, date),
    ]);

    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'You already have a booking with this operator on that day',
      });
    }

    if (bookedAcres + plan.areaAcres > drone.dailyCapacityAcres) {
      const left = Math.max(drone.dailyCapacityAcres - bookedAcres, 0);

      return res.status(409).json({
        success: false,
        message: left
          ? `Only ${left} acres are free on that day. Reduce the area or pick another date.`
          : 'This operator is fully booked on that day. Please pick another date.',
      });
    }

    const farmer = await User.findById(farmerId).select('state district village');

    const booking = await DroneBooking.create({
      farmer: farmerId,
      drone: drone._id,
      bookingDate: date,
      timeSlot,
      service: plan.service,
      crop: trimText(body.crop, 100),
      areaAcres: plan.areaAcres,
      materialProvidedBy,
      materialName: trimText(body.materialName, 100),
      rate: plan.rate,
      rateUnit: plan.rateUnit,
      billableQuantity: plan.billableQuantity,
      basePrice: plan.basePrice,
      platformFee: 0,
      taxes: 0,
      totalAmount: plan.basePrice,
      state: trimText(body.state, 100) || farmer?.state || '',
      district: trimText(body.district, 100) || farmer?.district || '',
      village: trimText(body.village, 100) || farmer?.village || '',
      address: trimText(body.address, 300),
      farmName: trimText(body.farmName, 100),
      farmLocation: trimText(body.farmLocation, 300),
      paymentMethod,
      farmerNotes: trimText(body.farmerNotes),
      status: 'pending',
    });

    return respondWithBooking(res, booking._id, farmerId, 201, 'Drone service request sent successfully');
  } catch (error) {
    console.error('CREATE DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create drone booking',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| FARMER - MY BOOKINGS
|--------------------------------------------------------------------------
*/

export const getMyDroneBookings = async (req, res) => {
  try {
    const farmerId = getUserId(req);

    await expireStaleRequests();

    const filter = { farmer: farmerId };

    const status = statusFilter(req.query.status, undefined);
    if (status) filter.status = status;

    const { currentPage, perPage, skip } = paginate(req.query);

    const [bookings, total] = await Promise.all([
      populateBooking(DroneBooking.find(filter))
        .sort({ bookingDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
      DroneBooking.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: bookings.length,
      total,
      pagination: paginationInfo(currentPage, perPage, total),
      bookings: bookings.map((booking) => formatBooking(booking, farmerId)),
    });
  } catch (error) {
    console.error('GET MY DRONE BOOKINGS ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch drone bookings',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| OPERATOR - REQUESTS
|--------------------------------------------------------------------------
|
| GET /api/drone-bookings/requests?status=...&droneId=...
| Without status: pending + confirmed. status=all: everything.
|
*/

export const getDroneRequests = async (req, res) => {
  try {
    const ownerId = getUserId(req);
    const { droneId } = req.query;

    const ownedFilter = { owner: ownerId };

    if (droneId) {
      if (!isValidId(droneId)) {
        return res.status(400).json({ success: false, message: 'Invalid drone service ID' });
      }

      ownedFilter._id = droneId;
    }

    const drones = await DroneService.find(ownedFilter).select('_id');

    if (drones.length === 0) {
      return res.status(200).json({ success: true, count: 0, total: 0, requests: [] });
    }

    await expireStaleRequests();

    const filter = { drone: { $in: drones.map((item) => item._id) } };

    const status = statusFilter(req.query.status, { $in: ACTIVE_STATUSES });
    if (status) filter.status = status;

    const { currentPage, perPage, skip } = paginate(req.query);

    const [requests, total] = await Promise.all([
      populateBooking(DroneBooking.find(filter))
        .sort({ bookingDate: 1, createdAt: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
      DroneBooking.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: requests.length,
      total,
      pagination: paginationInfo(currentPage, perPage, total),
      requests: requests.map((booking) => formatBooking(booking, ownerId)),
    });
  } catch (error) {
    console.error('GET DRONE REQUESTS ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch drone requests',
      error: error.message,
    });
  }
};

export const getDroneBookingById = async (req, res) => {
  try {
    await expireStaleRequests();

    const loaded = await loadBookingForUser(req, res);
    if (!loaded) return;

    return respondWithBooking(res, loaded.booking._id, loaded.userId, 200, 'Booking fetched');
  } catch (error) {
    console.error('GET DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch booking',
      error: error.message,
    });
  }
};

/*
|--------------------------------------------------------------------------
| ACCEPT (OPERATOR)
|--------------------------------------------------------------------------
|
| Confirmed acres for a day can't pass the drone's daily capacity.
|
*/

export const acceptDroneBooking = async (req, res) => {
  try {
    const loaded = await loadBookingForUser(req, res);
    if (!loaded) return;

    const { booking, role, userId } = loaded;

    if (role !== 'owner') {
      return res.status(403).json({ success: false, message: 'You are not allowed to accept this booking' });
    }

    if (booking.status !== 'pending') {
      return res.status(400).json({ success: false, message: `This booking is already ${booking.status}` });
    }

    if (booking.bookingDate < todayInIndia()) {
      await expireStaleRequests();

      return res.status(400).json({
        success: false,
        message: 'This request has expired because the work date has passed',
      });
    }

    const drone = await DroneService.findById(booking.drone._id).select('dailyCapacityAcres');

    const fitsToday = async () =>
      (await confirmedAcresOn(booking.drone._id, booking.bookingDate)) <=
      (drone?.dailyCapacityAcres ?? 0);

    if (
      (await confirmedAcresOn(booking.drone._id, booking.bookingDate, booking._id)) +
        booking.areaAcres >
      (drone?.dailyCapacityAcres ?? 0)
    ) {
      return res.status(409).json({
        success: false,
        message: 'Accepting this would go over your daily capacity for that day',
      });
    }

    const update = { status: 'confirmed', acceptedAt: new Date() };
    if (req.body?.ownerNotes !== undefined) update.ownerNotes = trimText(req.body.ownerNotes);

    const updated = await DroneBooking.findOneAndUpdate(
      { _id: booking._id, status: 'pending' },
      { $set: update },
      { returnDocument: 'after' }
    );

    if (!updated) return staleBookingResponse(res);

    /* Two requests accepted at the same moment: the later one goes back to pending. */
    if (!(await fitsToday())) {
      await DroneBooking.updateOne(
        { _id: booking._id, status: 'confirmed' },
        { $set: { status: 'pending', acceptedAt: null } }
      );

      return res.status(409).json({
        success: false,
        message: 'Accepting this would go over your daily capacity for that day',
      });
    }

    return respondWithBooking(
      res,
      booking._id,
      userId,
      200,
      'Booking confirmed. You can now see each other’s phone numbers.'
    );
  } catch (error) {
    console.error('ACCEPT DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to accept drone booking',
      error: error.message,
    });
  }
};

export const rejectDroneBooking = async (req, res) => {
  try {
    const loaded = await loadBookingForUser(req, res);
    if (!loaded) return;

    const { booking, role, userId } = loaded;

    if (role !== 'owner') {
      return res.status(403).json({ success: false, message: 'You are not allowed to reject this booking' });
    }

    const updated = await DroneBooking.findOneAndUpdate(
      { _id: booking._id, status: 'pending' },
      { $set: { status: 'rejected', rejectionReason: trimText(req.body?.reason) } },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return res.status(400).json({ success: false, message: `Cannot reject a ${booking.status} booking` });
    }

    return respondWithBooking(res, booking._id, userId, 200, 'Drone booking request rejected');
  } catch (error) {
    console.error('REJECT DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to reject drone booking',
      error: error.message,
    });
  }
};

export const cancelDroneBooking = async (req, res) => {
  try {
    const loaded = await loadBookingForUser(req, res);
    if (!loaded) return;

    const { booking, role, userId } = loaded;

    if (!ACTIVE_STATUSES.includes(booking.status)) {
      return res.status(400).json({ success: false, message: `Cannot cancel a ${booking.status} booking` });
    }

    const updated = await DroneBooking.findOneAndUpdate(
      { _id: booking._id, status: booking.status },
      {
        $set: {
          status: 'cancelled',
          cancelledBy: role,
          cancelledAt: new Date(),
          cancellationReason: trimText(req.body?.reason),
        },
      },
      { returnDocument: 'after' }
    );

    if (!updated) return staleBookingResponse(res);

    return respondWithBooking(res, booking._id, userId, 200, 'Drone booking cancelled successfully');
  } catch (error) {
    console.error('CANCEL DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to cancel drone booking',
      error: error.message,
    });
  }
};

/*
 * Allowed on or after the work date.
 */
export const completeDroneBooking = async (req, res) => {
  try {
    const loaded = await loadBookingForUser(req, res);
    if (!loaded) return;

    const { booking, userId } = loaded;

    if (booking.status !== 'confirmed') {
      return res.status(400).json({ success: false, message: 'Only confirmed bookings can be completed' });
    }

    if (booking.bookingDate > todayInIndia()) {
      return res.status(400).json({
        success: false,
        message: 'A booking can be completed only on or after the work date',
      });
    }

    const updated = await DroneBooking.findOneAndUpdate(
      { _id: booking._id, status: 'confirmed' },
      { $set: { status: 'completed', completedAt: new Date() } },
      { returnDocument: 'after' }
    );

    if (!updated) return staleBookingResponse(res);

    await DroneService.updateOne(
      { _id: booking.drone._id },
      { $inc: { totalJobsCompleted: 1, totalAcresCovered: booking.areaAcres } }
    );

    return respondWithBooking(res, booking._id, userId, 200, 'Drone booking completed successfully');
  } catch (error) {
    console.error('COMPLETE DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to complete drone booking',
      error: error.message,
    });
  }
};

export const reviewDroneBooking = async (req, res) => {
  try {
    const loaded = await loadBookingForUser(req, res);
    if (!loaded) return;

    const { booking, role, userId } = loaded;

    if (role !== 'farmer') {
      return res.status(403).json({ success: false, message: 'Only the farmer can review this booking' });
    }

    const rating = Number(req.body?.rating);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: 'Rating must be a whole number from 1 to 5',
      });
    }

    const updated = await DroneBooking.findOneAndUpdate(
      { _id: booking._id, status: 'completed', 'review.rating': null },
      {
        $set: {
          'review.rating': rating,
          'review.comment': trimText(req.body?.comment),
          'review.createdAt': new Date(),
        },
      },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return res.status(400).json({
        success: false,
        message:
          booking.status !== 'completed'
            ? 'You can review only after the work is completed'
            : 'You have already reviewed this booking',
      });
    }

    await refreshDroneRating(booking.drone._id);

    return respondWithBooking(res, booking._id, userId, 200, 'Thank you for your review');
  } catch (error) {
    console.error('REVIEW DRONE BOOKING ERROR:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to submit review',
      error: error.message,
    });
  }
};
