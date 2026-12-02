import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api as http } from "../api/client.js";
import Home from "../chitledger/Home.jsx";
import ChitDetail from "../chitledger/ChitDetail.jsx";
import ChitForm from "../chitledger/ChitForm.jsx";
import Dashboard from "../chitledger/Dashboard.jsx";
import { TYPES, BUILT_IN_TYPES } from "../chitledger/utils.js";

// Calls to /api/chitledger, which needs the 'chitledger' permission.
const api = {
  listChits: () => http("/chitledger/chits"),
  listTypes: () => http("/chitledger/types"),
  addType: name => http("/chitledger/types", "POST", { name }),
  listPlans: () => http("/chitledger/plans"),
  addPlan: (name, kind) => http("/chitledger/plans", "POST", { name, kind }),
  renameType: (key, name) => http(`/chitledger/types/${encodeURIComponent(key)}`, "PUT", { name }),
  deleteType: key => http(`/chitledger/types/${encodeURIComponent(key)}`, "DELETE"),
  createChit: chit => http("/chitledger/chits", "POST", chit),
  updateChit: (id, chit) => http(`/chitledger/chits/${id}`, "PUT", chit),
  deleteChit: id => http(`/chitledger/chits/${id}`, "DELETE"),
  addEntry: (id, entry) => http(`/chitledger/chits/${id}/entries`, "POST", entry),
  updateEntry: (id, entryId, entry) => http(`/chitledger/chits/${id}/entries/${entryId}`, "PUT", entry),
  deleteEntry: (id, entryId) => http(`/chitledger/chits/${id}/entries/${entryId}`, "DELETE"),
  setReceived: (id, received) => http(`/chitledger/chits/${id}/received`, "PUT", received),
  clearReceived: id => http(`/chitledger/chits/${id}/received`, "DELETE"),
  setArchived: (id, archived) => http(`/chitledger/chits/${id}/archived`, "PUT", { archived })
};

// Each category has its own address in the side menu (see App.jsx); /chitledger shows every chit.
const CATEGORY = { "/chitledger/gold": "gold", "/chitledger/auction": "auction", "/chitledger/other": "other" };
const HEADING = { gold: ["Gold chits", "தங்க சீட்டுகள்"], auction: ["Auction chits", "ஏல சீட்டுகள்"], other: ["Other chits", "மற்ற சீட்டுகள்"] };

// Chit ledger: gold chits, auction chits and other outside chits the owner has joined, in one passbook.
export default function ChitLedger({ ctx }) {
  const { L } = ctx;
  const path = useLocation().pathname;
  // null: all categories. An added type's page is /chitledger/t/<key>.
  const isDash = path === "/chitledger/dashboard";
  const category = CATEGORY[path] || (path.startsWith("/chitledger/t/") ? decodeURIComponent(path.slice(14)) : null);
  const [chits, setChits] = useState([]);
  const [types, setTypes] = useState(BUILT_IN_TYPES); // investment types to choose from: built in, then added ones
  const [plans, setPlans] = useState([]);             // ways of paying the owner added, after the built-in three
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState(null);   // chit whose ledger page is open
  const [form, setForm] = useState(null);        // null | "new" | "edit"
  const [renaming, setRenaming] = useState(null); // new name being typed for an added type, or null
  const [confirmDelete, setConfirmDelete] = useState(false);

  const openChit = chits.find((c) => c.id === openId) || null;
  const addedName = types.find((t) => t.key === category)?.name || "";
  // The category's heading: "Gold chits" for a built-in type, the type's own name for an added one.
  const title = !category ? "" : HEADING[category] ? L(...HEADING[category]) : addedName;
  const shown = category ? chits.filter((c) => c.type === category) : chits;

  // Moving to another category from the side menu goes back to its list.
  useEffect(() => { setOpenId(null); setForm(null); setRenaming(null); setConfirmDelete(false); }, [category, isDash]);
  const isAdded = !!category && !TYPES[category] && !!addedName; // an added type: it can be renamed or deleted
  const usedBy = category ? chits.filter((c) => c.type === category).length : 0; // archived investments count too
  const openType = (key) => ctx.navigate(TYPES[key] ? `/chitledger/${key}` : `/chitledger/t/${encodeURIComponent(key)}`);

  // Runs a backend call and shows its error message if it fails. Returns true on success.
  async function run(action) {
    setError("");
    try {
      await action();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  }

  const reload = () => run(async () => setChits(await api.listChits()));
  const replace = (updated) => setChits((list) => list.map((c) => (c.id === updated.id ? updated : c)));

  useEffect(() => {
    api.listTypes().then(setTypes).catch(() => { /* keep the built-in types */ });
    api.listPlans().then(setPlans).catch(() => { /* only the built-in ways of paying */ });
    reload().finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function addType(name) {
    let made = null;
    await run(async () => { made = await api.addType(name); setTypes((list) => [...list, made]); });
    if (made) ctx.reloadInvestTypes?.(); // the new type gets its own side menu entry
    return made;
  }

  async function addPlan(name, kind) {
    let made = null;
    await run(async () => { made = await api.addPlan(name, kind); setPlans((list) => [...list, made]); });
    return made;
  }

  async function renameType() {
    const name = renaming.trim();
    if (!name || name === addedName) { setRenaming(null); return; }
    let made = null;
    if (await run(async () => { made = await api.renameType(category, name); })) {
      setTypes((list) => list.map((t) => (t.key === made.key ? made : t)));
      setChits((list) => list.map((c) => (c.type === made.key ? { ...c, typeName: made.name } : c)));
      setRenaming(null);
      ctx.reloadInvestTypes?.();
    }
  }

  async function deleteType() {
    if (await run(() => api.deleteType(category))) {
      setTypes((list) => list.filter((t) => t.key !== category));
      ctx.reloadInvestTypes?.();
      ctx.navigate("/chitledger");
    }
  }

  async function saveChit(values) {
    const ok = await run(async () => {
      if (form === "edit") {
        replace(await api.updateChit(openChit.id, values));
      } else {
        const created = await api.createChit(values);
        setChits((list) => [...list, created]);
        setOpenId(created.id);
      }
    });
    if (ok) setForm(null);
  }

  async function deleteChit() {
    const id = openChit.id;
    const ok = await run(() => api.deleteChit(id));
    if (ok) {
      setChits((list) => list.filter((c) => c.id !== id));
      setOpenId(null);
    }
  }

  let page;
  if (loading) {
    page = <div className="list"><div className="empty">Opening your ledger…</div></div>;
  } else if (form) {
    page = <ChitForm chit={form === "edit" ? openChit : null} type={category} types={types} plans={plans} onAddType={addType} onAddPlan={addPlan} onSave={saveChit} onCancel={() => setForm(null)} />;
  } else if (openChit) {
    page = (
      <ChitDetail
        key={openChit.id}
        chit={openChit}
        planName={plans.find((p) => p.key === openChit.plan)?.name || ""}
        onBack={() => setOpenId(null)}
        onEdit={() => setForm("edit")}
        onDelete={deleteChit}
        onAddEntry={(entry) => run(async () => replace(await api.addEntry(openChit.id, entry)))}
        onUpdateEntry={(entryId, entry) => run(async () => replace(await api.updateEntry(openChit.id, entryId, entry)))}
        onDeleteEntry={(entryId) => run(async () => replace(await api.deleteEntry(openChit.id, entryId)))}
        onSetReceived={(received) => run(async () => replace(await api.setReceived(openChit.id, received)))}
        onClearReceived={() => run(async () => replace(await api.clearReceived(openChit.id)))}
        onArchive={(archived) => run(async () => replace(await api.setArchived(openChit.id, archived)))}
      />
    );
  } else if (isDash) {
    page = <Dashboard chits={chits} types={types} onOpen={(id) => { setOpenId(id); window.scrollTo(0, 0); }} onOpenType={openType} onAdd={() => setForm("new")} />;
  } else {
    page = (
      <Home
        chits={shown}
        types={types}
        category={category}
        title={title}
        onOpen={(id) => { setOpenId(id); window.scrollTo(0, 0); }}
        onAdd={() => setForm("new")}
      />
    );
  }

  return (
    <div className="cl">
      <header className="top">
        <div>
          <h1>{category ? title : L("Outside investment", "வெளி முதலீடு")}</h1>
          <p>{isDash ? "Dashboard: what you have invested, what came back, and what is still to pay."
            : !category ? "Gold chits, auction chits and any other investment you add, in one passbook."
            : TYPES[category] ? `Your ${TYPES[category].toLowerCase()}s: payments, ${category === "auction" ? "dividends, " : ""}and what you get back.`
            : "Payments and what you get back."}</p>
        </div>
        {!loading && !form && !openChit && (
          <div className="actions">
            {isAdded && renaming === null && <>
              <button onClick={() => setRenaming(addedName)}>Rename type</button>
              {confirmDelete
                ? <><button className="danger" onClick={deleteType}>Yes, delete {addedName}</button><button onClick={() => setConfirmDelete(false)}>Keep</button></>
                : <button className="danger" onClick={() => setConfirmDelete(true)} disabled={usedBy > 0}
                    title={usedBy ? `${usedBy} investment${usedBy === 1 ? " is" : "s are"} ${addedName}: change their type or delete them first` : "Remove this type"}>Delete type</button>}
            </>}
            <button className="primary" onClick={() => setForm("new")}>Add investment</button>
          </div>
        )}
      </header>

      {isAdded && renaming !== null && !form && !openChit && (
        <form className="card type-tools" onSubmit={(e) => { e.preventDefault(); renameType(); }}>
          <label style={{ flex: 1, minWidth: 200 }}>New name for {addedName}
            <input value={renaming} onChange={(e) => setRenaming(e.target.value)} maxLength={40} required autoFocus
              onKeyDown={(e) => e.key === "Escape" && setRenaming(null)} />
          </label>
          <button className="primary" type="submit">Save name</button>
          <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
        </form>
      )}
      {isAdded && usedBy > 0 && !form && !openChit && renaming === null && (
        <span className="muted" style={{ fontSize: 13, marginTop: -12 }}>To delete this type, first change the type of its {usedBy} investment{usedBy === 1 ? "" : "s"} or delete {usedBy === 1 ? "it" : "them"}.</span>
      )}
      {error && <div className="err" role="alert">{error}</div>}

      <div className="cl-main">{page}</div>
    </div>
  );
}
