/** Toolbar icons: 20 px line drawings in `currentColor`, so every theme colors them (§10.1). */
export type ToolbarIconName =
  | 'library'
  | 'contents'
  | 'chevron-down'
  | 'return'
  | 'marker-add'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'undo'
  | 'redo'
  | 'mouse-draw'
  | 'go-to'
  | 'pin'
  | 'crop'
  | 'close'
  | 'chevron-up'
  | 'edit'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'
  | 'image'
  | 'file'
  | 'update'
  | 'text'
  | 'type'
  | 'split'
  | 'to-notebook'
  | 'snip'
  | 'copy'
  | 'share'
  | 'save'
  | 'notebook'
  | 'page-add'
  | 'delete';

const PATHS: Record<ToolbarIconName, string> = {
  // Two books standing and one leaning.
  library: 'M3.5 4h3v12h-3zM8.5 4h3v12h-3zM13.2 5.3l2.8-.8 2.9 11-2.8.8z',
  // A panel with a sidebar and list lines.
  contents: 'M3.5 4.5h13v11h-13zM8 4.5v11M10.5 8h3.5M10.5 11h3.5',
  'chevron-down': 'M6 8l4 4 4-4',
  // A U-turn arrow: back to where you were.
  return: 'M7.5 5.5L4 9l3.5 3.5M4 9h8a4 4 0 0 1 0 8h-1.5',
  // A bookmark with a plus.
  'marker-add': 'M6 3.5h8v13l-4-3-4 3zM10 6.5v4M8 8.5h4',
  // A pen, nib down-left.
  pen: 'M13.5 3.5l3 3L7 16H4v-3zM11.5 5.5l3 3',
  // A chisel-tip marker over a line.
  highlighter: 'M12.5 3l4.5 4.5-6 6L6.5 9zM6.5 9l-2 4 2.5 2.5 4-2M3 17.5h7',
  // An eraser block on its side.
  eraser: 'M11.5 3.5l5 5-7.5 7.5H5.5L3 13.5zM7.5 7.5l5 5M9 16h8',
  undo: 'M7.5 5L4 8.5 7.5 12M4 8.5h8a4 4 0 0 1 0 8H9',
  redo: 'M12.5 5L16 8.5 12.5 12M16 8.5H8a4 4 0 0 0 0 8h3',
  // A mouse pointer drawing a wave: "the mouse draws" (§5.3 draw toggle).
  'mouse-draw':
    'M4 3v10l2.8-2.6 2.2 4.6 1.6-.8-2.2-4.5H12zM11.5 16.5c1.3-1.8 2.7-1.8 3 0s1.7 1.8 3 0',
  // An arrow going into a page: "go to the equation's page" (T2.8.3).
  'go-to': 'M10 3.5h6.5v13H10M2.5 10h9M8.5 7l3 3-3 3',
  // A pushpin.
  pin: 'M7 3.5h6M8.3 3.5v5L6 11.5h8l-2.3-3v-5M10 11.5V17',
  // Crop marks: adjust the equation's crop.
  crop: 'M6 2.5V14h11.5M2.5 6H14v11.5',
  close: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  'chevron-up': 'M6 12l4-4 4 4',
  // A pencil over a line: edit (rename, recolor).
  edit: 'M12.5 3.5l3 3-8 8H4.5v-3zM10.5 5.5l3 3M4 17.5h12',
  // A magnifier with + / −.
  'zoom-in': 'M8.5 3.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM12 12l4.5 4.5M6.5 8.5h4M8.5 6.5v4',
  'zoom-out': 'M8.5 3.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM12 12l4.5 4.5M6.5 8.5h4',
  // Four corners: the whole image on screen.
  fit: 'M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4',
  // A picture: frame, sun and a hill.
  image: 'M3.5 4.5h13v11h-13zM3.5 13l4-4 3.5 3.5 2-2 3.5 3.5M12.8 7.7a.8.8 0 1 0 0 .1',
  // A page with a folded corner.
  file: 'M5.5 3h6l3.5 3.5V17h-9.5zM11.5 3v3.5H15',
  // An arrow coming down into a tray: get a new version (the start screen's Updates button).
  update: 'M10 3.5v9M6.5 9l3.5 3.5L13.5 9M4 13.5v3h12v-3',
  // An I-beam over a line of text: select text to copy (T2.8.5).
  text: 'M7.5 3.5h5M10 3.5v11M7.5 14.5h5M3.5 17h13',
  // Selection corners around a crosshair: snip a part of the page (T2.8.6).
  // A capital T: type text on a notebook page (T2.5.2).
  type: 'M4.5 6V3.5h11V6M10 3.5v13M7.5 16.5h5',
  // Two panes side by side: a folder's book + notebook split (T2.5.3).
  split: 'M3.5 4.5h13v11h-13zM10 4.5v11',
  // A page with an arrow coming in: an equation into the notebook (T2.5.4).
  'to-notebook': 'M5.5 3h9v14h-9zM10 6v7M7.5 10.5 10 13l2.5-2.5',
  snip: 'M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13M10 7.5v5M7.5 10h5',
  // Two overlapping sheets.
  copy: 'M7 7h9.5v9.5H7zM13 7V3.5H3.5V13H7',
  // A box with an arrow going out.
  share: 'M10 12.5V3.5M6.5 7L10 3.5 13.5 7M5.5 10H4v6.5h12V10h-1.5',
  // An arrow down onto a line.
  save: 'M10 3.5v10M6 10l4 4 4-4M4 17h12',
  // A spiral-bound pad with ruled lines (T2.5.1).
  notebook: 'M5.5 3h10v14h-10zM3.5 6h3M3.5 10h3M3.5 14h3M9 7h4M9 10h4M9 13h4',
  // A page with a plus: add a notebook page.
  'page-add': 'M5.5 3h9v14h-9zM10 7.5v5M7.5 10h5',
  // A bin: delete.
  delete: 'M4 5.5h12M8 5.5V3.5h4v2M5.5 5.5l1 11h7l1-11M8.5 8.5v5M11.5 8.5v5',
};

export function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  return (
    <svg
      className="tool-icon"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
