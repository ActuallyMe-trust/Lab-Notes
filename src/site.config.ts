 export const profile = {
  name: 'Stella JAne',
  handle: '@astrid.serenova',
  bio: 'Idk what to write on Bio',
  photo: '/public/images/avatar.png',  
};
 
export const accents = [
  { id: 'pink', label: 'pink' },
  { id: 'mint', label: 'mint' },
  { id: 'lavender', label: 'lavender' },
];

export const statusKeys = ['experimenting', 'learned', 'evergreen'];
 
export const faces: Record<string, { face: string; label: string; note: string }> = {
  experimenting: { face: '(◔_◔)', label: 'experimenting', note: 'still learning it' },
  learned:       { face: '(◕‿◕)', label: 'learned',       note: 'got it working' },
  evergreen:     { face: '(✧‿✧)', label: 'evergreen',     note: 'mastered ♡' },
};
