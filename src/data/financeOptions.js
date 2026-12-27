/*
|--------------------------------------------------------------------------
| FINANCE OPTIONS (loans + insurance)
|--------------------------------------------------------------------------
| Shared by the product + application controllers and sent to the app
| through /api/finance/meta so the two never drift apart.
*/

export const FINANCE_KINDS = ['loan', 'insurance'];

export const LOAN_CATEGORIES = [
  'crop_loan',
  'tractor_equipment',
  'land_development',
  'dairy_livestock',
  'irrigation',
  'agri_business',
  'gold_loan',
  'personal_emergency',
];

export const INSURANCE_CATEGORIES = [
  'crop_insurance',
  'livestock_insurance',
  'equipment_insurance',
  'weather_index',
  'health_insurance',
  'life_accident',
  'farm_property',
];

export const CATEGORIES = {
  loan: LOAN_CATEGORIES,
  insurance: INSURANCE_CATEGORIES,
};

export const PROVIDER_TYPES = [
  'bank',
  'nbfc',
  'cooperative',
  'insurance_company',
  'insurance_agent',
  'individual',
  'shg',
];

/* Provider types allowed for each kind */
export const PROVIDER_TYPES_BY_KIND = {
  loan: ['bank', 'nbfc', 'cooperative', 'individual', 'shg'],
  insurance: ['insurance_company', 'insurance_agent', 'bank'],
};

export const AVAILABILITY_OPTIONS = ['open', 'paused'];

export const DOCUMENT_SUGGESTIONS = [
  'Aadhaar card',
  'PAN card',
  'Land record (7/12, Khatauni)',
  'Bank passbook',
  'Passport photo',
  'Income proof',
  'Crop sowing certificate',
  'Quotation of equipment',
  'Livestock health certificate',
  'Address proof',
];

export const APPLICATION_STATUSES = [
  'pending',
  'in_review',
  'approved',
  'completed',
  'rejected',
  'withdrawn',
];

/* Statuses that still hold the applicant's slot for that product */
export const ACTIVE_STATUSES = ['pending', 'in_review', 'approved'];

/* From here on the phone numbers are shared */
export const CONTACT_STATUSES = ['in_review', 'approved', 'completed'];

export const CROP_SUGGESTIONS = [
  'Wheat', 'Rice', 'Cotton', 'Sugarcane', 'Soybean', 'Maize',
  'Onion', 'Potato', 'Tomato', 'Groundnut', 'Mustard', 'Pulses',
];

export const MAX_LOAN_AMOUNT = 100000000; // 10 crore
export const MAX_COVER_AMOUNT = 100000000;
export const MAX_TENURE_MONTHS = 360;
