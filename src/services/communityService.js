import Community from '../models/Community.js';
import CommunityMember from '../models/CommunityMember.js';
import CommunityPost from '../models/CommunityPost.js';
import CommunityComment from '../models/CommunityComment.js';
import CommunityReaction from '../models/CommunityReaction.js';

const OFFICIAL_COMMUNITIES = [
  {
    slug: 'farmers',
    name: 'Farmer Community',
    description: 'Crops, soil, water, pests and weather. Ask questions and share what is working in your fields.',
  },
  {
    slug: 'agri-producers',
    name: 'Agri Producers Community',
    description: 'For producers, FPOs and growers: harvest updates, quality, storage, packaging and supply.',
  },
  {
    slug: 'businesses',
    name: 'Business Community',
    description: 'For agri businesses, traders, dealers and service providers to share offers, demand and news.',
  },
];

/*
 * Creates any official community that is missing. Existing ones are left
 * untouched, so edits made later are kept.
 */
export const ensureOfficialCommunities = async () => {
  try {
    await Promise.all(
      OFFICIAL_COMMUNITIES.map((community) =>
        Community.updateOne(
          { slug: community.slug },
          { $setOnInsert: { ...community, isOfficial: true } },
          { upsert: true },
        ),
      ),
    );
  } catch (error) {
    console.error('Creating official communities failed:', error.message);
  }
};

// Removes a community's posts, their comments / reactions and memberships
export const deleteCommunityContent = async (communityId) => {
  const postIds = await CommunityPost.find({ community: communityId }).distinct('_id');

  await Promise.all([
    CommunityComment.deleteMany({ post: { $in: postIds } }),
    CommunityReaction.deleteMany({ post: { $in: postIds } }),
    CommunityPost.deleteMany({ community: communityId }),
    CommunityMember.deleteMany({ community: communityId }),
  ]);
};
