import { openDB, type IDBPDatabase } from "idb";

export interface StoredDocument {
  id: string;
  name: string;
  size: number;
  uploadedAt: number;
  pageCount: number;
  favorite?: boolean;
}

export interface PageText {
  page: number;
  text: string;
}

interface Schema {
  documents: { key: string; value: StoredDocument };
  files: { key: string; value: { id: string; blob: Blob } };
  pages: { key: string; value: { id: string; pages: PageText[] } };
  history: { key: number; value: { id?: number; query: string; ts: number } };
  saved: { key: string; value: { name: string; query: string; ts: number } };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function getDB() {
  if (!dbp) {
    dbp = openDB<Schema>("eng-doc-portal", 1, {
      upgrade(db) {
        db.createObjectStore("documents", { keyPath: "id" });
        db.createObjectStore("files", { keyPath: "id" });
        db.createObjectStore("pages", { keyPath: "id" });
        db.createObjectStore("history", { keyPath: "id", autoIncrement: true });
        db.createObjectStore("saved", { keyPath: "name" });
      },
    });
  }
  return dbp;
}

export async function listDocuments(): Promise<StoredDocument[]> {
  const db = await getDB();
  const all = await db.getAll("documents");
  return all.sort((a, b) => b.uploadedAt - a.uploadedAt);
}

export async function saveDocument(doc: StoredDocument, file: Blob, pages: PageText[]) {
  const db = await getDB();
  const tx = db.transaction(["documents", "files", "pages"], "readwrite");
  await Promise.all([
    tx.objectStore("documents").put(doc),
    tx.objectStore("files").put({ id: doc.id, blob: file }),
    tx.objectStore("pages").put({ id: doc.id, pages }),
  ]);
  await tx.done;
}

export async function deleteDocument(id: string) {
  const db = await getDB();
  const tx = db.transaction(["documents", "files", "pages"], "readwrite");
  await Promise.all([
    tx.objectStore("documents").delete(id),
    tx.objectStore("files").delete(id),
    tx.objectStore("pages").delete(id),
  ]);
  await tx.done;
}

export async function getFileBlob(id: string): Promise<Blob | null> {
  const db = await getDB();
  const rec = await db.get("files", id);
  return rec?.blob ?? null;
}

export async function getPages(id: string): Promise<PageText[]> {
  const db = await getDB();
  const rec = await db.get("pages", id);
  return rec?.pages ?? [];
}

export async function toggleFavorite(id: string) {
  const db = await getDB();
  const d = await db.get("documents", id);
  if (!d) return;
  d.favorite = !d.favorite;
  await db.put("documents", d);
}

export async function addHistory(query: string) {
  if (!query.trim()) return;
  const db = await getDB();
  await db.add("history", { query, ts: Date.now() });
}

export async function getHistory(): Promise<{ query: string; ts: number }[]> {
  const db = await getDB();
  const all = await db.getAll("history");
  return all.sort((a, b) => b.ts - a.ts).slice(0, 20);
}

export async function saveSearch(name: string, query: string) {
  const db = await getDB();
  await db.put("saved", { name, query, ts: Date.now() });
}

export async function listSaved(): Promise<{ name: string; query: string; ts: number }[]> {
  const db = await getDB();
  return (await db.getAll("saved")).sort((a, b) => b.ts - a.ts);
}

export async function deleteSaved(name: string) {
  const db = await getDB();
  await db.delete("saved", name);
}
