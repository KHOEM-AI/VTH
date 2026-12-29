// Own line drawings (no colour) for reactions and one-tap feelings. 48x48, drawn with currentColor.
const FACE = '<circle cx="24" cy="24" r="20"/>';
const heart = (x, y, s) => '<path transform="translate(' + x + " " + y + ") scale(" + s + ')" d="M12 21C5 16 2 12.500 2 8.500A5.200 5.200 0 0112 6a5.200 5.200 0 0110 2.500C22 12.500 19 16 12 21z" vector-effect="non-scaling-stroke"/>';
const thumb = '<path d="M7 21h6v21H7zM13 23c5-3 9-8 10-15 1-4 7-3 7 2 0 4-1 7-2 10h10c4 0 5 5 2 7 2 2 1 6-2 6 1 3-1 5-3 5 0 3-2 4-5 4H21c-3 0-5-1-8-3"/>';
const STICKERS = {
  like: ["ចូលចិត្ត", thumb],
  dislike: ["មិនចូលចិត្ត", '<g transform="rotate(180 24 24)">' + thumb + "</g>"],
  heart: ["បេះដូង", heart(2.4, 2.4, 1.8)],
  hearts: ["បេះដូងពីរ", heart(2, 14, 1.25) + heart(23, 3, 0.95)],
  broken: ["ខូចចិត្ត", heart(2.4, 2.4, 1.8) + '<path d="M24 13l-5 8 8 6-5 7 2 5"/>'],
  love: ["ស្រលាញ់", FACE + heart(9, 12, 0.5) + heart(27, 12, 0.5) + '<path d="M14 29c3 11 17 11 20 0z"/>'],
  smitten: ["ញញឹមស្រលាញ់", FACE + '<path d="M13 20c2-3 6-3 8 0M27 20c2-3 6-3 8 0M16 30c4 6 12 6 16 0"/>' + heart(1, 27, 0.5) + heart(35, 27, 0.5) + heart(30, 1, 0.55)],
  kiss: ["ថើប", FACE + '<path d="M13 19c2-3 5-3 7 0M29 19h6M22 27c5 0 5 4 0 4 5 0 5 4 0 4"/>' + heart(31, 29, 0.62)],
  ok: ["យល់ព្រម", '<circle cx="15" cy="27" r="7"/><path d="M14 20c1-5 5-7 8-4l3 4V8c0-4 5-4 5 0v13V7c0-4 5-4 5 0v15l1-11c0-4 5-3 5 0l-2 20c-1 8-6 13-14 13-6 0-10-3-12-10"/>'],
  clap: ["ទះដៃ", '<path d="M17 42c-5-3-9-9-11-15-1-3 3-4 4-2l3 5-4-14c-1-3 3-5 4-1l4 11-2-15c0-3 4-4 5 0l3 14 0-12c0-3 5-3 5 0l1 17 3-6c2-3 6-1 4 2l-6 12c-3 6-8 7-13 4M33 10l3-6M38 14l6-4M27 7l0-5"/>'],
  handshake: ["ចាប់ដៃ", '<path d="M2 14l8-3 9 3 6-2 13-1 8 4M2 31l7 1 9 8c2 2 5 0 4-2l4 3c3 2 6-1 4-3l3 2c3 2 6-2 3-4l2 1c3 1 5-2 3-4L29 20l-6 5c-3 2-7-1-4-5l6-8M10 11v21M38 11l1 20 7-1"/>'],
  couple: ["គូស្នេហ៍", '<circle cx="13" cy="21" r="7"/><circle cx="35" cy="21" r="7"/><path d="M2 45c0-9 5-14 11-14s11 5 11 14M24 45c0-9 5-14 11-14s11 5 11 14"/>' + heart(16.5, 0, 0.62)],
};
const sticker = (k) => '<svg class="st" viewBox="0 0 48 48" role="img" aria-label="' + STICKERS[k][0] + '">' + STICKERS[k][1] + "</svg>";
