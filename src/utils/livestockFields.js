import { LIVESTOCK_GENDERS } from '../data/marketCategories.js';

/*
|--------------------------------------------------------------------------
| LIVESTOCK LISTING VALIDATION
|--------------------------------------------------------------------------
|
| Pure function (no database) used by the listing controller.
|
*/

const EAR_TAG_PATTERN = /^\d{12}$/;

const trim = (value) => (typeof value === 'string' ? value.trim() : '');

/*
 * Optional number in a range. '' / null clear the value.
 * Returns { value } or { error }.
 */
const readNumber = (raw, { label, min, max, integer = false }) => {
  if (raw === null || raw === '') return { value: null };

  const value = Number(raw);

  if (!Number.isFinite(value) || value < min || value > max) {
    return { error: `${label} must be between ${min} and ${max}` };
  }

  if (integer && !Number.isInteger(value)) {
    return { error: `${label} must be a whole number` };
  }

  return { value };
};

const NUMBER_FIELDS = {
  ageMonths: { label: 'Age in months', min: 0, max: 600, integer: true },
  weightKg: { label: 'Weight in kg', min: 1, max: 2000 },
  milkYieldPerDay: { label: 'Milk per day in litres', min: 0, max: 80 },
  lactationNumber: { label: 'Lactation number', min: 0, max: 20, integer: true },
  pregnancyMonths: { label: 'Months of pregnancy', min: 1, max: 15, integer: true },
};

/*
 * category: the entry from MARKET_CATEGORIES
 * quantity: the quantity the listing will have after this request
 *
 * Returns { fields } or { error }. On update only the fields that were
 * sent are returned, plus any that the final gender / category make
 * meaningless (cleared).
 */
export const buildLivestockFields = (body, { isCreate, existing = null, category, quantity }) => {
  const fields = {};
  const has = (key) => body[key] !== undefined;

  if (has('breed')) fields.breed = trim(body.breed);
  if (has('healthNotes')) fields.healthNotes = trim(body.healthNotes);
  if (has('isVaccinated')) fields.isVaccinated = Boolean(body.isVaccinated);
  if (has('isPregnant')) fields.isPregnant = Boolean(body.isPregnant);

  for (const [key, rules] of Object.entries(NUMBER_FIELDS)) {
    if (!has(key)) continue;

    const { value, error } = readNumber(body[key], rules);

    if (error) return { error };

    fields[key] = value;
  }

  if (has('earTagNumber')) {
    const earTagNumber = trim(body.earTagNumber).replace(/[\s-]/g, '');

    if (earTagNumber && !EAR_TAG_PATTERN.test(earTagNumber)) {
      return { error: 'Ear tag (Pashu Aadhaar) number must be 12 digits' };
    }

    fields.earTagNumber = earTagNumber;
  }

  const final = (key) => (fields[key] !== undefined ? fields[key] : existing?.[key]);

  const ageMonths = final('ageMonths');

  if (ageMonths === null || ageMonths === undefined) {
    return { error: 'Age of the animal is required' };
  }

  /* GENDER: fixed by the category, otherwise chosen by the seller */

  if (category?.gender) {
    if (body.gender && body.gender !== category.gender) {
      return { error: `${category.label} must be listed as ${category.gender}` };
    }

    if (isCreate || has('gender') || has('category')) fields.gender = category.gender;
  } else if (has('gender')) {
    fields.gender = body.gender;
  }

  const gender = final('gender');

  if (!LIVESTOCK_GENDERS.includes(gender)) {
    return { error: `Gender must be one of: ${LIVESTOCK_GENDERS.join(', ')}` };
  }

  /* a sold out listing has quantity 0 and may stay "mixed" */
  if (gender === 'mixed' && quantity === 1) {
    return { error: 'Mixed is only for a group of animals' };
  }

  /* MILK AND PREGNANCY only apply to some animals */

  if (!category?.canMilk || gender === 'male') {
    fields.milkYieldPerDay = null;
    fields.lactationNumber = null;
  }

  if (gender === 'male' || category?.key === 'poultry') {
    fields.isPregnant = false;
  }

  if (!final('isPregnant') || fields.isPregnant === false) {
    fields.pregnancyMonths = null;
  }

  return { fields };
};
