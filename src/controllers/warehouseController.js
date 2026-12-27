import mongoose from 'mongoose';

import Warehouse from '../models/Warehouse.js';
import { ApiError, handleApi } from '../utils/apiError.js';
import { parsePoint } from '../utils/geo.js';

const MAX_LISTED = 1000;
const MAX_PER_OWNER = 25;
const MAX_IMAGES = 5;

const trimString = (value) => (typeof value === 'string' ? value.trim() : '');

/*
 * The request body as model fields. Throws on anything unusable.
 */
const readFields = (body = {}) => {
  const fields = {
    name: trimString(body.name),
    operator: trimString(body.operator),
    phone: trimString(body.phone).replace(/[\s-]/g, ''),
    state: trimString(body.state),
    district: trimString(body.district),
    village: trimString(body.village),
    address: trimString(body.address),
    commodity: trimString(body.commodity),
  };

  for (const key of ['name', 'operator', 'state', 'district', 'commodity']) {
    if (!fields[key]) throw new ApiError(`${key} is required`);
  }

  if (!/^(\+91)?[6-9]\d{9}$/.test(fields.phone)) {
    throw new ApiError('Enter a valid 10 digit mobile number');
  }

  const hasCapacity = !['', null, undefined].includes(body.capacity);
  const capacity = hasCapacity ? Number(body.capacity) : null;
  if (hasCapacity && !(capacity >= 1 && capacity <= 10000000)) {
    throw new ApiError('Capacity must be a number of metric tonnes');
  }

  const point = parsePoint(body);

  const images = (Array.isArray(body.images) ? body.images : [])
    .filter((url) => typeof url === 'string' && url.startsWith('https://'))
    .slice(0, MAX_IMAGES);

  return {
    ...fields,
    capacity,
    lat: point?.lat ?? null,
    lng: point?.lng ?? null,
    images,
  };
};

const toClient = (doc, userId) => ({
  id: String(doc._id),
  name: doc.name,
  operator: doc.operator,
  phone: doc.phone,
  state: doc.state,
  district: doc.district,
  village: doc.village,
  address: doc.address,
  commodity: doc.commodity,
  capacity: doc.capacity,
  lat: doc.lat,
  lng: doc.lng,
  images: doc.images,
  mine: String(doc.owner) === String(userId),
});

// only the owner can change or remove a listing
const findOwn = async (req) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    throw new ApiError('Warehouse not found', 404);
  }

  const warehouse = await Warehouse.findOne({ _id: req.params.id, owner: req.user.userId });
  if (!warehouse) throw new ApiError('Warehouse not found', 404);

  return warehouse;
};

export const listWarehouses = handleApi('Failed to load warehouses', async (req, res) => {
  const warehouses = await Warehouse.find().sort({ createdAt: -1 }).limit(MAX_LISTED).lean();

  res.json({
    success: true,
    warehouses: warehouses.map((item) => toClient(item, req.user.userId)),
  });
});

export const createWarehouse = handleApi('Failed to add the warehouse', async (req, res) => {
  const fields = readFields(req.body);
  const owner = req.user.userId;

  if ((await Warehouse.countDocuments({ owner })) >= MAX_PER_OWNER) {
    throw new ApiError(`You can list at most ${MAX_PER_OWNER} warehouses`);
  }

  const warehouse = await Warehouse.create({ ...fields, owner });

  res.status(201).json({ success: true, warehouse: toClient(warehouse, owner) });
});

export const updateWarehouse = handleApi('Failed to update the warehouse', async (req, res) => {
  const warehouse = await findOwn(req);

  warehouse.set(readFields(req.body));
  await warehouse.save();

  res.json({ success: true, warehouse: toClient(warehouse, req.user.userId) });
});

export const deleteWarehouse = handleApi('Failed to delete the warehouse', async (req, res) => {
  const warehouse = await findOwn(req);

  await warehouse.deleteOne();

  res.json({ success: true });
});
