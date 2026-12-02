// Readable string ids (m…, c…, p…). The frontend and old db.json files use these, so every record keeps one.
const newId = prefix => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
module.exports = { newId };
