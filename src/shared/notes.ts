export type Folder = { id: number; name: string };
export type FolderDraft = { id: number | null; name: string };
export type NoteSummary = {
  id: number; folderId: number | null; title: string; updatedAt: number; revision: number;
};
export type Note = NoteSummary & { body: string };
export type NoteDraft = Pick<Note, 'folderId' | 'title' | 'body'> & {
  id: number | null; revision: number | null;
};
export type NoteQuery = { folderId: 'all' | number | null; query: string };
export type NoteList = { folders: Folder[]; items: NoteSummary[] };
export const bodyLimit = 1_000_000;
