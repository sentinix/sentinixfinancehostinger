// Who did it, exactly. Records name the person by username (by, createdBy, approvedBy, reversedBy…). Beside each of these this plugin keeps the user's id and name as
// they were at that moment (byId and byName, approvedById and approvedByName…), so two Owners can never be mixed up, even after a login is renamed or deleted.
// It works for every model and every write made in a signed-in request (services/tenancy.js currentActor), so no controller has to remember it.
'use strict';
const { currentActor } = require('./tenancy');

const FIELD = /^(by|[a-zA-Z]+By)$/, NOT = new Set(['collectedBy']);   // collectedBy: the collection person, who need not have a login
const isField = k => FIELD.test(k) && !NOT.has(k);
const last = path => path.slice(path.lastIndexOf('.') + 1);
const SNAPSHOTS = new Set(['before', 'after', 'previous', 'changes', 'snapshot', 'terms']);   // copies of how a record was: left as they are
const plain = v => !!v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

// A plain object on its way to the database: a new record, or an update ({ $set: { approvedBy }, $push: { edits: { by } } }…).
function stamp(o, who) {
  if (Array.isArray(o)) { o.forEach(x => stamp(x, who)); return; }
  if (!plain(o)) return;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (isField(last(k)) && typeof v === 'string') {
      if (v === who.username) { o[k + 'Id'] = who.id; o[k + 'Name'] = who.name; }
      else if (!v && !(k + 'Id' in o)) { o[k + 'Id'] = ''; o[k + 'Name'] = ''; }   // cleared (a count opened again…)
    } else if (v && typeof v === 'object' && !SNAPSHOTS.has(last(k))) stamp(v, who);
  }
}

function actorPlugin(schema) {
  const paths = [];
  schema.eachPath((path, type) => { if (type.instance === 'String' && isField(last(path))) paths.push(path); });
  if (paths.length) {
    for (const p of paths) for (const end of ['Id', 'Name']) if (!schema.path(p + end)) schema.add({ [p + end]: { type: String } });
    schema.pre('save', function () {
      const who = currentActor();
      if (who) for (const p of paths) if ((this.isNew || this.isModified(p)) && this.get(p) === who.username) { this.set(p + 'Id', who.id); this.set(p + 'Name', who.name); }
    });
  }
  schema.pre('insertMany', function (next, docs) { const who = currentActor(); if (who) stamp(docs, who); next(); });
  for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate']) schema.pre(op, function () { const who = currentActor(), u = this.getUpdate && this.getUpdate(); if (who && u) stamp(u, who); });
}
module.exports = { actorPlugin };
