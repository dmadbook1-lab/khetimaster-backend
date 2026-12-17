import mongoose from 'mongoose';
import { ensureProviderIndexes } from './providerIndexes.js';
import { ensureOfficialCommunities } from '../services/communityService.js';

const connectDB = async () => {
  try {
    const connection = await mongoose.connect(process.env.MONGO_URI);

    console.log(`MongoDB connected: ${connection.connection.host}`);

    await ensureProviderIndexes();
    await ensureOfficialCommunities();
  } catch (error) {
    console.error(`MongoDB connection failed: ${error.message}`);

    process.exit(1);
  }
};

export default connectDB;
