// Firestore reads and writes for the CMS. Access is enforced by firestore.rules,
// not by this code: only staff can write, only admins can manage staff.
import { deleteApp, initializeApp } from "firebase/app";
import { createUserWithEmailAndPassword, getAuth, sendPasswordResetEmail, signOut, type User } from "firebase/auth";
import {
  addDoc,
  Bytes,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  type QueryDocumentSnapshot,
  updateDoc,
  Timestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { app, db } from "@/lib/firebase";
import { COLLECTIONS, diffItems, type CollectionDef, type CollectionName, type FieldChange } from "./collections";

export type Item = Record<string, unknown> & {
  id: string;
  published: boolean;
  updatedAt?: Timestamp;
  updatedBy?: { uid: string; name: string };
};

export async function listItems(name: CollectionName): Promise<Item[]> {
  const snap = await getDocs(collection(db, name));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Item);
}

export async function getItem(name: CollectionName, id: string): Promise<Item | null> {
  const snap = await getDoc(doc(db, name, id));
  return snap.exists() ? ({ ...snap.data(), id: snap.id } as Item) : null;
}

/** Records that the website needs rebuilding (the deploy workflow checks this as a backup). */
const touchSite = () => setDoc(doc(db, "meta", "site"), { updatedAt: serverTimestamp() }, { merge: true });

// --- Automatic website update -----------------------------------------------
// After every save or delete, the CMS asks Vercel to rebuild the website, so changes
// are live in ~2–3 minutes. The Vercel deploy hook URL is kept in Firestore
// (settings/deploy → hookUrl), readable by signed-in staff only, never in the code.
// Set it up once in the Firebase console (see README).

let hookUrl: Promise<string> | null = null;
const getHookUrl = () =>
  (hookUrl ??= getDoc(doc(db, "settings", "deploy"))
    .then((snap) => {
      const url = String(snap.data()?.hookUrl ?? "").trim();
      return url.startsWith("https://api.vercel.com/") ? url : "";
    })
    .catch(() => ""));

const GAP_MS = 60_000; // at most one rebuild a minute, so several quick edits don't start several builds
let lastRebuild = 0;
let pending: ReturnType<typeof setTimeout> | null = null;

function callHook(url: string) {
  lastRebuild = Date.now();
  // sendBeacon still goes out if the person closes the tab straight after saving.
  const sent = navigator.sendBeacon?.(url);
  if (!sent) fetch(url, { method: "POST", mode: "no-cors", keepalive: true }).catch(() => {});
  // Lets the scheduled GitHub check know this change is already on its way (no second rebuild).
  setDoc(doc(db, "meta", "site"), { rebuildRequestedAt: serverTimestamp() }, { merge: true }).catch(() => {});
}

/** Returns true if the website will update automatically in a few minutes. */
async function rebuildWebsite(): Promise<boolean> {
  const url = await getHookUrl();
  if (!url) return false;
  const wait = lastRebuild + GAP_MS - Date.now();
  if (wait <= 0) callHook(url);
  else if (!pending) {
    // A rebuild started less than a minute ago and may have missed this change: run one more after it.
    pending = setTimeout(() => {
      pending = null;
      callHook(url);
    }, wait);
  }
  return true;
}

// --- Activity log -----------------------------------------------------------
// Every change made in the CMS is recorded in `activity` (admins can read it; nobody
// can edit or delete it). Content items also carry `updatedBy`, which firestore.rules
// require to be the person actually signed in.

export type ActivityAction =
  | "created"
  | "draft"
  | "published"
  | "updated"
  | "unpublished"
  | "deleted"
  | "imported"
  | "staff_added"
  | "staff_role"
  | "staff_removed"
  | "access_rejected";

export interface ActivityEntry {
  id: string;
  at?: Timestamp;
  uid: string;
  name: string;
  role: StaffMember["role"];
  action: ActivityAction;
  /** A collection name, or "staff" */
  section: CollectionName | "staff";
  itemId: string;
  title: string;
  changes?: FieldChange[];
}

export interface UpdatedBy {
  uid: string;
  name: string;
}

let actor: StaffMember | null = null;
/** Called by the CMS shell with the signed-in person, so changes can be credited to them. */
export const setActor = (staff: StaffMember | null) => {
  actor = staff;
};
const me = (): StaffMember => {
  if (!actor) throw new Error("You're not signed in. Please refresh the page.");
  return actor;
};
const updatedBy = (): UpdatedBy => ({ uid: me().uid, name: me().name });

async function logActivity(entry: Omit<ActivityEntry, "id" | "at" | "uid" | "name" | "role">) {
  const { uid, name, role } = me();
  try {
    await addDoc(collection(db, "activity"), {
      ...entry,
      title: entry.title.slice(0, 200) || "(untitled)",
      changes: entry.changes?.slice(0, 40) ?? [],
      uid,
      name,
      role,
      at: serverTimestamp(),
    });
  } catch (err) {
    // Never block the actual change because the log couldn't be written (e.g. rules not published yet).
    console.warn("Could not record this change in the activity log:", err);
  }
}

/**
 * The signed-in person's own latest changes ("My recent changes" on an editor's Dashboard).
 * Filtered by person only and sorted here, so Firestore needs no extra index.
 */
export async function listMyActivity(uid: string, count: number): Promise<ActivityEntry[]> {
  const snap = await getDocs(query(collection(db, "activity"), where("uid", "==", uid)));
  return snap.docs
    .map((d) => ({ ...d.data(), id: d.id }) as ActivityEntry)
    .sort((a, b) => (b.at?.toMillis() ?? Date.now()) - (a.at?.toMillis() ?? Date.now()))
    .slice(0, count);
}

export async function listActivity(pageSize: number, after?: QueryDocumentSnapshot) {
  const q = after
    ? query(collection(db, "activity"), orderBy("at", "desc"), startAfter(after), limit(pageSize))
    : query(collection(db, "activity"), orderBy("at", "desc"), limit(pageSize));
  const snap = await getDocs(q);
  return {
    entries: snap.docs.map((d) => ({ ...d.data(), id: d.id }) as ActivityEntry),
    cursor: snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : undefined,
  };
}

const itemTitle = (def: CollectionDef, item: Record<string, unknown> | null | undefined) =>
  String(item?.[def.titleField] ?? (def.idField ? item?.[def.idField] : "") ?? "").trim();

export async function saveItem(
  def: CollectionDef,
  id: string | null,
  item: Record<string, unknown>,
  published: boolean,
  /** The item as it was before this save (null for a new one), for the activity log. */
  before: Item | null = null,
) {
  const ref = id ? doc(db, def.name, id) : def.idField ? doc(db, def.name, String(item[def.idField])) : doc(collection(db, def.name));
  if (!id && (await getDoc(ref)).exists()) {
    throw new Error(`Another ${def.singular} already uses this web address. Please change it.`);
  }
  const data: Record<string, unknown> = { ...item, published, updatedAt: serverTimestamp(), updatedBy: updatedBy() };
  if (def.name === "gallery") delete data.id;
  await setDoc(ref, data);
  await touchSite();
  const autoUpdate = await rebuildWebsite();

  const changes = diffItems(def, before, item);
  const action: ActivityAction = !before
    ? published
      ? "created"
      : "draft"
    : before.published && !published
      ? "unpublished"
      : !before.published && published
        ? "published"
        : published
          ? "updated"
          : "draft";
  if (before && !changes.length && before.published === published) {
    // Saved without changing anything: nothing worth recording.
  } else {
    await logActivity({ action, section: def.name, itemId: ref.id, title: itemTitle(def, item), changes: before ? changes : [] });
  }
  return { id: ref.id, autoUpdate };
}

export async function deleteItem(def: CollectionDef, id: string, before: Item | null = null) {
  await deleteDoc(doc(db, def.name, id));
  await touchSite();
  await rebuildWebsite();
  await logActivity({ action: "deleted", section: def.name, itemId: id, title: itemTitle(def, before) || id });
}

// --- Site status ------------------------------------------------------------

export interface SiteMeta {
  /** Set by the first import (stories, events and gallery). */
  imported?: boolean;
  /** Which collections the website is built from; the others use the built-in content. */
  collections?: Partial<Record<CollectionName, boolean>>;
  updatedAt?: Timestamp;
  /** When the CMS last asked Vercel to rebuild. */
  rebuildRequestedAt?: Timestamp;
}

const FIRST_IMPORT: CollectionName[] = ["stories", "events", "gallery"];

/** Same rule as scripts/fetch-content.mjs. */
export const isImported = (meta: SiteMeta | null | undefined, name: CollectionName) =>
  Boolean(meta?.collections?.[name] ?? (FIRST_IMPORT.includes(name) && meta?.imported));

export async function getSiteMeta(): Promise<SiteMeta | null> {
  const snap = await getDoc(doc(db, "meta", "site"));
  return snap.exists() ? (snap.data() as SiteMeta) : null;
}

/**
 * Copies the content currently built into the website into the CMS, published.
 * From then on the website builds that section from the CMS (scripts/fetch-content.mjs).
 * Existing CMS items with the same ID are left as they are.
 */
export async function importBuiltInContent(names: CollectionName[]) {
  const batch = writeBatch(db);
  let added = 0;
  for (const name of names) {
    for (const [id, data] of COLLECTIONS[name].seed()) {
      if ((await getDoc(doc(db, name, id))).exists()) continue;
      batch.set(doc(db, name, id), { ...data, published: true, updatedAt: serverTimestamp(), updatedBy: updatedBy() });
      added++;
    }
  }
  batch.set(
    doc(db, "meta", "site"),
    { collections: Object.fromEntries(names.map((n) => [n, true])), updatedAt: serverTimestamp() },
    { merge: true },
  );
  await batch.commit();
  await rebuildWebsite();
  await logActivity({
    action: "imported",
    section: names[0],
    itemId: names.join(","),
    title: `${added} items: ${names.map((n) => COLLECTIONS[n].label).join(", ")}`,
  });
  return added;
}

// --- Photos -------------------------------------------------------------------

const MAX_BYTES = 900_000; // Firestore documents are limited to 1 MB

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not process this photo."))), type, quality),
  );
}

/**
 * Resizes a photo in the browser (longest side 1600px, WebP where supported)
 * and stores it in the `media` collection. Returns the website path the
 * build will save it to, e.g. /images/cms/AbC123.webp.
 */
export async function uploadPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a photo (JPG, PNG or WebP).");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This photo format isn't supported. Please use JPG or PNG.");
  });
  const canvas = document.createElement("canvas");
  let longest = 1600;
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7]) {
      let blob = await canvasBlob(canvas, "image/webp", quality);
      if (blob.type !== "image/webp") blob = await canvasBlob(canvas, "image/jpeg", quality); // older Safari
      if (blob.size <= MAX_BYTES) {
        const ref = doc(collection(db, "media"));
        const ext = blob.type === "image/webp" ? "webp" : "jpg";
        await setDoc(ref, {
          bytes: Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer())),
          contentType: blob.type,
          width: canvas.width,
          height: canvas.height,
          originalName: file.name.slice(0, 200),
          createdAt: serverTimestamp(),
        });
        return `/images/cms/${ref.id}.${ext}`;
      }
    }
    longest = Math.round(longest * 0.8);
  }
  throw new Error("This photo is too large even after resizing.");
}

const previewCache = new Map<string, Promise<string>>();

/** URL to show a photo in the CMS. Uploaded photos aren't on the website until the next build. */
export function photoPreviewUrl(path: string): Promise<string> {
  const m = path.match(/^\/images\/cms\/([\w-]+)\.\w+$/);
  if (!m) return Promise.resolve(path);
  if (!previewCache.has(path)) {
    previewCache.set(
      path,
      getDoc(doc(db, "media", m[1])).then((snap) => {
        if (!snap.exists()) return "";
        const data = snap.data();
        return URL.createObjectURL(new Blob([data.bytes.toUint8Array()], { type: data.contentType }));
      }),
    );
  }
  return previewCache.get(path)!;
}

export const MAX_PDF_MB = 20;

/**
 * Stores a PDF in the `media` collection. A Firestore document holds at most 1 MB, so the
 * file is split into pieces (media/<id>/chunks/0, 1, …) and the build joins them again.
 * Returns the website path the build saves it to, e.g. /files/cms/AbC123.pdf.
 */
export async function uploadPdf(file: File, onProgress?: (percent: number) => void): Promise<string> {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) throw new Error("Please choose a PDF file.");
  if (file.size > MAX_PDF_MB * 1024 * 1024)
    throw new Error(`This PDF is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is ${MAX_PDF_MB} MB. Please compress it (for example with a free “compress PDF” website) and try again.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Every PDF starts with "%PDF".
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "%PDF") throw new Error("This file isn't a valid PDF.");
  const ref = doc(collection(db, "media"));
  const chunks = Math.ceil(bytes.length / MAX_BYTES);
  for (let i = 0; i < chunks; i++) {
    await setDoc(doc(db, "media", ref.id, "chunks", String(i)), {
      index: i,
      bytes: Bytes.fromUint8Array(bytes.subarray(i * MAX_BYTES, (i + 1) * MAX_BYTES)),
    });
    onProgress?.(Math.round(((i + 1) / chunks) * 100));
  }
  // Written last: the PDF only "exists" once all its pieces are saved.
  await setDoc(ref, {
    contentType: "application/pdf",
    chunks,
    size: bytes.length,
    originalName: file.name.slice(0, 200),
    createdAt: serverTimestamp(),
  });
  return `/files/cms/${ref.id}.pdf`;
}

/** Name and size of an uploaded PDF, for the editor. */
export async function pdfInfo(path: string): Promise<{ name: string; size: number } | null> {
  const m = path.match(/^\/files\/cms\/([\w-]+)\.pdf$/);
  if (!m) return null;
  const snap = await getDoc(doc(db, "media", m[1]));
  return snap.exists() ? { name: snap.data().originalName, size: snap.data().size } : null;
}

/** Opens a PDF from the CMS (uploaded PDFs aren't on the website until the next build). */
export async function pdfUrl(path: string): Promise<string> {
  const m = path.match(/^\/files\/cms\/([\w-]+)\.pdf$/);
  if (!m) return path;
  const snap = await getDocs(collection(db, "media", m[1], "chunks"));
  const parts = snap.docs.map((d) => d.data()).sort((a, b) => a.index - b.index).map((d) => d.bytes.toUint8Array() as Uint8Array);
  return URL.createObjectURL(new Blob(parts, { type: "application/pdf" }));
}

// --- Staff and submissions ----------------------------------------------------

export interface StaffMember {
  uid: string;
  name: string;
  email: string;
  role: "admin" | "editor";
  /** Profile photo: a small square image stored right in the staff document (a data: URL). */
  photo?: string;
}

/**
 * Turns a chosen photo into a 256×256 square (centre-cropped) profile picture,
 * small enough (~10–30 KB) to keep in the person's staff document.
 */
export async function makeProfilePhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a photo (JPG, PNG or WebP).");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This photo format isn't supported. Please use JPG or PNG.");
  });
  const SIZE = 256;
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  let url = canvas.toDataURL("image/webp", 0.85);
  if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", 0.85); // older Safari
  if (url.length > 150_000) throw new Error("This photo is too large. Please try another one.");
  return url;
}

export async function getStaff(uid: string): Promise<StaffMember | null> {
  const snap = await getDoc(doc(db, "staff", uid));
  return snap.exists() ? ({ ...snap.data(), uid } as StaffMember) : null;
}

export async function listStaff(): Promise<StaffMember[]> {
  const snap = await getDocs(collection(db, "staff"));
  return snap.docs.map((d) => ({ ...d.data(), uid: d.id }) as StaffMember);
}

const ROLE_LABEL = { admin: "Admin", editor: "Editor" } as const;

/** Adds someone (previous = undefined) or changes their role. */
export async function saveStaff({ uid, ...rest }: StaffMember, previous?: StaffMember) {
  await setDoc(doc(db, "staff", uid), rest);
  if (previous && previous.role === rest.role) return;
  await logActivity({
    action: previous ? "staff_role" : "staff_added",
    section: "staff",
    itemId: uid,
    title: `${rest.name} (${rest.email})`,
    changes: [{ field: "Role", before: previous ? ROLE_LABEL[previous.role] : "No access", after: ROLE_LABEL[rest.role] }],
  });
}

/** Anyone can change their own display name and photo (and nothing else) in the staff list. */
export const saveOwnName = (uid: string, name: string) => updateDoc(doc(db, "staff", uid), { name });
/** Pass null to remove the photo. */
export const saveOwnPhoto = (uid: string, photo: string | null) =>
  updateDoc(doc(db, "staff", uid), { photo: photo ?? deleteField() });

/**
 * Creates a login for a new staff member and emails them a link to set their own
 * password. Uses a second, temporary Firebase app so the admin stays signed in.
 */
export async function createStaffAccount(member: Omit<StaffMember, "uid">): Promise<StaffMember> {
  const temp = initializeApp(app.options, `create-staff-${Date.now()}`);
  const tempAuth = getAuth(temp);
  try {
    const randomPassword = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(36)).join("");
    let uid: string;
    try {
      uid = (await createUserWithEmailAndPassword(tempAuth, member.email, randomPassword)).user.uid;
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      if (code.includes("email-already-in-use")) {
        throw new Error(
          "This email already has a login. Ask them to open the CMS and sign in. The page will show their User ID, which you can add under “Already has a login?” below.",
        );
      }
      if (code.includes("invalid-email")) throw new Error("That email address isn't valid.");
      if (code.includes("admin-restricted-operation")) {
        throw new Error("Creating accounts is switched off: Firebase → Authentication → Settings → User actions → enable “Create”.");
      }
      throw err;
    }
    const created = { ...member, uid };
    await saveStaff(created);
    await sendPasswordResetEmail(tempAuth, member.email);
    return created;
  } finally {
    await signOut(tempAuth).catch(() => {});
    await deleteApp(temp);
  }
}
export async function removeStaff(member: StaffMember) {
  await deleteDoc(doc(db, "staff", member.uid));
  await logActivity({
    action: "staff_removed",
    section: "staff",
    itemId: member.uid,
    title: `${member.name} (${member.email})`,
    changes: [{ field: "Role", before: ROLE_LABEL[member.role], after: "No access" }],
  });
}

// --- Access requests ------------------------------------------------------------
// Someone who signs in (e.g. with Google) but isn't on the staff list gets a request in
// `accessRequests/<their uid>`. Admins approve (they become staff) or reject it in the CMS.

export interface AccessRequest {
  uid: string;
  name: string;
  email: string;
  /** Their Google profile picture, if any (shown to admins only). */
  photo?: string;
  status: "pending" | "rejected";
  requestedAt?: Timestamp;
}

/** The signed-in person's own request, if they've made one. */
export async function getMyAccessRequest(uid: string): Promise<AccessRequest | null> {
  const snap = await getDoc(doc(db, "accessRequests", uid));
  return snap.exists() ? ({ ...snap.data(), uid } as AccessRequest) : null;
}

/** Sends a request for CMS access, using the name and email from their login. */
export async function requestAccess(user: User): Promise<AccessRequest> {
  const email = user.email ?? "";
  const request = {
    uid: user.uid,
    name: (user.displayName || email.split("@")[0] || "Unknown").slice(0, 100),
    email,
    ...(user.photoURL && user.photoURL.length < 2000 ? { photo: user.photoURL } : {}),
    status: "pending" as const,
  };
  await setDoc(doc(db, "accessRequests", user.uid), { ...request, requestedAt: serverTimestamp() });
  return { ...request, requestedAt: Timestamp.now() };
}

/** Requests waiting for an admin, oldest first. */
export async function listAccessRequests(): Promise<AccessRequest[]> {
  const snap = await getDocs(query(collection(db, "accessRequests"), where("status", "==", "pending")));
  return snap.docs
    .map((d) => ({ ...d.data(), uid: d.id }) as AccessRequest)
    .sort((a, b) => (a.requestedAt?.toMillis() ?? 0) - (b.requestedAt?.toMillis() ?? 0));
}

/** Gives them CMS access with the chosen role (recorded as "gave CMS access to"). */
export async function approveAccess(request: AccessRequest, role: StaffMember["role"]) {
  await saveStaff({ uid: request.uid, name: request.name, email: request.email, role });
  await deleteDoc(doc(db, "accessRequests", request.uid));
}

/** Declines the request. They see "not approved" and can't ask again until an admin removes it. */
export async function rejectAccess(request: AccessRequest) {
  await updateDoc(doc(db, "accessRequests", request.uid), { status: "rejected", rejectedAt: serverTimestamp() });
  await logActivity({
    action: "access_rejected",
    section: "staff",
    itemId: request.uid,
    title: `${request.name} (${request.email})`,
    changes: [],
  });
}

export interface Submission {
  id: string;
  form: string;
  formName: string;
  page: string;
  data: Record<string, unknown>;
  createdAt?: Timestamp;
}

export async function listSubmissions(): Promise<Submission[]> {
  const snap = await getDocs(query(collection(db, "submissions"), orderBy("createdAt", "desc"), limit(500)));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Submission);
}

export const deleteSubmission = (id: string) => deleteDoc(doc(db, "submissions", id));
