import mongoose from 'mongoose';

/*
|--------------------------------------------------------------------------
| DRONE SERVICE
|--------------------------------------------------------------------------
|
| A drone operator's listing: the drone, the work it does (spraying,
| sowing, monitoring...), the rate for each, and where it operates.
| Farmers book it for a day and an area in acres.
|
*/

const rateSchema = new mongoose.Schema({
  service: { type: String, required: true, trim: true, maxlength: 100 },
  amount: { type: Number, required: true, min: 0 },
  unit: { type: String, enum: ['acre', 'hour', 'job'], default: 'acre' },
});

const droneServiceSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },

    /* Business or operator name shown to farmers */
    ownerName: { type: String, required: true, trim: true, maxlength: 100 },

    /* Listing title, e.g. "Heavy-duty spray drone" */
    name: { type: String, required: true, trim: true, maxlength: 100 },

    description: { type: String, default: '', trim: true, maxlength: 500 },

    images: { type: [String], default: [] },

    /* DRONE */
    droneBrand: { type: String, default: '', trim: true },
    droneModel: { type: String, default: '', trim: true },
    tankCapacityLiters: { type: Number, min: 0, default: 0 },
    coveragePerHourAcres: { type: Number, min: 0, default: 0 },

    /* The most acres this operator can cover in one day */
    dailyCapacityAcres: { type: Number, min: 1, default: 40 },

    /* PILOT */
    pilotName: { type: String, default: '', trim: true },
    pilotExperienceYears: { type: Number, min: 0, default: 0 },
    dgcaCertified: { type: Boolean, default: false },

    /* WORK + PRICING */
    services: { type: [String], default: [] },
    rates: { type: [rateSchema], default: [] },
    minAcres: { type: Number, min: 0, default: 1 },
    providesMaterial: { type: Boolean, default: false },

    /* LOCATION / SERVICE AREA */
    state: { type: String, default: '', trim: true },
    district: { type: String, default: '', trim: true },
    village: { type: String, default: '', trim: true },
    serviceRadiusKm: { type: Number, min: 0, default: 30 },

    availability: {
      type: String,
      enum: ['available', 'unavailable', 'busy'],
      default: 'available',
      index: true,
    },

    ownerNotes: { type: String, default: '', trim: true },

    isActive: { type: Boolean, default: true, index: true },

    rating: { type: Number, min: 0, max: 5, default: 0 },
    totalReviews: { type: Number, min: 0, default: 0 },
    totalJobsCompleted: { type: Number, min: 0, default: 0 },
    totalAcresCovered: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

droneServiceSchema.index({
  name: 'text',
  droneBrand: 'text',
  droneModel: 'text',
  services: 'text',
  ownerName: 'text',
});
droneServiceSchema.index({ availability: 1, isActive: 1 });
droneServiceSchema.index({ state: 1, district: 1 });
droneServiceSchema.index({ owner: 1, createdAt: -1 });

export default mongoose.model('DroneService', droneServiceSchema);
