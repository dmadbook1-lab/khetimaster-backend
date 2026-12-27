/*
|--------------------------------------------------------------------------
| SERVICE LISTINGS (admin panel)
|--------------------------------------------------------------------------
|
| Machinery, nursery, trade and dairy listings are created and edited by
| running the app's own handlers as the account that owns the listing, so
| the panel and the app share one set of rules.
|
| Labourers, doctors and delivery drivers are one-per-user in the app, so
| the panel creates them with `managedBy` (and no app user) instead,
| using the same field validation.
|
*/

import mongoose from 'mongoose';

import Machinery from '../models/Machinery.js';
import MachineryBooking from '../models/MachineryBooking.js';
import DroneService from '../models/DroneService.js';
import DroneBooking from '../models/DroneBooking.js';
import FinanceProduct from '../models/FinanceProduct.js';
import FinanceApplication from '../models/FinanceApplication.js';
import Plant from '../models/Plant.js';
import MarketListing from '../models/MarketListing.js';
import DairyProduct from '../models/DairyProduct.js';
import Labourer from '../models/Labourer.js';
import LabourBooking from '../models/LabourBooking.js';
import Doctor from '../models/Doctor.js';
import DoctorConsultation from '../models/DoctorConsultation.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import DeliveryBooking from '../models/DeliveryBooking.js';
import User from '../models/User.js';

import {
  createMachinery,
  updateMyMachinery,
  getMachineryMeta,
} from './machineryController.js';
import { createDrone, updateMyDrone, getDroneMeta } from './droneController.js';
import {
  createProduct as createFinanceProduct,
  updateMyProduct as updateFinanceProduct,
  getFinanceMeta,
} from './financeController.js';
import { createPlant, updatePlant, getNurseryMeta } from './nurseryController.js';
import {
  createListing,
  updateListing,
  updateListingStatus,
  deleteListing,
  getMarketMeta,
} from './marketListingController.js';
import { createProduct, updateProduct, deleteProduct } from './dairyProductController.js';
import { getDairyMeta } from './dairySellerController.js';
import { buildLabourerFields, getLabourMeta } from './labourerController.js';
import { buildDoctorFields, getDoctorMeta } from './doctorController.js';
import { buildPartnerFields, getDeliveryMeta } from './deliveryPartnerController.js';

import { listResource } from '../admin/adminService.js';
import { isSuperAdmin, ownedBy } from '../utils/partnerScope.js';
import { ApiError, handleApi } from '../utils/apiError.js';

const managedProvider = ({ Model, build, Booking, ref, label }) => ({
  model: Model,
  ownerField: 'managedBy',
  label,
  booking: { model: Booking, ref },

  create: handleApi(`Failed to add the ${label}`, async (req, res) => {
    const { fields, error } = build(req.body, { isCreate: true });
    if (error) throw new ApiError(error);
    if (!fields.phoneNumber) throw new ApiError('A phone number is required so farmers can reach them');

    const item = await Model.create({
      ...fields,
      managedBy: req.user.userId,
      profileCompleted: true,
      isActive: true,
    });

    res.status(201).json({ success: true, item });
  }),

  update: handleApi(`Failed to save the ${label}`, async (req, res) => {
    const existing = await Model.findById(req.params.id);
    const { fields, error } = build(req.body, { isCreate: false, existing });
    if (error) throw new ApiError(error);

    const item = await Model.findByIdAndUpdate(
      existing._id,
      { $set: fields },
      { returnDocument: 'after', runValidators: true }
    );

    res.json({ success: true, item });
  }),

  // history would be orphaned, so a provider with bookings can only be hidden
  remove: handleApi(`Failed to delete the ${label}`, async (req, res) => {
    if (await Booking.exists({ [ref]: req.params.id })) {
      throw new ApiError('This profile has bookings. Hide it instead of deleting it.', 409);
    }
    await Model.deleteOne({ _id: req.params.id });
    res.json({ success: true, deletedId: req.params.id });
  }),
});

const SERVICES = {
  machinery: {
    model: Machinery,
    ownerField: 'owner',
    label: 'machine',
    meta: getMachineryMeta,
    create: createMachinery,
    update: updateMyMachinery,
    remove: handleApi('Failed to delete the machine', async (req, res) => {
      if (await MachineryBooking.exists({ machinery: req.params.id })) {
        throw new ApiError('This machine has bookings. Hide it instead of deleting it.', 409);
      }
      await Machinery.deleteOne({ _id: req.params.id });
      res.json({ success: true, deletedId: req.params.id });
    }),
  },

  drones: {
    model: DroneService,
    ownerField: 'owner',
    label: 'drone service',
    meta: getDroneMeta,
    create: createDrone,
    update: updateMyDrone,
    remove: handleApi('Failed to delete the drone service', async (req, res) => {
      if (await DroneBooking.exists({ drone: req.params.id })) {
        throw new ApiError('This drone service has bookings. Hide it instead of deleting it.', 409);
      }
      await DroneService.deleteOne({ _id: req.params.id });
      res.json({ success: true, deletedId: req.params.id });
    }),
  },

  finance: {
    model: FinanceProduct,
    ownerField: 'owner',
    label: 'loan or insurance product',
    meta: getFinanceMeta,
    create: createFinanceProduct,
    update: updateFinanceProduct,
    remove: handleApi('Failed to delete the product', async (req, res) => {
      if (await FinanceApplication.exists({ product: req.params.id })) {
        throw new ApiError('This product has applications. Hide it instead of deleting it.', 409);
      }
      await FinanceProduct.deleteOne({ _id: req.params.id });
      res.json({ success: true, deletedId: req.params.id });
    }),
  },

  plants: {
    model: Plant,
    ownerField: 'seller.userId',
    label: 'nursery product',
    meta: getNurseryMeta,
    create: createPlant,
    update: updatePlant,
    // past orders point at the plant, so it is only hidden
    remove: handleApi('Failed to remove the product', async (req, res) => {
      await Plant.updateOne({ _id: req.params.id }, { $set: { isActive: false } });
      res.json({ success: true, deletedId: req.params.id });
    }),
  },

  'market-listings': {
    model: MarketListing,
    ownerField: 'seller',
    label: 'trade listing',
    scope: { status: { $ne: 'DELETED' } },
    meta: getMarketMeta,
    create: createListing,
    update: updateListing,
    status: updateListingStatus,
    remove: deleteListing,
  },

  'dairy-products': {
    model: DairyProduct,
    ownerField: 'user',
    label: 'dairy product',
    scope: { status: { $ne: 'DELETED' } },
    meta: getDairyMeta,
    create: createProduct,
    update: updateProduct,
    // the dairy update handler also takes status
    status: updateProduct,
    remove: deleteProduct,
  },

  labourers: {
    ...managedProvider({
      Model: Labourer,
      build: buildLabourerFields,
      Booking: LabourBooking,
      ref: 'labourer',
      label: 'labourer',
    }),
    meta: getLabourMeta,
  },

  doctors: {
    ...managedProvider({
      Model: Doctor,
      build: buildDoctorFields,
      Booking: DoctorConsultation,
      ref: 'doctor',
      label: 'doctor',
    }),
    meta: getDoctorMeta,
  },

  'delivery-partners': {
    ...managedProvider({
      Model: DeliveryPartner,
      build: buildPartnerFields,
      Booking: DeliveryBooking,
      ref: 'partner',
      label: 'delivery driver',
    }),
    meta: getDeliveryMeta,
  },
};

const serviceOf = (name) => {
  if (!Object.hasOwn(SERVICES, name)) throw new ApiError('Unknown service', 404);
  return SERVICES[name];
};

const valueAt = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);

/*
 * Loads a listing this account may manage, or throws.
 */
async function loadListing(req) {
  const service = serviceOf(req.params.service);
  const { id } = req.params;

  if (!mongoose.isObjectIdOrHexString(id)) throw new ApiError('Listing not found', 404);

  const doc = await service.model
    .findOne({ _id: id, ...ownedBy(req, service.ownerField) })
    .lean();

  if (!doc) throw new ApiError('Listing not found', 404);

  return { service, doc };
}

/*
 * Runs an app handler as the listing's owner. loadListing has already
 * checked that this account may manage the listing.
 */
const asOwner = (req, doc, service) => {
  const owner = valueAt(doc, service.ownerField);
  if (owner) req.user = { ...req.user, userId: String(owner) };
};

export const getServiceMeta = handleApi('Failed to load form options', async (req, res) => {
  await serviceOf(req.params.service).meta(req, res);
});

export const listServiceItems = handleApi('Failed to load listings', async (req, res) => {
  const service = serviceOf(req.params.service);
  const scope = { ...service.scope, ...ownedBy(req, service.ownerField) };

  // scope is applied on top of whatever the query asks for
  res.json({ success: true, ...(await listResource(req.params.service, req.query, scope)) });
});

export const createServiceItem = handleApi('Failed to add the listing', async (req, res) => {
  const service = serviceOf(req.params.service);

  // buyers reach the seller through this account's name and phone
  const account = await User.findById(req.user.userId).select('fullName phoneNumber').lean();
  if (!account?.fullName || !account?.phoneNumber) {
    throw new ApiError('Add your name and phone number in My profile before listing');
  }

  await service.create(req, res);
});

export const updateServiceItem = handleApi('Failed to save the listing', async (req, res) => {
  const { service, doc } = await loadListing(req);
  asOwner(req, doc, service);
  await service.update(req, res);
});

export const deleteServiceItem = handleApi('Failed to delete the listing', async (req, res) => {
  const { service, doc } = await loadListing(req);
  asOwner(req, doc, service);
  await service.remove(req, res);
});

/*
 * PATCH /services/:service/:id/status
 *   trade and dairy: { status: ACTIVE | PAUSED }
 *   others:          { isActive?, availability?, isOnline? }
 */
export const setServiceItemStatus = handleApi('Failed to change the status', async (req, res) => {
  const { service, doc } = await loadListing(req);

  if (service.status) {
    asOwner(req, doc, service);
    return service.status(req, res);
  }

  const changes = {};
  const { isActive, availability, isOnline } = req.body || {};
  const paths = service.model.schema.paths;

  if (typeof isActive === 'boolean') changes.isActive = isActive;
  if (typeof isOnline === 'boolean' && paths.isOnline) changes.isOnline = isOnline;

  if (availability !== undefined) {
    if (!paths.availability?.enumValues.includes(availability)) {
      throw new ApiError('Invalid availability');
    }
    changes.availability = availability;
  }

  if (!Object.keys(changes).length) throw new ApiError('Nothing to update');

  const item = await service.model.findByIdAndUpdate(
    doc._id,
    { $set: changes },
    { returnDocument: 'after' }
  );

  res.json({ success: true, item, bySuperAdmin: isSuperAdmin(req) });
});
