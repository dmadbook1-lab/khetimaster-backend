import Labourer from '../models/Labourer.js';
import Doctor from '../models/Doctor.js';
import DeliveryPartner from '../models/DeliveryPartner.js';

/*
 * Labourers, doctors and drivers created in the admin panel have no app
 * user. The old unique index on `user` allowed only one such record, so
 * replace it with one that applies only when `user` is set. Safe to run
 * on every start.
 */
export async function ensureProviderIndexes() {
  for (const Model of [Labourer, Doctor, DeliveryPartner]) {
    try {
      await Model.createCollection().catch(() => {});

      const indexes = await Model.collection.indexes();
      const current = indexes.find((index) => index.name === 'user_1');

      if (current && !current.partialFilterExpression) {
        await Model.collection.dropIndex('user_1');
        console.log(`Replaced the user index on ${Model.collection.name}`);
      }

      await Model.collection.createIndex(
        { user: 1 },
        { name: 'user_1', unique: true, partialFilterExpression: { user: { $type: 'objectId' } } }
      );
    } catch (error) {
      console.error(`Provider index update failed for ${Model.collection.name}:`, error.message);
    }
  }
}
