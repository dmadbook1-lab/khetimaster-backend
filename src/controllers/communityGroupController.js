import Community from '../models/Community.js';
import CommunityMember from '../models/CommunityMember.js';
import { deleteCommunityContent } from '../services/communityService.js';
import {
  escapeRegex,
  getPaging,
  getUserId,
  isHttpUrl,
  isValidId,
  sendPostPage,
  serverError,
  trimString,
} from './communityController.js';

const MIN_NAME = 3;

const MAX_NAME = 60;

const MAX_DESCRIPTION = 300;

// A cap per user keeps one account from flooding the directory
const MAX_OWNED = 10;

const formatCommunity = (community, userId, joined) => ({
  _id: community._id,
  slug: community.slug || '',
  name: community.name,
  description: community.description || '',
  avatar: community.avatar || '',
  isOfficial: Boolean(community.isOfficial),
  membersCount: Math.max(community.membersCount || 0, 0),
  isMember: joined,
  isOwner: Boolean(community.owner) && String(community.owner) === String(userId),
});

/*
 * Validates name / description / avatar. Only the fields present in the
 * body are returned, unless `requireName` is set.
 */
const readFields = async (body, { requireName, ignoreId } = {}) => {
  const fields = {};

  if (requireName || body.name !== undefined) {
    const name = trimString(body.name).replace(/\s+/g, ' ');

    if (name.length < MIN_NAME || name.length > MAX_NAME) {
      return { error: `Community name must be ${MIN_NAME}-${MAX_NAME} characters` };
    }

    const filter = { name: new RegExp(`^${escapeRegex(name)}$`, 'i') };

    if (ignoreId) filter._id = { $ne: ignoreId };

    if (await Community.exists(filter)) {
      return { error: 'A community with this name already exists' };
    }

    fields.name = name;
  }

  if (body.description !== undefined) {
    const description = trimString(body.description);

    if (description.length > MAX_DESCRIPTION) {
      return { error: `Description must be at most ${MAX_DESCRIPTION} characters` };
    }

    fields.description = description;
  }

  if (body.avatar !== undefined) {
    const avatar = trimString(body.avatar);

    if (avatar && !isHttpUrl(avatar)) {
      return { error: 'Invalid community photo URL' };
    }

    fields.avatar = avatar;
  }

  return { fields };
};

const findCommunity = async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    res.status(400).json({ success: false, message: 'Invalid community ID' });
    return null;
  }

  const community = await Community.findById(id).lean();

  if (!community) {
    res.status(404).json({ success: false, message: 'Community not found' });
    return null;
  }

  return community;
};

/*
 * GET /api/community/groups?q=
 *
 * { mine: joined communities, discover: the rest (official first) }
 */
export const getCommunities = async (req, res) => {
  try {
    const userId = getUserId(req);
    const q = trimString(req.query.q);
    const search = q ? { name: new RegExp(escapeRegex(q), 'i') } : {};

    const joinedIds = await CommunityMember.find({ user: userId }).distinct('community');

    const [mine, discover] = await Promise.all([
      Community.find({ ...search, _id: { $in: joinedIds } })
        .sort({ lastPostAt: -1, createdAt: 1 })
        .lean(),
      Community.find({ ...search, _id: { $nin: joinedIds } })
        .sort({ isOfficial: -1, membersCount: -1, createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      mine: mine.map((community) => formatCommunity(community, userId, true)),
      discover: discover.map((community) => formatCommunity(community, userId, false)),
    });
  } catch (error) {
    return serverError(res, 'GET COMMUNITIES ERROR', 'Failed to load communities', error);
  }
};

/*
 * GET /api/community/groups/:id
 */
export const getCommunity = async (req, res) => {
  try {
    const userId = getUserId(req);
    const community = await findCommunity(req, res);

    if (!community) return undefined;

    const joined = await CommunityMember.exists({ community: community._id, user: userId });

    return res.status(200).json({
      success: true,
      community: formatCommunity(community, userId, Boolean(joined)),
    });
  } catch (error) {
    return serverError(res, 'GET COMMUNITY ERROR', 'Failed to load community', error);
  }
};

/*
 * POST /api/community/groups  { name, description, avatar }
 */
export const createCommunity = async (req, res) => {
  try {
    const userId = getUserId(req);

    if ((await Community.countDocuments({ owner: userId })) >= MAX_OWNED) {
      return res.status(400).json({ success: false, message: `You can create at most ${MAX_OWNED} communities` });
    }

    const { fields, error } = await readFields(req.body, { requireName: true });

    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const community = await Community.create({ ...fields, owner: userId, membersCount: 1 });

    await CommunityMember.create({ community: community._id, user: userId });

    return res.status(201).json({
      success: true,
      message: 'Community created',
      community: formatCommunity(community, userId, true),
    });
  } catch (error) {
    return serverError(res, 'CREATE COMMUNITY ERROR', 'Failed to create community', error);
  }
};

/*
 * PATCH /api/community/groups/:id  (owner only)
 */
export const updateCommunity = async (req, res) => {
  try {
    const userId = getUserId(req);
    const community = await findCommunity(req, res);

    if (!community) return undefined;

    if (String(community.owner) !== String(userId)) {
      return res.status(403).json({ success: false, message: 'Only the owner can edit this community' });
    }

    const { fields, error } = await readFields(req.body, { ignoreId: community._id });

    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const updated = await Community.findByIdAndUpdate(
      community._id,
      { $set: fields },
      { returnDocument: 'after' },
    ).lean();

    return res.status(200).json({
      success: true,
      message: 'Community updated',
      community: formatCommunity(updated, userId, true),
    });
  } catch (error) {
    return serverError(res, 'UPDATE COMMUNITY ERROR', 'Failed to update community', error);
  }
};

/*
 * DELETE /api/community/groups/:id  (owner only)
 */
export const deleteCommunity = async (req, res) => {
  try {
    const community = await findCommunity(req, res);

    if (!community) return undefined;

    if (community.isOfficial || String(community.owner) !== String(getUserId(req))) {
      return res.status(403).json({ success: false, message: 'Only the owner can delete this community' });
    }

    await deleteCommunityContent(community._id);
    await Community.deleteOne({ _id: community._id });

    return res.status(200).json({ success: true, message: 'Community deleted', communityId: community._id });
  } catch (error) {
    return serverError(res, 'DELETE COMMUNITY ERROR', 'Failed to delete community', error);
  }
};

/*
 * POST / DELETE /api/community/groups/:id/join
 */
const setMembership = (join) => async (req, res) => {
  try {
    const userId = getUserId(req);
    const community = await findCommunity(req, res);

    if (!community) return undefined;

    if (!join && String(community.owner) === String(userId)) {
      return res.status(400).json({ success: false, message: 'The owner cannot leave. Delete the community instead' });
    }

    const row = { community: community._id, user: userId };
    let changed;

    if (join) {
      const result = await CommunityMember.updateOne(row, { $setOnInsert: row }, { upsert: true });

      changed = result.upsertedCount > 0;
    } else {
      changed = (await CommunityMember.deleteOne(row)).deletedCount > 0;
    }

    const updated = changed
      ? await Community.findByIdAndUpdate(
          community._id,
          { $inc: { membersCount: join ? 1 : -1 } },
          { returnDocument: 'after' },
        ).lean()
      : community;

    return res.status(200).json({ success: true, community: formatCommunity(updated, userId, join) });
  } catch (error) {
    return serverError(res, 'COMMUNITY MEMBERSHIP ERROR', 'Failed to update membership', error);
  }
};

export const joinCommunity = setMembership(true);
export const leaveCommunity = setMembership(false);

/*
 * GET /api/community/groups/:id/posts
 */
export const getCommunityPosts = async (req, res) => {
  try {
    const community = await findCommunity(req, res);

    if (!community) return undefined;

    return await sendPostPage(res, getUserId(req), { community: community._id }, getPaging(req.query, 12));
  } catch (error) {
    return serverError(res, 'GET COMMUNITY POSTS ERROR', 'Failed to load posts', error);
  }
};
