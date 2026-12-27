/*
|--------------------------------------------------------------------------
| DRONE SERVICE OPTIONS
|--------------------------------------------------------------------------
|
| Values for the drone service forms. The app uses GET /api/drones/meta
| instead of hardcoding these.
|
| service names are free text on a listing (an operator can add their
| own); DRONE_SERVICES is the suggested list.
|
*/

export const DRONE_SERVICES = [
  'Pesticide Spraying',
  'Fertilizer Spraying',
  'Herbicide Spraying',
  'Fungicide Spraying',
  'Seed Sowing',
  'Crop Health Monitoring',
  'Field Mapping',
  'Irrigation Survey',
];

export const RATE_UNITS = ['acre', 'hour', 'job'];

export const TIME_SLOTS = ['morning', 'afternoon', 'evening'];

/* Spraying works best in calm air, so the slots are early / late in the day */
export const TIME_SLOT_LABELS = {
  morning: '6 AM - 10 AM',
  afternoon: '10 AM - 3 PM',
  evening: '3 PM - 6 PM',
};

export const MATERIAL_PROVIDERS = ['farmer', 'operator'];

export const AVAILABILITY_OPTIONS = ['available', 'unavailable', 'busy'];

export const PAYMENT_METHODS = ['cod', 'upi', 'card', 'wallet'];

export const CROP_SUGGESTIONS = [
  'Paddy',
  'Wheat',
  'Cotton',
  'Sugarcane',
  'Soybean',
  'Maize',
  'Groundnut',
  'Chilli',
  'Tomato',
  'Grapes',
  'Banana',
  'Other',
];

export const MAX_BOOKING_ACRES = 500;

export const MAX_ADVANCE_DAYS = 90;

export const DEFAULT_DAILY_CAPACITY = 40;
