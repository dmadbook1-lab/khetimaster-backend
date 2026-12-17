import mongoose from 'mongoose';

/*
 * A group that users join and post into. Official ones are created by
 * KhetiMaster (no owner) and cannot be deleted.
 */
const communitySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },

    // Only set on official communities, so seeding can find them again
    slug: {
      type: String,
    },

    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },

    avatar: {
      type: String,
      default: '',
      trim: true,
    },

    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },

    isOfficial: {
      type: Boolean,
      default: false,
    },

    membersCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    lastPostAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

communitySchema.index({ slug: 1 }, { unique: true, sparse: true });
communitySchema.index({ isOfficial: -1, membersCount: -1 });

const Community = mongoose.model('Community', communitySchema);

export default Community;
