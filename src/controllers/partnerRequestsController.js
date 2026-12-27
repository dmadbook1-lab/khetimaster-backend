/*
|--------------------------------------------------------------------------
| BOOKING REQUESTS (admin panel)
|--------------------------------------------------------------------------
|
| Farmers book the listed machinery, labourers, doctors and drivers in
| the app. The panel lists those requests and acts on them through the
| app's own booking handlers, as the listing's owner.
|
| Privacy: the farmer's name and village are shown; their phone number
| only once the request is accepted, the same rule the app uses.
|
*/

import mongoose from 'mongoose';

import Machinery from '../models/Machinery.js';
import MachineryBooking from '../models/MachineryBooking.js';
import DroneService from '../models/DroneService.js';
import DroneBooking from '../models/DroneBooking.js';
import FinanceProduct from '../models/FinanceProduct.js';
import FinanceApplication from '../models/FinanceApplication.js';
import Labourer from '../models/Labourer.js';
import LabourBooking from '../models/LabourBooking.js';
import Doctor from '../models/Doctor.js';
import DoctorConsultation from '../models/DoctorConsultation.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import DeliveryBooking from '../models/DeliveryBooking.js';

import * as machinery from './machineryBookingController.js';
import * as drone from './droneBookingController.js';
import * as finance from './financeApplicationController.js';
import * as labour from './labourBookingController.js';
import * as doctor from './doctorConsultationController.js';
import * as delivery from './deliveryBookingController.js';

import { ownedBy } from '../utils/partnerScope.js';
import { ApiError, handleApi } from '../utils/apiError.js';

const TYPES = {
  machinery: {
    Booking: MachineryBooking,
    ref: 'machinery',
    Provider: Machinery,
    ownerFields: ['owner'],
    providerFields: 'name category owner',
    customer: 'farmer',
    actions: {
      accept: machinery.acceptMachineryBooking,
      reject: machinery.rejectMachineryBooking,
      cancel: machinery.cancelMachineryBooking,
      complete: machinery.completeMachineryBooking,
    },
  },
  drone: {
    Booking: DroneBooking,
    ref: 'drone',
    Provider: DroneService,
    ownerFields: ['owner'],
    providerFields: 'name ownerName owner',
    customer: 'farmer',
    actions: {
      accept: drone.acceptDroneBooking,
      reject: drone.rejectDroneBooking,
      cancel: drone.cancelDroneBooking,
      complete: drone.completeDroneBooking,
    },
  },
  finance: {
    Booking: FinanceApplication,
    ref: 'product',
    Provider: FinanceProduct,
    ownerFields: ['owner'],
    providerFields: 'name providerName kind owner',
    customer: 'applicant',
    actions: {
      review: finance.reviewApplication,
      accept: finance.approveApplication,
      reject: finance.rejectApplication,
      complete: finance.completeApplication,
    },
  },
  labour: {
    Booking: LabourBooking,
    ref: 'labourer',
    Provider: Labourer,
    ownerFields: ['user', 'managedBy'],
    providerFields: 'fullName labourType user managedBy',
    customer: 'farmer',
    actions: {
      accept: labour.acceptBooking,
      reject: labour.rejectBooking,
      cancel: labour.cancelBooking,
      complete: labour.completeBooking,
    },
  },
  doctor: {
    Booking: DoctorConsultation,
    ref: 'doctor',
    Provider: Doctor,
    ownerFields: ['user', 'managedBy'],
    providerFields: 'fullName doctorType user managedBy',
    customer: 'farmer',
    actions: {
      accept: doctor.acceptConsultation,
      reject: doctor.rejectConsultation,
      cancel: doctor.cancelConsultation,
      complete: doctor.completeConsultation,
    },
  },
  delivery: {
    Booking: DeliveryBooking,
    ref: 'partner',
    Provider: DeliveryPartner,
    ownerFields: ['user', 'managedBy'],
    providerFields: 'fullName vehicleType vehicleNumber user managedBy',
    customer: 'customer',
    actions: {
      accept: delivery.acceptDeliveryBooking,
      reject: delivery.rejectDeliveryBooking,
      cancel: delivery.cancelDeliveryBooking,
      arrived: delivery.markArrived,
      picked_up: delivery.markPickedUp,
      deliver: delivery.markDelivered,
    },
  },
};

const typeOf = (name) => {
  if (!Object.hasOwn(TYPES, name)) throw new ApiError('Unknown request type', 404);
  return TYPES[name];
};

const CONTACT_SHARED = [
  'accepted',
  'confirmed',
  'arrived',
  'picked_up',
  'delivered',
  'completed',
  'in_review',
  'approved',
];

const hidePrivate = (booking, type) => {
  const shared = CONTACT_SHARED.includes(booking.status);
  const plain = { ...booking, customer: booking[type.customer] };
  delete plain.farmer;
  delete plain.deliveryOtp;

  if (plain.customer && !shared) {
    const { phoneNumber, ...rest } = plain.customer;
    plain.customer = rest;
  }

  for (const stop of ['pickup', 'drop']) {
    if (plain[stop] && !shared) plain[stop] = { ...plain[stop], contactPhone: '' };
  }

  return { ...plain, provider: booking[type.ref], providerRef: undefined };
};

// ids of the providers this account may manage; null means all
export async function ownProviderIds(req, type) {
  const scope = ownedBy(req, 'owner');
  if (!Object.keys(scope).length) return null;

  const or = type.ownerFields.map((field) => ({ [field]: req.user.userId }));
  return type.Provider.find({ $or: or }).distinct('_id');
}

export const REQUEST_TYPES = TYPES;

/* GET /requests/:type?status&page&limit */
export const listRequests = handleApi('Failed to load requests', async (req, res) => {
  const type = typeOf(req.params.type);
  const ids = await ownProviderIds(req, type);
  const filter = ids ? { [type.ref]: { $in: ids } } : {};

  if (req.query.status) filter.status = String(req.query.status);

  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 1000);

  const [bookings, total] = await Promise.all([
    type.Booking.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(type.customer, 'fullName phoneNumber village district')
      .populate(type.ref, type.providerFields)
      .lean(),
    type.Booking.countDocuments(filter),
  ]);

  res.json({
    success: true,
    items: bookings.map((b) => hidePrivate(b, type)),
    pagination: { page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) },
  });
});

/* PATCH /requests/:type/:id/:action  { reason?, otp? } */
export const actOnRequest = handleApi('Failed to update the request', async (req, res) => {
  const type = typeOf(req.params.type);
  const { id, action } = req.params;

  if (!Object.hasOwn(type.actions, action)) throw new ApiError('Unknown action', 404);
  if (!mongoose.isObjectIdOrHexString(id)) throw new ApiError('Request not found', 404);

  const booking = await type.Booking.findById(id).populate(type.ref, type.ownerFields.join(' '));
  const provider = booking?.[type.ref];
  const owner = type.ownerFields.map((field) => provider?.[field]).find(Boolean);

  const ids = await ownProviderIds(req, type);
  const allowed = !ids || ids.some((providerId) => String(providerId) === String(provider?._id));

  if (!booking || !owner || !allowed) throw new ApiError('Request not found', 404);

  req.user = { ...req.user, userId: String(owner) };

  // the app handlers answer with the farmer's details already filtered
  await type.actions[action](req, res);
});
