import mongoose from 'mongoose';

/*
|--------------------------------------------------------------------------
| DRONE BOOKING
|--------------------------------------------------------------------------
|
| A farmer books a drone operator for one day, for an area in acres.
|
|   pending   -> farmer sent the request, waiting for the operator
|   confirmed -> operator accepted
|   completed -> work done
|   rejected  -> operator declined
|   cancelled -> farmer or operator cancelled, or the request expired
|
| A drone can take several jobs a day, as long as the confirmed acres
| stay within its dailyCapacityAcres.
|
| bookingDate is UTC midnight of the Indian calendar date.
|
*/

const droneBookingSchema = new mongoose.Schema(
  {
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    drone: { type: mongoose.Schema.Types.ObjectId, ref: 'DroneService', required: true, index: true },

    /* SCHEDULE */
    bookingDate: { type: Date, required: true },
    timeSlot: { type: String, enum: ['morning', 'afternoon', 'evening'], default: 'morning' },

    /* WORK */
    service: { type: String, required: true, trim: true },
    crop: { type: String, default: '', trim: true },
    areaAcres: { type: Number, required: true, min: 0.1 },
    materialProvidedBy: { type: String, enum: ['farmer', 'operator'], default: 'farmer' },
    materialName: { type: String, default: '', trim: true },

    /* PRICING (always calculated by the server) */
    rate: { type: Number, min: 0, default: 0 },
    rateUnit: { type: String, enum: ['acre', 'hour', 'job'], default: 'acre' },
    billableQuantity: { type: Number, min: 0, default: 0 },
    basePrice: { type: Number, min: 0, default: 0 },
    platformFee: { type: Number, min: 0, default: 0 },
    taxes: { type: Number, min: 0, default: 0 },
    totalAmount: { type: Number, min: 0, default: 0 },

    /* FARM */
    state: { type: String, default: '', trim: true },
    district: { type: String, default: '', trim: true },
    village: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    farmName: { type: String, default: '', trim: true },
    farmLocation: { type: String, default: '', trim: true },

    paymentMethod: { type: String, enum: ['cod', 'upi', 'card', 'wallet'], default: 'cod' },

    farmerNotes: { type: String, default: '', trim: true, maxlength: 500 },
    ownerNotes: { type: String, default: '', trim: true, maxlength: 500 },

    status: {
      type: String,
      enum: ['pending', 'confirmed', 'rejected', 'cancelled', 'completed'],
      default: 'pending',
      index: true,
    },
    rejectionReason: { type: String, default: '', trim: true, maxlength: 500 },
    cancellationReason: { type: String, default: '', trim: true, maxlength: 500 },
    cancelledBy: { type: String, enum: ['farmer', 'owner', 'system', null], default: null },

    acceptedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },

    review: {
      rating: { type: Number, min: 1, max: 5, default: null },
      comment: { type: String, default: '', trim: true, maxlength: 500 },
      createdAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

droneBookingSchema.index({ farmer: 1, createdAt: -1 });
droneBookingSchema.index({ drone: 1, createdAt: -1 });
droneBookingSchema.index({ drone: 1, status: 1, bookingDate: 1 });

export default mongoose.model('DroneBooking', droneBookingSchema);
