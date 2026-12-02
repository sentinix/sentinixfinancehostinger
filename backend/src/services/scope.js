// Which shops a signed-in user may see, and whether a collector's day is closed.
const { Block, Member, DayClose } = require('../models');
const { fail } = require('../utils/http');

// null = every block. Without the 'allshops' permission: only the blocks of the user's linked collector
// (none at all if their account is not linked to a collector).
async function visibleBlockIds(user) {
  if (user.permissions.includes('allshops')) return null;
  if (!user.collector) return [];
  return (await Block.find({ collector: user.collector }).select('id').lean()).map(b => b.id);
}

async function assertChitVisible(user, chit) {
  const ids = await visibleBlockIds(user);
  if (!ids) return;
  const m = await Member.findOne({ id: chit.memberId }).select('blockId').lean();
  if (!m || !ids.includes(m.blockId)) fail('This shop is not in your blocks', 403);
}

// Once a collector's cash for a date is marked received at the office, that day's entries for them are locked.
const dayLocked = async (date, collector) => !!collector && !!(await DayClose.exists({ date, collector, received: true }));

module.exports = { visibleBlockIds, assertChitVisible, dayLocked };
