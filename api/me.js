import { json, requireUser, env, isAdmin } from './_lib.js';

export default {
  fetch: requireUser(async (request, user) =>
    json({ user, isAdmin: isAdmin(user), plugin: env.searchPlugin, maxOutputTokens: env.maxOutputTokens })),
};
