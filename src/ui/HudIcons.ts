const paths={
  lantern:'M9 3h6m-5 0v4m4-4v4M7 7h10l2 13H5L7 7Zm2 13v2m6-2v2M12 10v6m-2-3h4',
  map:'m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16',
  menu:'m4 6 2-2 2 2-2 2zm7 0h9M4 12l2-2 2 2-2 2zm7 0h9M4 18l2-2 2 2-2 2zm7 0h9',
  sword:'m15 3 6 0v6L10 20l-6-6L15 3ZM7 11l6 6M4 20l3-3',
  hammer:'m13 3 8 8-4 4-4-4-9 10-3-3 10-9-3-3 5-3Z',
  home:'m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7',
  settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  help:'M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 4m0 3v.2M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
  music:'M9 17V5l11-2v12M9 8l11-2M9 17c0 3-6 4-6 1s6-4 6-1Zm11-2c0 3-6 4-6 1s6-4 6-1Z',
  volume:'m3 9 5 0 5-5v16l-5-5H3V9Zm14-2a7 7 0 0 1 0 10m2-13a11 11 0 0 1 0 16',
  mute:'m3 9 5 0 5-5v16l-5-5H3V9Zm14 0 5 6m0-6-5 6',
  leaf:'M20 3C7 2 2 8 5 15s15 4 15-12ZM4 21 16 8m-8 9-1-5m5 1h5',
  spark:'m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z',
  stone:'m3 17 4-11 9-3 6 11-5 7-14-4Zm4-11 6 10 9-2m-9 2 4 5',
  wood:'m5 19 13-13M3 16l5 5 13-13-5-5L3 16Zm1 0 4 4M10 9l5 5',
  copper:'m12 3 9 6v9l-9 4-9-4V9l9-6Zm-9 6 9 5 9-5m-9 5v8',
  fire:'M13 2c3 6-4 7-1 11 2 2 4-1 4-4 6 7 4 13-4 13-10 0-10-10-5-15 0 5 6 4 6-5Z',
  fist:'M5 12V7a2 2 0 0 1 4 0v4-7a2 2 0 0 1 4 0v7-6a2 2 0 0 1 4 0v6-3a2 2 0 0 1 4 0v7l-5 7H9l-7-8a2 2 0 0 1 3-2Z',
  bag:'M5 7h14l2 14H3L5 7Zm3 0V5a4 4 0 0 1 8 0v2M8 12h8',
  chevron:'m6 9 6 6 6-6',
  pause:'M8 5v14M16 5v14',
  play:'m7 4 14 8-14 8V4Z',
  close:'m6 6 12 12M6 18 18 6'
} as const;
export type HudIcon=keyof typeof paths;
export const icon=(name:HudIcon)=>`<svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;

// Enamel colours and contrasting facets keep each silhouette legible at hotbar size.
const itemArt = {
  unarmed: '<path fill="#a96944" d="m9 25 1-10 5-4 3 1 3-5 5-1 3 4 4-2 5 3 1 13-2 7-9 10-12-5z"/><path fill="#efbf89" d="m11 15 4-3 3 2-2 9-5-2zm8-1 3-6 4-1 2 4-3 10-6 1zm9-2 4-3 4 3-2 9-6-1zm-19 12 6-2 9 6-3 4-10-4z"/><path fill="#865039" d="m17 32 10 5 9-10 1 5-9 10-13-5z"/><path fill="#e1b678" d="m15 33 12 5-1 3-12-5z"/>',
  sword: '<path fill="#6aabb8" d="m14 28 18-21 10-4-3 12-20 18z"/><path fill="#dff5ee" d="M42 3 17 30l-3-2L32 7z"/><path fill="#c39451" d="m8 24 3-2 14 12-2 4-5-4-9 10-5-4 10-10z"/><path fill="#f6dda0" d="m9 24 2-2 14 12-1 2zm-5 16 3-3 5 4-3 3z"/><path fill="#503926" d="m9 36 5-6 4 3-5 6z"/>',
  pickaxe: '<path fill="#955b36" d="m7 39 21-28 5 4-21 28z"/><path fill="#e1ac69" d="m8 39 20-27 2 2L10 41z"/><path fill="#779a9e" d="m8 8 11-3 12 3 8 7 4 15-7-10-9-7-10-3z"/><path fill="#d9e7d7" d="m8 8 12-4 12 4 7 7-10-5-11-2z"/><path fill="#dcb275" d="m26 9 4 1-2 6-4-2z"/>',
  hammer: '<path fill="#a56b40" d="m5 39 22-27 5 4L11 44z"/><path fill="#f2c781" d="m5 39 21-26 2 2L8 41z"/><path fill="#97a6a5" d="m19 8 8-5 15 12-5 9-6 2-15-13z"/><path fill="#eef0ce" d="m19 8 8-5 15 12-7 3z"/><path fill="#50677a" d="m35 18 7-3-5 9-6 2z"/><path fill="#ce9b58" d="m23 11 5 4-4 7-5-5z"/>',
  lantern: '<path fill="none" stroke="#e7c680" stroke-width="2.6" d="M17 13c0-14 14-14 14 0"/><path fill="#b48346" d="m12 14 7-4h10l7 4 2 3-4 2 2 17-5 4H17l-5-4 2-17-4-2z"/><path fill="#ffe2a0" d="m16 19 7 2v13l-8-2z"/><path fill="#ec9d46" d="m26 21 6-2 1 13-7 2z"/><path fill="#fff6b7" d="m19 30 3-8 1 10z"/><path fill="#f2d394" d="m10 16 14 2 14-2-2 3-12 2-12-2zm4 20 10 2 11-2-4 4H17z"/><path fill="#8a6237" d="M20 41h8l-4 4z"/>',
  roots: '<path fill="#a5d47e" d="M22 27C9 28 7 19 6 12c11 0 17 5 16 15zm2-6C24 11 31 7 42 5c-1 10-7 18-18 16z"/><path fill="none" stroke="#ecd38e" stroke-width="2.5" d="m36 11-12 12-2 9m-11-15 12 13m0-5 3 9 10 4 6-1m-16-3 3 7 6 3m-12-13-6 8-10 2m14-5-1 6-5 3"/>',
  fire: '<path fill="#cc5c37" d="M25 2c8 12-4 16 1 22 5-2 6-7 5-12 14 13 11 28-3 32C8 46 4 32 12 21l1 7C20 23 15 12 25 2z"/><path fill="#ffbd5f" d="M24 17c-1 5 5 9 2 15l7-8c4 12-4 18-11 18-9-2-12-10-6-15 0 5 4 5 5 2z"/><path fill="#fff1a6" d="M24 31c4 5-2 8 4 8-8 5-13-2-7-7l1 4z"/>',
  ultimate: '<path fill="#ac8bbd" d="m24 2 6 13 13-6-7 13 10 4-15 5-7 14-6-14-14-6 12-4L7 8l12 8z"/><path fill="#f0d3e9" d="m24 6 1 18-9-5 6-1z"/><path fill="#dec49a" d="m24 13 4 9 10 3-10 4-4 10-4-10-9-4 9-3z"/><path fill="#86618c" d="m24 20 5 5-5 5-4-5z"/>',
  powers: '<path fill="#9f7c47" d="m4 11 11-3 9 4 10-4 10 3v28l-11-2-9 5-10-5-10 2z"/><path fill="#e2d2a3" d="m6 10 9-2 8 4v25l-8-4-9 1z"/><path fill="#bda979" d="m25 13 9-5 8 2v24l-9-1-8 4z"/><path fill="#536f69" d="m14 14 2 5 4 2-5 2-1 5-2-5-4-2 4-2z"/><path fill="none" stroke="#745f45" stroke-width="1.5" d="m28 18 6-3 5 1m-11 7 6-3 5 1m-11 7 6-3 5 1"/>'
} as const;
export type ItemArt = keyof typeof itemArt;
export const itemIcon = (item: ItemArt) =>
  `<svg class="item-art" viewBox="0 0 48 48" aria-hidden="true">${itemArt[item]}</svg>`;
