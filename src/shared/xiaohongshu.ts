export const XHS_TOGGLE = 'clipper-prep:xhs-toggle';
export const XHS_READY = 'clipper-prep:xhs-ready';
export const XHS_ARTICLE = 'data-clipper-prep-xhs-note';

interface NoteImage {
  fileId?: string;
  urlDefault?: string;
  url?: string;
  infoList?: { imageScene?: string; url?: string }[];
}

export interface XiaohongshuNote {
  noteId: string;
  type: string;
  title?: string;
  desc?: string;
  user?: { nickname?: string };
  time: number;
  imageList?: NoteImage[];
}

export function prepareNote(note: XiaohongshuNote | undefined, id: string) {
  if (!note || note.noteId !== id || note.type !== 'normal' || !note.imageList?.length) return null;
  const images: string[] = [];
  const seen = new Set<string>();
  for (const image of note.imageList) {
    const source = image.urlDefault || image.infoList?.find(i => i.imageScene === 'WB_DFT')?.url || image.url;
    if (!source || !/^https?:\/\//i.test(source)) return null;
    const url = source.replace(/^http:/i, 'https:');
    const key = image.fileId || url;
    if (!seen.has(key)) {
      seen.add(key);
      images.push(url);
    }
  }
  if (!Number.isSafeInteger(note.time) || note.time <= 0) return null;
  // Keep the publication day in China even when the corresponding UTC date is one day earlier.
  const date = new Date(note.time + 8 * 3600_000);
  if (!Number.isFinite(date.getTime())) return null;
  return {
    id, images, title: note.title || '', author: note.user?.nickname || '',
    description: (note.desc || '').replace(/(#[^#\n]+)\[话题\]#/g, '$1'),
    published: date.toISOString().replace(/\.\d{3}Z$/, '+08:00'),
  };
}
