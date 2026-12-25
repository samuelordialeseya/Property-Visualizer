// Site-owner account that may view/edit every client's buildings.
// Keep in sync with isAdmin() in firestore.rules (rules are the real enforcement;
// this constant only decides whether to show admin UI).
export const ADMIN_UIDS = ["XGeCp1RzqLWtq0uHhLeE4LdMzp82"];

export const isAdminUid = (uid) => !!uid && ADMIN_UIDS.includes(uid);
