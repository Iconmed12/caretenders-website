const { requireMember } = require('./_require-member');
// Returns the shared company profile for the signed-in caller, if they are an
// enterprise MEMBER. The member's profile page shows these company-level fields
// read-only (a live mirror of the account owner's profile). Owners and solo
// users get role !== 'member' and edit their own profile as normal.

const { enterpriseSeatOwner, companyProfileByUser } = require('./_membership');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';



exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  try {
    const gate = await requireMember(event, cors);
    if (gate.denied) return gate.denied;
    const user = gate.user;

    var seat = await enterpriseSeatOwner(user.email, user.id);
    if (!seat) return { statusCode: 200, headers: cors, body: JSON.stringify({ role: 'owner_or_solo' }) };

    var op = await companyProfileByUser(seat.owner_user_id) || {};
    // Only the shared LEGAL ENTITY. Everything else (services, CQC, accreditations,
    // case studies, key people) is the member's own department profile.
    var shared = {
      company_name: op.company_name || '',
      company_number: op.company_number || '',
      vat_number: op.vat_number || '',
      founded_year: op.founded_year || '',
      company_type: op.company_type || '',
      registered_address: op.registered_address || ''
    };

    return { statusCode: 200, headers: cors, body: JSON.stringify({ role: 'member', department: seat.department || '', enterprise_name: seat.enterprise_name || '', shared: shared }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
