'use strict';
function unavailable() {
  const error = new Error('On-chain claims are disabled until deployment metadata and signing configuration are verified.');
  error.status = 503;
  throw error;
}
module.exports = {
  distributor: {}, token: {},
  eligibility: async () => ({ eligible: false, message: 'On-chain claims are disabled in this environment.' }),
  balance: unavailable, generateSnapshot: unavailable, signClaim: unavailable,
  finalizeSnapshot: unavailable, releaseSnapshot: unavailable,
};
