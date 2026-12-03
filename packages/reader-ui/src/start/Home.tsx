import type { Book, BookTarget, FolderSplit } from '@reader/core';
import { FolderGrid } from './FolderGrid';
import { FolderView } from './FolderView';
import { Library } from './Library';

/**
 * The start screen's content (§9.2, T2.4.2): folder cards and recent books, or one open folder.
 * Which folder is open is the caller's state, so closing a book returns to it.
 */
export function Home({
  folderId,
  onFolder,
  onOpenBook,
  onSplit,
}: {
  folderId: string | null;
  onFolder: (id: string | null) => void;
  /** `target`: a place in the book (folder Annotations). */
  onOpenBook: (book: Book, target?: BookTarget) => void;
  /** A folder's book + notebook split screen (T2.5.3). */
  onSplit: (folderId: string, layout: FolderSplit) => void;
}) {
  if (folderId) {
    return (
      <FolderView
        folderId={folderId}
        onBack={() => onFolder(null)}
        onOpenBook={onOpenBook}
        onSplit={(layout) => onSplit(folderId, layout)}
      />
    );
  }
  return (
    <>
      <FolderGrid onOpen={(f) => onFolder(f.id)} />
      <Library onOpen={(b) => onOpenBook(b)} />
    </>
  );
}
