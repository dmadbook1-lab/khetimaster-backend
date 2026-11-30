/*
 * Panel data scoping: a partner only ever matches their own records.
 * The super admin ('admin') is not restricted.
 *
 * Use after requireRole, which puts the role from the database on
 * req.user.
 */
export const isSuperAdmin = (req) => req.user.role === 'admin';

export const ownedBy = (req, field) => (isSuperAdmin(req) ? {} : { [field]: req.user.userId });
