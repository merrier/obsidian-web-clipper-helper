import { describe, expect, it } from 'vitest';
import { prepareNote, type XiaohongshuNote } from './xiaohongshu';

const note: XiaohongshuNote = {
  noteId: 'target', type: 'normal', time: 1795732091000, desc: '正文\n#车模[话题]#',
  imageList: [
    { fileId: 'front', urlDefault: 'http://images.example/front' },
    { fileId: 'rear', urlDefault: 'https://images.example/rear' },
    { fileId: 'front', urlDefault: 'https://images.example/front?other-size' },
  ],
};

describe('Xiaohongshu photo notes', () => {
  it('preserves source order, topic text and the local publication day', () => {
    expect(prepareNote(note, 'target')).toMatchObject({
      images: ['https://images.example/front', 'https://images.example/rear'],
      description: '正文\n#车模', published: '2026-11-27T06:28:11+08:00',
    });
  });

  it('skips mismatched notes, videos and incomplete image lists', () => {
    expect(prepareNote(note, 'another')).toBeNull();
    expect(prepareNote({ ...note, type: 'video' }, 'target')).toBeNull();
    expect(prepareNote({ ...note, imageList: [...note.imageList!, {}] }, 'target')).toBeNull();
  });
});
